// [Público] Página da organização — seção 10.1: /o/{slug}, com nome, descrição, contato e os
// eventos publicados e públicos que ainda não terminaram (11.29). Excluída ou inexistente: 404.
import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { COPY_EVENTO, COPY_ORG_PUBLICA, NOME_PRODUTO } from "@/lib/copy";
import { dataCurta } from "@/lib/datas";
import { listPublicEvents } from "@/server/events/events";
import { getPublicOrganization } from "@/server/org/organizations";
import styles from "@/app/cartao.module.css";

type Props = PageProps<"/o/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const o = await getPublicOrganization((await params).slug);
  return o ? { title: `${o.nome} · ${NOME_PRODUTO}`, description: o.descricao ?? undefined, robots: { index: true, follow: true } } : { title: NOME_PRODUTO };
}

async function Organizacao({ params }: Props) {
  const o = await getPublicOrganization((await params).slug);
  if (!o) notFound();
  const eventos = await listPublicEvents({ organizacaoSlug: o.slug, futuros: true });
  return (
    <div className={styles.card}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{o.nome}</h1>
      {o.descricao ? <p className={styles.muted} style={{ whiteSpace: "pre-line" }}>{o.descricao}</p> : null}
      <h2 className={styles.legend}>{COPY_ORG_PUBLICA.eventos}</h2>
      {eventos.length ? (
        <ul className={styles.lista}>
          {eventos.map((e) => (
            <li key={e.slug}>
              <a href={`/e/${e.slug}`}>{e.titulo}</a>
              <span className={styles.hint}>
                {dataCurta(e.inicio_em, e.fuso)} · {e.formato === "online" ? COPY_EVENTO.online : [e.cidade, e.uf].filter(Boolean).join(" – ")}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>{COPY_ORG_PUBLICA.semEventos}</p>
      )}
      <p className={styles.muted}>
        {COPY_ORG_PUBLICA.contato}: <a href={`mailto:${o.email_contato}`}>{o.email_contato}</a>
      </p>
    </div>
  );
}

export default function OrganizacaoPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Organizacao {...props} />
      </Suspense>
    </main>
  );
}
