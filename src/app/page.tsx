// Página inicial provisória (épico 8.0): só o nome e uma frase. O site institucional é o épico 8.11.
import { COPY_INICIO, NOME_PRODUTO } from "@/lib/copy";

// Devolve a página "em construção", estática.
export default function Home() {
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "96px 24px" }}>
      <p style={{ color: "var(--accent)", fontWeight: 600 }}>{NOME_PRODUTO}</p>
      <h1 style={{ fontSize: 48, lineHeight: 1.1, margin: "16px 0" }}>{COPY_INICIO.titulo}</h1>
      <p style={{ color: "var(--text-secondary)", fontSize: 20 }}>{COPY_INICIO.subtitulo}</p>
      <p style={{ color: "var(--text-secondary)", marginTop: 48 }}>{COPY_INICIO.emConstrucao}</p>
    </main>
  );
}
