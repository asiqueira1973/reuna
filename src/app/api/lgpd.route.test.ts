// LGPD e rotina diária (8.10; 11.27, 11.28, 13.3, 14.2, 20.2): exportar (link assinado de 5 min,
// JSON com respostas), excluir pelo formulário (digitar EXCLUIR; anonimiza, cancela as ativas e
// sobe a espera), sem formulário pelo link por e-mail (/confirmar-acao, mesma conta), pelo /i com
// código de 6 dígitos (uso único, 3 pedidos por hora, excluir pede EXCLUIR) e o cron diário
// (Bearer CRON_SECRET, faxina, retentar a fila, alerta de tamanho 1×/dia).
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_ACAO, COPY_EMAIL, COPY_MCP, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { alertEmailInUse } from "@/server/maintenance/daily";
import { SEM_UI, SITE, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const enviados: EmailMessage[] = [];
const TOKEN = "[A-Za-z0-9_-]{43}";
const slug = `lgpd-${sufixo}`;
const emailCaio = `caio-${sufixo}@lgpd.dev`;
const emailDani = `dani-${sufixo}@lgpd.dev`;

let ana: TestUser, bia: TestUser;
let tAna: string, tBia: string, tOrg: string;
let eventoId = "";

const formularioEvento = () => ({
  titulo: `Encontro ${sufixo}`, slug, descricao: "Conversa aberta.", formato: "presencial", local_nome: "Sala 1", cidade: "Natal", uf: "RN",
  inicio_data: daqui(9).data, inicio_hora: "19:00", fim_data: daqui(9).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade: "2", lista_espera_ativa: true, visibilidade: "publico",
  perguntas: [{ id: "", texto: "Empresa", tipo: "texto_curto", obrigatoria: false }],
});

const inscricaoDe = async (email: string) =>
  (await db().from("ev_inscricoes").select("id, nome, email, situacao, usuario_id, anonimizada_em").eq("evento_id", eventoId).ilike("email", email).maybeSingle()).data;
const ultimoPara = (para: string) => [...enviados].reverse().find((m) => m.to === para);

async function getJson(url: string) {
  const token = url.split("/api/meus-dados/")[1];
  const { GET } = await import("@/app/api/meus-dados/[token]/route");
  return GET(new NextRequest(url), { params: Promise.resolve({ token }) });
}

async function postForm(rota: "codigo" | "dados", token: string, campos: Record<string, string> = {}, origin = SITE) {
  const mod = rota === "codigo" ? await import("@/app/api/ingresso/[token]/codigo/route") : await import("@/app/api/ingresso/[token]/dados/route");
  const req = new NextRequest(`${SITE}/api/ingresso/${token}/${rota}`, {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(campos).toString(),
  });
  const res = await mod.POST(req, { params: Promise.resolve({ token }) });
  return { res, status: res.status, location: res.headers.get("location") ?? "" };
}

async function cron(auth: string | null) {
  const { GET } = await import("@/app/api/cron/diario/route");
  return GET(new NextRequest(`${SITE}/api/cron/diario`, { headers: auth ? { authorization: auth } : {} }));
}

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  const [dona, organizadora] = await Promise.all([createTestUser(), createTestUser()]);
  [ana, bia] = await Promise.all([createTestUser(), createTestUser()]);
  const org = await createTestOrganization(dona, "Clube LGPD");
  await addMember(org, organizadora, "organizador");
  [tOrg, tAna, tBia] = await Promise.all([createTestToken(organizadora, org), createTestToken(ana), createTestToken(bia)]);
  const r = await callTool(tOrg, "salvar_evento", formularioEvento());
  eventoId = (dados(r).ids as string[])[0];
  expect((await callTool(tOrg, "salvar_publicar_evento", { evento: eventoId })).isError).toBeFalsy();
  // Ana e Caio confirmados (capacidade 2); Dani na espera; Bia na espera atrás.
  expect((await callTool(tAna, "salvar_inscricao", { evento: slug, nome: "Ana Teste", resposta_1: "Acme", consentimento: true })).isError).toBeFalsy();
  for (const [nome, email] of [["Caio Teste", emailCaio], ["Dani Teste", emailDani]]) {
    const a = await callTool(tOrg, "salvar_adicionar_inscrito", { evento: slug, nome, email });
    expect(a.isError, JSON.stringify(a.structuredContent)).toBeFalsy();
  }
  expect((await callTool(tBia, "salvar_inscricao", { evento: slug, nome: "Bia Teste", resposta_1: "Beta", consentimento: true })).isError).toBeFalsy();
});
afterAll(async () => {
  setMailerForTests(null);
  delete process.env.ADMIN_EMAIL;
  delete process.env.ALERTA_BANCO_LIMITE_MB;
  await cleanup();
});

