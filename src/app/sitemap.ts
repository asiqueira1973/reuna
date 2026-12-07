// sitemap.xml (17, 11.29): a página inicial, os eventos publicados e públicos (os encerrados e
// cancelados saem) e as páginas das organizações que têm algum. Guardado por 1 h e revalidado ao
// salvar, publicar ou despublicar um evento (etiqueta "sitemap"). Rascunho e não listado nunca entram.
import type { MetadataRoute } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { db } from "@/server/db/client";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("hours");
  cacheTag("sitemap");
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const { data, error } = await db()
    .from("ev_eventos")
    .select("slug, atualizado_em, ev_organizacoes!inner(slug, excluida_em)")
    .eq("situacao", "publicado")
    .eq("visibilidade", "publico")
    .is("ev_organizacoes.excluida_em", null)
    .order("inicio_em", { ascending: true })
    .limit(5000);
  if (error) throw error;
  const orgs = [...new Set(data.map((e) => e.ev_organizacoes.slug))];
  return [
    { url: `${site}/` },
    ...data.map((e) => ({ url: `${site}/e/${e.slug}`, lastModified: e.atualizado_em, changeFrequency: "daily" as const })),
    ...orgs.map((o) => ({ url: `${site}/o/${o}` })),
  ];
}
