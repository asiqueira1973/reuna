// [Usuário] Convite aceito — seção 10.1: confirma a entrada na equipe e explica como conectar o
// assistente com "Organizar eventos" para esta organização.
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_CONVITE, NOME_PRODUTO } from "@/lib/copy";
import { getPublicOrganization } from "@/server/org/organizations";
import styles from "@/app/cartao.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

async function Aceito({ searchParams }: PageProps<"/convite/aceito">) {
  const { org } = await searchParams;
  const o = typeof org === "string" ? await getPublicOrganization(org) : null;
  return (
    <div className={styles.card}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_CONVITE.aceitoTitulo(o?.nome ?? "a equipe")}</h1>
      <p className={styles.muted}>{COPY_CONVITE.aceitoTexto}</p>
      {o ? (
        <div className={styles.buttons}>
          <a className={styles.secondary} href={`/o/${o.slug}`}>
            {COPY_CONVITE.verPagina}
          </a>
        </div>
      ) : null}
    </div>
  );
}

export default function AceitoPage(props: PageProps<"/convite/aceito">) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Aceito {...props} />
      </Suspense>
    </main>
  );
}
