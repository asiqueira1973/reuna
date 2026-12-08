// Decisão D sem formulário (épico 8.9; spec 13.4, 13.5): o cliente que não mostra formulários pede
// pela ferramenta pedir_confirmacao_por_email; aqui o pedido é validado, guardado só com o hash do
// token (ev_acoes_pendentes, 15 min) e o link vai por e-mail à própria pessoa. Quem decide é ela,
// na página /confirmar-acao/{token}, logada com a mesma conta: o modelo não tem como confirmar.
import "server-only";
import { COPY_ACAO, NOME_PRODUTO } from "@/lib/copy";
import { countAudience, eventoDaEquipe } from "@/server/attendees/attendees";
import { withinLimit } from "@/server/abuse";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import type { Json } from "@/server/db/types";
import { enqueue } from "@/server/email/outbox";
import { confirmarAcao } from "@/server/email/templates";
import { errorCode } from "@/server/error-code";
import { CamposInvalidos, DomainError } from "@/server/http";
import type { Papel } from "@/lib/limits";
import { countData, deleteData } from "@/server/privacy/privacy";
import { cancelEvent, deleteOrganization, removeRegistration } from "./decisions";

// excluir_meus_dados (8.10) é da própria pessoa: não tem organização nem papel.
export const ACOES_D = ["excluir_meus_dados", "cancelar_evento", "remover_inscrito", "excluir_organizacao"] as const;
export const ACOES_ORGANIZACAO: readonly AcaoD[] = ["cancelar_evento", "remover_inscrito", "excluir_organizacao"];
export type AcaoD = (typeof ACOES_D)[number];
export type PedidoD = { acao: AcaoD; evento?: string; inscricao?: string; motivo?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";
export const urlConfirmarAcao = (token: string) => `${site()}/confirmar-acao/${token}`;

// Monta o resumo e os parâmetros de um pedido, conferindo o alvo (evento ou inscrição da
// organização, ainda ativo). Erros por campo, como no formulário.
async function prepara(organizacao: { id: string; nome: string }, papel: Papel | null, p: PedidoD): Promise<{ resumo: string; parametros: Record<string, unknown> }> {
  if (p.acao === "cancelar_evento") {
    if (!p.evento) throw new CamposInvalidos([{ campo: "evento", codigo: "informe_evento" }]);
    const motivo = (p.motivo ?? "").trim();
    if (!motivo || motivo.length > 500) throw new CamposInvalidos([{ campo: "motivo", codigo: "motivo_invalido" }]);
    const e = await eventoDaEquipe(organizacao.id, p.evento, papel).catch(() => null);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    if (e.situacao !== "publicado" || new Date(e.fim_em).getTime() <= Date.now()) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_nao_cancelavel" }]);
    const n = await countAudience(e.id, "todos");
    return { resumo: COPY_ACAO.resumo.cancelar_evento(e.titulo, n), parametros: { evento_id: e.id, motivo } };
  }
  if (p.acao === "remover_inscrito") {
    if (!p.inscricao || !UUID.test(p.inscricao)) throw new CamposInvalidos([{ campo: "inscricao", codigo: "informe_inscricao" }]);
    const { data, error } = await db()
      .from("ev_inscricoes")
      .select("id, nome, situacao, ev_eventos!inner(titulo, organizacao_id)")
      .eq("id", p.inscricao)
      .eq("ev_eventos.organizacao_id", organizacao.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
    if (!["confirmada", "lista_espera", "pendente_email"].includes(data.situacao)) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_inativa" }]);
    const motivo = (p.motivo ?? "").trim().slice(0, 500) || null;
    return { resumo: COPY_ACAO.resumo.remover_inscrito(data.nome, data.ev_eventos.titulo), parametros: { inscricao_id: data.id, motivo } };
  }
  return { resumo: COPY_ACAO.resumo.excluir_organizacao(organizacao.nome), parametros: {} };
}

// Pede a confirmação por e-mail (pedir_confirmacao_por_email). Recebe: quem pede (id e e-mail da
// conta Google), a organização da conexão (nula em excluir_meus_dados), o papel e o pedido.
// Limite: 5 pedidos por hora por pessoa. O banco confere o papel exigido pela ação. Devolve: o
// e-mail para onde foi o link.
export async function requestConfirmation(
  usuario: { id: string; email: string }, organizacao: { id: string; nome: string } | null, papel: Papel | null, pedido: PedidoD,
): Promise<{ email: string }> {
  let resumo: string;
  let parametros: Record<string, unknown> = {};
  if (pedido.acao === "excluir_meus_dados") {
    const { total } = await countData({ usuarioId: usuario.id });
    if (!total) throw new DomainError("sem_dados", 409);
    resumo = COPY_ACAO.resumo.excluir_meus_dados(total);
  } else {
    if (!organizacao) throw new DomainError("escopo_insuficiente", 403);
    ({ resumo, parametros } = await prepara(organizacao, papel, pedido));
  }
  if (!(await withinLimit(`usuario:${usuario.id}`, "pedido_decisao", 3600, 5))) throw new DomainError("limite_excedido", 429);
  const { token, hash } = generateToken();
  const orgId = pedido.acao === "excluir_meus_dados" ? null : organizacao!.id;
  const { data: id, error } = await db().rpc("ev_fn_cria_acao_pendente", {
    p_usuario: usuario.id, p_organizacao: orgId as unknown as string, p_acao: pedido.acao, p_parametros: parametros as Json, p_resumo: resumo, p_token_hash: hash,
  });
  if (error) {
    if (errorCode(error) === "papel_insuficiente") throw new DomainError("papel_insuficiente", 403);
    throw error;
  }
  const m = confirmarAcao({ organizacao: orgId ? organizacao!.nome : NOME_PRODUTO, resumo, url: urlConfirmarAcao(token) });
  await enqueue({ tipo: "confirmar_acao", email: usuario.email, chave: `confirmar_acao:${id}`, assunto: m.assunto, html: m.html, texto: m.texto, ...(orgId ? { organizacaoId: orgId } : {}) });
  return { email: usuario.email };
}

export type PrevisaoPedido = { resumo: string; acao: AcaoD } | { codigo: string };

// O que a página /confirmar-acao mostra antes do clique (GET: não consome). Recebe: o token do
// link e quem está logado. Devolve: o resumo ou o motivo de não valer.
export async function previewPending(token: string, usuarioId: string): Promise<PrevisaoPedido> {
  const { data, error } = await db().from("ev_acoes_pendentes").select("acao, resumo, usuario_id, organizacao_id, expira_em, confirmada_em").eq("token_hash", hashToken(token)).maybeSingle();
  if (error) throw error;
  if (!data) return { codigo: "acao_invalida" };
  if (data.usuario_id !== usuarioId) return { codigo: "outro_usuario" };
  if (data.confirmada_em) return { codigo: "acao_usada" };
  if (new Date(data.expira_em).getTime() <= Date.now()) return { codigo: "acao_vencida" };
  if (data.acao === "excluir_meus_dados") return { resumo: data.resumo, acao: "excluir_meus_dados" };
  // Papel atual (13.5): quem perdeu o papel depois do pedido já vê a recusa aqui.
  const exige = data.acao === "excluir_organizacao" ? "ev_fn_exige_administrador" : "ev_fn_exige_organizador";
  const { error: e2 } = await db().rpc(exige, { p_usuario: usuarioId, p_organizacao: data.organizacao_id ?? "" });
  if (e2) return { codigo: errorCode(e2) || "papel_insuficiente" };
  return { resumo: data.resumo, acao: data.acao as AcaoD };
}

// Confirma o pedido (POST da página): consome o token (uso único, mesmo usuário, no prazo) e
// executa a decisão com a origem "web"; o banco confere de novo o papel. Devolve: a ação feita.
export async function confirmPending(token: string, usuarioId: string): Promise<AcaoD> {
  const { data, error } = await db().rpc("ev_fn_consome_acao_pendente", { p_usuario: usuarioId, p_token_hash: hashToken(token) });
  if (error) {
    const codigo = errorCode(error);
    throw new DomainError(codigo === "nao_encontrado" ? "acao_invalida" : codigo || "generico", codigo === "outro_usuario" ? 403 : 410);
  }
  const a = data[0];
  const p = (a.parametros ?? {}) as { evento_id?: string; motivo?: string | null; inscricao_id?: string };
  const acao = a.acao as AcaoD;
  try {
    if (acao === "excluir_meus_dados") await deleteData({ usuarioId }, "web");
    else if (acao === "cancelar_evento") await cancelEvent(usuarioId, a.organizacao_id, p.evento_id ?? "", p.motivo ?? "", "web");
    else if (acao === "remover_inscrito") await removeRegistration(usuarioId, a.organizacao_id, p.inscricao_id ?? "", p.motivo ?? null, "web");
    else await deleteOrganization(usuarioId, a.organizacao_id, "web");
  } catch (e) {
    // Na página não há campo para marcar: o código do primeiro erro vira a mensagem.
    if (e instanceof CamposInvalidos) throw new DomainError(e.campos[0]?.codigo ?? "generico");
    throw e;
  }
  return acao;
}
