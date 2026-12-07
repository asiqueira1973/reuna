// Organizações (regras 11.21 e 11.22). Quem cria vira administrador, na mesma transação
// (ev_fn_cria_organizacao). Usado pelo consentimento do conector (6.4, passo 4) no épico 8.2.
import "server-only";
import { z } from "zod";
import { ORGANIZACAO_NOME_MAX, ORGANIZACAO_NOME_MIN, ORGANIZACAO_SLUG, type Papel } from "@/lib/limits";
import { limiteDeOrganizacoes } from "@/server/auth/allowlist";
import { db } from "@/server/db/client";
import type { Usuario } from "@/server/db/users";

// Dados de uma organização nova (seção 7.3), o mesmo schema na página e no formulário.
export const NovaOrganizacao = z.object({
  nome: z.string().trim().min(ORGANIZACAO_NOME_MIN).max(ORGANIZACAO_NOME_MAX),
  slug: z.string().trim().toLowerCase().regex(ORGANIZACAO_SLUG),
  email_contato: z.email(),
});
export type NovaOrganizacao = z.infer<typeof NovaOrganizacao>;

// Cria a organização. Recebe: o usuário que cria e os dados (validados de novo aqui). Devolve: o id.
// Lança P0001 "limite_organizacoes", "slug_em_uso" ou "usuario_invalido".
export async function createOrganization(usuario: Pick<Usuario, "id" | "email">, dados: NovaOrganizacao): Promise<string> {
  const d = NovaOrganizacao.parse(dados);
  const { data, error } = await db().rpc("ev_fn_cria_organizacao", {
    p_usuario: usuario.id,
    p_nome: d.nome,
    p_slug: d.slug,
    p_email_contato: d.email_contato,
    // null = sem limite; o tipo gerado não marca o parâmetro como anulável, mas a função aceita.
    p_limite: limiteDeOrganizacoes(usuario.email) as number,
  });
  if (error) throw error;
  return data as string;
}

export type OrganizacaoDoUsuario = { id: string; slug: string; nome: string; papel: Papel };

// Organizações ativas de que o usuário é membro ativo, com o papel (consentimento, 6.4 passo 4).
// Recebe: o id do usuário. Devolve: a lista em ordem de nome.
export async function listOrganizationsForUser(usuarioId: string): Promise<OrganizacaoDoUsuario[]> {
  const { data, error } = await db()
    .from("ev_membros")
    .select("papel, ev_organizacoes!inner(id, slug, nome, excluida_em)")
    .eq("usuario_id", usuarioId)
    .is("removido_em", null)
    .is("ev_organizacoes.excluida_em", null);
  if (error) throw error;
  return data
    .map((m) => ({ id: m.ev_organizacoes.id, slug: m.ev_organizacoes.slug, nome: m.ev_organizacoes.nome, papel: m.papel }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export type OrganizacaoPublica = { slug: string; nome: string; descricao: string | null; email_contato: string };

// Dados públicos de uma organização ativa (/o/{slug}, 10.1). Recebe: o slug. Devolve: os dados ou null.
export async function getPublicOrganization(slug: string): Promise<OrganizacaoPublica | null> {
  if (!ORGANIZACAO_SLUG.test(slug)) return null;
  const { data, error } = await db()
    .from("ev_organizacoes")
    .select("slug, nome, descricao, email_contato")
    .eq("slug", slug)
    .is("excluida_em", null)
    .maybeSingle();
  if (error) throw error;
  return data;
}
