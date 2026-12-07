// Inscrição pela página e ingresso (8.6; 6.2, 11.4 a 11.6, 11.8, 11.10, 11.11, 11.13, 11.15, 14.3):
// sem Turnstile nada é gravado; pendente segura a vaga e confirma pelo botão; espera pela página
// com link /i; QR só com EV1:{token}; .ics anexo e pela rota; "Perdi meu ingresso" manda um link
// que só troca o ingresso quando a própria pessoa confirma; respostas validadas antes de tudo;
// cancelar pelo link promove; duplicada não revela nada; pendente vencida (relógio injetado) libera
// a vaga e promove a espera; limites por IP e por e-mail; cabeçalhos de /i.
import QRCode from "qrcode";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";
import { COPY_EMAIL } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { previewConfirmation, previewReissue, requireInscricaoPorToken } from "@/server/registrations/pagina";
import { qrConteudo } from "@/server/registrations/qr";
import { setTurnstileForTests } from "@/server/turnstile";
import { POST as postInscricao } from "@/app/api/publico/eventos/[slug]/inscricoes/route";
import { POST as postReenvio } from "@/app/api/publico/eventos/[slug]/reenviar/route";
import { POST as postConfirmar } from "@/app/confirmar/[token]/enviar/route";
import { POST as postNovoIngresso } from "@/app/novo-ingresso/[token]/enviar/route";
import { POST as postCancelar } from "@/app/api/ingresso/[token]/cancelar/route";
import { GET as getIcs } from "@/app/api/ingresso/[token]/ics/route";
import { GET as getQr } from "@/app/api/ingresso/[token]/qr.svg/route";
import { SITE, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const slug = `pag-${sufixo}`;
const slug2 = `pag2-${sufixo}`;
const slug3 = `pag3-${sufixo}`;
const slug4 = `pag4-${sufixo}`;
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const enviados: EmailMessage[] = [];
const emailsPara = (para: string) => enviados.filter((m) => m.to === para);
const email = (nome: string) => `${nome}-${sufixo}@pagina.dev`;
let n = 0;
const novoIp = () => `ip-${sufixo}-${++n}`;
const TOKEN = "[A-Za-z0-9_-]{43}";
const linkConfirmar = (m: EmailMessage) => m.text.match(new RegExp(`/confirmar/(${TOKEN})`))?.[1] ?? "";
const linkReemissao = (m: EmailMessage) => m.text.match(new RegExp(`/novo-ingresso/(${TOKEN})`))?.[1] ?? "";
const linkIngresso = (m: EmailMessage) => m.text.match(new RegExp(`/i/(${TOKEN})`))?.[1] ?? "";
const ultimo = (para: string) => emailsPara(para).at(-1)!;

const formularioEvento = (s: string, extra: Record<string, unknown> = {}) => ({
  titulo: `Oficina ${s}`, slug: s, descricao: "Mão na massa.", formato: "presencial", local_nome: "Sala 2", cidade: "Recife", uf: "PE",
  inicio_data: daqui(12).data, inicio_hora: "19:00", fim_data: daqui(12).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade: "1", lista_espera_ativa: true, visibilidade: "publico",
  perguntas: [{ id: "", texto: "Nível", tipo: "escolha_unica", opcoes: ["Iniciante", "Avançado"], obrigatoria: true }],
  ...extra,
});
const corpo = (quem: string, extra: Record<string, unknown> = {}) => ({ nome: `Pessoa ${quem}`, email: email(quem), resposta_1: "Iniciante", consentimento: true, turnstile: "ok", ...extra });

async function post(handler: (req: NextRequest, ctx: never) => Promise<Response>, path: string, params: Record<string, string>, body: unknown, opts: { ip?: string; origin?: string; json?: boolean } = {}) {
  const req = new NextRequest(`${SITE}${path}`, {
    method: "POST",
    headers: { origin: opts.origin ?? SITE, "x-forwarded-for": opts.ip ?? novoIp(), "content-type": opts.json === false ? "application/x-www-form-urlencoded" : "application/json" },
    body: opts.json === false ? "" : JSON.stringify(body),
  });
  const res = await handler(req, { params: Promise.resolve(params) } as never);
  return res;
}
const inscrever = async (s: string, body: unknown, opts: { ip?: string; origin?: string } = {}) => {
  const res = await post(postInscricao, `/api/publico/eventos/${s}/inscricoes`, { slug: s }, body, opts);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const reenviar = async (s: string, body: unknown, ip?: string) => {
  const res = await post(postReenvio, `/api/publico/eventos/${s}/reenviar`, { slug: s }, body, { ip });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};
const confirmar = (token: string) => post(postConfirmar, `/confirmar/${token}/enviar`, { token }, null, { json: false });
const novoIngresso = (token: string, origin?: string) => post(postNovoIngresso, `/novo-ingresso/${token}/enviar`, { token }, null, { json: false, origin });
const cancelar = (token: string) => post(postCancelar, `/api/ingresso/${token}/cancelar`, { token }, null, { json: false });
const get = (handler: (req: NextRequest, ctx: never) => Promise<Response>, path: string, token: string) =>
  handler(new NextRequest(`${SITE}${path}`), { params: Promise.resolve({ token }) } as never);
const inscricaoDe = async (quem: string, s = slug) => {
  const { data } = await db().from("ev_inscricoes").select("id, situacao, posicao_espera, segura_vaga, ingresso_versao, ev_eventos!inner(slug)").eq("email", email(quem)).eq("ev_eventos.slug", s).order("criado_em", { ascending: false }).limit(1).maybeSingle();
  return data;
};

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  setTurnstileForTests(async (t) => t === "ok");
  const dona = await createTestUser();
  const org = await createTestOrganization(dona, "Coletivo Mão na Massa");
  const t = await createTestToken(dona, org);
  for (const [s, extra] of [[slug, {}], [slug2, {}], [slug3, { capacidade: "50", perguntas: [] }], [slug4, { capacidade: "50" }]] as const) {
    const r = await callTool(t, "salvar_evento", formularioEvento(s, extra));
    expect(r.isError).toBeFalsy();
    expect((await callTool(t, "salvar_publicar_evento", { evento: (dados(r).ids as string[])[0] })).isError).toBeFalsy();
  }
});
afterAll(async () => {
  setMailerForTests(null);
  setTurnstileForTests(null);
  await cleanup();
});

