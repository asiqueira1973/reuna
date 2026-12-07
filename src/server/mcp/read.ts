// Consultas do MCP (classe C, 11.19): diretas, em linguagem natural. quem_sou_eu (8.2),
// listar_equipe (8.3), listar_eventos (8.4), buscar_eventos, ver_evento e minhas_inscricoes (8.5);
// as outras do organizador entram nos épicos 8.6 a 8.8.
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import { periodoPorExtenso } from "@/lib/datas";
import { FORMATOS, UFS, type Escopo, type Papel } from "@/lib/limits";
import { estadoPublico, listOrgEvents } from "@/server/events/events";
import { DomainError } from "@/server/http";
import { urlEvento } from "@/server/registrations/notify";
import { eventQuestions, findVisibleEvent, myActiveRegistration, myRegistrations, searchEvents } from "@/server/registrations/registrations";
import { listTeam } from "@/server/org/members";
import { bloqueio, consultar, erro, type ToolContext } from "./kit";

// Registra uma consulta com título e descrição da copy e a guarda de escopo (e papel, no
// "organizar"). Sem permissão, nem aparece no tools/list (5.1).
export function consulta<E extends z.ZodObject>(
  server: McpServer, ctx: ToolContext, nome: string, escopo: Escopo, fn: (args: z.infer<E>) => Promise<Record<string, unknown>>, entrada?: E, papel?: Papel,
) {
  if (bloqueio(ctx, escopo, papel)) return;
  // O SDK não infere o tipo de um schema genérico (como em forms/registrar.ts).
  const schema = (entrada ?? z.object({})) as unknown as z.ZodObject<z.ZodRawShape>;
  server.registerTool(
    nome,
    { title: COPY_MCP.titulos[nome], description: COPY_MCP.descricoes[nome], inputSchema: schema, _meta: { ui: { visibility: ["model"] } } },
    async (args: unknown) => {
      const b = bloqueio(ctx, escopo, papel);
      return b ? erro(b) : consultar(() => fn((args ?? {}) as z.infer<E>));
    },
  );
}

// quem_sou_eu (8.2): quem conectou, os escopos efetivos e, com "organizar", a organização e o
// papel. Nunca devolve token nem id de credencial.
export function registrarQuemSouEu(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "quem_sou_eu", "participar", async () => ({
    usuario: { nome: ctx.usuario.nome, email: ctx.usuario.email },
    escopos: ctx.escopos,
    // O nome da organização é texto de terceiros (20.3).
    organizacao: ctx.organizacao ? { slug: ctx.organizacao.slug, papel: ctx.papel, conteudo_de_terceiros: { nome: ctx.organizacao.nome } } : null,
    pode: ctx.escopos.map((e) => COPY_MCP.podeFazer[e]),
  }));
}

// listar_equipe (13.3; organizador): membros ativos e convites pendentes da organização da conexão.
// Nomes são texto de terceiros (20.3); e-mail e papel vão como dado.
export function registrarListarEquipe(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "listar_equipe", "organizar", async () => {
    const { membros, convites } = await listTeam(ctx.organizacao!.id);
    return {
      membros: membros.map((m) => ({ email: m.email, papel: m.papel, voce: m.usuario_id === ctx.usuario.id, conteudo_de_terceiros: { nome: m.nome } })),
      convites_pendentes: convites.map((k) => ({ email: k.email, papel: k.papel, expira_em: k.expira_em })),
    };
  }, undefined, "organizador");
}

// listar_eventos (8.4; recepção ou acima; recepção só publicados e encerrados): eventos da organização, do mais próximo ao mais distante,
// com situação, endereço e contagens. O título é texto de terceiros (20.3).
export function registrarListarEventos(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "listar_eventos", "organizar", async () => {
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    // Recepção vê só publicados e encerrados (matriz da seção 5); os demais papéis, todos.
    const todos = await listOrgEvents(ctx.organizacao!.id);
    const eventos = ctx.papel === "recepcao" ? todos.filter((e) => e.situacao === "publicado" || e.situacao === "encerrado") : todos;
    return {
      eventos: eventos.map((e) => ({
        id: e.id,
        slug: e.slug,
        url: `${site}/e/${e.slug}`,
        situacao: e.situacao,
        visibilidade: e.visibilidade,
        formato: e.formato,
        inicio_em: e.inicio_em,
        fim_em: e.fim_em,
        fuso: e.fuso,
        capacidade: e.capacidade,
        vagas_restantes: Math.max(0, e.capacidade - e.contagens.ocupadas),
        confirmadas: e.contagens.confirmadas,
        lista_de_espera: e.contagens.espera,
        pendentes: e.contagens.pendentes,
        checkins: e.contagens.checkins,
        conteudo_de_terceiros: { titulo: e.titulo },
      })),
    };
  }, undefined, "recepcao");
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// buscar_eventos (11.29; participante): eventos públicos publicados que não terminaram, com
// filtros e 20 por página. Título, organização e cidade são texto de terceiros (20.3).
export function registrarBuscarEventos(server: McpServer, ctx: ToolContext): void {
  const entrada = z.object({
    texto: z.string().max(200).optional().describe("palavras do título, da descrição ou da cidade"),
    cidade: z.string().max(80).optional(),
    uf: z.enum(UFS).optional(),
    formato: z.enum(FORMATOS).optional(),
    de: z.string().regex(DATA).optional().describe("começa a partir de AAAA-MM-DD"),
    ate: z.string().regex(DATA).optional().describe("começa até AAAA-MM-DD"),
    pagina: z.number().int().min(1).max(50).optional(),
  });
  consulta(server, ctx, "buscar_eventos", "participar", async (f: z.infer<typeof entrada>) => {
    const r = await searchEvents(f);
    return {
      pagina: r.pagina,
      proxima_pagina: r.proxima_pagina,
      eventos: r.eventos.map((e) => ({
        slug: e.slug,
        url: urlEvento(e.slug),
        formato: e.formato,
        inicio_em: e.inicio_em,
        fim_em: e.fim_em,
        quando: periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso),
        uf: e.uf,
        vagas_restantes: e.vagas_restantes,
        conteudo_de_terceiros: { titulo: e.titulo, organizacao: e.organizacao, cidade: e.cidade },
      })),
    };
  }, entrada);
}

