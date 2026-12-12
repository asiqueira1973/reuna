// Site institucional (8.11; seções 10.1, 17 e 20): cada página renderiza dentro do layout, é
// indexável e tem a canônica; o rodapé leva a privacidade, termos, conectar e código; o endereço do
// conector é o desta instância; as legais usam quem opera vindo das variáveis (nunca escrito à mão)
// e avisam que são modelo sem elas; o sitemap traz as páginas do site.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Metadata } from "next";
import { COPY_SITE, URL_CODIGO } from "@/lib/copy";
// As fontes do Google só existem no build do Next: no teste, só a variável CSS.
vi.mock("next/font/google", () => ({ Geist: () => ({ variable: "g" }), Inter: () => ({ variable: "i" }), Geist_Mono: () => ({ variable: "m" }) }));
// O sitemap usa o cache do Next e o banco: aqui, só a lista fixa do site importa.
vi.mock("next/cache", () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock("@/server/events/events", () => ({ listSitemapEntries: async () => ({ eventos: [], organizacoes: [] }) }));
const { default: SiteLayout } = await import("@/app/(site)/layout");
const inicio = await import("@/app/(site)/page");
const conectar = await import("@/app/(site)/docs/conectar/page");
const privacidade = await import("@/app/(site)/privacidade/page");
const termos = await import("@/app/(site)/termos/page");
const { default: robots } = await import("@/app/robots");
const { default: sitemap } = await import("@/app/sitemap");

type Pagina = { metadata: Metadata; default: () => React.ReactElement };
const PAGINAS: [string, Pagina][] = [
  ["/", inicio],
  ["/docs/conectar", conectar],
  ["/privacidade", privacidade],
  ["/termos", termos],
];

const html = (p: Pagina) => renderToStaticMarkup(createElement(p.default));
const comLayout = (p: Pagina) => renderToStaticMarkup(createElement(SiteLayout, null, createElement(p.default)));
// O HTML escapa aspas e apóstrofos; compara com o texto escapado do mesmo jeito.
const esc = (t: string) => renderToStaticMarkup(createElement("p", null, t)).slice(3, -4);
const ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ENV };
});

describe("site institucional (8.11)", () => {
  it.each(PAGINAS)("%s renderiza no layout, é indexável e tem canônica", (rota, p) => {
    expect(p.metadata.robots).toMatchObject({ index: true, follow: true });
    expect((p.metadata.alternates as { canonical: string }).canonical).toBe(rota);
    const h = comLayout(p);
    expect(h).toContain("<h1");
    for (const href of ["/privacidade", "/termos", "/docs/conectar", URL_CODIGO]) expect(h).toContain(`href="${href}"`);
  });

  it("a inicial tem a abertura, o formulário no chat, o ingresso com QR, os pedidos e o endereço do conector", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://reuna.exemplo";
    const h = html(inicio);
    const c = COPY_SITE.inicio;
    for (const l of c.titulo) expect(h).toContain(esc(l));
    expect(h).toContain(esc(c.conversa.botao));
    expect(h).toContain(esc(c.fluxo.mensagem.botao));
    expect(h).toContain(esc(c.fluxo.checkin.faixa));
    expect(h).toMatch(/<svg[^>]*aria-label="QR de exemplo/);
    for (const g of c.pecaAssim.grupos) for (const p of g.perguntas) expect(h).toContain(esc(p));
    expect(h).toContain("https://reuna.exemplo/mcp");
    expect(h).toContain(esc(c.naoFaz.titulo));
    expect(h).toContain(esc(c.kicker));
    for (const a of c.assistentes) expect(h).toContain(`<li>${a}</li>`);
    for (const t of c.tipos.itens) expect(h).toContain(esc(t.titulo));
  });

  it("como conectar traz o endereço desta instância nos quatro clientes e o caminho sem formulário", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://reuna.exemplo";
    const h = html(conectar);
    for (const t of ["No Claude", "No ChatGPT", "No Grok", "No Claude Code", "Sem formulários no chat", "Sem IA"]) expect(h).toContain(t);
    expect(h.match(/https:\/\/reuna\.exemplo\/mcp/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it("legais sem quem opera: aviso de modelo e \"quem hospeda esta instância\"", () => {
    delete process.env.OPERADOR_NOME;
    delete process.env.OPERADOR_CONTATO;
    delete process.env.ADMIN_EMAIL;
    for (const p of [privacidade, termos]) {
      const h = html(p);
      expect(h).toContain(esc(COPY_SITE.legal.modelo));
      expect(h).toContain("quem hospeda esta instância");
    }
    expect(comLayout(inicio)).not.toContain("Operado por");
  });

  it("legais com quem opera: nome e contato das variáveis, sem aviso de modelo; rodapé com o operador", () => {
    process.env.OPERADOR_NOME = "Operadora Exemplo Ltda";
    process.env.OPERADOR_CONTATO = "privacidade@exemplo.com";
    for (const p of [privacidade, termos]) {
      const h = html(p);
      expect(h).toContain("Operadora Exemplo Ltda");
      expect(h).toContain("privacidade@exemplo.com");
      expect(h).not.toContain(esc(COPY_SITE.legal.modelo));
    }
    expect(comLayout(inicio)).toContain("Operado por Operadora Exemplo Ltda");
  });

  it("sem OPERADOR_CONTATO, o contato é o ADMIN_EMAIL", () => {
    process.env.OPERADOR_NOME = "Operadora Exemplo Ltda";
    delete process.env.OPERADOR_CONTATO;
    process.env.ADMIN_EMAIL = "admin@exemplo.com";
    expect(html(privacidade)).toContain("admin@exemplo.com");
  });

  it("o sitemap traz a inicial, como conectar e as legais", async () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://reuna.exemplo";
    const urls = (await sitemap()).map((x) => x.url);
    for (const p of ["/", "/docs/conectar", "/privacidade", "/termos"]) expect(urls).toContain(`https://reuna.exemplo${p}`);
  });

  it("robots libera as páginas do site", () => {
    const r = robots();
    const regra = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(regra.allow).toBe("/");
    for (const p of ["/docs", "/privacidade", "/termos"]) expect(regra.disallow).not.toContain(p);
  });
});