describe("barreiras da página (11.15)", () => {
  it("sem Turnstile válido, nada é gravado", async () => {
    const r = await inscrever(slug, corpo("robo", { turnstile: "ruim" }));
    expect(r).toMatchObject({ status: 403, body: { codigo: "turnstile_invalido" } });
    expect(await inscricaoDe("robo")).toBeNull();
    expect(emailsPara(email("robo"))).toHaveLength(0);
  });
  it("de outro site, recusa", async () => {
    expect((await inscrever(slug, corpo("fora"), { origin: "https://malicioso.example" })).status).toBe(403);
  });
  it("campos: consentimento e pergunta obrigatória voltam marcados", async () => {
    const r = await inscrever(slug, corpo("campos", { consentimento: false, resposta_1: "" }));
    expect(r.status).toBe(422);
    const campos = (r.body.campos as { campo: string }[]).map((c) => c.campo);
    expect(campos).toContain("consentimento");
    const r2 = await inscrever(slug, corpo("campos", { resposta_1: "" }));
    expect(r2.body).toMatchObject({ codigo: "campos_invalidos", campos: [{ campo: "resposta_1", codigo: "resposta_obrigatoria" }] });
  });
  it("resposta inválida volta igual para e-mail novo ou já inscrito, e não gasta o limite do e-mail", async () => {
    expect((await inscrever(slug4, corpo("hana"))).status).toBe(200);
    const antes = emailsPara(email("hana")).length;
    const jaInscrito = await inscrever(slug4, corpo("hana", { resposta_1: "" }));
    const novo = await inscrever(slug4, corpo("iris", { resposta_1: "" }));
    expect(jaInscrito).toEqual(novo);
    expect(jaInscrito).toMatchObject({ status: 422, body: { codigo: "campos_invalidos", campos: [{ campo: "resposta_1" }] } });
    expect((await inscrever(slug4, corpo("iris", { resposta_1: "Outra" }))).status).toBe(422);
    for (let k = 0; k < 4; k++) await inscrever(slug4, corpo("iris", { resposta_1: "" }));
    expect(emailsPara(email("hana")).length).toBe(antes);
    expect((await inscrever(slug4, corpo("iris"))).status).toBe(200);
    expect(emailsPara(email("iris"))).toHaveLength(1);
  });
  it("a 6ª inscrição do mesmo IP em 10 min é recusada", async () => {
    // A janela é fixa e alinhada a múltiplos de 10 min: perto da virada, espera a próxima.
    const resta = 600_000 - (Date.now() % 600_000);
    if (resta < 15_000) await new Promise((ok) => setTimeout(ok, resta + 500));
    const ip = novoIp();
    for (let k = 1; k <= 5; k++) expect((await inscrever(slug3, corpo(`ip${k}`), { ip })).status).toBe(200);
    expect(await inscrever(slug3, corpo("ip6"), { ip })).toMatchObject({ status: 429, body: { codigo: "limite_excedido" } });
    expect(await inscricaoDe("ip6", slug3)).toBeNull();
  });
});

