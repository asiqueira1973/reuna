// [Público] Página inicial (8.11, refeita no 8.12 a pedido do Alexandre): o app de eventos que o
// assistente de IA usa, num tom de divulgação. Abertura com a conversa recriada e selos, os
// assistentes, tipos de encontro, como funciona, um evento do começo ao fim (resumo, mensagem,
// check-in), quem participa (com o ingresso), pedidos para copiar, para quem é e o que não faz, como
// conectar e perguntas frequentes. Ícones de linha e cores de destaque; as telas são HTML.
// Indexável (seção 17). Devolve o <main> (cabeçalho e rodapé vêm do layout).
import type { Metadata } from "next";
import Link from "next/link";
import { COPY_SITE } from "@/lib/copy";
import { mcpResource } from "@/server/oauth/server";
import { CopyButton } from "./_site/copy-button";
import { Icone } from "./_site/icons";
import { Conversa, IngressoExemplo, TelaCheckin, TelaMensagem, TelaResumo } from "./_site/screens";
import s from "./_site/site.module.css";

const c = COPY_SITE.inicio;
export const metadata: Metadata = {
  title: { absolute: c.metaTitulo },
  description: c.metaDescricao,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: { title: c.metaTitulo, description: c.metaDescricao, type: "website" },
};

export default function InicioPage() {
  const url = mcpResource();
  const telas = [<TelaResumo key="r" />, <TelaMensagem key="m" />, <TelaCheckin key="c" />];
  return (
    <main>
      <section className={s.hero}>
        <div className={`${s.wrap} ${s.heroGrid}`}>
          <div>
            <p className={s.kicker}><Icone nome="brilho" tamanho={16} />{c.kicker}</p>
            <h1 className={`${s.display} ${s.heroTitulo}`}>{c.titulo.map((l) => <span key={l}>{l}</span>)}</h1>
            <p className={s.heroSub}>{c.subtitulo}</p>
            <div className={s.acoes}>
              <Link className={s.botao} href="/docs/conectar">{c.conectar}</Link>
              <Link className={s.botaoSec} href="#como-funciona">{c.comoFunciona}</Link>
            </div>
            <p className={s.assistentes}>{c.assistentesTitulo}</p>
            <ul className={s.chips}>{c.assistentes.map((a) => <li key={a}>{a}</li>)}</ul>
          </div>
          <div className={s.palco}>
            <Conversa />
            {c.selos.map((x, i) => (
              <p key={x.texto} className={`${s.selo} ${i === 0 ? s.seloA : s.seloB}`}><Icone nome={x.icone} tamanho={18} />{x.texto}</p>
            ))}
          </div>
        </div>
        <div className={s.wrap}>
          <ul className={s.recursos}>
            {c.numeros.map((n) => <li key={n.texto}><span className={s.iconeBloco}><Icone nome={n.icone} /></span>{n.texto}</li>)}
          </ul>
        </div>
      </section>

      <section className={s.secao} id="tipos">
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.tipos.rotulo}</p>
          <h2 className={`${s.display} ${s.titulo}`}>{c.tipos.titulo}</h2>
          <ul className={s.tipos}>
            {c.tipos.itens.map((t) => (
              <li key={t.titulo} className={s.tipo} data-cor={t.cor}>
                {/* Fotos geradas com IA (12/2026), já comprimidas (≈55 KB) em /public/fotos: <img> simples, sem otimizador pago. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.tipoFoto} src={t.foto} alt={t.alt} width={720} height={480} loading="lazy" decoding="async" />
                <span className={s.tipoIcone}><Icone nome={t.icone} tamanho={30} /></span>
                <h3 className={s.display}>{t.titulo}</h3>
                <p>{t.texto}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${s.secao} ${s.secaoAlt}`} id="como-funciona">
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.comoFuncionaSecao.rotulo}</p>
          <h2 className={`${s.display} ${s.titulo}`}>{c.comoFuncionaSecao.titulo}</h2>
          <div className={s.colunas3}>
            {c.comoFuncionaSecao.passos.map((x, i) => (
              <div key={x.titulo} className={s.item}>
                <span className={s.passoTopo}><span className={s.iconeBloco}><Icone nome={x.icone} /></span><span className={s.passoNum}>{String(i + 1).padStart(2, "0")}</span></span>
                <h3 className={s.display}>{x.titulo}</h3>
                <p>{x.texto}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={s.secao} id="fluxo">
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.fluxo.rotulo}</p>
          <h2 className={`${s.display} ${s.titulo}`}>{c.fluxo.titulo}</h2>
          <p className={s.lead}>{c.fluxo.lead}</p>
          <div className={s.etapas}>
            {c.fluxo.etapas.map((e, i) => (
              <div key={e} className={s.etapa}>
                <p className={s.etapaRotulo}><b>{String(i + 1).padStart(2, "0")}</b>{e}</p>
                {telas[i]}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`${s.secao} ${s.secaoAlt}`} id="participante">
        <div className={`${s.wrap} ${s.duas}`}>
          <div>
            <p className={s.rotulo}>{c.participante.rotulo}</p>
            <h2 className={`${s.display} ${s.titulo}`}>{c.participante.titulo}</h2>
            <ul className={s.lista}>{c.participante.itens.map((x) => <li key={x}>{x}</li>)}</ul>
          </div>
          <IngressoExemplo />
        </div>
      </section>

      <section className={s.secao} id="perguntas">
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.pecaAssim.rotulo}</p>
          <h2 className={`${s.display} ${s.titulo}`}>{c.pecaAssim.titulo}</h2>
          <p className={s.lead}>{c.pecaAssim.lead}</p>
          <div className={s.grupos}>
            {c.pecaAssim.grupos.map((g) => (
              <div key={g.titulo} className={s.grupo}>
                <h3>{g.titulo}</h3>
                {g.perguntas.map((p) => (
                  <div key={p} className={s.pergunta}>
                    <p>{p}</p>
                    <CopyButton texto={p} rotulo={COPY_SITE.copiar} copiado={COPY_SITE.copiado} className={s.copiar} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className={`${s.secao} ${s.secaoAlt}`}>
        <div className={`${s.wrap} ${s.listas}`}>
          <div><h3>{c.paraQuem.titulo}</h3><ul className={s.lista}>{c.paraQuem.itens.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><h3>{c.naoFaz.titulo}</h3><ul className={s.lista}>{c.naoFaz.itens.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
      </section>

      <section className={`${s.secao} ${s.secaoAzul}`} id="conectar">
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.conectarSecao.rotulo}</p>
          <h2 className={`${s.display} ${s.titulo}`}>{c.conectarSecao.titulo}</h2>
          <div className={s.endereco}>
            <code>{url}</code>
            <CopyButton texto={url} rotulo={COPY_SITE.copiar} copiado={COPY_SITE.copiado} />
          </div>
          <ol className={s.passos}>{c.conectarSecao.passos.map((p) => <li key={p}><span>{p}</span></li>)}</ol>
          <Link className={s.linkSeta} href="/docs/conectar">{c.conectarSecao.link} →</Link>
        </div>
      </section>

      <section className={s.secao}>
        <div className={s.wrap}>
          <p className={s.rotulo}>{c.faq.rotulo}</p>
          <div className={s.faq}>
            {c.faq.itens.map((x) => (
              <details key={x.p}><summary>{x.p}</summary><p>{x.r}</p></details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
