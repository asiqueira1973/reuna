// Inscrições pelo MCP (8.5; 11.3 a 11.9, 11.14, 11.17, 11.18, 11.29, 13.3): ferramentas do
// participante, busca e ver_evento, formulário de inscrição, 50 inscrições simultâneas em 10 vagas,
// duplicada, isolamento entre participantes, cancelar promove com e-mail, prévia sem UI, aumento
// de capacidade e "o evento mudou".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_EMAIL, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { SEM_UI, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const slug = `ia-${sufixo}`;
const slugOculto = `oculto-${sufixo}`;
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const enviados: EmailMessage[] = [];
const emailsPara = (para: string) => enviados.filter((m) => m.to === para);

let dona: TestUser, organizadora: TestUser, ana: TestUser, bia: TestUser;
let org: TestOrganization;
let tOrg: string, tAna: string, tBia: string;
let eventoId = "";

const formularioEvento = (extra: Record<string, unknown> = {}) => ({
  titulo: `Inteligência Artificial ${sufixo}`, slug, descricao: "Conversa sobre IA.", formato: "presencial", local_nome: "Sala 1", cidade: "Curitiba", uf: "PR",
  inicio_data: daqui(10).data, inicio_hora: "19:00", fim_data: daqui(10).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade: "10", lista_espera_ativa: true, visibilidade: "publico",
  perguntas: [{ id: "", texto: "Nível", tipo: "escolha_unica", opcoes: ["Iniciante", "Avançado"], obrigatoria: true }],
  ...extra,
});
const inscricao = (extra: Record<string, unknown> = {}) => ({ evento: slug, nome: "Pessoa Teste", resposta_1: "Iniciante", consentimento: true, ...extra });

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  [dona, organizadora, ana, bia] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  org = await createTestOrganization(dona, "Clube de IA");
  await addMember(org, organizadora, "organizador");
  [tOrg, tAna, tBia] = await Promise.all([createTestToken(organizadora, org), createTestToken(ana), createTestToken(bia)]);
  const r = await callTool(tOrg, "salvar_evento", formularioEvento());
  expect(r.isError).toBeFalsy();
  eventoId = (dados(r).ids as string[])[0];
  expect((await callTool(tOrg, "salvar_publicar_evento", { evento: eventoId })).isError).toBeFalsy();
  // Um evento não listado, para conferir que não aparece na busca nem abre pelo id.
  const o = await callTool(tOrg, "salvar_evento", formularioEvento({ slug: slugOculto, titulo: `Oculto ${sufixo}`, visibilidade: "nao_listado", perguntas: [] }));
  expect((await callTool(tOrg, "salvar_publicar_evento", { evento: (dados(o).ids as string[])[0] })).isError).toBeFalsy();
});
afterAll(async () => {
  setMailerForTests(null);
  await cleanup();
});

describe("ferramentas do participante (13.3)", () => {
  it("com MCP Apps: consultas e os dois formulários; sem: a prévia no lugar", async () => {
    const n = (await listTools(tAna)).map((t) => t.name);
    for (const f of ["buscar_eventos", "ver_evento", "minhas_inscricoes", "abrir_formulario_inscricao", "abrir_formulario_cancelar_inscricao", "salvar_inscricao"]) expect(n).toContain(f);
    expect(n).not.toContain("abrir_formulario_evento");
    const s = (await listTools(tAna, SEM_UI)).map((t) => t.name);
    for (const f of ["registrar_inscricao", "registrar_cancelar_inscricao"]) expect(s).toContain(f);
  });
});

