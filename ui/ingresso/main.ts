// Cartão de ingresso no chat (13.3 ver_ingresso; 16). Mostra o que a ferramenta devolveu: o QR
// (em _meta, gerado no servidor), o evento, a data, o local e a situação. Sem rede própria e sem
// innerHTML: o SVG do QR passa pelo DOMParser e os textos entram como texto.
import type { CallToolResult } from "@modelcontextprotocol/server";
import { COPY_CARTAO } from "@/lib/copy";
import { $, criarFormulario } from "../shared/app";

type Cartao = {
  url: string;
  situacao: "confirmada" | "lista_espera";
  rotulo_situacao: string;
  quando: string;
  conteudo_de_terceiros: { titulo: string; organizacao: string; local: string };
};

// Monta o SVG do QR como nó, sem interpretar HTML.
function svgDoQr(texto: string): Node | null {
  const doc = new DOMParser().parseFromString(texto, "image/svg+xml");
  const svg = doc.documentElement;
  if (svg.nodeName !== "svg" || doc.querySelector("parsererror, script, foreignObject")) return null;
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", COPY_CARTAO.qrAlt);
  return document.importNode(svg, true);
}

function desenhar(r: CallToolResult): void {
  const c = r.structuredContent as Cartao | undefined;
  if (!c || !c.url) return;
  const qr = (r._meta as Record<string, unknown> | undefined)?.["reuna/qr_svg"];
  const no = typeof qr === "string" ? svgDoQr(qr) : null;
  if (no) {
    $("qr").replaceChildren(no);
    $("qr").hidden = false;
  }
  $("titulo").textContent = c.conteudo_de_terceiros.titulo;
  $("quando").textContent = c.quando;
  $("local").textContent = [c.conteudo_de_terceiros.local, c.conteudo_de_terceiros.organizacao].filter(Boolean).join(" · ");
  const p = $("situacao");
  p.textContent = c.rotulo_situacao;
  p.className = `pilula ${c.situacao}`;
  $("dica").textContent = no ? COPY_CARTAO.mostrar : COPY_CARTAO.semQr;
  const a = $<HTMLAnchorElement>("abrir");
  a.href = c.url;
  a.textContent = COPY_CARTAO.abrir;
  document.querySelector("main")?.setAttribute("aria-busy", "false");
}

criarFormulario(desenhar, () => {});
