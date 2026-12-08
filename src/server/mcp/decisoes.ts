// pedir_confirmacao_por_email (épicos 8.9 e 8.10; spec 13.3, 13.4, 13.5; classe O): o caminho das
// ações que não se desfazem num cliente que não mostra formulários. Só cria o pedido e manda o
// link à própria pessoa; não cancela, não remove, não exclui. Registrada só quando o cliente diz
// que não mostra formulários (com formulário, o caminho é abrir_formulario_*). Qualquer pessoa
// conectada pede excluir_meus_dados (escopo participar); as ações da organização exigem o escopo
// organizar e papel organizador (excluir_organizacao: administrador, conferido no banco).
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_ACAO, COPY_MCP } from "@/lib/copy";
import { ACOES_D, ACOES_ORGANIZACAO, requestConfirmation, type AcaoD } from "@/server/decisions/pending";
import { bloqueio, erro, erroDoDominio, resposta, type ToolContext } from "./kit";

const NOME = "pedir_confirmacao_por_email";

export function registrarPedirConfirmacao(server: McpServer, ctx: ToolContext): void {
  if (ctx.ui !== "nao" || bloqueio(ctx, "participar")) return;
  // Quem não organiza nem vê as ações da organização (5.1).
  const organiza = !bloqueio(ctx, "organizar", "organizador");
  const acoes = (organiza ? ACOES_D : ["excluir_meus_dados"]) as [AcaoD, ...AcaoD[]];
  server.registerTool(
    NOME,
    {
      title: COPY_MCP.titulos[NOME],
      description: COPY_MCP.descricoes[NOME],
      inputSchema: z.object({
        acao: z.enum(acoes).describe(acoes.join(", ")),
        evento: z.string().max(500).optional().describe("cancelar_evento: slug, link ou id do evento"),
        inscricao: z.string().max(100).optional().describe("remover_inscrito: id da inscrição (de listar_inscricoes)"),
        motivo: z.string().max(500).optional().describe("cancelar_evento: obrigatório, vai aos inscritos; remover_inscrito: opcional, vai à pessoa"),
      }),
      _meta: { ui: { visibility: ["model"] } },
    },
    async (args: { acao: AcaoD; evento?: string; inscricao?: string; motivo?: string }) => {
      // O vínculo pode ter mudado entre o tools/list e o tools/call: confere de novo por ação.
      const b = ACOES_ORGANIZACAO.includes(args.acao) ? bloqueio(ctx, "organizar", "organizador") : bloqueio(ctx, "participar");
      if (b) return erro(b);
      try {
        const { email } = await requestConfirmation(ctx.usuario, ctx.organizacao, ctx.papel, args);
        return resposta({ ok: true, enviado_para: email, vale_minutos: 15 }, COPY_ACAO.enviado(email));
      } catch (e) {
        const erros = erroDoDominio(e);
        return resposta({ ok: false, erros }, erros.map((x) => x.mensagem).join(" "), true);
      }
    },
  );
}
