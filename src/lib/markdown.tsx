// Markdown simples da descrição do evento (plano 8.4; 20.3): parágrafos, listas com "- " ou "* ",
// **negrito**, *itálico* e links [texto](https://...). Vira elementos React, nunca HTML cru: o
// texto é de terceiros e o React escapa tudo. Link só https, com rel="nofollow ugc noopener".
import type { ReactNode } from "react";

// Inline: negrito, itálico e link, sem aninhar. Recebe: o texto e uma chave base. Devolve: nós.
function inline(texto: string, chave: string): ReactNode[] {
  const re = /\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g;
  const nos: ReactNode[] = [];
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(texto))) {
    if (m.index > ultimo) nos.push(texto.slice(ultimo, m.index));
    const k = `${chave}-${i++}`;
    if (m[1] !== undefined) nos.push(<strong key={k}>{m[1]}</strong>);
    else if (m[2] !== undefined) nos.push(<em key={k}>{m[2]}</em>);
    else nos.push(<a key={k} href={m[4]} rel="nofollow ugc noopener" target="_blank">{m[3]}</a>);
    ultimo = re.lastIndex;
  }
  if (ultimo < texto.length) nos.push(texto.slice(ultimo));
  return nos;
}

// Blocos: separados por linha em branco; um bloco só de itens "- " vira lista. Quebra de linha
// dentro do parágrafo vira <br>.
export function Markdown({ texto }: { texto: string }) {
  const blocos = texto.replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return (
    <>
      {blocos.map((b, i) => {
        const linhas = b.split("\n");
        if (linhas.every((l) => /^[-*]\s+/.test(l))) {
          return (
            <ul key={i}>
              {linhas.map((l, j) => <li key={j}>{inline(l.replace(/^[-*]\s+/, ""), `${i}-${j}`)}</li>)}
            </ul>
          );
        }
        return (
          <p key={i}>
            {linhas.flatMap((l, j) => (j ? [<br key={`br-${j}`} />, ...inline(l, `${i}-${j}`)] : inline(l, `${i}-${j}`)))}
          </p>
        );
      })}
    </>
  );
}

// Texto puro da descrição (meta description e Schema.org): sem marcas, até `max` caracteres.
export function textoPuro(texto: string, max = 300): string {
  const t = texto
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
