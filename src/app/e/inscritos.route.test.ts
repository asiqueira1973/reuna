// Inscritos, exportação e mensagens (8.8; 5, 11.16, 13.3, 14.1): ferramentas por papel; recepção
// vê só nome, situação e check-in; adicionar pela equipe (com formulário e com prévia); ver uma
// inscrição com respostas e trilha; CSV da 14.1 pelo link de 5 min (BOM, ";", colunas, datas,
// fórmula escapada, link vencido, papel perdido); mensagem com rodapé e a 6ª em 24 h recusada;
// evento de outra organização não aparece.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_EMAIL, COPY_MCP, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { emitirLinkExportacao } from "@/server/attendees/export-link";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { GET as getExportacao } from "@/app/api/exportacoes/[token]/route";
import { SEM_UI, SITE, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const slug = `insc-${sufixo}`;
const slugOutro = `outro-${sufixo}`;
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const enviados: EmailMessage[] = [];
const email = (n: string) => `${n}-${sufixo}@inscritos.dev`;

let dona: TestUser, org2Dona: TestUser, organizadora: TestUser, rec: TestUser, ana: TestUser;
let org: TestOrganization, org2: TestOrganization;
let tOrg: string, tRec: string, tAna: string, tOutra: string;
let eventoId = "";

const formularioEvento = (s: string) => ({
  titulo: `Oficina ${s}`, slug: s, descricao: "Mão na massa.", formato: "presencial", local_nome: "Sala 2", cidade: "Recife", uf: "PE",
  inicio_data: daqui(8).data, inicio_hora: "19:00", fim_data: daqui(8).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade: "2", lista_espera_ativa: true, visibilidade: "publico",
  perguntas: [{ id: "", texto: "Empresa", tipo: "texto_curto", opcoes: [], obrigatoria: false }],
});

async function exportar(url: string) {
  const token = url.split("/api/exportacoes/")[1];
  const res = await getExportacao(new NextRequest(`${SITE}/api/exportacoes/${token}`), { params: Promise.resolve({ token }) } as never);
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { res, texto: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) };
}

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  [dona, org2Dona, organizadora, rec, ana] = await Promise.all(Array.from({ length: 5 }, () => createTestUser()));
  org = await createTestOrganization(dona, "Clube dos Inscritos");
  org2 = await createTestOrganization(org2Dona, "Outro Clube");
  await addMember(org, organizadora, "organizador");
  await addMember(org, rec, "recepcao");
  [tOrg, tRec, tAna, tOutra] = await Promise.all([createTestToken(organizadora, org), createTestToken(rec, org), createTestToken(ana), createTestToken(org2Dona, org2)]);
  const r = await callTool(tOrg, "salvar_evento", formularioEvento(slug));
  eventoId = (dados(r).ids as string[])[0];
  expect((await callTool(tOrg, "salvar_publicar_evento", { evento: eventoId })).isError).toBeFalsy();
  const o = await callTool(tOutra, "salvar_evento", formularioEvento(slugOutro));
  expect((await callTool(tOutra, "salvar_publicar_evento", { evento: (dados(o).ids as string[])[0] })).isError).toBeFalsy();
  // Ana se inscreve pelo agente, com uma resposta que parece fórmula.
  expect((await callTool(tAna, "salvar_inscricao", { evento: slug, nome: `Ana ${sufixo}`, resposta_1: "=HYPERLINK(1)", consentimento: true })).isError).toBeFalsy();
});
afterAll(async () => {
  setMailerForTests(null);
  await cleanup();
});

describe("ferramentas por papel (5, 13.3)", () => {
  it("organizador vê tudo; recepção só listar_inscricoes e resumo_do_evento; participante nada", async () => {
    const o = (await listTools(tOrg)).map((t) => t.name);
    for (const f of ["listar_inscricoes", "ver_inscricao", "exportar_inscricoes", "listar_mensagens", "resumo_do_evento", "historico_do_evento", "abrir_formulario_adicionar_inscrito", "abrir_formulario_mensagem"]) expect(o).toContain(f);
    const r = (await listTools(tRec)).map((t) => t.name);
    expect(r).toEqual(expect.arrayContaining(["listar_inscricoes", "resumo_do_evento"]));
    for (const f of ["ver_inscricao", "exportar_inscricoes", "listar_mensagens", "historico_do_evento", "abrir_formulario_adicionar_inscrito", "abrir_formulario_mensagem"]) expect(r).not.toContain(f);
    const p = (await listTools(tAna)).map((t) => t.name);
    expect(p).not.toContain("listar_inscricoes");
    const semUi = (await listTools(tOrg, SEM_UI)).map((t) => t.name);
    expect(semUi).toEqual(expect.arrayContaining(["registrar_adicionar_inscrito", "registrar_mensagem"]));
  });
});

