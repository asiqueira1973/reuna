// [Equipe] Confirmar decisão D — seções 5, 13.4 e 13.5: /confirmar-acao/{token}. O link chega por
// e-mail quando o assistente não mostra formulários (pedir_confirmacao_por_email). Exige login com
// a mesma conta que fez o pedido (sem sessão vai para /entrar e volta). O GET só mostra o resumo; o
// clique (POST /confirmar-acao/{token}/enviar) é que cancela, remove ou exclui. Leitores de link de
// e-mail e o próprio modelo não têm como confirmar.
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { COPY_ACAO, ERROS, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { getCurrentUser } from "@/server/auth/require-usuario";
import { previewPending } from "@/server/decisions/pending";
import styles from "@/app/cartao.module.css";

// Link com token: fora da busca (17).
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "same-origin" };

type Props = PageProps<"/confirmar-acao/[token]">;

async function ConfirmarAcao({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  // Guardião primeiro (5.1): sem sessão, nada do pedido é lido.
  const usuario = await getCurrentUser();
  if (!usuario) redirect(`/entrar?volta=${encodeURIComponent(`/confirmar-acao/${token}`)}`);
  const erro = typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  const p = await previewPending(token, usuario.id);
  if ("codigo" in p) {
    return (
      <div className={styles.card} role="alert">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{COPY_ACAO.indisponivel}</h1>
        <p className={styles.muted}>{mensagemDeErro(p.codigo)}</p>
      </div>
    );
  }
  return (
    <form className={styles.card} method="post" action={`/confirmar-acao/${token}/enviar`}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_ACAO.titulo}</h1>
      <p>{COPY_ACAO.pedido(p.resumo)}</p>
      <p className={styles.muted}>{COPY_ACAO.aviso}</p>
      {erro ? (
        <p className={styles.error} role="alert">
          {mensagemDeErro(erro)}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <button className={styles.primary} type="submit">
          {COPY_ACAO.botao}
        </button>
      </div>
    </form>
  );
}

export default function ConfirmarAcaoPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <ConfirmarAcao {...props} />
      </Suspense>
    </main>
  );
}