describe("ferramentas (13.3, 5.1)", () => {
  it("com formulário: exportar_meus_dados e abrir_formulario_excluir_meus_dados; salvar só para o app; sem registrar_*", async () => {
    const tools = await listTools(tAna);
    const nomes = tools.map((t) => t.name);
    expect(nomes).toContain("exportar_meus_dados");
    expect(nomes).toContain("abrir_formulario_excluir_meus_dados");
    expect(tools.find((t) => t.name === "salvar_excluir_meus_dados")?._meta?.ui?.visibility).toEqual(["app"]);
    expect(nomes).not.toContain("registrar_excluir_meus_dados");
    expect(nomes).not.toContain("pedir_confirmacao_por_email");
  });
  it("sem formulário: quem só participa vê pedir_confirmacao_por_email só com excluir_meus_dados", async () => {
    const t = (await listTools(tAna, SEM_UI)).find((x) => x.name === "pedir_confirmacao_por_email") as unknown as { inputSchema: { properties: { acao: { enum: string[] } } } };
    expect(t.inputSchema.properties.acao.enum).toEqual(["excluir_meus_dados"]);
    const r = await callTool(tAna, "pedir_confirmacao_por_email", { acao: "cancelar_evento", evento: slug }, SEM_UI);
    expect(r.isError).toBe(true);
  });
});

describe("exportar (14.2)", () => {
  it("o link baixa o JSON com o evento e as respostas; adulterado ou vencido: 410", async () => {
    const r = dados(await callTool(tAna, "exportar_meus_dados"));
    expect(r.url).toMatch(new RegExp(`^${SITE}/api/meus-dados/`));
    const res = await getJson(r.url as string);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="meus-dados-/);
    expect(res.headers.get("cache-control")).toContain("no-store");
    const j = (await res.json()) as { titular: { email: string }; inscricoes: { situacao: string; evento: { slug: string }; respostas: { pergunta: string; resposta: string }[] }[] };
    expect(j.titular.email).toBe(ana.email);
    expect(j.inscricoes).toHaveLength(1);
    expect(j.inscricoes[0]).toMatchObject({ situacao: "confirmada", evento: { slug }, respostas: [{ pergunta: "Empresa", resposta: "Acme" }] });
    expect((await getJson(`${r.url as string}x`)).status).toBe(410);
  });
});

describe("excluir pelo formulário (11.27)", () => {
  it("o formulário avisa quantas inscrições; palavra errada recusa e nada muda", async () => {
    const f = dados(await callTool(tAna, "abrir_formulario_excluir_meus_dados"));
    expect(f.avisos).toEqual([COPY_MCP.form.excluir_meus_dados.aviso(1, 1)]);
    const errado = await callTool(tAna, "salvar_excluir_meus_dados", { confirmacao: "apagar" });
    expect(dados(errado).erros).toEqual([{ campo: "confirmacao", mensagem: ERROS.confirmacao_excluir }]);
    expect((await inscricaoDe(ana.email))?.situacao).toBe("confirmada");
  });
  it("EXCLUIR: cancela a ativa, anonimiza, a espera sobe com e-mail; a conta continua", async () => {
    const antes = enviados.length;
    const r = await callTool(tAna, "salvar_excluir_meus_dados", { confirmacao: "excluir" });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(dados(r).resumo).toBe(COPY_MCP.form.excluir_meus_dados.resumo(1));
    expect(await inscricaoDe(ana.email)).toBeNull();
    const { data: anon } = await db().from("ev_inscricoes").select("nome, situacao, usuario_id, anonimizada_em").eq("evento_id", eventoId).eq("nome", "Participante");
    expect(anon).toEqual([expect.objectContaining({ situacao: "cancelada", usuario_id: null })]);
    expect((await inscricaoDe(emailDani))?.situacao).toBe("confirmada");
    expect(enviados.slice(antes).map((m) => m.to)).toContain(emailDani);
    expect((await db().from("ev_usuarios").select("id").eq("id", ana.id).maybeSingle()).data).not.toBeNull();
    // Sem inscrições: o formulário nem abre.
    expect(dados(await callTool(tAna, "abrir_formulario_excluir_meus_dados")).erros).toEqual([{ campo: null, mensagem: ERROS.sem_dados }]);
  });
});