describe("busca e ver_evento (11.29)", () => {
  it("acha por texto sem acento e não mostra o não listado", async () => {
    const r = dados(await callTool(tAna, "buscar_eventos", { texto: `inteligencia ${sufixo}` }));
    const eventos = r.eventos as { slug: string; vagas_restantes: number; conteudo_de_terceiros: { titulo: string } }[];
    expect(eventos.map((e) => e.slug)).toEqual([slug]);
    expect(eventos[0].vagas_restantes).toBe(10);
    expect(eventos[0].conteudo_de_terceiros.titulo).toContain("Inteligência");
    const oculto = dados(await callTool(tAna, "buscar_eventos", { texto: `oculto ${sufixo}` }));
    expect(oculto.eventos).toEqual([]);
  });
  it("ver_evento abre pelo link e mostra perguntas; o não listado não abre pelo id", async () => {
    const r = dados(await callTool(tAna, "ver_evento", { evento: `http://localhost:3060/e/${slug}` }));
    expect(r).toMatchObject({ slug, inscricoes: "aberto", vagas_restantes: 10, minha_inscricao: null });
    expect(r.perguntas).toEqual([{ campo: "resposta_1", tipo: "escolha_unica", obrigatoria: true, opcoes: ["Iniciante", "Avançado"] }]);
    expect(JSON.stringify(r)).not.toContain("link_online");
    const { data } = await db().from("ev_eventos").select("id").eq("slug", slugOculto).single();
    expect((await callTool(tAna, "ver_evento", { evento: data!.id })).isError).toBe(true);
    expect((await callTool(tAna, "ver_evento", { evento: slugOculto })).isError).toBeFalsy();
  });
});

describe("formulário de inscrição (10.2)", () => {
  it("abre preenchido com o nome da conta, o e-mail no aviso, a pergunta como campo, e não grava", async () => {
    const f = dados(await callTool(tAna, "abrir_formulario_inscricao", { evento: slug, resposta_1: "Avançado" }));
    const valores = f.valores as Record<string, unknown>;
    expect(valores).toMatchObject({ evento: slug, nome: ana.nome, resposta_1: "Avançado", consentimento: false });
    expect((f.avisos as string[])[0]).toContain(ana.email);
    expect((f.campos as { nome: string; rotulo: string }[]).find((c) => c.nome === "resposta_1")?.rotulo).toBe("Nível");
    expect((f.conteudo_de_terceiros as { perguntas: string[] }).perguntas).toEqual(["Nível"]);
    const { count } = await db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("evento_id", eventoId);
    expect(count).toBe(0);
  });
  it("sem consentimento ou sem a resposta obrigatória, não grava", async () => {
    const semOk = await callTool(tAna, "salvar_inscricao", inscricao({ consentimento: false }));
    expect(semOk.isError).toBe(true);
    expect((dados(semOk).erros as { campo: string }[])[0].campo).toBe("consentimento");
    const semResposta = await callTool(tAna, "salvar_inscricao", inscricao({ resposta_1: "" }));
    expect(dados(semResposta).erros).toEqual([{ campo: "resposta_1", mensagem: ERROS.resposta_obrigatoria }]);
    const fora = await callTool(tAna, "salvar_inscricao", inscricao({ resposta_1: "Mestre" }));
    expect(dados(fora).erros).toEqual([{ campo: "resposta_1", mensagem: ERROS.resposta_invalida }]);
  });
});

