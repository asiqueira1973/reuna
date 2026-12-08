// Gravação dos formulários D (épico 8.9; spec 10.2, 11.19, 11.20): o único lugar do MCP que chama
// as decisões. Só as ferramentas salvar_* (visibility ["app"], o clique da pessoa no formulário)
// chegam aqui; os formulários D não têm prévia, então nenhuma ferramenta visível ao modelo grava
// (hook guard-decisoes.sh + teste do registro). A origem é sempre "formulario".
import "server-only";
import { COPY_MCP } from "@/lib/copy";
import { eventoDaEquipe } from "@/server/attendees/attendees";
import { cancelEvent, deleteOrganization, removeRegistration } from "@/server/decisions/decisions";
import { CamposInvalidos } from "@/server/http";
import type { ToolContext } from "../../kit";

// Cancelar evento: confere o endereço digitado e cancela; os inscritos recebem o motivo.
export async function gravarCancelarEvento(d: { evento: string; motivo: string; confirmacao: string }, ctx: ToolContext) {
  const e = await eventoDaEquipe(ctx.organizacao!.id, d.evento, ctx.papel).catch(() => null);
  if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
  if (d.confirmacao.trim().toLowerCase() !== e.slug) throw new CamposInvalidos([{ campo: "confirmacao", codigo: "confirmacao_nao_confere" }]);
  const n = await cancelEvent(ctx.usuario.id, ctx.organizacao!.id, e.id, d.motivo, "formulario");
  return { ok: true as const, ids: [e.id], resumo: COPY_MCP.form.cancelar_evento.resumo(n) };
}

// Remover inscrito: a pessoa recebe um e-mail; a espera sobe.
export async function gravarRemoverInscrito(d: { inscricao: string; motivo?: string }, ctx: ToolContext) {
  await removeRegistration(ctx.usuario.id, ctx.organizacao!.id, d.inscricao, d.motivo ?? null, "formulario");
  return { ok: true as const, ids: [d.inscricao], resumo: COPY_MCP.form.remover_inscrito.resumo };
}

// Excluir organização: confere o endereço digitado (o da organização desta conexão).
export async function gravarExcluirOrganizacao(d: { confirmacao: string }, ctx: ToolContext) {
  if (d.confirmacao.trim().toLowerCase() !== ctx.organizacao!.slug) throw new CamposInvalidos([{ campo: "confirmacao", codigo: "confirmacao_nao_confere" }]);
  await deleteOrganization(ctx.usuario.id, ctx.organizacao!.id, "formulario");
  return { ok: true as const, ids: [ctx.organizacao!.id], resumo: COPY_MCP.form.excluir_organizacao.resumo };
}
