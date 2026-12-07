// Regra do redirect_uri (seção 6.4), usada pelo DCR e pelo CIMD: https, ou http só em localhost
// e 127.0.0.1. Sem fragmento nem credenciais; até 2.000 caracteres.
import "server-only";
import { OAUTH_REDIRECT_URI_MAX } from "@/lib/limits";

// Diz se um redirect_uri é aceitável. Recebe: o texto. Devolve: true ou false.
export function acceptableRedirectUri(uri: string): boolean {
  if (uri.length > OAUTH_REDIRECT_URI_MAX) return false;
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
}
