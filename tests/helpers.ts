// Ajudantes dos testes de rota (seção 22): usuários e organizações de teste no Supabase local.
// Cada teste cria os próprios dados e apaga com cleanup() no afterAll (o banco local é
// compartilhado entre arquivos; nunca se apaga "tudo").
import { randomUUID } from "node:crypto";
import { signSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

export const SITE = "http://localhost:3060";

export type TestUser = { id: string; email: string; nome: string; cookie: string };

const created = { usuarios: [] as string[], organizacoes: [] as string[] };

// Cria um usuário direto no banco. Recebe: e-mail (padrão único @teste.dev) e se já aceitou os
// Termos. Devolve: id, e-mail, nome e o cookie de sessão pronto.
export async function createTestUser(opts: { email?: string; accepted?: boolean } = {}): Promise<TestUser> {
  const email = opts.email ?? `u-${randomUUID().slice(0, 8)}@teste.dev`;
  const nome = `Pessoa ${email.split("@")[0]}`;
  const { data, error } = await db()
    .from("ev_usuarios")
    .insert({ google_sub: `sub-${randomUUID()}`, email, nome, termos_aceitos_em: opts.accepted === false ? null : new Date().toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  created.usuarios.push(data.id);
  return { id: data.id, email, nome, cookie: `ev_sessao=${await signSession(data.id)}` };
}

// Marca uma organização criada no teste para o cleanup.
export function trackOrganization(id: string) {
  created.organizacoes.push(id);
}

// Apaga o que o arquivo de teste criou: organizações (membros e convites em cascata) e usuários.
// A trilha é imutável e fica (não tem FK).
export async function cleanup() {
  if (created.organizacoes.length) await db().from("ev_organizacoes").delete().in("id", created.organizacoes);
  if (created.usuarios.length) await db().from("ev_usuarios").delete().in("id", created.usuarios);
  created.organizacoes = [];
  created.usuarios = [];
}
