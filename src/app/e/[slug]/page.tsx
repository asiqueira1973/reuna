// [Público] Página do evento — seções 10.1, 16 e 17: /e/{slug}, renderizada no servidor e guardada
// por 60 s (revalidada ao salvar, publicar ou despublicar). Mostra título, organização, quando,
// onde, vagas restantes e o botão de inscrição; Schema.org Event para a busca. Rascunho e
// inexistente: 404. Não listado: noindex. Cancelado e encerrado: o aviso no lugar do botão.
// A inscrição direto pela página é do 8.6: até lá, o botão leva ao trecho "Como se inscrever".
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { COPY_EVENTO, FUSO_ROTULO, NOME_PRODUTO } from "@/lib/copy";
import { dataCurta, periodoPorExtenso } from "@/lib/datas";
import { EVENTO_CACHE_S, EVENTO_SLUG, FUSO_PADRAO } from "@/lib/limits";
import { Markdown, textoPuro } from "@/lib/markdown";
import { estadoPublico, getPublicEvent, tagEvento, type EstadoPublico, type EventoPublico } from "@/server/events/events";
import styles from "./evento.module.css";

type Props = PageProps<"/e/[slug]">;
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";

// Evento e estado, guardados por 60 s com a etiqueta do slug (17). Devolve: null para 404.
async function carregar(slug: string): Promise<{ e: EventoPublico; estado: EstadoPublico } | null> {
  "use cache";
  cacheLife({ stale: EVENTO_CACHE_S, revalidate: EVENTO_CACHE_S, expire: 24 * 3600 });
  cacheTag(tagEvento(slug));
  if (!EVENTO_SLUG.test(slug)) return null;
  const e = await getPublicEvent(slug);
  return e ? { e, estado: estadoPublico(e) } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const r = await carregar(slug);
  if (!r) return { title: NOME_PRODUTO };
  const { e } = r;
  const url = `${site()}/e/${e.slug}`;
  const descricao = textoPuro(e.descricao, 160) || undefined;
  // Só o publicado e público entra na busca (11.29, 24.5).
  const indexa = e.visibilidade === "publico" && e.situacao === "publicado";
  return {
    title: `${e.titulo} · ${e.organizacao.nome}`,
    description: descricao,
    alternates: { canonical: url },
    robots: indexa ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", title: e.titulo, description: descricao, url, siteName: NOME_PRODUTO, locale: "pt_BR" },
  };
}

// Schema.org Event (17). O link online nunca vai aqui (só confirmados o veem, 11.13).
function jsonLd(e: EventoPublico, estado: EstadoPublico): string {
  const url = `${site()}/e/${e.slug}`;
  const ld = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.titulo,
    description: textoPuro(e.descricao, 500) || undefined,
    startDate: e.inicio_em,
    endDate: e.fim_em,
    url,
    eventStatus: e.situacao === "cancelado" ? "https://schema.org/EventCancelled" : "https://schema.org/EventScheduled",
    eventAttendanceMode: e.formato === "online" ? "https://schema.org/OnlineEventAttendanceMode" : "https://schema.org/OfflineEventAttendanceMode",
    location:
      e.formato === "online"
        ? { "@type": "VirtualLocation", url }
        : { "@type": "Place", name: e.local_nome ?? undefined, address: { "@type": "PostalAddress", streetAddress: e.endereco ?? undefined, addressLocality: e.cidade ?? undefined, addressRegion: e.uf ?? undefined, addressCountry: "BR" } },
    organizer: { "@type": "Organization", name: e.organizacao.nome, url: `${site()}/o/${e.organizacao.slug}` },
    maximumAttendeeCapacity: e.capacidade,
    remainingAttendeeCapacity: Math.max(0, e.capacidade - e.ocupadas),
    offers: {
      "@type": "Offer",
      price: 0,
      priceCurrency: "BRL",
      url,
      availability: estado.tipo === "aberto" ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
    },
  };
  // "<" escapado: o título e a descrição são de terceiros e não podem fechar o <script>.
  return JSON.stringify(ld).replace(/</g, "\\u003c");
}

