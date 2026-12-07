// Servidor de autorização OAuth 2.1 do MCP — seção 6.4, portado do Vaga Aberta e estendido com
// CIMD. Metadados (RFC 8414 e 9728), registro dinâmico (RFC 7591), documento de metadados do
// cliente (CIMD), código com PKCE S256 e troca pelo token evm_… (credencial do conector de um
// usuário, com os escopos escolhidos e, com "organizar", uma organização).
// O token vale até ser revogado; sem expires_in nem refresh token (6.3).
// Os endereços vêm sempre de NEXT_PUBLIC_SITE_URL, nunca do Host da requisição.
import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CIMD_BUSCAS_POR_IP_HORA, OAUTH_CLIENTE_NOME_MAX, OAUTH_CODIGO_SEGUNDOS, OAUTH_REDIRECT_URIS_MAX, type Escopo } from "@/lib/limits";
import { generateCredential, hashToken } from "@/server/auth/tokens";
import { withinLimit } from "@/server/abuse";
import { db } from "@/server/db/client";
import { fetchClientMetadata, isCimdClientId } from "./cimd";

// Origem pública do site (emissor e recurso).
export function siteOrigin(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3060").replace(/\/+$/, "");
}
export const mcpResource = () => `${siteOrigin()}/mcp`;
export const resourceMetadataUrl = () => `${siteOrigin()}/.well-known/oauth-protected-resource`;

// S256 do PKCE. Recebe: o code_verifier. Devolve: base64url do SHA-256.
export function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-expose-headers": "www-authenticate, mcp-session-id",
};
export function corsHeaders(): Record<string, string> {
  return CORS;
}

// Resposta JSON do fluxo OAuth (sem cache, com CORS).
export function oauthJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS } });
}
// Erro no formato do OAuth 2.1.
export function oauthError(error: string, description: string, status = 400): Response {
  return oauthJson({ error, error_description: description }, status);
}

export type OAuthClient = { id: string; client_id: string; tipo: "dcr" | "cimd"; nome: string; redirect_uris: string[] };
const CAMPOS = "id, client_id, tipo, nome, redirect_uris";

// Registra um cliente DCR (RFC 7591). Recebe: nome e redirect_uris já conferidos.
export async function registerClient(nome: string, uris: string[]): Promise<OAuthClient> {
  const { data, error } = await db()
    .from("ev_oauth_clientes")
    .insert({ client_id: randomUUID(), tipo: "dcr", nome: nome.slice(0, OAUTH_CLIENTE_NOME_MAX), redirect_uris: uris.slice(0, OAUTH_REDIRECT_URIS_MAX) })
    .select(CAMPOS)
    .single();
  if (error) throw error;
  return data;
}

// Cliente CIMD: usa o cache enquanto vale; senão busca o documento e atualiza o cache (6.4).
// A busca (cache vencido ou cliente novo) conta no limite por IP: pode acontecer antes do login.
// Recebe: a URL, a chave de limite de quem pediu e, nos testes, o transporte e o resolvedor de DNS.
// Devolve: o cliente ou null (documento inválido ou limite excedido).
export async function resolveCimdClient(clientId: string, chaveLimite: string, deps: Parameters<typeof fetchClientMetadata>[1] = {}): Promise<OAuthClient | null> {
  const { data: cache, error } = await db().from("ev_oauth_clientes").select(`${CAMPOS}, cache_ate`).eq("client_id", clientId).eq("tipo", "cimd").maybeSingle();
  if (error) throw error;
  if (cache && new Date(cache.cache_ate!).getTime() > Date.now()) {
    return { id: cache.id, client_id: cache.client_id, tipo: cache.tipo, nome: cache.nome, redirect_uris: cache.redirect_uris };
  }
  if (!(await withinLimit(chaveLimite, "cimd_busca", 3600, CIMD_BUSCAS_POR_IP_HORA))) {
    console.warn("cimd_recusado", "limite_excedido");
    return null;
  }
  let doc;
  try {
    doc = await fetchClientMetadata(clientId, deps);
  } catch (e) {
    // Só o motivo técnico vai ao log (nunca a URL inteira, que é dado de terceiros).
    console.warn("cimd_recusado", (e as Error).message);
    return null;
  }
  const agora = new Date();
  const { data, error: e2 } = await db()
    .from("ev_oauth_clientes")
    .upsert(
      { client_id: clientId, tipo: "cimd", nome: doc.nome, redirect_uris: doc.redirect_uris, buscado_em: agora.toISOString(), cache_ate: new Date(agora.getTime() + doc.cacheSegundos * 1000).toISOString() },
      { onConflict: "client_id" },
    )
    .select(CAMPOS)
    .single();
  if (e2) throw e2;
  return data;
}

// Busca um cliente pelo client_id: URL https com caminho é CIMD; uuid é DCR. Recebe também a chave
// de limite de quem pediu (ipKey), usada só se for preciso buscar um documento CIMD.
// Devolve: o cliente ou null.
export async function findClient(clientId: string | null | undefined, chaveLimite: string): Promise<OAuthClient | null> {
  if (!clientId) return null;
  if (isCimdClientId(clientId)) return resolveCimdClient(clientId, chaveLimite);
  if (!/^[0-9a-f-]{36}$/.test(clientId)) return null;
  const { data } = await db().from("ev_oauth_clientes").select(CAMPOS).eq("client_id", clientId).eq("tipo", "dcr").maybeSingle();
  return data;
}

// "Permitir" (6.4): grava o código (só o hash) com usuário, organização e escopos, e devolve o
// valor em claro, que vai só no redirect.
export async function createAuthorizationCode(p: {
  client: OAuthClient; usuarioId: string; organizacaoId: string | null; escopos: Escopo[]; redirectUri: string; codeChallenge: string;
}): Promise<string> {
  const code = randomBytes(32).toString("base64url");
  const { error } = await db().rpc("ev_fn_cria_codigo_oauth", {
    p_codigo_hash: hashToken(code),
    p_cliente: p.client.id,
    p_usuario: p.usuarioId,
    // Nulo sem "organizar" (os tipos gerados não marcam argumento nulo).
    p_organizacao: p.organizacaoId as string,
    p_escopos: p.escopos,
    p_redirect_uri: p.redirectUri,
    p_code_challenge: p.codeChallenge,
    p_validade_s: OAUTH_CODIGO_SEGUNDOS,
  });
  if (error) throw error;
  return code;
}

// Troca do código pelo token (ev_fn_troca_codigo_oauth confere tudo numa transação).
// Devolve: o token em claro ou null (invalid_grant).
export async function exchangeCode(code: string, client: OAuthClient, redirectUri: string, verifier: string): Promise<string | null> {
  const token = generateCredential();
  const { data, error } = await db().rpc("ev_fn_troca_codigo_oauth", {
    p_codigo_hash: hashToken(code),
    p_cliente: client.id,
    p_redirect_uri: redirectUri,
    p_challenge_do_verifier: s256(verifier),
    p_token_hash: token.hash,
    p_token_prefixo: token.prefixo,
  });
  if (error) throw error;
  return data ? token.valor : null;
}
