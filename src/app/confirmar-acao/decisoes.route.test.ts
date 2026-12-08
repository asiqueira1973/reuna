// Decisões D (8.9; 0 princípio 2, 5, 7.4, 11.19, 11.20, 12, 13.4, 13.5): nenhuma ferramenta visível
// ao modelo cancela, remove ou exclui (com ou sem formulário); o formulário confere o endereço
// digitado e manda um e-mail por inscrito com o motivo; remover sobe a espera; excluir só pelo
// administrador e recusado com evento em andamento; sem formulário, o pedido vai por e-mail à
// própria pessoa e só a página /confirmar-acao (mesma conta, 15 min, uso único) executa.
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COPY_MCP, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { previewPending } from "@/server/decisions/pending";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { SEM_UI, SITE, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

const sufixo = Math.random().toString(36).slice(2, 8);
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const email = (n: string) => `${n}-${sufixo}@decisoes.dev`;
const enviados: EmailMessage[] = [];
const D = /cancelar_evento|remover_inscrito|excluir_organizacao/;

let dona: TestUser, organizadora: TestUser, rec: TestUser;
let org: TestOrganization;
let tDona: string, tOrg: string, tRec: string;
const ev: Record<"a" | "b" | "c", { slug: string; id: string }> = { a: { slug: `dec-a-${sufixo}`, id: "" }, b: { slug: `dec-b-${sufixo}`, id: "" }, c: { slug: `dec-c-${sufixo}`, id: "" } };

const formularioEvento = (s: string, capacidade: string) => ({
  titulo: `Encontro ${s}`, slug: s, descricao: "Conversa aberta.", formato: "presencial", local_nome: "Sala 1", cidade: "Natal", uf: "RN",
  inicio_data: daqui(9).data, inicio_hora: "19:00", fim_data: daqui(9).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade, lista_espera_ativa: true, visibilidade: "publico", perguntas: [],
});

async function inscrever(slug: string, n: string) {
  const r = await callTool(tOrg, "salvar_adicionar_inscrito", { evento: slug, nome: `${n} ${sufixo}`, email: email(n) });
  expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
}
const inscricao = async (eventoId: string, n: string) =>
  (await db().from("ev_inscricoes").select("id, situacao, cancelada_por").eq("evento_id", eventoId).eq("email", email(n)).single()).data!;
const situacaoEvento = async (id: string) => (await db().from("ev_eventos").select("situacao, motivo_cancelamento").eq("id", id).single()).data!;

// Último link /confirmar-acao/{token} mandado para um e-mail.
function linkPara(para: string): string {
  const m = [...enviados].reverse().find((x) => x.to === para && x.text.includes("/confirmar-acao/"));
  return m!.text.match(/\/confirmar-acao\/([A-Za-z0-9_-]+)/)![1];
}

async function confirmar(token: string, u: TestUser | null, origin = SITE) {
  const { POST } = await import("@/app/confirmar-acao/[token]/enviar/route");
  const req = new NextRequest(`${SITE}/confirmar-acao/${token}/enviar`, {
    method: "POST",
    headers: { origin, ...(u ? { cookie: u.cookie } : {}), "content-type": "application/x-www-form-urlencoded" },
    body: "",
  });
  const res = await POST(req, { params: Promise.resolve({ token }) });
  return { status: res.status, location: res.headers.get("location") ?? "" };
}

beforeAll(async () => {
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
  [dona, organizadora, rec] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  org = await createTestOrganization(dona, "Clube das Decisões");
  await addMember(org, organizadora, "organizador");
  await addMember(org, rec, "recepcao");
  [tDona, tOrg, tRec] = await Promise.all([createTestToken(dona, org), createTestToken(organizadora, org), createTestToken(rec, org)]);
  for (const [k, cap] of [["a", "2"], ["b", "1"], ["c", "5"]] as const) {
    const r = await callTool(tOrg, "salvar_evento", formularioEvento(ev[k].slug, cap));
    ev[k].id = (dados(r).ids as string[])[0];
    expect((await callTool(tOrg, "salvar_publicar_evento", { evento: ev[k].id })).isError).toBeFalsy();
  }
  for (const n of ["ana", "bia", "caio"]) await inscrever(ev.a.slug, n); // caio na espera
  for (const n of ["dani", "edu"]) await inscrever(ev.b.slug, n); // edu na espera
  await inscrever(ev.c.slug, "fabi");
});
afterAll(async () => {
  setMailerForTests(null);
  await cleanup();
});

describe("nenhuma ferramenta do modelo decide (0, 13.3)", () => {
  it("com formulário: só abrir_formulario_* (modelo); opcoes_* e salvar_* só para o app; nada de registrar_*", async () => {
    const tools = await listTools(tDona);
    const d = tools.filter((t) => D.test(t.name));
    expect(d.map((t) => t.name).sort()).toEqual(
      ["abrir_formulario_cancelar_evento", "abrir_formulario_excluir_organizacao", "abrir_formulario_remover_inscrito", "opcoes_cancelar_evento", "opcoes_excluir_organizacao", "opcoes_remover_inscrito", "salvar_cancelar_evento", "salvar_excluir_organizacao", "salvar_remover_inscrito"].sort(),
    );
    for (const t of d.filter((x) => !x.name.startsWith("abrir_"))) expect(t._meta?.ui?.visibility).toEqual(["app"]);
    expect(tools.map((t) => t.name)).not.toContain("pedir_confirmacao_por_email");
  });
  it("sem formulário: nenhuma ferramenta D; só pedir_confirmacao_por_email", async () => {
    const nomes = (await listTools(tOrg, SEM_UI)).map((t) => t.name);
    expect(nomes.filter((n) => D.test(n))).toEqual([]);
    expect(nomes).toContain("pedir_confirmacao_por_email");
  });
  it("por papel: organizador não vê excluir; recepção não vê nenhuma", async () => {
    const o = (await listTools(tOrg)).map((t) => t.name);
    expect(o).toContain("abrir_formulario_cancelar_evento");
    expect(o).not.toContain("abrir_formulario_excluir_organizacao");
    expect((await listTools(tRec)).map((t) => t.name).filter((n) => D.test(n))).toEqual([]);
    // Sem formulário, a recepção só pede excluir_meus_dados (8.10), nunca uma ação da organização.
    const p = (await listTools(tRec, SEM_UI)).find((t) => t.name === "pedir_confirmacao_por_email") as unknown as { inputSchema: { properties: { acao: { enum: string[] } } } };
    expect(p.inputSchema.properties.acao.enum).toEqual(["excluir_meus_dados"]);
  });
});

describe("cancelar evento pelo formulário (11.19, 12)", () => {
  it("o formulário abre com o evento e o aviso de quantos recebem; não grava", async () => {
    const f = dados(await callTool(tOrg, "abrir_formulario_cancelar_evento", { evento: ev.a.slug, motivo: "Chuva" }));
    expect(f.valores).toMatchObject({ evento: ev.a.slug, motivo: "Chuva", confirmacao: "" });
    expect(f.avisos).toEqual([COPY_MCP.form.cancelar_evento.aviso(3)]);
    expect((await situacaoEvento(ev.a.id)).situacao).toBe("publicado");
  });
  it("endereço digitado errado ou sem motivo: recusa e nada muda", async () => {
    const errado = await callTool(tOrg, "salvar_cancelar_evento", { evento: ev.a.slug, motivo: "Chuva", confirmacao: "outro-endereco" });
    expect(dados(errado).erros).toEqual([{ campo: "confirmacao", mensagem: ERROS.confirmacao_nao_confere }]);
    const semMotivo = await callTool(tOrg, "salvar_cancelar_evento", { evento: ev.a.slug, motivo: " ", confirmacao: ev.a.slug });
    expect(dados(semMotivo).erros).toEqual([{ campo: "motivo", mensagem: ERROS.motivo_invalido }]);
    expect((await situacaoEvento(ev.a.id)).situacao).toBe("publicado");
  });
  it("cancela: inscrições canceladas, um e-mail com o motivo por pessoa, trilha sem o motivo", async () => {
    const antes = enviados.length;
    const r = await callTool(tOrg, "salvar_cancelar_evento", { evento: ev.a.slug, motivo: "O espaço fechou por obra.", confirmacao: ev.a.slug.toUpperCase() });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(dados(r).resumo).toBe(COPY_MCP.form.cancelar_evento.resumo(3));
    expect(await situacaoEvento(ev.a.id)).toEqual({ situacao: "cancelado", motivo_cancelamento: "O espaço fechou por obra." });
    for (const n of ["ana", "bia", "caio"]) expect(await inscricao(ev.a.id, n)).toMatchObject({ situacao: "cancelada", cancelada_por: "evento_cancelado" });
    const novos = enviados.slice(antes);
    expect(novos.map((m) => m.to).sort()).toEqual([email("ana"), email("bia"), email("caio")].sort());
    for (const m of novos) expect(m.text).toContain("O espaço fechou por obra.");
    const { data: trilha } = await db().from("ev_trilha").select("tipo, origem, dados").eq("evento_id", ev.a.id).eq("tipo", "evento_cancelado").single();
    expect(trilha).toMatchObject({ origem: "formulario", dados: { inscricoes_canceladas: 3 } });
    expect(JSON.stringify(trilha)).not.toContain("obra");
    // Cancelado não se cancela de novo.
    const outra = await callTool(tOrg, "salvar_cancelar_evento", { evento: ev.a.slug, motivo: "De novo", confirmacao: ev.a.slug });
    expect(dados(outra).erros).toEqual([{ campo: "evento", mensagem: ERROS.evento_nao_cancelavel }]);
  });
  it("evento grande: as 1100 notificações entram na fila de uma vez", async () => {
    const s = `dec-g-${sufixo}`;
    const r = await callTool(tOrg, "salvar_evento", formularioEvento(s, "2000"));
    const id = (dados(r).ids as string[])[0];
    expect((await callTool(tOrg, "salvar_publicar_evento", { evento: id })).isError).toBeFalsy();
    const N = 1100;
    const linhas = Array.from({ length: N }, (_, k) => ({ evento_id: id, nome: `Pessoa ${k}`, email: `g${k}-${sufixo}@grande.dev`, situacao: "confirmada" as const, origem: "agente" as const }));
    for (let k = 0; k < N; k += 500) expect((await db().from("ev_inscricoes").insert(linhas.slice(k, k + 500))).error).toBeNull();
    const c = await callTool(tOrg, "salvar_cancelar_evento", { evento: s, motivo: "Sem local.", confirmacao: s });
    expect(dados(c).resumo).toBe(COPY_MCP.form.cancelar_evento.resumo(N));
    const { count } = await db().from("ev_notificacoes").select("id", { count: "exact", head: true }).like("chave_idempotencia", `evento_cancelado:${id}:%`);
    expect(count).toBe(N);
  });
});

describe("remover inscrito pelo formulário (11.20)", () => {
  it("remove quem ocupava vaga, avisa a pessoa e a espera sobe com ingresso", async () => {
    const dani = await inscricao(ev.b.id, "dani");
    const antes = enviados.length;
    const r = await callTool(tOrg, "salvar_remover_inscrito", { inscricao: dani.id, motivo: "Pedido da própria pessoa." });
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(await inscricao(ev.b.id, "dani")).toMatchObject({ situacao: "cancelada", cancelada_por: "organizacao" });
    expect((await inscricao(ev.b.id, "edu")).situacao).toBe("confirmada");
    const novos = enviados.slice(antes);
    expect(novos.find((m) => m.to === email("dani"))!.text).toContain("Pedido da própria pessoa.");
    expect(novos.find((m) => m.to === email("edu"))!.text).toMatch(/\/i\/[A-Za-z0-9_-]{43}/);
    // Já cancelada: recusa.
    const de_novo = await callTool(tOrg, "salvar_remover_inscrito", { inscricao: dani.id });
    expect(dados(de_novo).erros).toEqual([{ campo: "inscricao", mensagem: ERROS.inscricao_inativa }]);
  });
});

describe("sem formulário: confirmação por e-mail (13.4, 13.5)", () => {
  it("o pedido não muda nada; o link vai para a própria pessoa", async () => {
    const r = await callTool(tOrg, "pedir_confirmacao_por_email", { acao: "cancelar_evento", evento: ev.c.slug, motivo: "Palestrante doente." }, SEM_UI);
    expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
    expect(dados(r)).toMatchObject({ ok: true, enviado_para: organizadora.email, vale_minutos: 15 });
    expect((await situacaoEvento(ev.c.id)).situacao).toBe("publicado");
    const token = linkPara(organizadora.email);
    expect(await previewPending(token, organizadora.id)).toMatchObject({ acao: "cancelar_evento" });
    // Pedido inválido: erro do campo, sem e-mail.
    const ruim = await callTool(tOrg, "pedir_confirmacao_por_email", { acao: "cancelar_evento", evento: ev.c.slug }, SEM_UI);
    expect(ruim.isError).toBe(true);
    expect(JSON.stringify(ruim.structuredContent)).toContain(ERROS.motivo_invalido);
  });
  it("só confirma com a mesma conta, pelo site, uma vez", async () => {
    const token = linkPara(organizadora.email);
    expect((await confirmar(token, null)).status).toBe(401);
    expect((await confirmar(token, organizadora, "https://outro.site")).status).toBe(403);
    expect((await confirmar(token, rec)).location).toContain("erro=outro_usuario");
    expect((await situacaoEvento(ev.c.id)).situacao).toBe("publicado");
    const antes = enviados.length;
    const ok = await confirmar(token, organizadora);
    expect(ok).toMatchObject({ status: 303 });
    expect(ok.location).toContain("/confirmar-acao/feito?acao=cancelar_evento");
    expect(await situacaoEvento(ev.c.id)).toEqual({ situacao: "cancelado", motivo_cancelamento: "Palestrante doente." });
    expect(enviados.slice(antes).map((m) => m.to)).toEqual([email("fabi")]);
    const { data: trilha } = await db().from("ev_trilha").select("origem").eq("evento_id", ev.c.id).eq("tipo", "evento_cancelado").single();
    expect(trilha!.origem).toBe("web");
    expect((await confirmar(token, organizadora)).location).toContain("erro=acao_usada");
    expect(await previewPending(token, organizadora.id)).toEqual({ codigo: "acao_usada" });
    expect(await previewPending("nao-existe", organizadora.id)).toEqual({ codigo: "acao_invalida" });
  });
  it("link vencido não executa", async () => {
    const edu = await inscricao(ev.b.id, "edu");
    expect((await callTool(tOrg, "pedir_confirmacao_por_email", { acao: "remover_inscrito", inscricao: edu.id }, SEM_UI)).isError).toBeFalsy();
    const token = linkPara(organizadora.email);
    await db().from("ev_acoes_pendentes").update({ expira_em: new Date(Date.now() - 1000).toISOString() }).eq("usuario_id", organizadora.id).is("confirmada_em", null);
    expect(await previewPending(token, organizadora.id)).toEqual({ codigo: "acao_vencida" });
    expect((await confirmar(token, organizadora)).location).toContain("erro=acao_vencida");
    expect((await inscricao(ev.b.id, "edu")).situacao).toBe("confirmada");
  });
  it("quem perdeu o papel depois do pedido vê a recusa na página e não executa", async () => {
    const fabi = await inscricao(ev.b.id, "edu");
    expect((await callTool(tOrg, "pedir_confirmacao_por_email", { acao: "remover_inscrito", inscricao: fabi.id }, SEM_UI)).isError).toBeFalsy();
    const token = linkPara(organizadora.email);
    await db().from("ev_membros").update({ papel: "recepcao" }).eq("organizacao_id", org.id).eq("usuario_id", organizadora.id);
    try {
      expect(await previewPending(token, organizadora.id)).toEqual({ codigo: "papel_insuficiente" });
      expect((await confirmar(token, organizadora)).location).toContain("erro=papel_insuficiente");
      expect((await inscricao(ev.b.id, "edu")).situacao).toBe("confirmada");
    } finally {
      await db().from("ev_membros").update({ papel: "organizador" }).eq("organizacao_id", org.id).eq("usuario_id", organizadora.id);
    }
  });
  it("organizador não pede exclusão da organização", async () => {
    const r = await callTool(tOrg, "pedir_confirmacao_por_email", { acao: "excluir_organizacao" }, SEM_UI);
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.structuredContent)).toContain(ERROS.papel_insuficiente);
  });
});

