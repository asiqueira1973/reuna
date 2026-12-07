// [Participante] Ingresso — seções 6.2, 10.1, 11.11 e 11.13: /i/{token}. O link é a credencial da
// inscrição: mostra o QR (só EV1:{token}), o nome, o evento, a data, o local ou o link (este só
// para confirmada, a partir de 1 h antes do início), a situação, o .ics e o botão de cancelar (com
// uma etapa de confirmação, ?cancelar=1). Fora da busca e sem Referer (o token vai na URL).
import type { Metadata } from "next";
import { Suspense } from "react";
import { COPY_EMAIL, COPY_EVENTO, COPY_INGRESSO, ERROS, FUSO_ROTULO, NOME_PRODUTO, mensagemDeErro } from "@/lib/copy";
import { periodoPorExtenso } from "@/lib/datas";
import { FUSO_PADRAO, LINK_ONLINE_ANTES_MS } from "@/lib/limits";
import { dadosDoEmail } from "@/server/registrations/notify";
import { requireInscricaoPorToken, type Ingresso } from "@/server/registrations/pagina";
import { qrSvg } from "@/server/registrations/qr";
import styles from "@/app/cartao.module.css";
import own from "./ingresso.module.css";

export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

type Props = PageProps<"/i/[token]">;

// Rótulo da situação (lista de espera com a posição).
function rotulo(i: Ingresso["inscricao"]): string {
  const s = COPY_INGRESSO.situacao;
  if (i.situacao === "lista_espera") return s.lista_espera(i.posicao_espera);
  return s[i.situacao];
}

// Link da transmissão (11.13): só confirmada, a partir de 1 h antes do início.
function linkOnline(ing: Ingresso, agora: Date): string | null {
  const e = ing.evento;
  if (e.formato !== "online" || ing.inscricao.situacao !== "confirmada" || !e.link_online) return null;
  return agora.getTime() >= new Date(e.inicio_em).getTime() - LINK_ONLINE_ANTES_MS ? e.link_online : null;
}

async function IngressoView({ params, searchParams }: Props) {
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
  const { inscricao: i, evento: e } = ing;
  const agora = new Date();
  const ativa = i.situacao === "confirmada" || i.situacao === "lista_espera";
  const encerrado = agora >= new Date(e.fim_em);
  const erro = typeof sp.erro === "string" && Object.hasOwn(ERROS, sp.erro) ? sp.erro : null;
  const link = linkOnline(ing, agora);
  const onde = dadosDoEmail(e).onde;
  return (
    <div className={styles.card}>
      <p className={styles.brand}>{e.organizacao.nome}</p>
      <h1 className={styles.title}>{e.titulo}</h1>
      <p className={`${own.situacao} ${own[i.situacao] ?? ""}`}>{rotulo(i)}</p>
      {sp.cancelada === "1" && i.situacao === "cancelada" ? <p className={styles.muted} role="status">{COPY_INGRESSO.canceladaAgora}</p> : null}
      {erro ? (
        <p className={styles.error} role="alert">
          {mensagemDeErro(erro)}
        </p>
      ) : null}
      {i.situacao === "confirmada" ? (
        <figure className={own.qr}>
          <div className={own.qrImg} role="img" aria-label={COPY_INGRESSO.qrAlt} dangerouslySetInnerHTML={{ __html: await qrSvg(token) }} />
          <figcaption className={styles.muted}>{COPY_INGRESSO.qr}</figcaption>
        </figure>
      ) : null}
      {i.situacao === "lista_espera" ? <p className={styles.muted}>{COPY_INGRESSO.esperaTexto}</p> : null}
      <dl className={own.dados}>
        <div>
          <dt>{COPY_INGRESSO.nome}</dt>
          <dd>{i.nome}</dd>
        </div>
        <div>
          <dt>{COPY_EVENTO.quando}</dt>
          <dd>
            {periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso)}
            {e.fuso !== FUSO_PADRAO ? ` (${FUSO_ROTULO[e.fuso] ?? e.fuso})` : ""}
          </dd>
        </div>
        <div>
          <dt>{COPY_EVENTO.onde}</dt>
          <dd>
            {onde}
            {e.formato === "online" && i.situacao === "confirmada" ? (
              link ? (
                <>
                  {" · "}
                  <a href={link} rel="noreferrer noopener" target="_blank">{COPY_INGRESSO.link}</a>
                </>
              ) : (
                <span className={styles.hint}> · {COPY_INGRESSO.linkEmBreve}</span>
              )
            ) : null}
          </dd>
        </div>
      </dl>
      {ativa && !encerrado && sp.cancelar === "1" ? (
        <form className={own.cancelar} method="post" action={`/api/ingresso/${token}/cancelar`}>
          <p className={styles.muted}>{COPY_INGRESSO.cancelarPergunta}</p>
          <div className={styles.buttons}>
            <a className={styles.secondary} href={`/i/${token}`}>{COPY_INGRESSO.voltar}</a>
            <button className={styles.primary} type="submit">{COPY_INGRESSO.cancelarSim}</button>
          </div>
        </form>
      ) : (
        <div className={styles.buttons}>
          {ativa ? <a className={styles.secondary} href={`/api/ingresso/${token}/ics`}>{COPY_INGRESSO.agenda}</a> : null}
          {ativa && !encerrado ? <a className={styles.secondary} href={`/i/${token}?cancelar=1`}>{COPY_INGRESSO.cancelar}</a> : null}
          <a className={styles.secondary} href={`/e/${e.slug}`}>{COPY_EMAIL.botaoEvento}</a>
        </div>
      )}
      <p className={styles.hint}>{COPY_INGRESSO.pessoal}</p>
    </div>
  );
}

export default function IngressoPage(props: Props) {
  return (
    <main className={styles.page}>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <IngressoView {...props} />
      </Suspense>
    </main>
  );
}
