// Guardião do /mcp (seções 5.1 e 6.3): Bearer evm_… → SHA-256 → ev_credenciais sem revogação →
// usuário ativo (não suspenso nem em EMAILS_BLOQUEADOS) → escopos efetivos. "organizar" só vale
// com vínculo ativo na organização do token, relido a cada chamada: membro removido ou
// organização excluída perde o escopo na hora (as ferramentas do organizador somem e a chamada
// dá 403). Falha de credencial: 401 {codigo: "credencial_invalida"}, sem dizer qual parte falhou.
import "server-only";
import { PAPEIS, ULTIMO_USO_INTERVALO_S, type Escopo, type Papel } from "@/lib/limits";
import { isEmailBlocked } from "@/server/auth/allowlist";
import { db } from "@/server/db/client";
import type { Usuario } from "@/server/db/users";
import { jsonError } from "@/server/http";
import { CREDENCIAL_FORMATO, hashToken } from "./tokens";

export type OrganizacaoDoToken = { id: string; slug: string; nome: string; email_contato: string; descricao: string | null };

export type ContextoToken = {
  usuario: Usuario;
  // ui_cliente: o que o cliente desta conexão disse no `initialize` sobre mostrar formulários
  // (13.4); nulo se nunca disse.
  credencial: { id: string; ui_cliente: "sim" | "nao" | null };
  // Escopos efetivos: os do token, menos "organizar" se o vínculo não vale mais.
  escopos: Escopo[];
  // Só com "organizar" efetivo: a organização e o papel atual do usuário nela.
  organizacao: OrganizacaoDoToken | null;
  papel: Papel | null;
};

// O papel atende o mínimo? administrador > organizador > recepção (seção 5).
export function papelAtende(papel: Papel | null, minimo: Papel): boolean {
  return !!papel && PAPEIS.indexOf(papel) <= PAPEIS.indexOf(minimo);
}

// Lê o token do cabeçalho e monta o contexto. Devolve: o contexto ou null (inválido, sem distinguir).
export async function resolveToken(authorization: string | null): Promise<ContextoToken | null> {
  const m = /^Bearer\s+(\S+)$/.exec(authorization ?? "");
  if (!m || !CREDENCIAL_FORMATO.test(m[1])) return null;
  const { data: c, error } = await db()
    .from("ev_credenciais")
    .select("id, escopos, organizacao_id, ultimo_uso_em, ui_cliente, ev_usuarios!inner(id, email, nome, termos_aceitos_em, suspenso_em)")
    .eq("valor_hash", hashToken(m[1]))
    .is("revogada_em", null)
    .maybeSingle();
  if (error) throw error;
  if (!c) return null;
  const u = c.ev_usuarios;
  if (u.suspenso_em || isEmailBlocked(u.email)) return null;
  const usuario: Usuario = { id: u.id, email: u.email, nome: u.nome, termos_aceitos_em: u.termos_aceitos_em };

  let organizacao: OrganizacaoDoToken | null = null;
  let papel: Papel | null = null;
  if (c.escopos.includes("organizar") && c.organizacao_id) {
    const { data: mb, error: e2 } = await db()
      .from("ev_membros")
      .select("papel, ev_organizacoes!inner(id, slug, nome, email_contato, descricao, excluida_em)")
      .eq("organizacao_id", c.organizacao_id)
      .eq("usuario_id", u.id)
      .is("removido_em", null)
      .is("ev_organizacoes.excluida_em", null)
      .maybeSingle();
    if (e2) throw e2;
    if (mb) {
      const o = mb.ev_organizacoes;
      organizacao = { id: o.id, slug: o.slug, nome: o.nome, email_contato: o.email_contato, descricao: o.descricao };
      papel = mb.papel;
    }
  }
  const escopos: Escopo[] = organizacao ? ["participar", "organizar"] : ["participar"];

  // Último uso no máximo uma vez por minuto (6.3).
  if (!c.ultimo_uso_em || Date.now() - new Date(c.ultimo_uso_em).getTime() > ULTIMO_USO_INTERVALO_S * 1000) {
    await db().from("ev_credenciais").update({ ultimo_uso_em: new Date().toISOString() }).eq("id", c.id);
  }
  return { usuario, credencial: { id: c.id, ui_cliente: c.ui_cliente === "sim" || c.ui_cliente === "nao" ? c.ui_cliente : null }, escopos, organizacao, papel };
}

// requireToken (5.1): guarda das portas do MCP. Recebe: a requisição, o escopo e o papel mínimo
// (só para "organizar"). Devolve: o contexto ou a Response 401/403 pronta.
export async function requireToken(req: Request, escopo: Escopo = "participar", papelMinimo?: Papel): Promise<ContextoToken | Response> {
  const ctx = await resolveToken(req.headers.get("authorization"));
  if (!ctx) return jsonError("credencial_invalida", 401);
  if (!ctx.escopos.includes(escopo)) return jsonError("escopo_insuficiente", 403, { escopo });
  if (papelMinimo && !papelAtende(ctx.papel, papelMinimo)) return jsonError("papel_insuficiente", 403);
  return ctx;
}
