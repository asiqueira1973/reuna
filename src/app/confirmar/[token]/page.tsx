// [Participante sem conta] Confirmar o e-mail — seções 6.2 e 10.1: /confirmar/{token}. O GET só
// mostra o evento e o botão; o clique (POST /confirmar/{token}/enviar) é que confirma. Assim os
// leitores de link dos e-mails corporativos, que abrem os links sozinhos, não confirmam por ninguém.
// Link usado, inexistente ou vencido: a tela de indisponível com o motivo.
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_CONFIRMAR, ERROS, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { previewConfirmation } from "@/server/registrations/pagina";
import styles from "@/app/cartao.module.css";

// Link com token: fora da busca (17).
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

type Props = PageProps<"/confirmar/[token]">;

async function Confirmar({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const erro = typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  const p = await previewConfirmation(token);
  if ("codigo" in p || (erro && erro !== "limite_excedido")) {
    return (
      <div className={styles.card} role="alert">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{COPY_CONFIRMAR.indisponivel}</h1>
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
    <form className={styles.card} method="post" action={`/confirmar/${token}/enviar`}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_CONFIRMAR.titulo}</h1>
      <p className={styles.muted}>{COPY_CONFIRMAR.texto(p.titulo)}</p>
      {erro ? (
        <p className={styles.error} role="alert">
          {mensagemDeErro(erro)}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <button className={styles.primary} type="submit">
          {COPY_CONFIRMAR.botao}
        </button>
      </div>
    </form>
  );
}

export default function ConfirmarPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Confirmar {...props} />
      </Suspense>
    </main>
  );
}
