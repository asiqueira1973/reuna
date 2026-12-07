// Ajudantes dos testes de rota (seção 22): usuários e organizações de teste no Supabase local.
// Cada teste cria os próprios dados e apaga com cleanup() no afterAll (o banco local é
// compartilhado entre arquivos; nunca se apaga "tudo").
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import type { Escopo, Papel } from "@/lib/limits";
import { signSession } from "@/server/auth/session";
import { generateCredential } from "@/server/auth/tokens";
import { db } from "@/server/db/client";

export const SITE = "http://localhost:3060";

export type TestUser = { id: string; email: string; nome: string; cookie: string };

const created = { usuarios: [] as string[], organizacoes: [] as string[], clientes: [] as string[] };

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
  if (created.clientes.length) await db().from("ev_oauth_clientes").delete().in("id", created.clientes);
  created.organizacoes = [];
  created.usuarios = [];
  created.clientes = [];
}

// Marca um cliente OAuth criado no teste para o cleanup.
export function trackClient(id: string) {
  created.clientes.push(id);
}

export type TestOrganization = { id: string; slug: string; nome: string };

// Cria uma organização com o dono como administrador (ev_fn_cria_organizacao, sem limite).
export async function createTestOrganization(owner: TestUser, nome = "Organização de teste"): Promise<TestOrganization> {
  const slug = `org-${randomUUID().slice(0, 8)}`;
  const { data, error } = await db().rpc("ev_fn_cria_organizacao", { p_usuario: owner.id, p_nome: nome, p_slug: slug, p_email_contato: `contato@${slug}.dev`, p_limite: null as unknown as number });
  if (error) throw error;
  trackOrganization(data);
  return { id: data, slug, nome };
}

// Acrescenta um membro ativo com o papel dado.
export async function addMember(org: TestOrganization, user: TestUser, papel: Papel) {
  const { error } = await db().from("ev_membros").insert({ organizacao_id: org.id, usuario_id: user.id, papel });
  if (error) throw error;
}

// Cliente OAuth DCR do arquivo de teste (criado uma vez, apagado no cleanup).
let testClient: string | null = null;
async function testClientId(): Promise<string> {
  if (testClient && created.clientes.includes(testClient)) return testClient;
  const { data, error } = await db().from("ev_oauth_clientes").insert({ client_id: randomUUID(), tipo: "dcr", nome: "Cliente de teste", redirect_uris: ["https://cliente.test/cb"] }).select("id").single();
  if (error) throw error;
  trackClient(data.id);
  testClient = data.id;
  return data.id;
}

// Token do conector pronto, direto no banco. Recebe: o usuário e, para "organizar", a organização.
// Devolve: o valor evm_… em claro.
export async function createTestToken(user: TestUser, org?: TestOrganization): Promise<string> {
  const k = generateCredential();
  const escopos: Escopo[] = org ? ["participar", "organizar"] : ["participar"];
  const { error } = await db().from("ev_credenciais").insert({ valor_hash: k.hash, prefixo: k.prefixo, usuario_id: user.id, organizacao_id: org?.id ?? null, cliente_id: await testClientId(), escopos });
  if (error) throw error;
  return k.valor;
}

// Capacidades do cliente MCP (13.4): com MCP Apps, sem, e sem dizer (clientes de 2025).
export const COM_UI = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };
export const SEM_UI = { extensions: {} };
export const NAO_DIZ = null;

let rpcId = 0;
// Chama o /mcp com um JSON-RPC. Devolve: status, cabeçalhos e o corpo já lido (SSE ou JSON).
export async function mcpRpc(token: string | null, method: string, params: Record<string, unknown> = {}, caps: unknown = COM_UI) {
  const { POST } = await import("@/app/mcp/route");
  const meta = caps === null ? {} : { _meta: { "io.modelcontextprotocol/clientCapabilities": caps } };
  const req = new NextRequest(`${SITE}/mcp`, {
    method: "POST",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params: { ...params, ...meta } }),
  });
  const res = await POST(req);
  const text = await res.text();
  const data = text.startsWith("event:") || text.includes("\ndata:") ? text.split("\n").find((l) => l.startsWith("data:"))!.slice(5) : text;
  return { status: res.status, headers: res.headers, body: data ? JSON.parse(data) : null };
}

export type ToolResult = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export async function callTool(token: string, name: string, args: Record<string, unknown> = {}, caps: unknown = COM_UI): Promise<ToolResult> {
  const r = await mcpRpc(token, "tools/call", { name, arguments: args }, caps);
  if (r.body?.error) throw new Error(`rpc ${r.body.error.code}: ${r.body.error.message}`);
  return r.body.result;
}

export type ToolInfo = { name: string; title?: string; annotations?: Record<string, unknown>; _meta?: { ui?: { visibility?: string[]; resourceUri?: string } } };
export async function listTools(token: string, caps: unknown = COM_UI): Promise<ToolInfo[]> {
  const r = await mcpRpc(token, "tools/list", {}, caps);
  return r.body.result.tools;
}
