// Ingresso no chat e check-in pelo agente (épico 8.7; 13.3): ver_ingresso (participante, C, com o
// cartão do MCP Apps), registrar_checkin e desfazer_checkin (recepção ou acima, classe O: gravam
// direto, sem formulário, 11.19). A regra do uso único fica no banco (ev_fn_checkin).
import "server-only";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_CARTAO, COPY_CHECKIN, COPY_EVENTO, COPY_INGRESSO, COPY_MCP, ERROS } from "@/lib/copy";
import { noFuso, periodoPorExtenso } from "@/lib/datas";
import { fraseDaPorta } from "@/server/checkin/frase";
import { chatTicket, checkInByCode, checkInById, eventoDaInscricao, eventoDaOrganizacao, findByName, undoCheckIn, type ResultadoCheckin } from "@/server/checkin/checkin";
import { errorCode } from "@/server/error-code";
import { DomainError } from "@/server/http";
import { urlIngresso } from "@/server/registrations/notify";
import { qrSvg } from "@/server/registrations/qr";
import { bloqueio, erro, resposta, type ToolContext } from "./kit";
import { INGRESSO_URI, registrarRecursoDoIngresso } from "./ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Erro do domínio vira a mensagem da copy; o resto, a genérica (sem dado pessoal, 20.2).
function falha(e: unknown): CallToolResult {
  const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
  if (codigo in ERROS) return erro(codigo);
  console.error("erro_interno_mcp", codigo);
  return erro("generico");
}

// ver_ingresso (13.3; participante, C). Com MCP Apps, o cartão (ui/ingresso) mostra o QR, que vai
// no _meta (o modelo não precisa do SVG); o texto leva sempre o link /i/{token} do código do chat.
export function registrarVerIngresso(server: McpServer, ctx: ToolContext): void {
  if (bloqueio(ctx, "participar")) return;
  const entrada = z.object({ evento: z.string().max(500).optional().describe("slug, link (…/e/slug) ou id do evento") });
  const executar = async ({ evento }: z.infer<typeof entrada>): Promise<CallToolResult> => {
    const b = bloqueio(ctx, "participar");
    if (b) return erro(b);
    try {
      const r = await chatTicket(ctx.usuario.id, evento);
      if ("escolher" in r) {
        const lista = { escolher: r.escolher.map((x) => ({ slug: x.slug, inicio_em: x.inicio_em, conteudo_de_terceiros: { titulo: x.titulo } })) };
        return resposta(lista, `${COPY_CARTAO.escolher} ${JSON.stringify(lista)}`);
      }
      const url = urlIngresso(r.token);
      const e = r.evento;
      const cartao = {
        url,
        situacao: r.situacao,
        rotulo_situacao: r.situacao === "confirmada" ? COPY_INGRESSO.situacao.confirmada : COPY_INGRESSO.situacao.lista_espera(r.posicao_espera),
        posicao_espera: r.posicao_espera,
        quando: periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso),
        formato: e.formato,
        conteudo_de_terceiros: { titulo: e.titulo, organizacao: e.organizacao, local: e.formato === "online" ? COPY_EVENTO.online : [e.cidade, e.uf].filter(Boolean).join(" · ") },
      };
      // O QR só na confirmada (a espera não entra, 11.12); vai no _meta, só para o cartão.
      const qr = r.situacao === "confirmada" ? await qrSvg(r.token) : null;
      return { ...resposta(cartao, `${COPY_CARTAO.textoModelo} ${url}`), _meta: { "reuna/qr_svg": qr } };
    } catch (e) {
      return falha(e);
    }
  };
  const config = { title: COPY_MCP.titulos.ver_ingresso, description: COPY_MCP.descricoes.ver_ingresso, inputSchema: entrada };
  if (ctx.ui === "nao") {
    server.registerTool("ver_ingresso", { ...config, _meta: { ui: { visibility: ["model"] } } }, executar);
    return;
  }
  registrarRecursoDoIngresso(server);
  registerAppTool(server, "ver_ingresso", { ...config, _meta: { ui: { resourceUri: INGRESSO_URI, visibility: ["model"] } } }, executar);
}

