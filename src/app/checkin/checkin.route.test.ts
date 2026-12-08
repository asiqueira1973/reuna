// Check-in e ingresso no chat (8.7; 5, 11.11, 11.12, 11.26, 13.1, 13.3): ver_ingresso com o QR no
// _meta e um código só do chat (o do e-mail continua valendo); registrar_checkin por código (uso
// único, "já entrou às HH:MM"), outro evento, nome ambíguo, desfazer; recepção vê as ferramentas e o
// participante não; duas leituras simultâneas do mesmo QR dão um ok só; POST /api/checkin com
// sessão (membro, não membro, Origin errada, busca); câmera só em /checkin.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";
import { COPY_CHECKIN, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { requireInscricaoPorToken } from "@/server/registrations/pagina";
import { POST as postCheckin } from "@/app/api/checkin/route";
import { SEM_UI, SITE, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const slugA = `porta-a-${sufixo}`;
const slugB = `porta-b-${sufixo}`;
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const meta = (r: ToolResult) => (r as ToolResult & { _meta?: Record<string, unknown> })._meta ?? {};
const enviados: EmailMessage[] = [];
const TOKEN = /\/i\/([A-Za-z0-9_-]{43})/;
const tokenDoEmail = (para: string) => enviados.filter((m) => m.to === para).at(-1)!.text.match(TOKEN)![1];

let dona: TestUser, rec: TestUser, fora: TestUser, ana: TestUser, bia: TestUser, caio: TestUser;
let org: TestOrganization;
let tDona: string, tRec: string, tAna: string, tBia: string, tCaio: string;
let eventoA = "", eventoB = "", tokenBiaA = "";

const formularioEvento = (slug: string, capacidade: string) => ({
  titulo: `Porta ${slug}`, slug, descricao: "Encontro.", formato: "presencial", local_nome: "Sala 3", cidade: "Curitiba", uf: "PR",
  inicio_data: daqui(5).data, inicio_hora: "19:00", fim_data: daqui(5).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade, lista_espera_ativa: true, visibilidade: "publico", perguntas: [],
});

async function criaEvento(slug: string, capacidade: string) {
  const r = await callTool(tDona, "salvar_evento", formularioEvento(slug, capacidade));
  expect(r.isError).toBeFalsy();
  const id = (dados(r).ids as string[])[0];
  expect((await callTool(tDona, "salvar_publicar_evento", { evento: id })).isError).toBeFalsy();
  return id;
}
async function inscreve(token: string, slug: string, nome: string) {
  const r = await callTool(token, "salvar_inscricao", { evento: slug, nome, consentimento: true });
  expect(r.isError).toBeFalsy();
}

async function porta(body: unknown, u: TestUser | null, origin = SITE) {
  const req = new NextRequest(`${SITE}/api/checkin`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...(u ? { cookie: u.cookie } : {}) },
    body: JSON.stringify(body),
  });
  const res = await postCheckin(req);
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  [dona, rec, fora, ana, bia, caio] = await Promise.all(Array.from({ length: 6 }, () => createTestUser()));
  org = await createTestOrganization(dona, "Clube da Porta");
  await addMember(org, rec, "recepcao");
  [tDona, tRec, tAna, tBia, tCaio] = await Promise.all([createTestToken(dona, org), createTestToken(rec, org), createTestToken(ana), createTestToken(bia), createTestToken(caio)]);
  eventoA = await criaEvento(slugA, "2");
  eventoB = await criaEvento(slugB, "5");
  await inscreve(tAna, slugA, `Ana Souza ${sufixo}`);
  await inscreve(tBia, slugA, `Ana Lima ${sufixo}`); // confirmada; mesmo primeiro nome
  tokenBiaA = tokenDoEmail(bia.email);
  await inscreve(tCaio, slugA, `Caio ${sufixo}`); // espera
  await inscreve(tCaio, slugB, `Caio ${sufixo}`);
});
afterAll(async () => {
  setMailerForTests(null);
  await cleanup();
});

describe("ver_ingresso (13.3)", () => {
  it("devolve o link do código do chat e o QR no _meta; o do e-mail continua valendo; o 2º pedido troca o do chat", async () => {
    const r = await callTool(tAna, "ver_ingresso", { evento: slugA });
    expect(r.isError).toBeFalsy();
    const c = dados(r);
    expect(c.situacao).toBe("confirmada");
    const chat1 = String(c.url).match(TOKEN)![1];
    expect(r.content[0].text).toContain(String(c.url));
    expect(String(meta(r)["reuna/qr_svg"])).toContain("<svg");
    const doEmail = tokenDoEmail(ana.email);
    expect(chat1).not.toBe(doEmail);
    expect(await requireInscricaoPorToken(chat1)).toBeTruthy();
    expect(await requireInscricaoPorToken(doEmail)).toBeTruthy();
    const chat2 = String(dados(await callTool(tAna, "ver_ingresso", { evento: slugA })).url).match(TOKEN)![1];
    expect(chat2).not.toBe(chat1);
    expect(await requireInscricaoPorToken(chat1)).toBeNull();
    expect(await requireInscricaoPorToken(doEmail)).toBeTruthy();
  });
  it("na espera: link sem QR; com duas inscrições próximas e sem dizer o evento: pede para escolher", async () => {
    const espera = await callTool(tCaio, "ver_ingresso", { evento: slugA });
    expect(dados(espera).situacao).toBe("lista_espera");
    expect(meta(espera)["reuna/qr_svg"]).toBeNull();
    const lista = dados(await callTool(tCaio, "ver_ingresso", {}));
    expect((lista.escolher as { slug: string }[]).map((e) => e.slug).sort()).toEqual([slugA, slugB].sort());
  });
  it("sem MCP Apps também responde, com o link no texto", async () => {
    const r = await callTool(tBia, "ver_ingresso", { evento: slugA }, SEM_UI);
    expect(r.isError).toBeFalsy();
    expect(r.content[0].text).toMatch(TOKEN);
  });
  it("sem inscrição: erro", async () => {
    expect((await callTool(tBia, "ver_ingresso", { evento: slugB })).isError).toBe(true);
  });
});

