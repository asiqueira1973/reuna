// Anti-robô da página (regra 11.15; spec 4: Cloudflare Turnstile). Confere o token do widget na API
// da Cloudflare antes de gravar qualquer coisa. Em produção sem TURNSTILE_SECRET_KEY, recusa tudo
// (falha fechada). Fora de produção sem a chave, aceita: o desenvolvimento local não tem o widget.
// Os testes trocam o verificador com setTurnstileForTests().
import "server-only";
import { TURNSTILE_TIMEOUT_MS } from "@/lib/limits";

type Verificador = (token: string, ip: string) => Promise<boolean>;
let override: Verificador | null = null;

// Troca o verificador nos testes (null volta ao real).
export function setTurnstileForTests(v: Verificador | null): void {
  override = v;
}

// Confere o token do Turnstile. Recebe: o token do formulário e o IP de quem enviou. Devolve: true
// só se a Cloudflare disse que é válido. Erro de rede ou tempo esgotado conta como inválido.
export async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  if (override) return override(token, ip);
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return process.env.NODE_ENV !== "production";
  if (!token || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip && ip !== "desconhecido") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const r = (await res.json()) as { success?: boolean };
    return r.success === true;
  } catch {
    return false;
  }
}
