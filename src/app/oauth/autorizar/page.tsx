// [Usuário] Consentimento do conector — seções 6.4 e 10.1: a porta de entrada do produto.
// Ordem (6.4): entrar (sem sessão vai para /entrar e volta) → Termos (primeira vez) → escopos
// ("participar" sempre; "organizar" opcional) → organização (escolher ou criar) → Permitir ou
// Cancelar, enviados a /oauth/autorizar/decidir, que confere tudo de novo. O domínio do cliente
// aparece em destaque; o nome que o cliente declara é texto de terceiros e vem só como apoio.
// Pedido inválido mostra a tela de erro, sem redirecionar (nunca um redirecionador aberto).
// Formulários HTML simples (POST + 303): funciona sem JavaScript.
import type { Metadata } from "next";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { COPY_OAUTH, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { ORGANIZACAO_NOME_MAX } from "@/lib/limits";
import { ipKey } from "@/server/abuse";
import { getCurrentUser } from "@/server/auth/require-usuario";
import { AUTHORIZE_PARAMS, checkAuthorizeParams, clientDomain, redirectHost } from "@/server/oauth/authorize";
import { listOrganizationsForUser } from "@/server/org/organizations";
import styles from "@/app/cartao.module.css";

// OAuth fora da busca (seção 17).
export const metadata: Metadata = { robots: { index: false, follow: false } };

type Props = PageProps<"/oauth/autorizar">;

// Campos escondidos que levam o pedido original a cada rota da decisão.
function Pedido({ p }: { p: Record<string, string | undefined> }) {
  return AUTHORIZE_PARAMS.map((k) => (p[k] ? <input key={k} type="hidden" name={k} value={p[k]} /> : null));
}

async function Consent({ searchParams }: Props) {
  const sp = await searchParams;
  const p = Object.fromEntries(AUTHORIZE_PARAMS.map((k) => [k, typeof sp[k] === "string" ? (sp[k] as string) : undefined]));
  const erro = typeof sp.erro === "string" ? mensagemDeErro(sp.erro) : null;
  const check = await checkAuthorizeParams(p, ipKey(await headers()));
  const c = COPY_OAUTH;
  if (!check.ok) {
    return (
      <div className={styles.card} role="alert">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{c.invalidoTitulo}</h1>
        <p className={styles.muted}>{c.invalidoTexto}</p>
      </div>
    );
  }
  const usuario = await getCurrentUser();
  if (!usuario) {
    const query = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => !!e[1])).toString();
    redirect(`/entrar?volta=${encodeURIComponent(`/oauth/autorizar?${query}`)}`);
  }

  const { client, redirectUri } = check.req;
  const dominio = clientDomain(client, redirectUri);
  const Erro = erro ? (
    <p className={styles.error} role="alert">
      {erro}
    </p>
  ) : null;

  // Passo 2: Termos e Política na primeira vez.
  if (!usuario.termos_aceitos_em) {
    return (
      <form className={styles.card} method="post" action="/oauth/autorizar/termos">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{c.termos.titulo}</h1>
        {Erro}
        <label className={styles.choice}>
          <input type="checkbox" name="aceite" value="sim" required />
          <span>
            {c.termos.aceite}{" "}
            <a href="/termos" target="_blank" rel="noreferrer">{c.termos.linkTermos}</a> ·{" "}
            <a href="/privacidade" target="_blank" rel="noreferrer">{c.termos.linkPrivacidade}</a>
          </span>
        </label>
        <Pedido p={p} />
        <div className={styles.buttons}>
          <button className={styles.primary} type="submit">
            {c.termos.botao}
          </button>
        </div>
      </form>
    );
  }

  // Passos 3 a 5: escopos, organização e decisão.
  const orgs = await listOrganizationsForUser(usuario.id);
  const escolhida = typeof sp.org === "string" && orgs.some((o) => o.slug === sp.org) ? sp.org : orgs[0]?.slug;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
  return (
    <div className={styles.card}>
      <form className={styles.stack} method="post" action="/oauth/autorizar/decidir">
        <p className={styles.brand}>{NOME_PRODUTO}</p>
        <h1 className={styles.title}>{c.titulo(dominio)}</h1>
        <p className={styles.muted}>{c.nomeDeclarado(client.nome)}</p>
        {Erro}
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{c.escopos}</legend>
          <label className={styles.choice}>
            <input type="checkbox" checked disabled readOnly />
            <span>{c.escopo.participar}</span>
          </label>
          <label className={styles.choice}>
            <input type="checkbox" name="escopo" value="organizar" defaultChecked={orgs.length > 0} />
            <span>{c.escopo.organizar}</span>
          </label>
        </fieldset>
        {orgs.length ? (
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{c.organizacao}</legend>
            {orgs.map((o) => (
              <label key={o.slug} className={styles.choice}>
                <input type="radio" name="organizacao" value={o.slug} defaultChecked={o.slug === escolhida} />
                <span>{o.nome}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <p className={styles.muted}>{c.semOrganizacao}</p>
        )}
        <ul className={styles.guarantee}>
          {c.garantias.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
        <p className={styles.muted}>{c.voltaPara(redirectHost(redirectUri))}</p>
        <p className={styles.muted}>{c.como(usuario.email)}</p>
        <Pedido p={p} />
        <div className={styles.buttons}>
          <button className={styles.secondary} type="submit" name="decisao" value="cancelar" formNoValidate>
            {c.cancelar}
          </button>
          <button className={styles.primary} type="submit" name="decisao" value="permitir">
            {c.permitir}
          </button>
        </div>
      </form>
      <details className={styles.details} open={orgs.length === 0}>
        <summary className={styles.summary}>{c.novaOrganizacao}</summary>
        <form className={styles.stack} method="post" action="/oauth/autorizar/organizacao">
          <label className={styles.field}>
            <span className={styles.label}>{c.criar.nome}</span>
            <input className={styles.input} name="nome" required minLength={2} maxLength={ORGANIZACAO_NOME_MAX} autoComplete="organization" />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>{c.criar.slug}</span>
            <input className={styles.input} name="slug" required pattern="[a-z0-9\-]{3,40}" autoCapitalize="none" spellCheck={false} />
            <span className={styles.hint}>{c.criar.slugDica(site)}</span>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>{c.criar.email}</span>
            <input className={styles.input} name="email_contato" type="email" required defaultValue={usuario.email} />
            <span className={styles.hint}>{c.criar.emailDica}</span>
          </label>
          <Pedido p={p} />
          <div className={styles.buttons}>
            <button className={styles.secondary} type="submit">
              {c.criar.botao}
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}

export default function AutorizarPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <Consent {...props} />
      </Suspense>
    </main>
  );
}