describe("registrar_checkin e desfazer_checkin (11.12, 11.26)", () => {
  it("a recepção vê as ferramentas da porta; o participante não", async () => {
    const r = (await listTools(tRec)).map((t) => t.name);
    expect(r).toEqual(expect.arrayContaining(["registrar_checkin", "desfazer_checkin"]));
    const p = (await listTools(tAna)).map((t) => t.name);
    expect(p).not.toContain("registrar_checkin");
    expect(p).toContain("ver_ingresso");
  });
  it("o mesmo QR duas vezes: ok e depois 'já entrou às HH:MM'", async () => {
    const codigo = `EV1:${tokenDoEmail(ana.email)}`;
    const r1 = await callTool(tRec, "registrar_checkin", { evento: slugA, codigo });
    expect(r1.isError).toBeFalsy();
    expect(r1.content[0].text).toBe(COPY_CHECKIN.modelo.ok);
    expect(r1.content[0].text).not.toContain("Ana");
    expect((dados(r1).conteudo_de_terceiros as { nome: string }).nome).toBe(`Ana Souza ${sufixo}`);
    const r2 = await callTool(tDona, "registrar_checkin", { evento: slugA, codigo });
    expect(r2.isError).toBeFalsy();
    expect(dados(r2).resultado).toBe("ja_entrou");
    expect(r2.content[0].text).toMatch(/^Já entrou às \d{2}:\d{2}\. /);
    expect((dados(r2).conteudo_de_terceiros as { checkin_por: string }).checkin_por).toBe(rec.nome);
  });
  it("QR de outro evento, código estranho e quem está na espera", async () => {
    const outro = await callTool(tRec, "registrar_checkin", { evento: slugA, codigo: `EV1:${tokenDoEmail(caio.email)}` });
    // O último e-mail do Caio é o do evento B (inscrição feita por último).
    expect(outro.isError).toBe(true);
    expect(outro.content[0].text).toBe(COPY_CHECKIN.resultado.outro_evento);
    expect(JSON.stringify(dados(outro))).not.toContain("Caio");
    const estranho = await callTool(tRec, "registrar_checkin", { evento: slugA, codigo: "https://exemplo.com/qualquer" });
    expect(dados(estranho).resultado).toBe("nao_encontrado");
  });
  it("nome com mais de uma pessoa: devolve a lista e não registra", async () => {
    const r = await callTool(tRec, "registrar_checkin", { evento: slugA, nome: "Ana" });
    expect(dados(r).resultado).toBe("varios");
    expect((dados(r).pessoas as unknown[]).length).toBe(2);
    const { data } = await db().from("ev_inscricoes").select("checkin_em").eq("evento_id", eventoA).ilike("nome", "Ana Lima%").single();
    expect(data!.checkin_em).toBeNull();
    // Na espera não aparece na busca por nome (só confirmados).
    expect(dados(await callTool(tRec, "registrar_checkin", { evento: slugA, nome: "Caio" })).resultado).toBe("nao_encontrado");
  });
  it("nome único faz o check-in; desfazer volta e grava trilha", async () => {
    const r = await callTool(tRec, "registrar_checkin", { evento: slugA, nome: `Lima ${sufixo}` });
    expect(dados(r).resultado).toBe("ok");
    const inscricao = dados(r).inscricao as string;
    const d = await callTool(tRec, "desfazer_checkin", { inscricao });
    expect(d.isError).toBeFalsy();
    expect(d.content[0].text).toBe(COPY_CHECKIN.modelo.desfeito);
    expect((dados(d).conteudo_de_terceiros as { nome: string }).nome).toBe(`Ana Lima ${sufixo}`);
    const { count } = await db().from("ev_trilha").select("id", { count: "exact", head: true }).eq("inscricao_id", inscricao).eq("tipo", "checkin_desfeito");
    expect(count).toBe(1);
    expect((await callTool(tRec, "desfazer_checkin", { inscricao })).isError).toBe(true);
  });
  it("duas leituras simultâneas do mesmo QR: um ok só", async () => {
    const codigo = tokenDoEmail(caio.email); // evento B, confirmada
    const rs = await Promise.all([1, 2, 3].map(() => callTool(tRec, "registrar_checkin", { evento: slugB, codigo })));
    const resultados = rs.map((r) => dados(r).resultado).sort();
    expect(resultados).toEqual(["ja_entrou", "ja_entrou", "ok"]);
    const { count } = await db().from("ev_trilha").select("id", { count: "exact", head: true }).eq("evento_id", eventoB).eq("tipo", "checkin_feito");
    expect(count).toBe(1);
  });
});

