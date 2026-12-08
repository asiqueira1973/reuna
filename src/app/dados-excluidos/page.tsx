// [Participante] Dados excluídos — seção 20.2: destino depois de excluir os dados pelo /i com
// código (8.10). Página fixa, sem dado nenhum (o ingresso já não vale).
import type { Metadata } from "next";
import { COPY_DADOS, NOME_PRODUTO } from "@/lib/copy";
import styles from "@/app/cartao.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function DadosExcluidosPage() {
  return (
    <main className={styles.page}>
      <div className={styles.card} role="status">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{COPY_DADOS.excluidoTitulo}</h1>
        <p className={styles.muted}>{COPY_DADOS.excluidoTexto}</p>
      </div>
    </main>
  );
}
