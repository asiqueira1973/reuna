"use client";
// Formulário de inscrição da página /e/{slug} e "Perdi meu ingresso" (seções 6.2, 10.1, 11.15 e 15).
// Envia por fetch para /api/publico/eventos/{slug}/inscricoes e /reenviar, com o token do Turnstile
// (widget implícito da Cloudflare: ele mesmo põe o campo cf-turnstile-response no formulário).
// Sucesso troca o formulário pela mensagem "falta um passo"; erro de campo marca o campo. O token
// do Turnstile vale uma vez: depois de cada envio, o widget é reiniciado.
import Script from "next/script";
import { useRef, useState, type FormEvent } from "react";
import { COPY_PAGINA_INSCRICAO as C } from "@/lib/copy";
import cartao from "@/app/cartao.module.css";
import styles from "./evento.module.css";

export type PerguntaPublica = { id: string; texto: string; tipo: "texto_curto" | "escolha_unica" | "sim_nao"; opcoes: string[] | null; obrigatoria: boolean };

type Props = { slug: string; organizacao: string; perguntas: PerguntaPublica[]; espera: boolean; siteKey: string | null };
type Erro = { codigo: string; mensagem: string; campos?: { campo: string; mensagem: string }[] };
declare global {
  interface Window {
    turnstile?: { reset: (el?: HTMLElement | string) => void };
  }
}

// Widget do Turnstile (sem chave, no desenvolvimento local, não aparece).
function Widget({ siteKey, refEl }: { siteKey: string | null; refEl: React.RefObject<HTMLDivElement | null> }) {
  if (!siteKey) return null;
  return <div ref={refEl} className={`cf-turnstile ${styles.turnstile}`} data-sitekey={siteKey} data-language="pt-br" />;
}

// Envia o formulário como JSON. Devolve: o corpo da resposta e se deu certo.
async function enviar(url: string, form: HTMLFormElement, extra: Record<string, unknown> = {}): Promise<{ ok: boolean; corpo: Record<string, unknown> }> {
  const fd = new FormData(form);
  const corpo: Record<string, unknown> = { ...extra, turnstile: String(fd.get("cf-turnstile-response") ?? "") };
  for (const [k, v] of fd.entries()) if (k !== "cf-turnstile-response" && k !== "consentimento") corpo[k] = String(v);
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, corpo: json };
}

