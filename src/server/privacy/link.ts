// Link de "exportar meus dados" (épico 8.10; 13.3 exportar_meus_dados, 14.2). Como o CSV do 8.8
// (attendees/export-link.ts): nada guardado; o link /api/meus-dados/{token} leva quem pediu e a
// validade (5 min), assinados com HMAC-SHA256 (SESSION_SECRET com rótulo próprio, para que o token
// de outra finalidade não sirva aqui). Formato: base64url(JSON).hmac.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { EXPORTACAO_SEGUNDOS } from "@/lib/limits";

export type PedidoDados = { usuario: string; exp: number };

const ROTULO = "reuna:meus-dados:v1\n";

function segredo(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET ausente ou curto");
  return s;
}

const assinar = (corpo: string) => createHmac("sha256", segredo()).update(ROTULO + corpo).digest("base64url");

// Emite o token para a conta. Devolve: token e expiração.
export function emitirLinkDados(usuario: string, agora = Date.now()): { token: string; expira_em: string } {
  const exp = Math.floor(agora / 1000) + EXPORTACAO_SEGUNDOS;
  const corpo = Buffer.from(JSON.stringify({ usuario, exp })).toString("base64url");
  return { token: `${corpo}.${assinar(corpo)}`, expira_em: new Date(exp * 1000).toISOString() };
}

// Confere formato, assinatura (tempo constante) e validade. Devolve: o pedido ou null.
export function lerLinkDados(token: string, agora = Date.now()): PedidoDados | null {
  const [corpo, sig, ...resto] = token.split(".");
  if (!corpo || !sig || resto.length || token.length > 1000) return null;
  const esperado = Buffer.from(assinar(corpo));
  const recebido = Buffer.from(sig);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const p = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as PedidoDados;
    if (typeof p.exp !== "number" || typeof p.usuario !== "string" || p.exp * 1000 <= agora) return null;
    return p;
  } catch {
    return null;
  }
}
