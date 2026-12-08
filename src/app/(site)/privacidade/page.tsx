// [Público] Política de privacidade (8.11; seção 20): modelo que quem hospeda ajusta. Quem opera e o
// contato vêm de OPERADOR_NOME e OPERADOR_CONTATO (ou ADMIN_EMAIL); sem o nome, a página avisa que é
// um modelo. O consentimento do conector e o formulário de inscrição apontam para cá. Indexável.
import type { Metadata } from "next";
import { COPY_SITE, NOME_PRODUTO } from "@/lib/copy";
import { operator } from "@/server/org/operator";
import { DocPage } from "../_site/doc-page";

const c = COPY_SITE.legal.privacidade;
export const metadata: Metadata = {
  title: `${c.titulo} — ${NOME_PRODUTO}`,
  description: c.meta,
  alternates: { canonical: "/privacidade" },
  robots: { index: true, follow: true },
};

export default function PrivacidadePage() {
  const op = operator();
  return (
    <DocPage
      titulo={c.titulo}
      atualizado={COPY_SITE.legal.atualizado}
      aviso={op.nome ? undefined : COPY_SITE.legal.modelo}
      secoes={c.secoes(op.nome, op.contato)}
    />
  );
}