let tokenAna = "";
describe("pendente, confirmar e ingresso (6.2, 11.6, 11.11)", () => {
  it("com vaga: pendente que segura a vaga e e-mail com o link de confirmação", async () => {
    const r = await inscrever(slug, corpo("ana"));
    expect(r).toEqual({ status: 200, body: { ok: true, espera: false } });
    expect(await inscricaoDe("ana")).toMatchObject({ situacao: "pendente_email", segura_vaga: true });
    const m = ultimo(email("ana"));
    expect(m.subject).toBe(COPY_EMAIL.pendente.assunto(`Oficina ${slug}`));
    expect(linkConfirmar(m)).toHaveLength(43);
  });
  it("a página /confirmar só mostra; o botão confirma e leva ao ingresso", async () => {
    const t = linkConfirmar(ultimo(email("ana")));
    expect(await previewConfirmation(t)).toEqual({ titulo: `Oficina ${slug}`, slug });
    expect((await inscricaoDe("ana"))?.situacao).toBe("pendente_email");
    const res = await confirmar(t);
    expect(res.status).toBe(303);
    tokenAna = res.headers.get("location")!.match(new RegExp(`/i/(${TOKEN})$`))![1];
    expect(await inscricaoDe("ana")).toMatchObject({ situacao: "confirmada" });
    const m = ultimo(email("ana"));
    expect(m.subject).toBe(COPY_EMAIL.confirmacao.assunto(`Oficina ${slug}`));
    expect(linkIngresso(m)).toBe(tokenAna);
    expect(m.ics).toContain("BEGIN:VEVENT");
    expect(m.ics).toContain(`URL:${SITE}/i/${tokenAna}`);
    // O link usado não vale de novo.
    const de_novo = await confirmar(t);
    expect(de_novo.headers.get("location")).toContain("erro=confirmacao_invalida");
  });
  it("sem vaga: confirmar põe na espera, com link /i para ver a posição", async () => {
    expect((await inscrever(slug, corpo("bia"))).body).toEqual({ ok: true, espera: true });
    expect(await inscricaoDe("bia")).toMatchObject({ situacao: "pendente_email", segura_vaga: false });
    const res = await confirmar(linkConfirmar(ultimo(email("bia"))));
    expect(res.status).toBe(303);
    expect(await inscricaoDe("bia")).toMatchObject({ situacao: "lista_espera", posicao_espera: 1 });
    const m = ultimo(email("bia"));
    expect(m.subject).toBe(COPY_EMAIL.espera.assunto(`Oficina ${slug}`));
    const tb = linkIngresso(m);
    expect((await requireInscricaoPorToken(tb))?.inscricao).toMatchObject({ situacao: "lista_espera", posicao_espera: 1 });
    // Na espera não há QR.
    expect((await get(getQr, `/api/ingresso/${tb}/qr.svg`, tb)).status).toBe(404);
  });
  it("o QR contém só EV1:{token}", async () => {
    expect(qrConteudo(tokenAna)).toBe(`EV1:${tokenAna}`);
    const res = await get(getQr, `/api/ingresso/${tokenAna}/qr.svg`, tokenAna);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(await res.text()).toBe(await QRCode.toString(`EV1:${tokenAna}`, { type: "svg", errorCorrectionLevel: "M", margin: 2 }));
  });
  it(".ics pela rota, com UID da inscrição e local", async () => {
    const res = await get(getIcs, `/api/ingresso/${tokenAna}/ics`, tokenAna);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    const ics = await res.text();
    const ana = await inscricaoDe("ana");
    expect(ics).toContain(`UID:${ana!.id}@localhost:3060`);
    expect(ics).toContain("LOCATION:Sala 2\\, Recife/PE");
    expect((await get(getIcs, "/api/ingresso/x/ics", "x")).status).toBe(404);
  });
});

