// Link de exportação dos inscritos (épico 8.8; 13.3 exportar_inscricoes, 14.1). Não há arquivo
// guardado: o link /api/exportacoes/{token} leva quem pediu, a organização, o evento, o filtro e a
// validade (5 min), assinados com HMAC-SHA256 (SESSION_SECRET com rótulo próprio, para que um
// token de outra finalidade não sirva aqui). A rota confere o link e o papel atual e gera o CSV na
// hora. Formato: base64url(JSON).hmac.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { EXPORTACAO_SEGUNDOS } from "@/lib/limits";

export type PedidoExportacao = { usuario: string; organizacao: string; evento: string; situacao: string | null; exp: number };

const ROTULO = "reuna:exportacao:v1\n";

function segredo(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET ausente ou curto");
  return s;
}

const assinar = (corpo: string) => createHmac("sha256", segredo()).update(ROTULO + corpo).digest("base64url");

// Emite o token. Recebe: o pedido sem validade e o relógio (para o teste). Devolve: token e expiração.
export function emitirLinkExportacao(p: Omit<PedidoExportacao, "exp">, agora = Date.now()): { token: string; expira_em: string } {
  const exp = Math.floor(agora / 1000) + EXPORTACAO_SEGUNDOS;
  const corpo = Buffer.from(JSON.stringify({ ...p, exp })).toString("base64url");
  return { token: `${corpo}.${assinar(corpo)}`, expira_em: new Date(exp * 1000).toISOString() };
}

// Confere o token: formato, assinatura (tempo constante) e validade. Devolve: o pedido ou null.
export function lerLinkExportacao(token: string, agora = Date.now()): PedidoExportacao | null {
  const [corpo, sig, ...resto] = token.split(".");
  if (!corpo || !sig || resto.length || token.length > 1000) return null;
  const esperado = Buffer.from(assinar(corpo));
  const recebido = Buffer.from(sig);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) return null;
  try {
    const p = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as PedidoExportacao;
    if (typeof p.exp !== "number" || p.exp * 1000 <= agora) return null;
    return p;
  } catch {
    return null;
  }
}
