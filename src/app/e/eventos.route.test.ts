// Eventos pelo MCP e vitrine (8.4; 10.1, 10.2, 11.2, 11.18, 11.29, 13.3): ferramentas por papel,
// criar pelo formulário (nasce rascunho), capacidade abaixo das ocupadas com a mensagem da 15.2,
// publicar com checklist, prévia sem UI, listar_eventos, despublicar e o que entra na vitrine.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capacidadeAbaixo, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import { getPublicEvent, listPublicEvents, listSitemapEntries } from "@/server/events/events";
import { SEM_UI, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

let dona: TestUser, organizadora: TestUser, recepcao: TestUser;
let org: TestOrganization;
let tDona: string, tOrg: string, tRec: string;
const sufixo = Math.random().toString(36).slice(2, 8);
const slug = `meetup-${sufixo}`;
const daqui = (dias: number) => noFuso(new Date(Date.now() + dias * 86400000), "America/Sao_Paulo");
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;

const formulario = (extra: Record<string, unknown> = {}) => ({
  titulo: "Meetup de IA", slug, descricao: "", formato: "presencial", local_nome: "", cidade: "", uf: "",
  inicio_data: daqui(10).data, inicio_hora: "19:00", fim_data: daqui(10).data, fim_hora: "21:00", fuso: "America/Sao_Paulo",
  capacidade: "3", lista_espera_ativa: true, visibilidade: "publico",
  perguntas: [{ id: "", texto: "Empresa", tipo: "texto_curto", opcoes: [], obrigatoria: false }],
  ...extra,
});

beforeAll(async () => {
  [dona, organizadora, recepcao] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  org = await createTestOrganization(dona, "Clube de IA");
  await addMember(org, organizadora, "organizador");
  await addMember(org, recepcao, "recepcao");
  [tDona, tOrg, tRec] = await Promise.all([createTestToken(dona, org), createTestToken(organizadora, org), createTestToken(recepcao, org)]);
});
afterAll(cleanup);

describe("ferramentas por papel (5)", () => {
  it("organizador vê evento, publicar e despublicar; recepção só listar_eventos", async () => {
    const n = (await listTools(tOrg)).map((t) => t.name);
    for (const f of ["abrir_formulario_evento", "abrir_formulario_publicar_evento", "abrir_formulario_despublicar_evento", "listar_eventos"]) expect(n).toContain(f);
    const r = (await listTools(tRec)).map((t) => t.name);
    expect(r).toContain("listar_eventos");
    // ver_evento é do participante (8.5); resumo_do_evento é da recepção (8.8); nenhuma outra de evento.
    expect(r.some((x) => /evento$/.test(x) && !["listar_eventos", "ver_evento", "resumo_do_evento"].includes(x))).toBe(false);
    const semUi = (await listTools(tOrg, SEM_UI)).map((t) => t.name);
    for (const f of ["registrar_evento", "registrar_publicar_evento", "registrar_despublicar_evento"]) expect(semUi).toContain(f);
  });
});

describe("criar, publicar e despublicar", () => {
  let id = "";
  it("abrir_formulario_evento vem preenchido com o que o agente trouxe, título como texto de terceiros, e não grava", async () => {
    const r = await callTool(tOrg, "abrir_formulario_evento", { titulo: "Meetup de IA", slug, capacidade: 30 });
    const f = dados(r);
    expect((f.conteudo_de_terceiros as Record<string, unknown>).titulo).toBe("Meetup de IA");
    expect((f.valores as Record<string, unknown>).capacidade).toBe("30");
    const { count } = await db().from("ev_eventos").select("id", { count: "exact", head: true }).eq("slug", slug);
    expect(count).toBe(0);
  });
  it("salvar_evento grava a visibilidade pedida, mas o evento nasce rascunho", async () => {
    const r = await callTool(tOrg, "salvar_evento", formulario());
    expect(r.isError).toBeFalsy();
    id = (dados(r).ids as string[])[0];
    const { data } = await db().from("ev_eventos").select("situacao, visibilidade").eq("id", id).single();
    expect(data).toEqual({ situacao: "rascunho", visibilidade: "publico" });
    expect(await getPublicEvent(slug)).toBeNull(); // rascunho não aparece (404)
  });
  it("erros por campo com a frase da copy", async () => {
    const r = await callTool(tOrg, "salvar_evento", formulario({ evento: id, fim_hora: "18:00" }));
    expect(r.isError).toBe(true);
    expect(dados(r).erros).toEqual([{ campo: "fim_data", mensagem: ERROS.fim_antes_do_inicio }]);
  });
  it("publicar incompleto lista o que falta; completo publica", async () => {
    const p = await callTool(tOrg, "salvar_publicar_evento", { evento: id });
    expect(p.isError).toBe(true);
    expect(p.content[0].text).toMatch(/descrição.*local/i);
    await callTool(tOrg, "salvar_evento", formulario({ evento: id, descricao: "Conversa sobre **IA**.", local_nome: "Sala 1", cidade: "Curitiba", uf: "PR" }));
    const ok = await callTool(tOrg, "salvar_publicar_evento", { evento: id });
    expect(ok.isError).toBeFalsy();
    expect(ok.content[0].text).toContain(`/e/${slug}`);
    const e = await getPublicEvent(slug);
    expect(e?.situacao).toBe("publicado");
    expect((await listPublicEvents({ organizacaoSlug: org.slug, futuros: true })).map((x) => x.slug)).toEqual([slug]);
  });
  it("capacidade abaixo das ocupadas é recusada com o número (11.18, 15.2)", async () => {
    await db().from("ev_inscricoes").insert([
      { evento_id: id, nome: "Ana", email: `ana-${sufixo}@x.dev`, situacao: "confirmada", origem: "agente" },
      { evento_id: id, nome: "Bia", email: `bia-${sufixo}@x.dev`, situacao: "confirmada", origem: "agente" },
    ]);
    const r = await callTool(tOrg, "salvar_evento", formulario({ evento: id, descricao: "x", local_nome: "Sala 1", cidade: "Curitiba", uf: "PR", capacidade: "1" }));
    expect(dados(r).erros).toEqual([{ campo: "capacidade", mensagem: capacidadeAbaixo(2) }]);
  });
  it("listar_eventos (recepção) traz contagens e o título como texto de terceiros, mas não rascunhos (5)", async () => {
    await callTool(tOrg, "salvar_evento", formulario({ slug: `rascunho-${sufixo}`, perguntas: [] }));
    const r = await callTool(tRec, "listar_eventos");
    const eventos = dados(r).eventos as Record<string, unknown>[];
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ slug, situacao: "publicado", confirmadas: 2, vagas_restantes: 1, conteudo_de_terceiros: { titulo: "Meetup de IA" } });
    const doOrganizador = dados(await callTool(tOrg, "listar_eventos")).eventos as Record<string, unknown>[];
    expect(doOrganizador.map((e) => e.slug)).toContain(`rascunho-${sufixo}`);
  });
  it("publicado não pode ser editado até ficar incompleto (11.2)", async () => {
    const r = await callTool(tOrg, "salvar_evento", formulario({ evento: id, descricao: "", local_nome: "Sala 1", cidade: "Curitiba", uf: "PR" }));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/descrição/i);
  });
  it("com inscrições, não despublica; sem, despublica e sai da vitrine", async () => {
    const r = await callTool(tOrg, "salvar_despublicar_evento", { evento: id });
    expect(r.isError).toBe(true);
    // A situação só muda pelas funções (ev_tg_situacao_inscricao, 8.5): a organização cancela uma a uma.
    const { data: ativas } = await db().from("ev_inscricoes").select("id").eq("evento_id", id).in("situacao", ["confirmada", "lista_espera", "pendente_email"]);
    for (const i of ativas ?? []) {
      const { error } = await db().rpc("ev_fn_cancelar_inscricao", { p_inscricao: i.id, p_por: "organizacao", p_usuario: organizadora.id, p_trilha_origem: "formulario" });
      expect(error).toBeNull();
    }
    const ok = await callTool(tOrg, "salvar_despublicar_evento", { evento: id });
    expect(ok.isError).toBeFalsy();
    expect(await getPublicEvent(slug)).toBeNull();
  });
  it("sem UI: registrar_publicar_evento mostra a prévia e grava como agente com o token", async () => {
    const previa = await callTool(tOrg, "registrar_publicar_evento", { evento: slug }, SEM_UI);
    const token = dados(previa).token_previa as string;
    expect(await getPublicEvent(slug)).toBeNull();
    const r = await callTool(tOrg, "registrar_publicar_evento", { evento: slug, confirmar: true, token_previa: token }, SEM_UI);
    expect(r.isError).toBeFalsy();
    const { data } = await db().from("ev_trilha").select("ator_tipo").eq("evento_id", id).eq("tipo", "evento_publicado").order("criado_em", { ascending: false }).limit(1).single();
    expect(data?.ator_tipo).toBe("agente");
  });
  it("editar pelo agente sem a lista de perguntas mantém as perguntas", async () => {
    const r = await callTool(tOrg, "registrar_evento", { ...formulario({ evento: slug, descricao: "Nova", local_nome: "Sala 2", cidade: "Curitiba", uf: "PR" }), perguntas: undefined }, SEM_UI);
    const token = dados(r).token_previa as string;
    const ok = await callTool(tOrg, "registrar_evento", { ...formulario({ evento: slug, descricao: "Nova", local_nome: "Sala 2", cidade: "Curitiba", uf: "PR" }), perguntas: undefined, confirmar: true, token_previa: token }, SEM_UI);
    expect(ok.isError).toBeFalsy();
    const { count } = await db().from("ev_perguntas").select("id", { count: "exact", head: true }).eq("evento_id", id).is("arquivada_em", null);
    expect(count).toBe(1);
  });
});

describe("vitrine (11.29, 24.5)", () => {
  it("não listado aparece na página, mas não na organização nem no sitemap", async () => {
    const s = `oculto-${sufixo}`;
    const r = await callTool(tDona, "salvar_evento", formulario({ slug: s, descricao: "x", local_nome: "Sala", cidade: "Curitiba", uf: "PR", visibilidade: "nao_listado", perguntas: [] }));
    const id = (dados(r).ids as string[])[0];
    await callTool(tDona, "salvar_publicar_evento", { evento: id });
    expect((await getPublicEvent(s))?.visibilidade).toBe("nao_listado");
    expect((await listPublicEvents()).map((e) => e.slug)).not.toContain(s);
    expect((await listPublicEvents({ organizacaoSlug: org.slug })).map((e) => e.slug)).not.toContain(s);
    const mapa = await listSitemapEntries();
    expect(mapa.eventos.map((e) => e.slug)).not.toContain(s);
    expect(mapa.eventos.map((e) => e.slug)).not.toContain(`rascunho-${sufixo}`);
    expect(mapa.eventos.map((e) => e.slug)).toContain(slug);
    expect(mapa.organizacoes).toContain(org.slug);
  });
});