describe("excluir organização (7.4)", () => {
  it("recusada com evento publicado em andamento; depois de cancelar, sai do ar pelo link", async () => {
    const recusa = await callTool(tDona, "salvar_excluir_organizacao", { confirmacao: org.slug });
    expect(JSON.stringify(recusa.structuredContent)).toContain(ERROS.organizacao_com_eventos);
    const errado = await callTool(tDona, "salvar_excluir_organizacao", { confirmacao: "nao-e-esta" });
    expect(dados(errado).erros).toEqual([{ campo: "confirmacao", mensagem: ERROS.confirmacao_nao_confere }]);
    expect((await callTool(tDona, "salvar_cancelar_evento", { evento: ev.b.slug, motivo: "Encerrando o clube.", confirmacao: ev.b.slug })).isError).toBeFalsy();
    expect((await callTool(tDona, "pedir_confirmacao_por_email", { acao: "excluir_organizacao" }, SEM_UI)).isError).toBeFalsy();
    const token = linkPara(dona.email);
    expect((await previewPending(token, dona.id)) as { resumo: string }).toMatchObject({ acao: "excluir_organizacao" });
    expect((await confirmar(token, dona)).location).toContain("acao=excluir_organizacao");
    const { data } = await db().from("ev_organizacoes").select("excluida_em").eq("id", org.id).single();
    expect(data!.excluida_em).toBeTruthy();
    const { data: trilha } = await db().from("ev_trilha").select("origem").eq("organizacao_id", org.id).eq("tipo", "organizacao_excluida").single();
    expect(trilha!.origem).toBe("web");
  });
});
