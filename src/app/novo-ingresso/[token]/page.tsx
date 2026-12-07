// [Participante sem conta] Gerar ingresso novo — seção 6.2 ("Perdi meu ingresso"): /novo-ingresso/{token}.
// O link chega por e-mail e vale 30 minutos. O GET só mostra o evento e o botão; o clique (POST
// /novo-ingresso/{token}/enviar) é que troca o ingresso. Assim quem só sabe o e-mail de alguém não
// derruba o ingresso dessa pessoa, e leitores de link de e-mail não trocam nada sozinhos.
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_CONFIRMAR, COPY_NOVO_INGRESSO, ERROS, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { previewReissue } from "@/server/registrations/pagina";
import styles from "@/app/cartao.module.css";

// Link com token: fora da busca (17).
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "same-origin" };

type Props = PageProps<"/novo-ingresso/[token]">;

async function NovoIngresso({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const erro = typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  const p = await previewReissue(token);
  if ("codigo" in p || erro) {
    return (
      <div className={styles.card} role="alert">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{COPY_NOVO_INGRESSO.indisponivel}</h1>
        <p className={styles.muted}>{mensagemDeErro(erro ?? ("codigo" in p ? p.codigo : "generico"))}</p>
        {"slug" in p ? (
          <div className={styles.buttons}>
            <a className={styles.secondary} href={`/e/${p.slug}`}>{COPY_CONFIRMAR.verEvento}</a>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <form className={styles.card} method="post" action={`/novo-ingresso/${token}/enviar`}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_NOVO_INGRESSO.titulo}</h1>
      <p className={styles.muted}>{COPY_NOVO_INGRESSO.texto(p.titulo)}</p>
      <div className={styles.buttons}>
        <button className={styles.primary} type="submit">
          {COPY_NOVO_INGRESSO.botao}
        </button>
      </div>
    </form>
  );
}

export default function NovoIngressoPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <NovoIngresso {...props} />
      </Suspense>
    </main>
  );
}