// Botão ou aviso, conforme o estado.
function Chamada({ e, estado }: { e: EventoPublico; estado: EstadoPublico }) {
  switch (estado.tipo) {
    case "cancelado":
      return <p className={`${styles.notice} ${styles.cancelado}`}>{COPY_EVENTO.cancelado}</p>;
    case "encerrado":
      return <p className={styles.notice}>{COPY_EVENTO.encerrado}</p>;
    case "fechado":
      return <p className={styles.notice}>{COPY_EVENTO.inscricoesFechadas}</p>;
    case "abre_em":
      return <p className={styles.notice}>{COPY_EVENTO.inscricoesAbrem(dataCurta(estado.quando, e.fuso))}</p>;
    case "esgotado":
      return <p className={styles.notice}>{COPY_EVENTO.esgotado}</p>;
    case "espera":
      return (
        <div className={styles.cta}>
          <a className={styles.primary} href="#inscrever">{COPY_EVENTO.entrarNaEspera}</a>
          <span className={styles.vagas}>{COPY_EVENTO.esgotadoComEspera}</span>
        </div>
      );
    case "aberto":
      return (
        <div className={styles.cta}>
          <a className={styles.primary} href="#inscrever">{COPY_EVENTO.inscrever}</a>
          <span className={styles.vagas}>{COPY_EVENTO.vagas(estado.vagas)}</span>
        </div>
      );
  }
}

async function Evento({ params }: Props) {
  const r = await carregar((await params).slug);
  if (!r) notFound();
  const { e, estado } = r;
  const url = `${site()}/e/${e.slug}`;
  const inscreve = estado.tipo === "aberto" || estado.tipo === "espera";
  return (
    <article className={styles.card}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(e, estado) }} />
      <p className={styles.org}>
        <a href={`/o/${e.organizacao.slug}`}>{COPY_EVENTO.porOrganizacao(e.organizacao.nome)}</a>
      </p>
      <h1 className={styles.title}>{e.titulo}</h1>
      <dl className={styles.facts}>
        <div className={styles.fact}>
          <dt>{COPY_EVENTO.quando}</dt>
          <dd>
            {periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso)}
            {e.fuso !== FUSO_PADRAO ? <span className={styles.small}>{COPY_EVENTO.fuso(FUSO_ROTULO[e.fuso] ?? e.fuso)}</span> : null}
          </dd>
        </div>
        <div className={styles.fact}>
          <dt>{COPY_EVENTO.onde}</dt>
          <dd>
            {e.formato === "online" ? (
              <>
                {COPY_EVENTO.online}
                <span className={styles.small}>{COPY_EVENTO.linkConfirmados}</span>
              </>
            ) : (
              <>
                {e.local_nome}
                <span className={styles.small}>{[e.endereco, [e.cidade, e.uf].filter(Boolean).join(" – ")].filter(Boolean).join(", ")}</span>
              </>
            )}
          </dd>
        </div>
      </dl>
      <Chamada e={e} estado={estado} />
      {e.descricao.trim() ? (
        <section className={styles.section}>
          <h2 className={styles.h2}>{COPY_EVENTO.sobre}</h2>
          <div className={styles.descricao}>
            <Markdown texto={e.descricao} />
          </div>
        </section>
      ) : null}
      {inscreve ? (
        <section id="inscrever" className={`${styles.section} ${styles.como}`}>
          <h2 className={styles.h2}>{COPY_EVENTO.comoSeInscrever}</h2>
          <p>{COPY_EVENTO.peloAssistente(url)}</p>
          <p className={styles.muted}>{COPY_EVENTO.paginaEmBreve}</p>
        </section>
      ) : null}
    </article>
  );
}

export default function EventoPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<article className={styles.card} aria-busy="true" />}>
        <Evento {...props} />
      </Suspense>
    </main>
  );
}