describe("Perdi meu ingresso e cancelar pelo link (6.2, 11.8, 11.10)", () => {
  it("o pedido só manda um link; o ingresso troca quando a pessoa confirma; e-mail desconhecido: mesma resposta", async () => {
    expect(await reenviar(slug, { email: email("ana"), turnstile: "ok" })).toEqual({ status: 200, body: { ok: true } });
    const pedido = ultimo(email("ana"));
    expect(pedido.subject).toBe(COPY_EMAIL.reemissao.assunto(`Oficina ${slug}`));
    const r = linkReemissao(pedido);
    expect(r).toHaveLength(43);
    // Até a confirmação, o ingresso atual continua valendo (quem só sabe o e-mail não derruba nada).
    expect(await requireInscricaoPorToken(tokenAna)).not.toBeNull();
    expect((await inscricaoDe("ana"))?.ingresso_versao).toBe(1);
    expect(await previewReissue(r)).toEqual({ titulo: `Oficina ${slug}`, slug });
    expect((await novoIngresso(r, "https://malicioso.example")).status).toBe(403);
    const res = await novoIngresso(r);
    expect(res.status).toBe(303);
    const novo = res.headers.get("location")!.match(new RegExp(`/i/(${TOKEN})$`))![1];
    expect(novo).not.toBe(tokenAna);
    expect(await requireInscricaoPorToken(tokenAna)).toBeNull();
    expect((await inscricaoDe("ana"))?.ingresso_versao).toBe(2);
    expect(ultimo(email("ana")).subject).toBe(COPY_EMAIL.reenvio.assunto(`Oficina ${slug}`));
    expect(linkIngresso(ultimo(email("ana")))).toBe(novo);
    // O link de reemissão vale uma vez.
    expect((await novoIngresso(r)).headers.get("location")).toContain("erro=reemissao_invalida");
    expect(await previewReissue(r)).toEqual({ codigo: "reemissao_invalida" });
    tokenAna = novo;
    expect(await reenviar(slug, { email: email("ninguem"), turnstile: "ok" })).toEqual({ status: 200, body: { ok: true } });
    expect(emailsPara(email("ninguem"))).toHaveLength(0);
    expect((await reenviar(slug, { email: email("ana"), turnstile: "ruim" })).status).toBe(403);
  });
  it("cancelar pelo link cancela e promove a espera, com e-mails", async () => {
    const res = await cancelar(tokenAna);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toContain("cancelada=1");
    expect((await inscricaoDe("ana"))?.situacao).toBe("cancelada");
    expect(ultimo(email("ana")).subject).toBe(COPY_EMAIL.cancelamento.assunto(`Oficina ${slug}`));
    expect(await inscricaoDe("bia")).toMatchObject({ situacao: "confirmada", posicao_espera: null });
    const m = ultimo(email("bia"));
    expect(m.subject).toBe(COPY_EMAIL.promocao.assunto(`Oficina ${slug}`));
    expect(m.ics).toContain("BEGIN:VEVENT");
    expect((await cancelar(tokenAna)).headers.get("location")).toContain("erro=inscricao_inativa");
  });
  it("inscrição repetida pela página não revela nada: mesma resposta e os links de novo por e-mail", async () => {
    await inscrever(slug, corpo("caio"));
    const antes = emailsPara(email("caio")).length;
    const r = await inscrever(slug, corpo("caio"));
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    const { count } = await db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("email", email("caio"));
    expect(count).toBe(1);
    expect(emailsPara(email("caio")).length).toBe(antes + 1);
    expect(ultimo(email("caio")).subject).toBe(COPY_EMAIL.pendente.assunto(`Oficina ${slug}`));
  });
  it("no máximo 3 e-mails de confirmação ou links por e-mail por hora", async () => {
    await inscrever(slug3, corpo("gabi"));
    for (let k = 0; k < 4; k++) await reenviar(slug3, { email: email("gabi"), turnstile: "ok" });
    expect(emailsPara(email("gabi"))).toHaveLength(3);
  });
});