export function FormularioInscricao({ slug, organizacao, perguntas, espera, siteKey }: Props) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<Erro | null>(null);
  const [pronto, setPronto] = useState<{ email: string; espera: boolean } | null>(null);
  const [reenviado, setReenviado] = useState(false);
  const [erroReenvio, setErroReenvio] = useState<string | null>(null);
  const w1 = useRef<HTMLDivElement>(null);
  const w2 = useRef<HTMLDivElement>(null);
  const campoErro = (campo: string) => erro?.campos?.find((c) => c.campo === campo)?.mensagem;

  async function inscrever(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setEnviando(true);
    setErro(null);
    try {
      const consentimento = (form.elements.namedItem("consentimento") as HTMLInputElement).checked;
      const r = await enviar(`/api/publico/eventos/${slug}/inscricoes`, form, { consentimento });
      if (r.ok) setPronto({ email: String(new FormData(form).get("email") ?? ""), espera: r.corpo.espera === true });
      else setErro({ codigo: String(r.corpo.codigo ?? "generico"), mensagem: String(r.corpo.mensagem ?? C.erroGenerico), campos: r.corpo.campos as Erro["campos"] });
    } catch {
      setErro({ codigo: "generico", mensagem: C.erroGenerico });
    } finally {
      setEnviando(false);
      if (w1.current) window.turnstile?.reset(w1.current);
    }
  }

  async function reenviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const form = ev.currentTarget;
    setErroReenvio(null);
    try {
      const r = await enviar(`/api/publico/eventos/${slug}/reenviar`, form);
      if (r.ok) setReenviado(true);
      else setErroReenvio(String(r.corpo.mensagem ?? C.erroGenerico));
    } catch {
      setErroReenvio(C.erroGenerico);
    } finally {
      if (w2.current) window.turnstile?.reset(w2.current);
    }
  }

  return (
    <>
      {siteKey ? <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" /> : null}
      {pronto ? (
        <div className={styles.pronto} role="status">
          <p>{pronto.espera ? C.pendenteEspera(pronto.email) : C.pendente(pronto.email)}</p>
          <p className={styles.muted}>{C.naoChegou}</p>
        </div>
      ) : (
        <form className={styles.form} onSubmit={inscrever} noValidate>
          <h2 className={styles.h2}>{espera ? C.tituloEspera : C.titulo}</h2>
          <label className={cartao.field}>
            <span className={cartao.label}>{C.nome}</span>
            <input className={cartao.input} name="nome" autoComplete="name" required maxLength={120} aria-invalid={!!campoErro("nome")} />
            {campoErro("nome") ? <span className={styles.erroCampo}>{campoErro("nome")}</span> : null}
          </label>
          <label className={cartao.field}>
            <span className={cartao.label}>{C.email}</span>
            <input className={cartao.input} name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} aria-invalid={!!campoErro("email")} />
            <span className={cartao.hint}>{C.emailDica}</span>
            {campoErro("email") ? <span className={styles.erroCampo}>{campoErro("email")}</span> : null}
          </label>
          {perguntas.map((p, k) => {
            const nome = `resposta_${k + 1}`;
            const rotulo = (
              <span className={cartao.label}>
                {p.texto}
                {p.obrigatoria ? null : <span className={cartao.hint}> ({C.opcional})</span>}
              </span>
            );
            return (
              <div className={cartao.field} key={p.id}>
                {p.tipo === "texto_curto" ? (
                  <label className={cartao.field}>
                    {rotulo}
                    <input className={cartao.input} name={nome} required={p.obrigatoria} maxLength={500} aria-invalid={!!campoErro(nome)} />
                  </label>
                ) : p.tipo === "escolha_unica" ? (
                  <label className={cartao.field}>
                    {rotulo}
                    <select className={cartao.input} name={nome} required={p.obrigatoria} defaultValue="" aria-invalid={!!campoErro(nome)}>
                      <option value="">{C.escolha}</option>
                      {(p.opcoes ?? []).map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <fieldset className={cartao.fieldset}>
                    <legend className={cartao.legend}>{rotulo}</legend>
                    <label className={cartao.choice}>
                      <input type="radio" name={nome} value="sim" required={p.obrigatoria} /> {C.sim}
                    </label>
                    <label className={cartao.choice}>
                      <input type="radio" name={nome} value="nao" /> {C.nao}
                    </label>
                  </fieldset>
                )}
                {campoErro(nome) ? <span className={styles.erroCampo}>{campoErro(nome)}</span> : null}
              </div>
            );
          })}
          <label className={cartao.choice}>
            <input type="checkbox" name="consentimento" value="sim" required />
            <span>{C.consentimento(organizacao)}</span>
          </label>
          {campoErro("consentimento") ? <span className={styles.erroCampo}>{campoErro("consentimento")}</span> : null}
          <p className={styles.muted}>
            {C.aviso(organizacao)} {C.privacidade}{" "}
            <a href="/privacidade" target="_blank" rel="noreferrer">{C.linkPrivacidade}</a>
          </p>
          <Widget siteKey={siteKey} refEl={w1} />
          {erro && !erro.campos ? (
            <p className={cartao.error} role="alert">
              {erro.mensagem}
            </p>
          ) : null}
          <div>
            <button className={styles.primary} type="submit" disabled={enviando}>
              {enviando ? C.enviando : espera ? C.botaoEspera : C.botao}
            </button>
          </div>
        </form>
      )}
      <details className={styles.perdi}>
        <summary className={cartao.summary}>{C.perdi.titulo}</summary>
        {reenviado ? (
          <p className={styles.muted} role="status">{C.perdi.enviado}</p>
        ) : (
          <form className={styles.form} onSubmit={reenviar} noValidate>
            <p className={styles.muted}>{C.perdi.texto}</p>
            <label className={cartao.field}>
              <span className={cartao.label}>{C.email}</span>
              <input className={cartao.input} name="email" type="email" autoComplete="email" inputMode="email" required maxLength={254} />
            </label>
            <Widget siteKey={siteKey} refEl={w2} />
            {erroReenvio ? <p className={cartao.error} role="alert">{erroReenvio}</p> : null}
            <div>
              <button className={cartao.secondary} type="submit">{C.perdi.botao}</button>
            </div>
          </form>
        )}
      </details>
    </>
  );
}