describe("isolamento entre organizações (5.1)", () => {
  it("token da organização A não desfaz nem registra inscrição da B (nem confirma que existe); rascunho não aparece", async () => {
    const orgB = await createTestOrganization(dona, "Outro Clube");
    await addMember(orgB, rec, "recepcao");
    const tDonaB = await createTestToken(dona, orgB);
    const r = await callTool(tDonaB, "salvar_evento", formularioEvento(`porta-c-${sufixo}`, "5"));
    const eventoC = (dados(r).ids as string[])[0];
    expect((await callTool(tDonaB, "salvar_publicar_evento", { evento: eventoC })).isError).toBeFalsy();
    await inscreve(tBia, `porta-c-${sufixo}`, `Bia C ${sufixo}`);
    const { data } = await db().from("ev_inscricoes").select("id").eq("evento_id", eventoC).single();
    const idC = data!.id;
    // rec é da equipe das duas, mas o token dela é da A.
    const porId = await callTool(tRec, "registrar_checkin", { evento: slugA, inscricao: idC });
    expect(dados(porId).resultado).toBe("nao_encontrado");
    expect((await callTool(tDonaB, "registrar_checkin", { evento: eventoC, inscricao: idC })).isError).toBeFalsy();
    const desfazer = await callTool(tRec, "desfazer_checkin", { inscricao: idC });
    expect(desfazer.isError).toBe(true);
    expect(desfazer.content[0].text).toBe(ERROS.nao_encontrado);
    const { data: ainda } = await db().from("ev_inscricoes").select("checkin_em").eq("id", idC).single();
    expect(ainda!.checkin_em).not.toBeNull();
    // Rascunho da própria organização: não encontrado.
    const rascunho = await callTool(tDona, "salvar_evento", formularioEvento(`porta-r-${sufixo}`, "5"));
    expect(rascunho.isError).toBeFalsy();
    expect((await callTool(tRec, "registrar_checkin", { evento: `porta-r-${sufixo}`, nome: "Ana" })).content[0].text).toBe(ERROS.nao_encontrado);
    // Pela página: desfazer com o evento A aberto, inscrição da B: não encontrado.
    expect((await porta({ acao: "desfazer", evento: eventoA, inscricao: idC }, rec)).status).toBe(404);
  });
});

describe("POST /api/checkin (13.1)", () => {
  it("membro de qualquer papel usa; quem não é membro, sem sessão ou de outra origem, não", async () => {
    expect((await porta({ acao: "buscar", evento: eventoA, texto: "Ana" }, fora)).status).toBe(403);
    expect((await porta({ acao: "buscar", evento: eventoA, texto: "Ana" }, null)).status).toBe(401);
    expect((await porta({ acao: "buscar", evento: eventoA, texto: "Ana" }, rec, "https://outro.site")).status).toBe(403);
    expect((await porta({ acao: "buscar", evento: eventoA }, rec)).status).toBe(422);
  });
  it("busca, check-in pela escolha, já entrou e desfazer", async () => {
    const b = await porta({ acao: "buscar", evento: eventoA, texto: `lima ${sufixo}` }, rec);
    expect(b.status).toBe(200);
    const [p] = b.json.pessoas as { id: string; checkin_em: string | null }[];
    expect(p.checkin_em).toBeNull();
    const ok = await porta({ acao: "inscricao", evento: eventoA, inscricao: p.id }, rec);
    expect(ok.json).toMatchObject({ resultado: "ok", mensagem: COPY_CHECKIN.resultado.ok(`Ana Lima ${sufixo}`) });
    const ja = await porta({ acao: "codigo", evento: eventoA, codigo: `EV1:${tokenBiaA}` }, rec);
    expect(ja.json.resultado).toBe("ja_entrou");
    const d = await porta({ acao: "desfazer", evento: eventoA, inscricao: p.id }, rec);
    expect(d.json).toMatchObject({ resultado: "desfeito" });
  });
});

describe("cabeçalhos (20.3)", () => {
  it("câmera só em /checkin, sem índice e sem cache", async () => {
    const regras = await nextConfig.headers!();
    const de = (source: string) => regras.find((r) => r.source === source)!.headers;
    expect(de("/:path*").find((h) => h.key === "Permissions-Policy")!.value).toContain("camera=()");
    const c = de("/checkin/:path*");
    expect(c.find((h) => h.key === "Permissions-Policy")!.value).toContain("camera=(self)");
    expect(c.find((h) => h.key === "X-Robots-Tag")!.value).toContain("noindex");
    expect(c.find((h) => h.key === "Cache-Control")!.value).toContain("no-store");
  });
});
