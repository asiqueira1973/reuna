// Gravação do formulário excluir_meus_dados (épico 8.10; spec 11.27, 13.3, 20.2): só o clique da
// pessoa no formulário (salvar_excluir_meus_dados, visibility ["app"]) chega aqui; o formulário
// não tem prévia, então o modelo não tem como excluir. A origem é sempre "formulario".
import "server-only";
import { COPY_MCP } from "@/lib/copy";
import { CamposInvalidos } from "@/server/http";
import { deleteData } from "@/server/privacy/privacy";
import type { ToolContext } from "../../kit";

// Confere a palavra digitada e anonimiza as inscrições da conta (cancela antes as ativas).
export async function gravarExcluirMeusDados(d: { confirmacao: string }, ctx: ToolContext) {
  if (d.confirmacao.trim().toUpperCase() !== "EXCLUIR") throw new CamposInvalidos([{ campo: "confirmacao", codigo: "confirmacao_excluir" }]);
  const n = await deleteData({ usuarioId: ctx.usuario.id }, "formulario");
  return { ok: true as const, ids: [], resumo: COPY_MCP.form.excluir_meus_dados.resumo(n) };
}
