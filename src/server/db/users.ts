// Usuários (ev_usuarios) — seção 6.1. Fronteira com o banco: nomes em português nos campos,
// como nos tipos gerados (seção 18).
import "server-only";
import { nomeLegivel } from "@/lib/nome";
import { isEmailBlocked } from "@/server/auth/allowlist";
import { db } from "./client";

export type Usuario = {
  id: string;
  email: string;
  nome: string;
  termos_aceitos_em: string | null;
};

// Lê um usuário ativo (não suspenso nem bloqueado em EMAILS_BLOQUEADOS) pelo id da sessão.
// Devolve: o usuário ou null; assim, bloquear um e-mail derruba também a sessão já aberta.
export async function getUserById(usuarioId: string): Promise<Usuario | null> {
  const { data, error } = await db()
    .from("ev_usuarios")
    .select("id, email, nome, termos_aceitos_em, suspenso_em")
    .eq("id", usuarioId)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.suspenso_em || isEmailBlocked(data.email)) return null;
  return { id: data.id, email: data.email, nome: data.nome, termos_aceitos_em: data.termos_aceitos_em };
}

// Entrada pelo Google (6.1): cria ou atualiza o usuário em ev_fn_entra_usuario.
// Recebe: a identidade já validada (e-mail verificado). Devolve: id e se é novo.
// Lança P0001 "usuario_suspenso" ou "email_em_uso".
export async function enterUser(identity: { sub: string; email: string; name: string }) {
  const { data, error } = await db().rpc("ev_fn_entra_usuario", {
    p_google_sub: identity.sub,
    p_email: identity.email,
    p_nome: nomeLegivel(identity.name).slice(0, 120),
  });
  if (error) throw error;
  const r = data as { usuario_id: string; novo: boolean };
  // Inscrições feitas sem conta com este e-mail (verificado pelo Google) passam a ser dele (11.9).
  const { error: e2 } = await db().rpc("ev_fn_vincula_inscricoes", { p_usuario: r.usuario_id });
  if (e2) throw e2;
  return { usuarioId: r.usuario_id, novo: r.novo };
}
