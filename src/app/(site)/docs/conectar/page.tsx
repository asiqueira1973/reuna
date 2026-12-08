// [Público] Como conectar (8.11; 10.1): passo a passo no Claude, no ChatGPT, no Grok e no Claude
// Code, com o endereço do conector desta instância; o que muda sem formulários (13.4, 13.5); o que
// o conector pode fazer e os papéis; o caminho sem IA; exemplos de pedidos. Indexável.
import type { Metadata } from "next";
import { COPY_SITE, NOME_PRODUTO } from "@/lib/copy";
import { mcpResource } from "@/server/oauth/server";
import { DocPage } from "../../_site/doc-page";

const c = COPY_SITE.docs.conectar;
export const metadata: Metadata = {
  title: `${c.titulo} — ${NOME_PRODUTO}`,
  description: c.meta,
  alternates: { canonical: "/docs/conectar" },
  robots: { index: true, follow: true },
};

export default function DocsConectarPage() {
  const url = mcpResource();
  return <DocPage titulo={c.titulo} intro={c.intro(url)} secoes={c.secoes(url)} />;
}
