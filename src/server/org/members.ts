// Equipe da organização (seções 5, 10.1, 10.2, 11.22 e 11.23), portada do Vaga Aberta sem áreas
// nem "dar acesso". As regras (só administrador, último administrador, mesmo e-mail, 7 dias,
// limite de pendentes) vivem nas funções ev_fn_* da migration ev_equipe; aqui ficam o token do
// link, o e-mail do convite e as leituras.
import "server-only";
import { PAPEL_ROTULO } from "@/lib/copy";
import { CONVITE_SEGUNDOS, CONVITES_PENDENTES_MAX, type Papel } from "@/lib/limits";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import { enqueue } from "@/server/email/outbox";
import { conviteMembro } from "@/server/email/templates";
import { DomainError } from "@/server/http";

export type MembroDaEquipe = { id: string; usuario_id: string; nome: string; email: string; papel: Papel };
export type ConvitePendente = { id: string; email: string; papel: Papel; expira_em: string };

// Membros ativos (por nome) e convites pendentes e não vencidos (mais recente primeiro).
export async function listTeam(organizacaoId: string): Promise<{ membros: MembroDaEquipe[]; convites: ConvitePendente[] }> {
  const [m, c] = await Promise.all([
    db().from("ev_membros").select("id, usuario_id, papel, ev_usuarios!inner(nome, email)").eq("organizacao_id", organizacaoId).is("removido_em", null),
    db()
      .from("ev_convites")
      .select("id, email, papel, expira_em")
      .eq("organizacao_id", organizacaoId)
      .is("aceito_em", null)
      .is("cancelado_em", null)
      .gt("expira_em", new Date().toISOString())
      .order("criado_em", { ascending: false }),
  ]);
  if (m.error) throw m.error;
  if (c.error) throw c.error;
  const membros = m.data
    .map((x) => ({ id: x.id, usuario_id: x.usuario_id, nome: x.ev_usuarios.nome, email: x.ev_usuarios.email, papel: x.papel }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { membros, convites: c.data };
}

// Convida (ou reenvia, que é convidar de novo: o link anterior deixa de valer). Grava o convite
// com o hash do token e põe o e-mail na fila; o token em claro só existe no link do e-mail.
// Recebe: quem convida (administrador), organização, e-mail e papel. Devolve: id do convite.
export async function inviteMember(
  quem: { id: string; nome: string },
  org: { id: string; nome: string; email_contato: string },
  email: string,
  papel: Papel,
): Promise<string> {
  const { token, hash } = generateToken();
  const { data, error } = await db().rpc("ev_fn_convida_membro", {
    p_usuario: quem.id,
    p_organizacao: org.id,
    p_email: email,
    p_papel: papel,
    p_token_hash: hash,
    p_validade_s: CONVITE_SEGUNDOS,
    p_max_pendentes: CONVITES_PENDENTES_MAX,
  });
  if (error) throw error;
  const id = data as string;
  const url = `${process.env.NEXT_PUBLIC_SITE_URL}/convite/${token}`;
  const m = conviteMembro({ organizacao: org.nome, quemConvidou: quem.nome, papel, url });
  await enqueue({
    tipo: "convite_membro",
    email,
    chave: `convite_membro:${id}:${hash.slice(0, 16)}`,
    assunto: m.assunto,
    html: m.html,
    texto: m.texto,
    organizacaoId: org.id,
    replyTo: org.email_contato,
    fromName: org.nome,
  });
  return id;
}

// Reenvia um convite pendente: token novo, prazo novo, mesmo e-mail e papel.
export async function resendInvite(quem: { id: string; nome: string }, org: { id: string; nome: string; email_contato: string }, conviteId: string): Promise<string> {
  const { data, error } = await db()
    .from("ev_convites")
    .select("email, papel")
    .eq("id", conviteId)
    .eq("organizacao_id", org.id)
    .is("aceito_em", null)
    .is("cancelado_em", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new DomainError("convite_invalido");
  return inviteMember(quem, org, data.email, data.papel);
}

export async function cancelInvite(usuarioId: string, organizacaoId: string, conviteId: string): Promise<void> {
  const { error } = await db().rpc("ev_fn_cancela_convite", { p_usuario: usuarioId, p_organizacao: organizacaoId, p_convite: conviteId });
  if (error) throw error;
}

export async function changeRole(usuarioId: string, organizacaoId: string, membroId: string, papel: Papel): Promise<void> {
  const { error } = await db().rpc("ev_fn_muda_papel", { p_usuario: usuarioId, p_organizacao: organizacaoId, p_membro: membroId, p_papel: papel });
  if (error) throw error;
}

export async function removeMember(usuarioId: string, organizacaoId: string, membroId: string): Promise<void> {
  const { error } = await db().rpc("ev_fn_remove_membro", { p_usuario: usuarioId, p_organizacao: organizacaoId, p_membro: membroId });
  if (error) throw error;
}

export type ConviteVisto =
  | { situacao: "valido"; organizacao: string; slug: string; email: string; papel: Papel; papelRotulo: string; quemConvidou: string | null }
  | { situacao: "vencido" | "invalido" };

// Lê o convite do link (página /convite/{token}). Recebe: o token em claro. Devolve: os dados
// para mostrar, ou só a situação (sem dizer de quem é o convite).
export async function getInviteByToken(token: string): Promise<ConviteVisto> {
  if (!token || token.length > 200) return { situacao: "invalido" };
  const { data, error } = await db()
    .from("ev_convites")
    .select("email, papel, expira_em, aceito_em, cancelado_em, ev_organizacoes!inner(nome, slug, excluida_em), ev_usuarios(nome)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw error;
  if (!data || data.aceito_em || data.cancelado_em || data.ev_organizacoes.excluida_em) return { situacao: "invalido" };
  if (new Date(data.expira_em) <= new Date()) return { situacao: "vencido" };
  return {
    situacao: "valido",
    organizacao: data.ev_organizacoes.nome,
    slug: data.ev_organizacoes.slug,
    email: data.email,
    papel: data.papel,
    papelRotulo: PAPEL_ROTULO[data.papel].rotulo.toLowerCase(),
    quemConvidou: data.ev_usuarios?.nome ?? null,
  };
}

// Aceita o convite com o usuário logado. Devolve: o slug da organização. Lança P0001
// convite_invalido, convite_vencido, convite_outro_email ou usuario_invalido.
export async function acceptInvite(usuarioId: string, token: string): Promise<string> {
  const { data, error } = await db().rpc("ev_fn_aceita_convite", { p_usuario: usuarioId, p_token_hash: hashToken(token) });
  if (error) throw error;
  return data as string;
}