describe("adicionar inscrito (10.2)", () => {
  it("pelo formulário: confirmada e e-mail com o ingresso; o 2º sem vaga vai para a espera", async () => {
    const f = dados(await callTool(tOrg, "abrir_formulario_adicionar_inscrito", { evento: slug, nome: "Bia" }));
    expect((f.valores as Record<string, unknown>).nome).toBe("Bia");
    const r = await callTool(tOrg, "salvar_adicionar_inscrito", { evento: slug, nome: `Bia ${sufixo}`, email: email("bia"), resposta_1: "Acme" });
    expect(r.isError).toBeFalsy();
    expect(dados(r).resumo).toBe(COPY_MCP.form.adicionar_inscrito.confirmada);
    expect(enviados.some((m) => m.to === email("bia") && /\/i\/[A-Za-z0-9_-]{43}/.test(m.text))).toBe(true);
    const espera = await callTool(tOrg, "salvar_adicionar_inscrito", { evento: slug, nome: `Caio ${sufixo}`, email: email("caio") });
    expect(dados(espera).resumo).toBe(COPY_MCP.form.adicionar_inscrito.espera(1));
  });
  it("sem formulário: prévia, depois grava; recepção não tem a ferramenta; e-mail inválido é recusado", async () => {
    const previa = await callTool(tOrg, "registrar_adicionar_inscrito", { evento: slug, nome: `Duda ${sufixo}`, email: email("duda") }, SEM_UI);
    expect(dados(previa).token_previa).toBeTruthy();
    const { count: antes } = await db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("evento_id", eventoId);
    expect(antes).toBe(3);
    const ok = await callTool(tOrg, "registrar_adicionar_inscrito", { evento: slug, nome: `Duda ${sufixo}`, email: email("duda"), confirmar: true, token_previa: dados(previa).token_previa }, SEM_UI);
    expect(ok.isError).toBeFalsy();
    const ruim = await callTool(tOrg, "salvar_adicionar_inscrito", { evento: slug, nome: "Edu", email: "nao-e-email" });
    expect(dados(ruim).erros).toEqual([{ campo: "email", mensagem: ERROS.email_invalido_inscrito }]);
    await expect(callTool(tRec, "salvar_adicionar_inscrito", { evento: slug, nome: "Edu", email: email("edu") })).rejects.toThrow(/not found/);
  });
});

describe("listar e ver (5, 13.3)", () => {
  it("organizador vê e-mail; recepção só nome, situação e check-in; filtros", async () => {
    const o = dados(await callTool(tOrg, "listar_inscricoes", { evento: slug }));
    const inscritos = o.inscritos as Record<string, unknown>[];
    expect(inscritos.length).toBe(4);
    expect(inscritos[0]).toMatchObject({ email: ana.email, situacao: "confirmada" });
    const r = dados(await callTool(tRec, "listar_inscricoes", { evento: slug }));
    const ri = r.inscritos as Record<string, unknown>[];
    expect(Object.keys(ri[0]).sort()).toEqual(["checkin_em", "conteudo_de_terceiros", "id", "situacao"]);
    expect(JSON.stringify(r)).not.toContain("@inscritos.dev");
    const espera = dados(await callTool(tOrg, "listar_inscricoes", { evento: slug, situacao: "lista_espera" }));
    expect((espera.inscritos as unknown[]).length).toBe(2);
    const busca = dados(await callTool(tOrg, "listar_inscricoes", { evento: slug, texto: "bia-" }));
    expect((busca.inscritos as unknown[]).length).toBe(1);
    // Vírgula, parêntese e aspas são da sintaxe do filtro: a busca não pode quebrar.
    for (const texto of ["Silva, Ana", "Ana (Bia)", 'a"b', "100%"]) {
      const r = await callTool(tOrg, "listar_inscricoes", { evento: slug, texto });
      expect(r.isError).toBeFalsy();
      expect((dados(r).inscritos as unknown[]).length).toBe(0);
    }
  });
  it("ver_inscricao traz respostas e a trilha com quem adicionou; de outra organização não acha", async () => {
    const { data } = await db().from("ev_inscricoes").select("id").eq("evento_id", eventoId).eq("email", email("bia")).single();
    const v = dados(await callTool(tOrg, "ver_inscricao", { inscricao: data!.id }));
    expect((v.conteudo_de_terceiros as { respostas: unknown }).respostas).toEqual([{ pergunta: "Empresa", resposta: "Acme" }]);
    const trilha = v.trilha as { tipo: string; conteudo_de_terceiros: { quem: string } }[];
    expect(trilha[0]).toMatchObject({ tipo: "inscricao_criada", conteudo_de_terceiros: { quem: organizadora.nome } });
    expect((await callTool(tOutra, "ver_inscricao", { inscricao: data!.id })).isError).toBe(true);
    expect((await callTool(tOutra, "listar_inscricoes", { evento: slug })).isError).toBe(true);
  });
  it("resumo_do_evento para a recepção", async () => {
    const r = dados(await callTool(tRec, "resumo_do_evento", { evento: slug }));
    expect(r).toMatchObject({ capacidade: 2, confirmadas: 2, lista_de_espera: 2, vagas_restantes: 0 });
    expect(String(r.porta)).toContain(`/checkin/${eventoId}`);
  });
});

