// [Equipe] Decisão confirmada — seção 13.5: diz o que foi feito e que a pessoa pode voltar para a
// conversa. Não lê nada do banco: só o tipo da ação, vindo do redirecionamento.
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_ACAO, NOME_PRODUTO } from "@/lib/copy";
import styles from "@/app/cartao.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Feito({ searchParams }: PageProps<"/confirmar-acao/feito">) {
  const { acao } = await searchParams;
  const texto = typeof acao === "string" && Object.hasOwn(COPY_ACAO.feito, acao) ? COPY_ACAO.feito[acao] : null;
  return (
    <div className={styles.card}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_ACAO.feitoTitulo}</h1>
      {texto ? <p className={styles.muted}>{texto}</p> : null}
      <p className={styles.muted}>{COPY_ACAO.voltar}</p>
    </div>
  );
}

export default function FeitoPage(props: PageProps<"/confirmar-acao/feito">) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Feito {...props} />
      </Suspense>
    </main>
  );
}
