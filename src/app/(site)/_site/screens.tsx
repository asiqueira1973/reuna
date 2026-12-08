// Telas do produto recriadas em HTML para a página inicial (8.11; spec 16): o visual do site são as
// telas como acontecem, dentro da moldura de conversa com a IA, com dados fictícios de copy.ts.
// Nenhuma é imagem. Cada função devolve um bloco pronto para a página.
import QRCode from "qrcode";
import { COPY_SITE, NOME_PRODUTO } from "@/lib/copy";
import { QR_PREFIXO } from "@/lib/limits";
import s from "./site.module.css";

const c = COPY_SITE.inicio;

// Cabeçalho do widget no chat: a marca (inicial do produto) e o título do formulário.
function WidgetTopo({ texto }: { texto: string }) {
  return (
    <div className={s.widgetTopo}>
      <span className={s.widgetMarca} aria-hidden>{NOME_PRODUTO.slice(0, 1)}</span>
      {texto}
    </div>
  );
}

// Abertura: o pedido, a ferramenta usada, o formulário "Novo evento" preenchido e a resposta.
export function Conversa() {
  const v = c.conversa;
  return (
    <figure className={s.conversa} aria-label={v.topo}>
      <div className={s.conversaTopo}><span>{v.topo}</span><span>{NOME_PRODUTO}</span></div>
      <div className={s.chat}>
        <div className={s.chatCorpo}>
          <p className={s.chatPedido}>{v.pedido}</p>
          <p className={`${s.chatUsou} ${s.mono}`}>{v.usou}</p>
          <div className={s.widget}>
            <WidgetTopo texto={v.widget} />
            <div className={s.widgetCorpo}>
              {v.campos.map(([rotulo, valor]) => (
                <div key={rotulo} className={s.campo}><span>{rotulo}</span>{valor}</div>
              ))}
              <div className={s.telaRodape}>
                <span className={s.telaNota}>{v.nota}</span>
                <span className={s.telaBotao}>{v.botao}</span>
              </div>
            </div>
          </div>
          <p className={s.chatTexto}>{v.resposta}</p>
        </div>
        <div className={s.chatCaixa} aria-hidden><span>{v.caixa}</span><span className={s.chatEnviar}>↑</span></div>
      </div>
    </figure>
  );
}

// Etapa 1: resumo do evento (contagens e as primeiras linhas da lista, com a situação em pílula).
export function TelaResumo() {
  const r = c.fluxo.resumo;
  return (
    <div className={s.chat}>
      <div className={s.chatCorpo}>
        <p className={s.chatPedido}>{r.pedido}</p>
        <p className={`${s.chatUsou} ${s.mono}`}>{r.usou}</p>
        <div className={s.tela}>
          <p className={s.telaTitulo}>{r.titulo}</p>
          <div className={s.numeros3}>
            {r.numeros.map(([n, rotulo]) => <div key={rotulo}><b>{n}</b><span>{rotulo}</span></div>)}
          </div>
          {r.linhas.map(([nome, situacao]) => (
            <div key={nome} className={s.telaLinha}>
              <span>{nome}</span>
              <span className={`${s.pilula} ${situacao.startsWith("espera") ? s.pilulaEspera : s.pilulaOk}`}>{situacao}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Etapa 2: formulário de mensagem aos inscritos, com o botão que diz o total ("Enviar para 80").
export function TelaMensagem() {
  const m = c.fluxo.mensagem;
  return (
    <div className={s.chat}>
      <div className={s.chatCorpo}>
        <p className={s.chatPedido}>{m.pedido}</p>
        <p className={`${s.chatUsou} ${s.mono}`}>{m.usou}</p>
        <div className={s.widget}>
          <WidgetTopo texto={m.widget} />
          <div className={s.widgetCorpo}>
            {m.campos.map(([rotulo, valor]) => (
              <div key={rotulo} className={s.campo}><span>{rotulo}</span>{valor}</div>
            ))}
            <p className={s.telaTexto}>{m.corpo}</p>
            <div className={s.telaRodape}><span /><span className={s.telaBotao}>{m.botao}</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Etapa 3: a página de check-in (tela escura, câmera e a faixa verde do resultado).
export function TelaCheckin() {
  const k = c.fluxo.checkin;
  return (
    <div className={s.checkin}>
      <div className={s.checkinCamera}>{k.camera}</div>
      <div className={s.checkinFaixa}>{k.faixa}</div>
      <div className={s.checkinBusca}>{k.busca}</div>
    </div>
  );
}

// QR de exemplo desenhado em SVG (um quadrado por módulo). O conteúdo segue o formato do ingresso
// (EV1:…), mas com um código que nunca é um token válido. Devolve o <svg>.
function QrExemplo({ rotulo }: { rotulo: string }) {
  const { size, data } = QRCode.create(`${QR_PREFIXO}exemplo-do-site`, { errorCorrectionLevel: "M" }).modules;
  let d = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg className={s.qr} viewBox={`-1 -1 ${size + 2} ${size + 2}`} role="img" aria-label={rotulo} shapeRendering="crispEdges">
      <path d={d} fill="#000" />
    </svg>
  );
}

// Ingresso de exemplo: QR, evento, data, local, nome do titular e situação em pílula.
export function IngressoExemplo() {
  const i = c.participante.ingresso;
  return (
    <div className={s.ingresso}>
      <QrExemplo rotulo={i.qr} />
      <div>
        <p className={s.telaTitulo}>{i.evento}</p>
        <p>{i.quando}</p>
        <p className={s.telaNota}>{i.onde}</p>
        <p className={s.ingressoNome}>{i.nome}</p>
        <span className={`${s.pilula} ${s.pilulaOk}`}>{i.situacao}</span>
      </div>
    </div>
  );
}
