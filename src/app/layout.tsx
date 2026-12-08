// Layout raiz: idioma pt-BR, tokens visuais herdados do Vaga Aberta (spec seção 16) e noindex por
// padrão (seção 17). As páginas indexáveis sobrepõem com index nos próximos épicos.
import type { Metadata } from "next";
import { NOME_PRODUTO } from "@/lib/copy";
import "./globals.css";

export const metadata: Metadata = {
  // Base das URLs absolutas (canônica, Open Graph): o endereço público desta instância.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3060"),
  title: NOME_PRODUTO,
  robots: { index: false, follow: false },
};

// Recebe as páginas filhas. Devolve o documento HTML.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