// Frase da porta para o modelo: a mesma da página, sem nomes (ficam em conteudo_de_terceiros).
function fraseDoModelo(r: ResultadoCheckin, fuso: string): string {
  if (r.resultado === "ok") return COPY_CHECKIN.modelo.ok;
  if (r.resultado === "ja_entrou") return COPY_CHECKIN.modelo.ja_entrou(r.checkin_em ? noFuso(r.checkin_em, fuso).hora : "");
  return fraseDaPorta(r, fuso);
}

// registrar_checkin (13.3; recepção, O): por código, id ou nome. Nome com mais de uma pessoa
// devolve a lista e não registra. Nome e quem fez são texto de terceiros (20.3).
export function registrarCheckin(server: McpServer, ctx: ToolContext): void {
  if (bloqueio(ctx, "organizar", "recepcao")) return;
  const entrada = z.object({
    evento: z.string().min(1).max(500).describe("slug, link (…/e/slug) ou id do evento"),
    codigo: z.string().max(500).optional().describe("texto do QR (EV1:…), código do ingresso ou link /i/…"),
    inscricao: z.string().regex(UUID).optional().describe("id da inscrição (de uma lista anterior)"),
    nome: z.string().max(120).optional().describe("nome (ou parte) de quem está na porta"),
  });
  server.registerTool(
    "registrar_checkin",
    { title: COPY_MCP.titulos.registrar_checkin, description: COPY_MCP.descricoes.registrar_checkin, inputSchema: entrada, _meta: { ui: { visibility: ["model"] } } },
    async (args: z.infer<typeof entrada>) => {
      const b = bloqueio(ctx, "organizar", "recepcao");
      if (b) return erro(b);
      try {
        const e = await eventoDaOrganizacao(ctx.organizacao!.id, args.evento);
        let r: ResultadoCheckin;
        if (args.codigo) r = await checkInByCode(ctx.usuario.id, e.id, args.codigo, "mcp");
        else if (args.inscricao) r = await checkInById(ctx.usuario.id, e.id, args.inscricao, "mcp");
        else if (args.nome) {
          const achados = await findByName(e.id, args.nome);
          if (!achados.length) return resposta({ resultado: "nao_encontrado", pessoas: [] }, COPY_CHECKIN.ninguem);
          if (achados.length > 1) {
            const pessoas = achados.map((a) => ({ inscricao: a.id, ja_entrou: !!a.checkin_em, conteudo_de_terceiros: { nome: a.nome } }));
            return resposta({ resultado: "varios", pessoas }, `${COPY_CHECKIN.varios(achados.length)} ${JSON.stringify(pessoas)}`);
          }
          r = await checkInById(ctx.usuario.id, e.id, achados[0].id, "mcp");
        } else return erro("informe_checkin");
        // O texto ao modelo não leva nome (de quem entrou nem da equipe): vai só em conteudo_de_terceiros (20.3).
        const frase = fraseDoModelo(r, e.fuso);
        const estrutura = {
          resultado: r.resultado,
          inscricao: r.inscricao_id,
          checkin_em: r.checkin_em,
          conteudo_de_terceiros: { nome: r.nome, checkin_por: r.checkin_por },
        };
        return resposta(estrutura, frase, !["ok", "ja_entrou"].includes(r.resultado));
      } catch (e) {
        return falha(e);
      }
    },
  );
}

// desfazer_checkin (13.3; recepção, O; 11.26: até 24 h).
export function registrarDesfazerCheckin(server: McpServer, ctx: ToolContext): void {
  if (bloqueio(ctx, "organizar", "recepcao")) return;
  const entrada = z.object({ inscricao: z.string().regex(UUID).describe("id da inscrição") });
  server.registerTool(
    "desfazer_checkin",
    { title: COPY_MCP.titulos.desfazer_checkin, description: COPY_MCP.descricoes.desfazer_checkin, inputSchema: entrada, _meta: { ui: { visibility: ["model"] } } },
    async ({ inscricao }: z.infer<typeof entrada>) => {
      const b = bloqueio(ctx, "organizar", "recepcao");
      if (b) return erro(b);
      try {
        // Só inscrição de evento da organização desta conexão (5.1); outra: nao_encontrado.
        const eventoId = await eventoDaInscricao(ctx.organizacao!.id, inscricao);
        const nome = await undoCheckIn(ctx.usuario.id, eventoId, inscricao, "mcp");
        return resposta({ ok: true, inscricao, conteudo_de_terceiros: { nome } }, COPY_CHECKIN.modelo.desfeito);
      } catch (e) {
        return falha(e);
      }
    },
  );
}