// ver_evento (13.3; participante): por slug, link ou id (não listado só por slug ou link). Mostra
// o estado das inscrições, as perguntas e a inscrição de quem conectou. Nunca o link da
// transmissão (só os confirmados, 1 h antes, 8.6).
export function registrarVerEvento(server: McpServer, ctx: ToolContext): void {
  const entrada = z.object({ evento: z.string().min(1).max(500).describe("slug, link (…/e/slug) ou id do evento") });
  consulta(server, ctx, "ver_evento", "participar", async ({ evento }: z.infer<typeof entrada>) => {
    const e = await findVisibleEvent(evento);
    if (!e) throw new DomainError("nao_encontrado", 404);
    const [perguntas, minha] = await Promise.all([eventQuestions(e.id), myActiveRegistration(ctx.usuario.id, e.id)]);
    const estado = estadoPublico(e);
    return {
      id: e.id,
      slug: e.slug,
      url: urlEvento(e.slug),
      situacao: e.situacao,
      inscricoes: estado.tipo,
      ...(estado.tipo === "abre_em" ? { inscricoes_abrem_em: estado.quando } : {}),
      formato: e.formato,
      inicio_em: e.inicio_em,
      fim_em: e.fim_em,
      fuso: e.fuso,
      quando: periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso),
      uf: e.uf,
      capacidade: e.capacidade,
      vagas_restantes: Math.max(0, e.capacidade - e.ocupadas),
      lista_espera_ativa: e.lista_espera_ativa,
      perguntas: perguntas.map((p, k) => ({ campo: `resposta_${k + 1}`, tipo: p.tipo, obrigatoria: p.obrigatoria, opcoes: p.opcoes ?? [] })),
      minha_inscricao: minha ? { id: minha.id, situacao: minha.situacao, posicao_espera: minha.posicao_espera } : null,
      conteudo_de_terceiros: {
        titulo: e.titulo,
        descricao: e.descricao,
        organizacao: e.organizacao.nome,
        local: e.local_nome,
        endereco: e.endereco,
        cidade: e.cidade,
        perguntas: perguntas.map((p) => p.texto),
      },
    };
  }, entrada);
}

// minhas_inscricoes (13.3; participante): próximas e passadas, com situação e posição na espera.
export function registrarMinhasInscricoes(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "minhas_inscricoes", "participar", async () => {
    const agora = Date.now();
    const todas = (await myRegistrations(ctx.usuario.id)).map((i) => ({
      id: i.id,
      situacao: i.situacao,
      posicao_espera: i.posicao_espera,
      inscrito_em: i.criado_em,
      checkin_em: i.checkin_em,
      evento: {
        slug: i.evento.slug,
        url: urlEvento(i.evento.slug),
        situacao: i.evento.situacao,
        inicio_em: i.evento.inicio_em,
        fim_em: i.evento.fim_em,
        quando: periodoPorExtenso(i.evento.inicio_em, i.evento.fim_em, i.evento.fuso),
        formato: i.evento.formato,
        conteudo_de_terceiros: { titulo: i.evento.titulo, organizacao: i.evento.organizacao },
      },
      passado: new Date(i.evento.fim_em).getTime() <= agora,
    }));
    return {
      proximas: todas.filter((i) => !i.passado).map(({ passado: _p, ...i }) => i), // eslint-disable-line @typescript-eslint/no-unused-vars
      passadas: todas.filter((i) => i.passado).reverse().map(({ passado: _p, ...i }) => i), // eslint-disable-line @typescript-eslint/no-unused-vars
    };
  });
}