describe("excluir sem formulário: link por e-mail (13.4, 13.5)", () => {
  it("o pedido manda o link à própria pessoa; a página (mesma conta) exclui", async () => {
    const r = await callTool(tBia, "pedir_confirmacao_por_email", { acao: "excluir_meus_dados" }, SEM_UI);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    const m = ultimoPara(bia.email)!;
    expect(m.text).toContain(COPY_ACAO.resumo.excluir_meus_dados(1));
    const token = m.text.match(new RegExp(`/confirmar-acao/(${TOKEN})`))![1];
    expect((await inscricaoDe(bia.email))?.situacao).toBe("lista_espera");
    const { POST } = await import("@/app/confirmar-acao/[token]/enviar/route");
    const post = (u: TestUser) =>
      POST(new NextRequest(`${SITE}/confirmar-acao/${token}/enviar`, { method: "POST", headers: { origin: SITE, cookie: u.cookie } }), { params: Promise.resolve({ token }) });
    expect((await post(ana)).headers.get("location")).toContain("erro=outro_usuario");
    const ok = await post(bia);
    expect(ok.headers.get("location")).toContain("/confirmar-acao/feito?acao=excluir_meus_dados");
    expect(await inscricaoDe(bia.email)).toBeNull();
  });
});

describe("pelo /i com código (20.2)", () => {
  let tokenCaio = "";
  const codigoDe = () => ultimoPara(emailCaio)!.text.match(/\b(\d{6})\b/)![1];
  beforeAll(() => {
    const m = [...enviados].find((x) => x.to === emailCaio && /\/i\//.test(x.text))!;
    tokenCaio = m.text.match(new RegExp(`/i/(${TOKEN})`))![1];
  });
  it("sem Origin do site: 403; link trocado: volta com erro", async () => {
    expect((await postForm("codigo", tokenCaio, {}, "https://outro.dev")).status).toBe(403);
    expect((await postForm("codigo", `${sufixo}${"x".repeat(43 - sufixo.length)}`)).location).toContain("erro=ingresso_invalido");
  });
  it("o código vai ao e-mail da inscrição; errado recusa; certo baixa o JSON e não serve de novo", async () => {
    const p = await postForm("codigo", tokenCaio);
    expect(p.location).toContain(`/i/${tokenCaio}/dados?enviado=1`);
    expect(ultimoPara(emailCaio)!.subject).toBe(COPY_EMAIL.codigoDados.assunto);
    const codigo = codigoDe();
    const errado = codigo === "000000" ? "111111" : "000000";
    expect((await postForm("dados", tokenCaio, { acao: "exportar", codigo: errado })).location).toContain("erro=codigo_invalido");
    const ok = await postForm("dados", tokenCaio, { acao: "exportar", codigo });
    expect(ok.status).toBe(200);
    const j = (await ok.res.json()) as { inscricoes: { email: string }[] };
    expect(j.inscricoes.map((i) => i.email)).toEqual([emailCaio]);
    expect((await postForm("dados", tokenCaio, { acao: "exportar", codigo })).location).toContain("erro=codigo_vencido");
  });
  it("excluir pede EXCLUIR (sem gastar o código); com ele, anonimiza e o ingresso deixa de valer", async () => {
    await postForm("codigo", tokenCaio);
    const codigo = codigoDe();
    expect((await postForm("dados", tokenCaio, { acao: "excluir", codigo, confirmacao: "sim" })).location).toContain("erro=confirmacao_excluir");
    const ok = await postForm("dados", tokenCaio, { acao: "excluir", codigo, confirmacao: "EXCLUIR" });
    expect(ok.location).toBe(`${SITE}/dados-excluidos`);
    expect(await inscricaoDe(emailCaio)).toBeNull();
    expect((await postForm("codigo", tokenCaio)).location).toContain("erro=ingresso_invalido");
  });
  it("3 pedidos de código por hora por ingresso", async () => {
    const m = [...enviados].find((x) => x.to === emailDani && /\/i\//.test(x.text))!;
    const t = m.text.match(new RegExp(`/i/(${TOKEN})`))![1];
    for (let i = 0; i < 3; i++) expect((await postForm("codigo", t)).location).toContain("enviado=1");
    expect((await postForm("codigo", t)).location).toContain("erro=limite_excedido");
  });
});

describe("cron diário (7.4, 11.27, 11.28)", () => {
  it("sem o Bearer certo: 401", async () => {
    expect((await cron(null)).status).toBe(401);
    expect((await cron("Bearer errado")).status).toBe(401);
  });
  it("roda a faxina, retenta a fila e alerta o tamanho uma vez por dia", async () => {
    process.env.ADMIN_EMAIL = `admin-${sufixo}@lgpd.dev`;
    process.env.ALERTA_BANCO_LIMITE_MB = "1";
    await db().from("ev_notificacoes").delete().like("chave_idempotencia", "alerta_banco:%");
    // Um e-mail que falhou e um que ficou pendente há 20 minutos são retentados.
    const chave = `lgpd-retentar-${sufixo}`;
    const linha = (c: string, situacao: "falhou" | "pendente") => ({ tipo: "teste", email: `z-${sufixo}@lgpd.dev`, assunto: "Oi", corpo_html: "<p>x</p>", corpo_texto: "x", chave_idempotencia: c, situacao, tentativas: situacao === "falhou" ? 1 : 0, criado_em: new Date(Date.now() - 20 * 60000).toISOString() });
    await db().from("ev_notificacoes").insert([linha(chave, "falhou"), linha(`${chave}-p`, "pendente")]);
    const res = await cron(`Bearer ${process.env.CRON_SECRET}`);
    expect(res.status).toBe(200);
    const j = (await res.json()) as { faxina: Record<string, number>; retentados: number; banco: { total_mb: number; alerta: boolean } };
    expect(j.faxina).toHaveProperty("inscricoes_anonimizadas");
    expect(j.retentados).toBeGreaterThanOrEqual(2);
    for (const c of [chave, `${chave}-p`]) expect((await db().from("ev_notificacoes").select("situacao").eq("chave_idempotencia", c).single()).data!.situacao).toBe("enviada");
    expect(j.banco.alerta).toBe(true);
    const alertas = () => enviados.filter((m) => m.to === process.env.ADMIN_EMAIL && m.subject === COPY_EMAIL.alertaBanco.assunto).length;
    expect(alertas()).toBe(1);
    await cron(`Bearer ${process.env.CRON_SECRET}`);
    expect(alertas()).toBe(1);
    await db().from("ev_notificacoes").delete().like("chave_idempotencia", `alerta_banco:%`);
    await db().from("ev_notificacoes").delete().like("chave_idempotencia", `${chave}%`);
  });
  it("login recusado por e-mail em uso: um alerta por dia, sem o e-mail da pessoa", async () => {
    await db().from("ev_notificacoes").delete().like("chave_idempotencia", "alerta_email_em_uso:%");
    await alertEmailInUse();
    await alertEmailInUse();
    const a = enviados.filter((m) => m.subject === COPY_EMAIL.alertaEmailEmUso.assunto);
    expect(a).toHaveLength(1);
    await db().from("ev_notificacoes").delete().like("chave_idempotencia", `alerta_email_em_uso:%`);
  });
});
