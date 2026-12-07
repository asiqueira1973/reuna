// Limites anti-abuso (regras 11.14 e 11.15; DCR em 6.4) sobre ev_limites. A chave nunca guarda o
// IP nem o e-mail em claro: vai o HMAC com TOKEN_HMAC_SECRET (seção 20.2).
import "server-only";
import { createHmac } from "node:crypto";
import { db } from "@/server/db/client";

// IP de quem chamou: o primeiro do x-forwarded-for (a Vercel o preenche), senão x-real-ip.
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || headers.get("x-real-ip")?.trim() || "desconhecido";
}

// Chave de limite por IP. Recebe: a requisição ou os cabeçalhos (página do servidor). Devolve: "ip:{hmac}".
export function ipKey(req: Request | Headers): string {
  const secret = process.env.TOKEN_HMAC_SECRET;
  if (!secret || secret.length < 32) throw new Error("TOKEN_HMAC_SECRET ausente");
  const headers = req instanceof Headers ? req : req.headers;
  return `ip:${createHmac("sha256", secret).update(clientIp(headers)).digest("hex").slice(0, 32)}`;
}

// Chave de limite por e-mail (11.15: e-mails de confirmação por hora). Recebe: o e-mail.
// Devolve: "email:{hmac}" do e-mail em minúsculas, sem guardar o endereço em claro.
export function emailKey(email: string): string {
  const secret = process.env.TOKEN_HMAC_SECRET;
  if (!secret || secret.length < 32) throw new Error("TOKEN_HMAC_SECRET ausente");
  return `email:${createHmac("sha256", secret).update(email.trim().toLowerCase()).digest("hex").slice(0, 32)}`;
}

// Conta uma ação e diz se ainda está dentro do limite (ev_fn_conta_limite, janela fixa).
// Recebe: chave, ação, janela em segundos e o máximo. Devolve: true se pode seguir.
export async function withinLimit(chave: string, acao: string, janelaS: number, max: number): Promise<boolean> {
  const { data, error } = await db().rpc("ev_fn_conta_limite", { p_chave: chave, p_acao: acao, p_janela_s: janelaS, p_max: max });
  if (error) throw error;
  return data === true;
}