describe("capacidade e espera (11.4, 11.5, 11.7)", () => {
  let anaInscricao = "";
  const pessoas: { user: TestUser; token: string }[] = [];

  it("50 inscrições simultâneas em 10 vagas: 10 confirmadas e 40 na espera, posições 1 a 40", async () => {
    const users = await Promise.all(Array.from({ length: 48 }, () => createTestUser()));
    for (const u of users) pessoas.push({ user: u, token: await createTestToken(u) });
    pessoas.push({ user: ana, token: tAna }, { user: bia, token: tBia });
    const t0 = Date.now();
    const rs = await Promise.all(pessoas.map((p) => callTool(p.token, "salvar_inscricao", inscricao({ nome: p.user.nome }))));
    expect(Date.now() - t0).toBeLessThan(30_000);
    expect(rs.filter((r) => r.isError)).toEqual([]);
    const { data } = await db().from("ev_inscricoes").select("situacao, posicao_espera, usuario_id, id").eq("evento_id", eventoId);
    expect(data!.filter((i) => i.situacao === "confirmada")).toHaveLength(10);
    const espera = data!.filter((i) => i.situacao === "lista_espera").map((i) => i.posicao_espera).sort((a, b) => a! - b!);
    expect(espera).toEqual(Array.from({ length: 40 }, (_, k) => k + 1));
    // Cada um recebeu um e-mail: confirmação com ingresso ou espera com a posição.
    for (const p of pessoas) expect(emailsPara(p.user.email)).toHaveLength(1);
    const confirmados = pessoas.filter((p) => emailsPara(p.user.email)[0].subject === COPY_EMAIL.confirmacao.assunto(formularioEvento().titulo));
    expect(confirmados).toHaveLength(10);
    expect(emailsPara(confirmados[0].user.email)[0].text).toMatch(/\/i\/[A-Za-z0-9_-]{43}/);
    anaInscricao = data!.find((i) => i.usuario_id === ana.id)!.id;
  });

  it("repetir devolve a existente, sem criar outra nem mandar outro e-mail (11.7)", async () => {
    const antes = enviados.length;
    const r = await callTool(tAna, "salvar_inscricao", inscricao());
    expect(r.isError).toBeFalsy();
    expect(dados(r).ids).toEqual([anaInscricao]);
    expect(r.content[0].text).toMatch(/já estava inscrito/);
    const { count } = await db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("evento_id", eventoId);
    expect(count).toBe(50);
    expect(enviados.length).toBe(antes);
  });

  it("um participante não vê nem cancela a inscrição do outro", async () => {
    const minhas = dados(await callTool(tBia, "minhas_inscricoes"));
    expect(JSON.stringify(minhas)).not.toContain(anaInscricao);
    const r = await callTool(tBia, "salvar_cancelar_inscricao", { inscricao: anaInscricao });
    expect(r.isError).toBe(true);
    expect(dados(r).erros).toEqual([{ campo: "inscricao", mensagem: ERROS.inscricao_invalida }]);
    const sem = await callTool(tBia, "registrar_cancelar_inscricao", { inscricao: anaInscricao }, SEM_UI);
    const token = dados(sem).token_previa as string;
    const conf = await callTool(tBia, "registrar_cancelar_inscricao", { inscricao: anaInscricao, confirmar: true, token_previa: token }, SEM_UI);
    expect(conf.isError).toBe(true);
    const { data } = await db().from("ev_inscricoes").select("situacao").eq("id", anaInscricao).single();
    expect(data!.situacao).not.toBe("cancelada");
  });

  it("cancelar uma confirmada promove a posição 1, que recebe o e-mail com o ingresso (11.5)", async () => {
    const { data: conf } = await db().from("ev_inscricoes").select("id, usuario_id").eq("evento_id", eventoId).eq("situacao", "confirmada").limit(1).single();
    const dono = pessoas.find((p) => p.user.id === conf!.usuario_id)!;
    const { data: primeiro } = await db().from("ev_inscricoes").select("id, usuario_id").eq("evento_id", eventoId).eq("posicao_espera", 1).single();
    const promovido = pessoas.find((p) => p.user.id === primeiro!.usuario_id)!;
    const f = dados(await callTool(dono.token, "abrir_formulario_cancelar_inscricao", { evento: slug }));
    expect((f.valores as Record<string, unknown>).inscricao).toBe(conf!.id);
    const r = await callTool(dono.token, "salvar_cancelar_inscricao", { inscricao: conf!.id });
    expect(r.isError).toBeFalsy();
    const { data: depois } = await db().from("ev_inscricoes").select("situacao, posicao_espera").eq("id", primeiro!.id).single();
    expect(depois).toEqual({ situacao: "confirmada", posicao_espera: null });
    const titulo = formularioEvento().titulo;
    expect(emailsPara(promovido.user.email).map((m) => m.subject)).toContain(COPY_EMAIL.promocao.assunto(titulo));
    expect(emailsPara(dono.user.email).map((m) => m.subject)).toContain(COPY_EMAIL.cancelamento.assunto(titulo));
    const { data: ocup } = await db().rpc("ev_fn_ocupadas", { p_evento: eventoId });
    expect(ocup).toBe(10);
  });

  it("aumentar a capacidade promove da espera; mudar o horário avisa os ativos (11.17, 11.18)", async () => {
    const antes = enviados.length;
    const r = await callTool(tOrg, "salvar_evento", formularioEvento({ evento: eventoId, capacidade: "12", inicio_hora: "18:30" }));
    expect(r.isError).toBeFalsy();
    const { data } = await db().from("ev_inscricoes").select("situacao").eq("evento_id", eventoId).eq("situacao", "confirmada");
    expect(data).toHaveLength(12);
    const novos = enviados.slice(antes);
    const titulo = formularioEvento().titulo;
    expect(novos.filter((m) => m.subject === COPY_EMAIL.promocao.assunto(titulo))).toHaveLength(2);
    // 49 ativos (50 menos a cancelada) recebem "o evento mudou".
    expect(novos.filter((m) => m.subject === COPY_EMAIL.eventoAlterado.assunto(titulo))).toHaveLength(49);
    expect(novos.find((m) => m.subject === COPY_EMAIL.eventoAlterado.assunto(titulo))!.text).toContain("18h30");
  });
});

