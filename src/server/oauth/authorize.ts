// Pedido de autorização (6.4): o que a tela /oauth/autorizar e as rotas da decisão conferem da
// mesma forma. Nenhum erro redireciona: qualquer pessoa registra um cliente com o redirect_uri que
// quiser, então redirecionar um pedido malformado faria do site um redirecionador aberto
// (RFC 9700 §4.11.2). Pedido inválido mostra a tela de erro.
import "server-only";
import { findClient, type OAuthClient } from "./server";

export type AuthorizeRequest = { client: OAuthClient; redirectUri: string; codeChallenge: string; state: string | null };
export type AuthorizeCheck = { ok: true; req: AuthorizeRequest } | { ok: false; error: string };
// Parâmetros do pedido que a tela repassa às rotas da decisão. "resource" (RFC 8707) e "scope"
// voltam intactos; os escopos de verdade são os marcados na tela.
export const AUTHORIZE_PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;

// Confere os parâmetros. Devolve: o pedido válido ou o código do erro.
export async function checkAuthorizeParams(p: Record<string, string | undefined>, chaveLimite: string): Promise<AuthorizeCheck> {
  const client = await findClient(p.client_id, chaveLimite);
  const redirectUri = p.redirect_uri ?? "";
  if (!client || !client.redirect_uris.includes(redirectUri)) return { ok: false, error: "invalid_request" };
  if (p.response_type !== "code") return { ok: false, error: "unsupported_response_type" };
  if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge ?? "")) return { ok: false, error: "invalid_request" };
  return { ok: true, req: { client, redirectUri, codeChallenge: p.code_challenge!, state: p.state ?? null } };
}

// Lê os parâmetros do pedido de um FormData (rotas da decisão).
export function authorizeParamsFrom(form: FormData | null): Record<string, string | undefined> {
  return Object.fromEntries(
    AUTHORIZE_PARAMS.map((k) => {
      const v = form?.get(k);
      return [k, typeof v === "string" ? v : undefined];
    }),
  );
}

// Volta à tela de consentimento com os mesmos parâmetros (e um erro, se houver).
export function consentUrl(p: Record<string, string | undefined>, erro?: string): string {
  const q = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1]));
  if (erro) q.set("erro", erro);
  return `/oauth/autorizar?${q.toString()}`;
}

// Acrescenta parâmetros à URL de retorno do cliente.
export function withParams(uri: string, params: Record<string, string>): string {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

// Domínio mostrado em destaque no consentimento (6.4): no CIMD, o do client_id (é dele o
// documento); no DCR, o do redirect_uri (para onde o código vai). O nome declarado pode mentir.
export function clientDomain(client: OAuthClient, redirectUri: string): string {
  try {
    return new URL(client.tipo === "cimd" ? client.client_id : redirectUri).host;
  } catch {
    return redirectUri;
  }
}

// Host de volta, mostrado no consentimento.
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}
