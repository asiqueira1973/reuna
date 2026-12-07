// Listas de e-mail da instância, lidas das variáveis de ambiente (seção 18, regra 11.21).
// - EMAILS_BLOQUEADOS: quem não entra (moderação de quem hospeda).
// - CRIACAO_ORG_EMAILS: quem cria organizações sem limite. Os demais criam até
//   ORGANIZACOES_POR_USUARIO (instância aberta).
// Cada item é um endereço exato ou "@dominio", separados por vírgula, sem diferenciar maiúsculas.
import "server-only";
import { ORGANIZACOES_POR_USUARIO } from "@/lib/limits";

// Diz se o e-mail casa com algum item da lista. Recebe: e-mail e o texto da variável.
function inList(email: string, raw: string | undefined): boolean {
  const target = email.trim().toLowerCase();
  const at = target.lastIndexOf("@");
  if (at < 1) return false;
  const domain = target.slice(at);
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((item) => (item.startsWith("@") ? item === domain : item === target));
}

// Regra 11.21: quantas organizações ativas a pessoa pode ter criado. Devolve null (sem limite)
// para quem está em CRIACAO_ORG_EMAILS; senão, ORGANIZACOES_POR_USUARIO.
export function limiteDeOrganizacoes(email: string, raw = process.env.CRIACAO_ORG_EMAILS): number | null {
  return inList(email, raw) ? null : ORGANIZACOES_POR_USUARIO;
}

// E-mail bloqueado pela instância? (6.1, retorno do login)
export function isEmailBlocked(email: string, raw = process.env.EMAILS_BLOQUEADOS): boolean {
  return inList(email, raw);
}
