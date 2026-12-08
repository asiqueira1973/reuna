// Decisões da classe D (épico 8.9; spec 0 princípio 2, 5, 7.4, 11.19, 11.20, 12): cancelar evento,
// remover inscrito e excluir organização. Só dois lugares chamam estas funções: o save.ts dos
// formulários D (clique da pessoa no formulário) e a página /confirmar-acao (clique da pessoa no
// link do e-mail). Nenhuma ferramenta visível ao modelo (hook guard-decisoes.sh + teste). O banco
// confere de novo o papel e a organização; aqui ficam os e-mails e o cache.
import "server-only";
import { db } from "@/server/db/client";
import { enqueue, enqueueMany } from "@/server/email/outbox";
import { eventoCancelado, inscricaoRemovida } from "@/server/email/templates";
import { errorCode } from "@/server/error-code";
import { invalidar, tagEvento, tagOrganizacao } from "@/server/events/events";
import { CamposInvalidos, DomainError } from "@/server/http";
import { dadosDoEmail, eventWithOrg, notifyPromoted, urlEvento, type Promovido } from "@/server/registrations/notify";

// Quem decidiu: "formulario" (clique no formulário) ou "web" (página /confirmar-acao).
export type OrigemDecisao = "formulario" | "web";

// Erros do banco que viram erro de campo no formulário (o resto segue como erro de domínio).
function traduz(e: unknown, campo: string): never {
  const codigo = errorCode(e);
  if (codigo === "nao_encontrado") throw new CamposInvalidos([{ campo, codigo: campo === "inscricao" ? "inscricao_invalida" : "evento_invalido" }]);
  if (codigo === "evento_nao_cancelavel" || codigo === "inscricao_inativa") throw new CamposInvalidos([{ campo, codigo }]);
  if (codigo === "motivo_invalido") throw new CamposInvalidos([{ campo: "motivo", codigo }]);
  if (codigo === "organizacao_com_eventos" || codigo === "papel_insuficiente") throw new DomainError(codigo, codigo === "papel_insuficiente" ? 403 : 409);
  throw e;
}

// Cancela um evento publicado (12): todas as inscrições ativas são canceladas e cada pessoa com
// ingresso ou posição na espera recebe um e-mail com o motivo. Recebe: quem, a organização, o
// evento, o motivo e a origem. Devolve: quantas pessoas foram avisadas.
export async function cancelEvent(usuarioId: string, organizacaoId: string, eventoId: string, motivo: string, origem: OrigemDecisao): Promise<number> {
  const { data, error } = await db().rpc("ev_fn_cancelar_evento", {
    p_usuario: usuarioId, p_organizacao: organizacaoId, p_evento: eventoId, p_motivo: motivo, p_trilha_origem: origem,
  });
  if (error) traduz(error, "evento");
  // Uma linha jsonb com todos: a API corta respostas acima de 1000 linhas.
  const afetados = ((data as { afetados?: { inscricao_id: string; email: string }[] } | null)?.afetados ?? []);
  const e = await eventWithOrg(eventoId);
  if (e) {
    const m = eventoCancelado(dadosDoEmail(e), motivo.trim());
    // Todos de uma vez na fila (lotes de 500): o evento já está cancelado, ninguém pode ficar de fora.
    await enqueueMany(afetados.map((a) => ({
      tipo: "evento_cancelado", email: a.email, chave: `evento_cancelado:${eventoId}:${a.inscricao_id}`, assunto: m.assunto, html: m.html, texto: m.texto,
      inscricaoId: a.inscricao_id, organizacaoId: e.organizacao_id, replyTo: e.organizacao.email_contato, fromName: e.organizacao.nome,
    })));
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug), "sitemap");
  }
  return afetados.length;
}

// Remove (cancela) a inscrição de uma pessoa pela organização: ela recebe um e-mail (com o motivo,
// se houver) e quem sobe da espera recebe o ingresso. Recebe: quem, a organização, a inscrição, o
// motivo opcional e a origem.
export async function removeRegistration(usuarioId: string, organizacaoId: string, inscricaoId: string, motivo: string | null, origem: OrigemDecisao): Promise<void> {
  const { data: antes, error: e0 } = await db()
    .from("ev_inscricoes")
    .select("id, email, evento_id, situacao, ev_eventos!inner(organizacao_id)")
    .eq("id", inscricaoId)
    .eq("ev_eventos.organizacao_id", organizacaoId)
    .maybeSingle();
  if (e0) throw e0;
  if (!antes) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
  const { data, error } = await db().rpc("ev_fn_remover_inscrito", { p_usuario: usuarioId, p_organizacao: organizacaoId, p_inscricao: inscricaoId, p_trilha_origem: origem });
  if (error) traduz(error, "inscricao");
  const e = await eventWithOrg(antes.evento_id);
  if (e) {
    // Pendente de e-mail nunca confirmou o endereço: não recebe aviso (como no cancelamento do evento).
    if (antes.situacao !== "pendente_email") {
      const m = inscricaoRemovida(dadosDoEmail(e), urlEvento(e.slug), motivo?.trim() || null);
      await enqueue({
        tipo: "inscricao_removida", email: antes.email, chave: `inscricao_removida:${inscricaoId}`, assunto: m.assunto, html: m.html, texto: m.texto,
        inscricaoId, organizacaoId: e.organizacao_id, replyTo: e.organizacao.email_contato, fromName: e.organizacao.nome,
      });
    }
    await notifyPromoted(e, (data ?? []) as Promovido[]);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
}

// Exclui a organização (7.4): soft delete; some do conector, das páginas e dos convites na hora.
// Recebe: quem (administrador), a organização e a origem.
export async function deleteOrganization(usuarioId: string, organizacaoId: string, origem: OrigemDecisao): Promise<void> {
  const { data: org, error: e0 } = await db().from("ev_organizacoes").select("slug, ev_eventos(slug)").eq("id", organizacaoId).maybeSingle();
  if (e0) throw e0;
  const { error } = await db().rpc("ev_fn_excluir_organizacao", { p_usuario: usuarioId, p_organizacao: organizacaoId, p_trilha_origem: origem });
  if (error) traduz(error, "confirmacao");
  if (org) invalidar(tagOrganizacao(org.slug), ...org.ev_eventos.map((e) => tagEvento(e.slug)), "sitemap");
}