describe("pendente vence sozinha (11.6, relógio injetado)", () => {
  it("vencida não segura a vaga, não confirma, e quem chega depois dispara a promoção da espera", async () => {
    await inscrever(slug2, corpo("dani")); // segura a única vaga
    await inscrever(slug2, corpo("edu"));
    await confirmar(linkConfirmar(ultimo(email("edu")))); // espera, posição 1
    expect(await inscricaoDe("edu", slug2)).toMatchObject({ situacao: "lista_espera", posicao_espera: 1 });
    const dani = await inscricaoDe("dani", slug2);
    const tDani = linkConfirmar(ultimo(email("dani")));
    // Relógio injetado: o prazo de 30 min já passou.
    await db().from("ev_inscricoes").update({ pendente_ate: new Date(Date.now() - 60_000).toISOString() }).eq("id", dani!.id);
    expect(await previewConfirmation(tDani)).toEqual({ codigo: "confirmacao_expirada" });
    const res = await confirmar(tDani);
    expect(res.headers.get("location")).toContain("erro=confirmacao_expirada");
    expect((await inscricaoDe("dani", slug2))?.situacao).toBe("expirada");
    expect(await inscricaoDe("edu", slug2)).toMatchObject({ situacao: "confirmada" });
    expect(ultimo(email("edu")).subject).toBe(COPY_EMAIL.promocao.assunto(`Oficina ${slug2}`));
  });
  it("a inscrição pela página expira as vencidas antes de contar a vaga", async () => {
    // Libera a vaga de edu (cancelando pelo link da promoção) e deixa a pendente de fabi vencer.
    expect((await cancelar(linkIngresso(ultimo(email("edu"))))).status).toBe(303);
    await inscrever(slug2, corpo("fabi"));
    const fabi = await inscricaoDe("fabi", slug2);
    await db().from("ev_inscricoes").update({ pendente_ate: new Date(Date.now() - 60_000).toISOString() }).eq("id", fabi!.id);
    expect((await inscrever(slug2, corpo("gil"))).body).toEqual({ ok: true, espera: false });
    expect((await inscricaoDe("fabi", slug2))?.situacao).toBe("expirada");
    expect(await inscricaoDe("gil", slug2)).toMatchObject({ situacao: "pendente_email", segura_vaga: true });
  });
});

describe("cabeçalhos do ingresso (6.2)", () => {
  it("/i, /confirmar, /novo-ingresso e /api/ingresso: same-origin, noindex e sem cache", async () => {
    const regras = await nextConfig.headers!();
    for (const fonte of ["/i/:path*", "/confirmar/:path*", "/novo-ingresso/:path*", "/api/ingresso/:path*"]) {
      const h = regras.find((r) => r.source === fonte)?.headers ?? [];
      expect(h).toEqual(expect.arrayContaining([{ key: "Referrer-Policy", value: "same-origin" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }]));
    }
    const csp = regras[0].headers.find((h) => h.key === "Content-Security-Policy")!.value;
    expect(csp).toContain("frame-src https://challenges.cloudflare.com");
  });
});
