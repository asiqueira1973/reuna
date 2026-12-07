// Tokens do sistema (6.2, 11.10, 20.3): 32 bytes aleatórios em base64url; o banco guarda só
// o SHA-256. Como o banco busca pelo hash (índice único), não há comparação de segredo em memória.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { CREDENCIAL_PREFIXO, TOKEN_BYTES } from "@/lib/limits";

// SHA-256 em hex de um token. Recebe: o token em claro. Devolve: o hash.
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// Gera um token novo. Devolve: o valor em claro (vai só no e-mail) e o hash (vai ao banco).
export function generateToken(): { token: string; hash: string } {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, hash: hashToken(token) };
}

// Formato do token do conector (6.3): evm_ + 32 bytes em base64url (43 caracteres).
export const CREDENCIAL_FORMATO = new RegExp(`^${CREDENCIAL_PREFIXO}[A-Za-z0-9_-]{43}$`);

// Gera o token do conector. Devolve: o valor em claro (vai só na resposta do /oauth/token), o
// hash (vai ao banco) e o prefixo que se mostra na lista de conexões.
export function generateCredential(): { valor: string; hash: string; prefixo: string } {
  const valor = CREDENCIAL_PREFIXO + randomBytes(TOKEN_BYTES).toString("base64url");
  return { valor, hash: hashToken(valor), prefixo: CREDENCIAL_PREFIXO };
}
