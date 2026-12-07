// [Usuário] Convite para a equipe — seções 5, 10.1 e 11.23: /convite/{token}. Exige login (sem
// sessão vai para /entrar e volta). Mostra organização, papel e quem convidou; só aceita com a
// conta do mesmo e-mail; convite vencido, usado ou cancelado mostra a tela de indisponível. Na
// primeira vez, pede o aceite dos Termos junto. Formulário HTML simples (POST + 303).
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { COPY_CONVITE, COPY_OAUTH, ERROS, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { getCurrentUser } from "@/server/auth/require-usuario";
import { getInviteByToken } from "@/server/org/members";
import styles from "@/app/cartao.module.css";

// Link com token: fora da busca (17).
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = PageProps<"/convite/[token]">;

function Indisponivel({ codigo }: { codigo: string }) {
  return (
    <div className={styles.card} role="alert">
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{COPY_CONVITE.invalidoTitulo}</h1>
      <p className={styles.muted}>{mensagemDeErro(codigo)}</p>
    </div>
  );
}

async function Convite({ params, searchParams }: Props) {
  const { token } = await params;
  const sp = await searchParams;
  // Guardião primeiro (5.1): sem sessão, nada do convite é lido.
  const usuario = await getCurrentUser();
  if (!usuario) redirect(`/entrar?volta=${encodeURIComponent(`/convite/${token}`)}`);
  const convite = await getInviteByToken(token);
  if (convite.situacao !== "valido") return <Indisponivel codigo={convite.situacao === "vencido" ? "convite_vencido" : "convite_invalido"} />;

  const c = COPY_CONVITE;
  const outroEmail = usuario.email.toLowerCase() !== convite.email.toLowerCase();
  const erro = outroEmail ? "convite_outro_email" : typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  return (
    <form className={styles.card} method="post" action={`/convite/${token}/aceitar`}>
      <p className={styles.brand}>{NOME_PRODUTO}</p>
      <h1 className={styles.title}>{c.titulo(convite.organizacao)}</h1>
      <p className={styles.muted}>{c.texto(convite.quemConvidou, convite.papelRotulo)}</p>
      {outroEmail ? null : <p className={styles.muted}>{c.paraEmail(convite.email)}</p>}
      {erro ? (
        <p className={styles.error} role="alert">
          {mensagemDeErro(erro)}
        </p>
      ) : null}
      {!outroEmail && !usuario.termos_aceitos_em ? (
        <label className={styles.choice}>
          <input type="checkbox" name="aceite" value="sim" required />
          <span>
            {COPY_OAUTH.termos.aceite}{" "}
            <a href="/termos" target="_blank" rel="noreferrer">{COPY_OAUTH.termos.linkTermos}</a> ·{" "}
            <a href="/privacidade" target="_blank" rel="noreferrer">{COPY_OAUTH.termos.linkPrivacidade}</a>
          </span>
        </label>
      ) : null}
      <p className={styles.muted}>{c.como(usuario.email)}</p>
      <div className={styles.buttons}>
        <a className={styles.secondary} href={`/entrar?volta=${encodeURIComponent(`/convite/${token}`)}`}>
          {c.outraConta}
        </a>
        {outroEmail ? null : (
          <button className={styles.primary} type="submit">
            {c.aceitar}
          </button>
        )}
      </div>
    </form>
  );
}

export default function ConvitePage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Convite {...props} />
      </Suspense>
    </main>
  );
}
