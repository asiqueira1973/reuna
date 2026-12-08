// pedir_confirmacao_por_email (épico 8.9; spec 13.3, 13.4, 13.5; classe O): o caminho das decisões
// D num cliente que não mostra formulários. Só cria o pedido e manda o link à própria pessoa; não
// cancela, não remove, não exclui. Registrada só quando o cliente diz que não mostra formulários
// (com formulário, o caminho é abrir_formulario_*). Papel mínimo: organizador; excluir a
// organização exige administrador, conferido no banco ao criar o pedido.
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_ACAO, COPY_MCP } from "@/lib/copy";
import { ACOES_D, requestConfirmation } from "@/server/decisions/pending";
import { bloqueio, erro, erroDoDominio, resposta, type ToolContext } from "./kit";

const NOME = "pedir_confirmacao_por_email";

export function registrarPedirConfirmacao(server: McpServer, ctx: ToolContext): void {
  if (ctx.ui !== "nao" || bloqueio(ctx, "organizar", "organizador")) return;
  server.registerTool(
    NOME,
    {
      title: COPY_MCP.titulos[NOME],
      description: COPY_MCP.descricoes[NOME],
      inputSchema: z.object({
        acao: z.enum(ACOES_D).describe("cancelar_evento, remover_inscrito ou excluir_organizacao"),
        evento: z.string().max(500).optional().describe("cancelar_evento: slug, link ou id do evento"),
        inscricao: z.string().max(100).optional().describe("remover_inscrito: id da inscrição (de listar_inscricoes)"),
        motivo: z.string().max(500).optional().describe("cancelar_evento: obrigatório, vai aos inscritos; remover_inscrito: opcional, vai à pessoa"),
      }),
      _meta: { ui: { visibility: ["model"] } },
    },
    async (args: { acao: (typeof ACOES_D)[number]; evento?: string; inscricao?: string; motivo?: string }) => {
      const b = bloqueio(ctx, "organizar", "organizador");
      if (b) return erro(b);
      try {
        const { email } = await requestConfirmation(ctx.usuario, ctx.organizacao!, ctx.papel, args);
        return resposta({ ok: true, enviado_para: email, vale_minutos: 15 }, COPY_ACAO.enviado(email));
      } catch (e) {
        const erros = erroDoDominio(e);
        return resposta({ ok: false, erros }, erros.map((x) => x.mensagem).join(" "), true);
      }
    },
  );
}
