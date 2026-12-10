// sitemap.xml (17, 11.29): as páginas do site (inicial, como conectar, privacidade e termos; 8.11), os eventos publicados e públicos (os encerrados e
// cancelados saem) e as páginas das organizações que têm algum. Guardado por 1 h e revalidado ao
// salvar, publicar ou despublicar um evento (etiqueta "sitemap"). Rascunho e não listado nunca entram.
import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { listSitemapEntries } from "@/server/events/events";

// Páginas institucionais fixas (8.11).
const SITE = ["/docs/conectar", "/privacidade", "/termos"];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");
  cacheTag("sitemap");
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const { eventos, organizacoes } = await listSitemapEntries();
  return [
    { url: `${site}/` },
    ...SITE.map((p) => ({ url: `${site}${p}` })),
    ...eventos.map((e) => ({ url: `${site}/e/${e.slug}`, lastModified: e.atualizado_em, changeFrequency: "daily" as const })),
    ...organizacoes.map((o) => ({ url: `${site}/o/${o}` })),
  ];
}
