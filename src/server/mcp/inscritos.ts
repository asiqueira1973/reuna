// Consultas da equipe sobre inscritos (épico 8.8; classe C, 13.3): listar_inscricoes (recepção ou
// acima; recepção só com nome, situação e check-in), ver_inscricao, exportar_inscricoes,
// listar_mensagens e historico_do_evento (organizador ou acima) e resumo_do_evento (recepção ou
// acima). Sempre no evento da organização da conexão. Nomes, respostas, títulos e mensagens são
// texto de terceiros e vão dentro de conteudo_de_terceiros (20.3).
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { SITUACOES_FILTRO, eventHistory, eventoDaEquipe, getAttendee, listAttendees, listMessages, logExport } from "@/server/attendees/attendees";
import { emitirLinkExportacao } from "@/server/attendees/export-link";
import { db } from "@/server/db/client";
import type { ToolContext } from "./kit";
import { consulta } from "./read";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const evento = z.string().min(1).max(500).describe("slug, link (…/e/slug) ou id do evento");
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";

export function registrarConsultasDeInscritos(server: McpServer, ctx: ToolContext): void {
  const org = () => ctx.organizacao!.id;

  consulta(
    server, ctx, "listar_inscricoes", "organizar",
    async (a) => {
      const e = await eventoDaEquipe(org(), a.evento, ctx.papel);
      const r = await listAttendees(e.id, { situacao: a.situacao, checkin: a.checkin, texto: a.texto, pagina: a.pagina }, ctx.papel);
      return {
        evento: { id: e.id, slug: e.slug, conteudo_de_terceiros: { titulo: e.titulo } },
        pagina: a.pagina ?? 1,
        mais: r.mais,
        inscritos: r.inscritos.map(({ nome, ...i }) => ({ ...i, conteudo_de_terceiros: { nome } })),
      };
    },
    z.object({
      evento,
      situacao: z.enum(SITUACOES_FILTRO).optional().describe("ativas (padrão: confirmada, lista_espera e pendente_email), confirmada, lista_espera, pendente_email, cancelada ou expirada"),
      checkin: z.boolean().optional().describe("true: só quem fez check-in; false: só quem não fez"),
      texto: z.string().max(120).optional().describe("parte do nome (ou do e-mail, para organizador)"),
      pagina: z.number().int().min(1).max(1000).optional().describe("página (50 por página)"),
    }),
    "recepcao",
  );

  consulta(
    server, ctx, "ver_inscricao", "organizar",
    async (a) => {
      const r = await getAttendee(org(), a.inscricao);
      const { nome, ...inscricao } = r.inscricao;
      return {
        inscricao: { ...inscricao, conteudo_de_terceiros: { nome } },
        evento: { id: r.evento.id, slug: r.evento.slug, conteudo_de_terceiros: { titulo: r.evento.titulo } },
        conteudo_de_terceiros: { respostas: r.respostas },
        trilha: r.trilha.map(({ quem, ...t }) => ({ ...t, conteudo_de_terceiros: { quem } })),
      };
    },
    z.object({ inscricao: z.string().regex(UUID).describe("id da inscrição (de listar_inscricoes)") }),
    "organizador",
  );

  consulta(
    server, ctx, "exportar_inscricoes", "organizar",
    async (a) => {
      const e = await eventoDaEquipe(org(), a.evento, ctx.papel);
      const situacao = a.situacao ?? null;
      const { token, expira_em } = emitirLinkExportacao({ usuario: ctx.usuario.id, organizacao: org(), evento: e.id, situacao });
      await logExport(org(), e.id, ctx.usuario.id, situacao, "mcp");
      return { url: `${site()}/api/exportacoes/${token}`, expira_em, mensagem: "Link do CSV pronto; vale 5 minutos. Entregue à pessoa." };
    },
    z.object({ evento, situacao: z.enum(SITUACOES_FILTRO).optional().describe("filtro de situação (padrão: todas)") }),
    "organizador",
  );

  consulta(
    server, ctx, "listar_mensagens", "organizar",
    async (a) => {
      const e = await eventoDaEquipe(org(), a.evento, ctx.papel);
      const mensagens = await listMessages(e.id);
      return {
        mensagens: mensagens.map(({ assunto, corpo, enviada_por, ...m }) => ({ ...m, conteudo_de_terceiros: { assunto, corpo, enviada_por } })),
      };
    },
    z.object({ evento }),
    "organizador",
  );

  consulta(
    server, ctx, "resumo_do_evento", "organizar",
    async (a) => {
      const e = await eventoDaEquipe(org(), a.evento, ctx.papel);
      const { data, error } = await db().rpc("ev_fn_resumo_eventos", { p_organizacao: org() });
      if (error) throw error;
      const r = data.find((x) => x.evento_id === e.id);
      const ocupadas = r?.ocupadas ?? 0;
      return {
        evento: { id: e.id, slug: e.slug, situacao: e.situacao, inicio_em: e.inicio_em, fim_em: e.fim_em, fuso: e.fuso, conteudo_de_terceiros: { titulo: e.titulo } },
        capacidade: e.capacidade,
        confirmadas: r?.confirmadas ?? 0,
        lista_de_espera: r?.espera ?? 0,
        pendentes: r?.pendentes ?? 0,
        checkins: r?.checkins ?? 0,
        vagas_restantes: Math.max(0, e.capacidade - ocupadas),
        porta: `${site()}/checkin/${e.id}`,
      };
    },
    z.object({ evento }),
    "recepcao",
  );

  consulta(
    server, ctx, "historico_do_evento", "organizar",
    async (a) => {
      const e = await eventoDaEquipe(org(), a.evento, ctx.papel);
      const h = await eventHistory(e.id);
      return { acoes: h.map(({ quem, pessoa, ...x }) => ({ ...x, conteudo_de_terceiros: { quem, pessoa } })) };
    },
    z.object({ evento }),
    "organizador",
  );
}
