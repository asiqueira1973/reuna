// Quem opera esta instância (8.11; seção 20.1): nome e contato para o rodapé e as páginas legais,
// que são modelos. Recebe nada; devolve `nome` (OPERADOR_NOME ou nulo) e `contato`
// (OPERADOR_CONTATO, senão ADMIN_EMAIL, senão nulo). Regra: o nome de quem hospeda nunca é escrito
// à mão no código; sem a variável, os textos falam de "quem hospeda esta instância".
import "server-only";

export function operator(): { nome: string | null; contato: string | null } {
  const nome = process.env.OPERADOR_NOME?.trim() || null;
  const contato = process.env.OPERADOR_CONTATO?.trim() || process.env.ADMIN_EMAIL?.trim() || null;
  return { nome, contato };
}