describe("evento só com link e limite por usuário", () => {
  it("o formulário inscreve em evento não listado com o valor que ele mesmo preencheu", async () => {
    const t = await createTestToken(await createTestUser());
    const f = dados(await callTool(t, "abrir_formulario_inscricao", { evento: `http://localhost:3060/e/${slugOculto}` }));
    const ok = await callTool(t, "salvar_inscricao", { ...(f.valores as Record<string, unknown>), consentimento: true });
    expect(ok.isError).toBeFalsy();
    expect(ok.content[0].text).toMatch(/\/i\/[A-Za-z0-9_-]{43}/);
    expect(ok.content[0].text).not.toContain("Oculto");
  });
  it("mais de 5 pedidos de inscrição no mesmo minuto são recusados (11.14)", async () => {
    const t = await createTestToken(await createTestUser());
    const rs = [];
    for (let k = 0; k < 6; k++) rs.push(await callTool(t, "salvar_inscricao", inscricao({ evento: slugOculto })));
    expect(rs.slice(0, 5).every((x) => !x.isError)).toBe(true);
    expect(rs[5].isError).toBe(true);
    expect(rs[5].content[0].text).toBe(ERROS.limite_excedido);
  });
});

describe("sem MCP Apps (13.4)", () => {
  it("registrar_inscricao mostra a prévia, depois inscreve como agente", async () => {
    const carla = await createTestUser();
    const t = await createTestToken(carla);
    const previa = await callTool(t, "registrar_inscricao", inscricao(), SEM_UI);
    expect(previa.isError).toBeFalsy();
    const { count } = await db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("usuario_id", carla.id);
    expect(count).toBe(0);
    const ok = await callTool(t, "registrar_inscricao", { ...inscricao(), confirmar: true, token_previa: dados(previa).token_previa }, SEM_UI);
    expect(ok.isError).toBeFalsy();
    expect(ok.content[0].text).toMatch(/lista de espera/);
    const { data } = await db().from("ev_inscricoes").select("id, email").eq("usuario_id", carla.id).single();
    expect(data!.email).toBe(carla.email);
    const { data: trilha } = await db().from("ev_trilha").select("ator_tipo, origem").eq("inscricao_id", data!.id).eq("tipo", "inscricao_criada").single();
    expect(trilha).toEqual({ ator_tipo: "agente", origem: "mcp" });
    const minhas = dados(await callTool(t, "minhas_inscricoes"));
    expect((minhas.proximas as { id: string; situacao: string }[])[0]).toMatchObject({ id: data!.id, situacao: "lista_espera" });
  });
});
