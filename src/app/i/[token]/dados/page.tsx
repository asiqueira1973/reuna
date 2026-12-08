// [Participante] Seus dados — seções 11.27 e 20.2: /i/{token}/dados. Quem se inscreveu pela página
// (sem Google) baixa ou exclui os dados de todas as inscrições do e-mail. Passo 1: pedir o código
// de 6 dígitos (vai ao e-mail da inscrição; o link sozinho não basta, pode ter sido repassado).
// Passo 2 (?enviado=1): digitar o código e escolher baixar ou excluir (excluir pede "EXCLUIR").
// Fora da busca; same-origin para o POST levar Origin (como o /i).
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_DADOS, COPY_INGRESSO, ERROS, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { requireInscricaoPorToken } from "@/server/registrations/pagina";
import styles from "@/app/cartao.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "same-origin" };

type Props = PageProps<"/i/[token]/dados">;

async function DadosView({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  const ing = await requireInscricaoPorToken(token);
  if (!ing) {
    return (
      <div className={styles.card} role="alert">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{COPY_INGRESSO.indisponivel}</h1>
        <p className={styles.muted}>{mensagemDeErro("ingresso_invalido")}</p>
      </div>
    );
  }
  const erro = typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  const enviado = sp.enviado === "1";
  return (
    <div className={styles.card}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_DADOS.titulo}</h1>
      <p className={styles.muted}>{COPY_DADOS.texto}</p>
      {erro ? (
        <p className={styles.error} role="alert">
          {mensagemDeErro(erro)}
        </p>
      ) : null}
      {enviado ? (
        <>
          {!erro ? <p role="status">{COPY_DADOS.enviado}</p> : null}
          <form className={styles.stack} method="post" action={`/api/ingresso/${token}/dados`}>
            <input type="hidden" name="acao" value="exportar" />
            <label className={styles.field}>
              <span className={styles.label}>{COPY_DADOS.codigo}</span>
              <input className={styles.input} name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required />
            </label>
            <div className={styles.buttons}>
              <button className={styles.primary} type="submit">{COPY_DADOS.baixar}</button>
            </div>
          </form>
          <form className={styles.stack} method="post" action={`/api/ingresso/${token}/dados`}>
            <h2 className={styles.label}>{COPY_DADOS.excluirTitulo}</h2>
            <p className={styles.muted}>{COPY_DADOS.excluirTexto}</p>
            <input type="hidden" name="acao" value="excluir" />
            <label className={styles.field}>
              <span className={styles.label}>{COPY_DADOS.codigo}</span>
              <input className={styles.input} name="codigo" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required />
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{COPY_DADOS.excluirConfirmacao}</span>
              <input className={styles.input} name="confirmacao" autoComplete="off" maxLength={20} required />
            </label>
            <div className={styles.buttons}>
              <button className={styles.primary} type="submit">{COPY_DADOS.excluir}</button>
            </div>
          </form>
        </>
      ) : (
        <form method="post" action={`/api/ingresso/${token}/codigo`}>
          <div className={styles.buttons}>
            <button className={styles.primary} type="submit">{COPY_DADOS.pedir}</button>
          </div>
        </form>
      )}
      <div className={styles.buttons}>
        <a className={styles.secondary} href={`/i/${token}`}>{COPY_DADOS.voltar}</a>
      </div>
    </div>
  );
}

export default function DadosPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <DadosView {...props} />
      </Suspense>
    </main>
  );
}
