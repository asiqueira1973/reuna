// Layout do site institucional (8.11; spec 16): fontes (Geist nos títulos, Inter no texto, Geist
// Mono no endereço do conector), cabeçalho com as seções e "Conectar", e rodapé com os links legais,
// o código e quem opera a instância (OPERADOR_NOME, nunca escrito à mão). Recebe: a página.
// Devolve: a página dentro do site.
import { Geist, Geist_Mono, Inter } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { COPY_SITE, NOME_PRODUTO, URL_CODIGO } from "@/lib/copy";
import { operator } from "@/server/org/operator";
import s from "./_site/site.module.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-display" });
const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export default function SiteLayout({ children }: { children: ReactNode }) {
  const r = COPY_SITE.rodape;
  const op = operator().nome;
  return (
    <div className={`${s.site} ${geist.variable} ${inter.variable} ${mono.variable}`}>
      <header className={s.header}>
        <div className={`${s.wrap} ${s.headerInner}`}>
          <Link href="/" className={s.marca}>{NOME_PRODUTO}</Link>
          <nav className={s.nav} aria-label={r.secoes}>
            <Link href="/#como-funciona">{r.comoFunciona}</Link>
            <Link href="/#participante">{r.participante}</Link>
            <Link href="/#perguntas">{r.perguntas}</Link>
            <Link href="/docs/conectar" className={s.navCta}>{r.conectar}</Link>
          </nav>
        </div>
      </header>
      {children}
      <footer className={s.rodape}>
        <div className={`${s.wrap} ${s.rodapeGrid}`}>
          <div>
            <p className={s.rodapeProduto}>{NOME_PRODUTO}</p>
            <p className={s.rodapeFrase}>{r.frase}</p>
            {op && <p className={s.rodapeFrase}>{r.operadoPor(op)}</p>}
          </div>
          <nav className={s.rodapeLinks} aria-label={r.navegacao}>
            <Link href="/docs/conectar">{r.conectar}</Link>
            <Link href="/privacidade">{r.privacidade}</Link>
            <Link href="/termos">{r.termos}</Link>
            <a href={URL_CODIGO} rel="noopener">{r.codigo}</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
