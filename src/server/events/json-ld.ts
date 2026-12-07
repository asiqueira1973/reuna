// Schema.org Event da página /e/{slug} (17), separado da página para ser testado.
import { textoPuro } from "@/lib/markdown";
import type { EstadoPublico, EventoPublico } from "./events";

// Schema.org Event (17). O link online nunca vai aqui (só confirmados o veem, 11.13).
export function jsonLd(e: EventoPublico, estado: EstadoPublico, site: string): string {
  const url = `${site}/e/${e.slug}`;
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
    organizer: { "@type": "Organization", name: e.organizacao.nome, url: `${site}/o/${e.organizacao.slug}` },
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