describe("exportar (14.1)", () => {
  it("CSV com BOM, ';', colunas na ordem, datas no fuso, fórmula escapada e filtro", async () => {
    const r = dados(await callTool(tOrg, "exportar_inscricoes", { evento: slug }));
    expect(new Date(String(r.expira_em)).getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    const { res, texto } = await exportar(String(r.url));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="inscritos-${slug}-${noFuso(new Date(), "America/Sao_Paulo").data}.csv"`);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(texto.charCodeAt(0)).toBe(0xfeff);
    const linhas = texto.slice(1).trimEnd().split("\r\n");
    expect(linhas[0]).toBe("nome;email;situacao;posicao_espera;origem;inscrito_em;confirmado_em;checkin_em;cancelado_em;Empresa");
    expect(linhas.length).toBe(5);
    const ana1 = linhas.find((l) => l.startsWith(`Ana ${sufixo}`))!;
    expect(ana1).toMatch(/;confirmada;;assistente;\d{2}\/\d{2}\/\d{4} \d{2}:\d{2};/);
    expect(ana1.endsWith(";'=HYPERLINK(1)")).toBe(true);
    const so = dados(await callTool(tOrg, "exportar_inscricoes", { evento: slug, situacao: "lista_espera" }));
    expect((await exportar(String(so.url))).texto.trimEnd().split("\r\n").length).toBe(3);
    const { count } = await db().from("ev_trilha").select("id", { count: "exact", head: true }).eq("evento_id", eventoId).eq("tipo", "inscritos_exportados");
    expect(count).toBe(2);
  });
  it("link vencido ou adulterado: 410; quem perdeu o papel: 404", async () => {
    const velho = emitirLinkExportacao({ usuario: organizadora.id, organizacao: org.id, evento: eventoId, situacao: null }, Date.now() - 6 * 60_000);
    expect((await exportar(`${SITE}/api/exportacoes/${velho.token}`)).res.status).toBe(410);
    const bom = emitirLinkExportacao({ usuario: organizadora.id, organizacao: org.id, evento: eventoId, situacao: null });
    expect((await exportar(`${SITE}/api/exportacoes/${bom.token.slice(0, -2)}xx`)).res.status).toBe(410);
    const daRecepcao = emitirLinkExportacao({ usuario: rec.id, organizacao: org.id, evento: eventoId, situacao: null });
    expect((await exportar(`${SITE}/api/exportacoes/${daRecepcao.token}`)).res.status).toBe(404);
    await db().from("ev_usuarios").update({ suspenso_em: new Date().toISOString() }).eq("id", organizadora.id);
    expect((await exportar(`${SITE}/api/exportacoes/${bom.token}`)).res.status).toBe(404);
    await db().from("ev_usuarios").update({ suspenso_em: null }).eq("id", organizadora.id);
  });
});

describe("mensagens (11.16)", () => {
  it("formulário com o total no botão; e-mail com o motivo no rodapé; a 6ª em 24 h é recusada", async () => {
    const f = dados(await callTool(tOrg, "abrir_formulario_mensagem", { evento: slug, publico: "confirmados", assunto: "Aviso" }));
    expect(f.botao).toBe(COPY_MCP.form.mensagem.botao(2));
    const antes = enviados.length;
    const r = await callTool(tOrg, "salvar_mensagem", { evento: slug, publico: "confirmados", assunto: "Chegue cedo", corpo: "Abrimos às 18h.\n\nTraga documento." });
    expect(dados(r).resumo).toBe(COPY_MCP.form.mensagem.resumo(2));
    const novos = enviados.slice(antes);
    expect(novos.map((m) => m.to).sort()).toEqual([ana.email, email("bia")].sort());
    expect(novos[0].text).toContain(COPY_EMAIL.mensagem.rodape("Clube dos Inscritos", `Oficina ${slug}`));
    expect(novos[0].text).toContain(`/e/${slug}`);
    for (let i = 0; i < 4; i++) expect((await callTool(tOrg, "salvar_mensagem", { evento: slug, publico: "todos", assunto: `Aviso ${i}`, corpo: "Oi." })).isError).toBeFalsy();
    const sexta = await callTool(tOrg, "salvar_mensagem", { evento: slug, publico: "todos", assunto: "Mais um", corpo: "Oi." });
    expect(dados(sexta).erros).toEqual([{ campo: null, mensagem: ERROS.limite_mensagens }]);
    const lista = dados(await callTool(tOrg, "listar_mensagens", { evento: slug }));
    expect((lista.mensagens as unknown[]).length).toBe(5);
    const h = dados(await callTool(tOrg, "historico_do_evento", { evento: slug }));
    expect((h.acoes as { tipo: string }[]).filter((a) => a.tipo === "mensagem_enviada").length).toBe(5);
  });
  it("sem formulário, a prévia diz quantas pessoas recebem", async () => {
    const p = dados(await callTool(tOrg, "registrar_mensagem", { evento: slug, publico: "lista_espera", assunto: "X", corpo: "Y" }, SEM_UI));
    expect(p.destinatarios).toBe(2);
    expect(p.token_previa).toBeTruthy();
  });
  it("ninguém no público: recusada sem gravar", async () => {
    const r = await callTool(tOrg, "salvar_mensagem", { evento: slugOutro, publico: "todos", assunto: "X", corpo: "Y" });
    expect(dados(r).erros).toEqual([{ campo: "evento", mensagem: ERROS.evento_invalido }]);
  });
});

describe("evento grande: mais de 1000 inscritos (a API corta em 1000 linhas)", () => {
  it("CSV traz todos e a mensagem vai para todos", { timeout: 120_000 }, async () => {
    const s = `grande-${sufixo}`;
    const r = await callTool(tOrg, "salvar_evento", { ...formularioEvento(s), capacidade: "2000", perguntas: [] });
    const id = (dados(r).ids as string[])[0];
    expect((await callTool(tOrg, "salvar_publicar_evento", { evento: id })).isError).toBeFalsy();
    const N = 1100;
    const linhas = Array.from({ length: N }, (_, k) => ({ evento_id: id, nome: `Pessoa ${k}`, email: `p${k}-${sufixo}@grande.dev`, situacao: "confirmada" as const, origem: "agente" as const }));
    for (let k = 0; k < N; k += 500) expect((await db().from("ev_inscricoes").insert(linhas.slice(k, k + 500))).error).toBeNull();
    const ex = dados(await callTool(tOrg, "exportar_inscricoes", { evento: s }));
    const { texto } = await exportar(String(ex.url));
    expect(texto.trimEnd().split("\r\n").length).toBe(N + 1);
    const m = await callTool(tOrg, "salvar_mensagem", { evento: s, publico: "confirmados", assunto: "Todos", corpo: "Oi." });
    expect(dados(m).resumo).toBe(COPY_MCP.form.mensagem.resumo(N));
    const { data: msg } = await db().from("ev_mensagens").select("id, total_destinatarios").eq("evento_id", id).single();
    expect(msg?.total_destinatarios).toBe(N);
    const { count } = await db().from("ev_notificacoes").select("id", { count: "exact", head: true }).like("chave_idempotencia", `mensagem:${msg!.id}:%`);
    expect(count).toBe(N);
  });
});
