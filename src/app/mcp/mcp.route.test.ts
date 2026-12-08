// /mcp (8.2; 5.1, 6.3, 13): 401 com WWW-Authenticate, ferramentas por escopo e papel, varredura do
// registro (nada de salvar_*/opcoes_* visível ao modelo; anotações em todas), formulário com UI e
// prévia com token num cliente sem MCP Apps, e a revogação pelo formulário de conexões.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import { COM_UI, NAO_DIZ, SEM_UI, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, mcpRpc, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

let dona: TestUser, organizadora: TestUser, recepcao: TestUser, participante: TestUser;
let org: TestOrganization;
let tDona: string, tOrganizadora: string, tRecepcao: string, tParticipante: string;

beforeAll(async () => {
  [dona, organizadora, recepcao, participante] = await Promise.all([createTestUser(), createTestUser(), createTestUser(), createTestUser()]);
  org = await createTestOrganization(dona, "Clube de IA");
  await addMember(org, organizadora, "organizador");
  await addMember(org, recepcao, "recepcao");
  [tDona, tOrganizadora, tRecepcao, tParticipante] = await Promise.all([
    createTestToken(dona, org), createTestToken(organizadora, org), createTestToken(recepcao, org), createTestToken(participante),
  ]);
});
afterAll(cleanup);

const nomes = async (t: string, caps: unknown = COM_UI) => (await listTools(t, caps)).map((x) => x.name).sort();
const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;

describe("autenticação (6.3)", () => {
  it("sem token, com token desconhecido ou fora do formato: 401 com WWW-Authenticate", async () => {
    for (const t of [null, "evm_" + "x".repeat(43), "abc"]) {
      const r = await mcpRpc(t, "tools/list");
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toMatch(/^Bearer resource_metadata="http.+\/\.well-known\/oauth-protected-resource"$/);
      expect(r.headers.get("access-control-allow-origin")).toBe("*");
    }
  });
});

describe("ferramentas por escopo e papel (5.1)", () => {
  it("só participar: as do participante (8.5, 8.7), nenhuma ferramenta do organizador", async () => {
    const n = await nomes(tParticipante);
    expect(n).toEqual([
      "abrir_formulario_cancelar_inscricao", "abrir_formulario_conexoes", "abrir_formulario_excluir_meus_dados", "abrir_formulario_inscricao", "buscar_eventos", "exportar_meus_dados", "minhas_inscricoes",
      "opcoes_cancelar_inscricao", "opcoes_conexoes", "opcoes_excluir_meus_dados", "opcoes_inscricao", "quem_sou_eu", "salvar_cancelar_inscricao", "salvar_conexoes", "salvar_excluir_meus_dados", "salvar_inscricao", "ver_evento", "ver_ingresso",
    ]);
    const quem = dados(await callTool(tParticipante, "quem_sou_eu"));
    expect(quem).toMatchObject({ usuario: { email: participante.email }, escopos: ["participar"], organizacao: null });
  });
  it("texto de terceiros vem em conteudo_de_terceiros, com o aviso na descrição (20.3)", async () => {
    const quem = dados(await callTool(tDona, "quem_sou_eu"));
    expect(quem.organizacao).toEqual({ slug: org.slug, papel: "administrador", conteudo_de_terceiros: { nome: expect.any(String) } });
    const f = dados(await callTool(tDona, "abrir_formulario_organizacao"));
    expect(f.valores).not.toHaveProperty("nome");
    expect(f.valores).not.toHaveProperty("descricao");
    expect(f.conteudo_de_terceiros).toEqual({ nome: expect.any(String), descricao: expect.any(String) });
    for (const t of await listTools(tDona)) {
      if (["quem_sou_eu", "abrir_formulario_organizacao"].includes(t.name)) expect((t as { description?: string }).description, t.name).toContain("conteudo_de_terceiros");
    }
  });
  it("administrador vê o formulário da organização; organizador e recepção não", async () => {
    expect(await nomes(tDona)).toContain("abrir_formulario_organizacao");
    for (const t of [tOrganizadora, tRecepcao]) expect(await nomes(t)).not.toContain("abrir_formulario_organizacao");
    expect(dados(await callTool(tRecepcao, "quem_sou_eu"))).toMatchObject({ escopos: ["participar", "organizar"], organizacao: { slug: org.slug, papel: "recepcao" } });
  });
  it("chamar uma ferramenta que não aparece para o papel é recusado", async () => {
    const r = await mcpRpc(tOrganizadora, "tools/call", { name: "salvar_organizacao", arguments: { nome: "X", slug: org.slug, email_contato: "a@b.dev" } });
    expect(r.body.error ?? r.body.result?.isError).toBeTruthy();
  });
  it("membro removido perde o escopo organizar na hora", async () => {
    const saindo = await createTestUser();
    await addMember(org, saindo, "administrador");
    const t = await createTestToken(saindo, org);
    expect(await nomes(t)).toContain("abrir_formulario_organizacao");
    await db().from("ev_membros").update({ removido_em: new Date().toISOString() }).eq("organizacao_id", org.id).eq("usuario_id", saindo.id);
    expect(await nomes(t)).not.toContain("abrir_formulario_organizacao");
    expect(dados(await callTool(t, "quem_sou_eu"))).toMatchObject({ escopos: ["participar"], organizacao: null });
  });
});

describe("varredura do registro (13.2 e 13.4)", () => {
  it("em todo token e cliente: nada de salvar_*/opcoes_* visível ao modelo, anotações em todas, registrar_* só sem UI", async () => {
    for (const t of [tDona, tOrganizadora, tRecepcao, tParticipante]) {
      for (const caps of [COM_UI, SEM_UI, NAO_DIZ]) {
        const tools = await listTools(t, caps);
        for (const tool of tools) {
          const vis = tool._meta?.ui?.visibility;
          if (/^(salvar|opcoes)_/.test(tool.name)) expect(vis, tool.name).toEqual(["app"]);
          else expect(vis ?? ["model"], tool.name).toContain("model");
          expect(tool.annotations, tool.name).toBeDefined();
          expect(typeof tool.annotations!.readOnlyHint, tool.name).toBe("boolean");
        }
        const n = tools.map((x) => x.name);
        // registrar_checkin é operação (classe O, 8.7), não a prévia de um formulário.
        if (caps === COM_UI) expect(n.some((x) => x.startsWith("registrar_") && x !== "registrar_checkin")).toBe(false);
        // Sem UI, e sem dizer nada numa conexão que nunca disse: nada de formulário nem salvar_*.
        if (caps !== COM_UI) expect(n.some((x) => /^(abrir_formulario|salvar|opcoes)_/.test(x)), n.join()).toBe(false);
        // Conexões não tem prévia: sem UI, não há caminho para o modelo revogar.
        expect(n).not.toContain("registrar_conexoes");
      }
    }
    expect(await nomes(tDona, SEM_UI)).toContain("registrar_organizacao");
    expect(await nomes(tDona, NAO_DIZ)).toContain("registrar_organizacao");
  });
  it("cliente de 2025: vale o que ele disse no initialize da conexão", async () => {
    const t = await createTestToken(dona, org);
    const iniciar = (capabilities: unknown) =>
      mcpRpc(t, "initialize", { protocolVersion: "2025-06-18", capabilities, clientInfo: { name: "teste", version: "1" } }, NAO_DIZ);
    expect(await nomes(t, NAO_DIZ)).not.toContain("salvar_organizacao");
    expect((await iniciar(COM_UI)).status).toBe(200);
    expect(await nomes(t, NAO_DIZ)).toEqual(expect.arrayContaining(["abrir_formulario_organizacao", "salvar_organizacao"]));
    expect(await nomes(t, NAO_DIZ)).not.toContain("registrar_organizacao");
    await iniciar(SEM_UI);
    const n = await nomes(t, NAO_DIZ);
    expect(n).toContain("registrar_organizacao");
    expect(n).not.toContain("salvar_organizacao");
  });
});

describe("organização pelo formulário e pela prévia (10.2 e 13.4)", () => {
  it("abrir_formulario_organizacao vem preenchido e não grava; salvar_organizacao grava com origem formulário", async () => {
    const f = dados(await callTool(tDona, "abrir_formulario_organizacao", { nome: "Clube de IA SP" }));
    expect(f).toMatchObject({ acao: "organizacao", valores: { slug: org.slug }, conteudo_de_terceiros: { nome: "Clube de IA SP" } });
    expect((await db().from("ev_organizacoes").select("nome").eq("id", org.id).single()).data!.nome).toBe("Clube de IA");
    const s = dados(await callTool(tDona, "salvar_organizacao", { nome: "Clube de IA SP", slug: org.slug, email_contato: "oi@clube.dev", __editado: true }));
    expect(s).toMatchObject({ ok: true });
    const { data } = await db().from("ev_trilha").select("ator_tipo, origem, dados").eq("organizacao_id", org.id).eq("tipo", "organizacao_editada").order("criado_em", { ascending: false }).limit(1).single();
    expect(data).toMatchObject({ ator_tipo: "usuario", origem: "formulario" });
  });
  it("salvar com campo inválido devolve o campo, sem gravar", async () => {
    const s = dados(await callTool(tDona, "salvar_organizacao", { nome: "X", slug: "Slug Ruim!", email_contato: "nao-e-email" }));
    expect(s.ok).toBe(false);
    expect((s.erros as { campo: string }[]).map((e) => e.campo).sort()).toEqual(["email_contato", "nome", "slug"]);
  });
  it("sem UI: prévia + token não grava; dado adulterado e token ruim são recusados; o token certo grava como agente", async () => {
    const pedido = { nome: "Clube de IA Brasil", slug: org.slug, email_contato: "oi@clube.dev", descricao: "Encontros mensais" };
    const p = await callTool(tDona, "registrar_organizacao", pedido, SEM_UI);
    const { token_previa, previa } = dados(p) as { token_previa: string; previa: unknown };
    expect(previa).toEqual(pedido);
    expect(token_previa).toBeTruthy();
    expect((await db().from("ev_organizacoes").select("nome").eq("id", org.id).single()).data!.nome).not.toBe("Clube de IA Brasil");

    const adulterado = await callTool(tDona, "registrar_organizacao", { ...pedido, nome: "Outro nome", confirmar: true, token_previa }, SEM_UI);
    expect(adulterado.isError).toBe(true);
    expect(dados(adulterado)).toMatchObject({ codigo: "previa_divergente" });
    const ruim = await callTool(tDona, "registrar_organizacao", { ...pedido, confirmar: true, token_previa: "x.y" }, SEM_UI);
    expect(dados(ruim)).toMatchObject({ codigo: "previa_invalida" });
    // O token de prévia é da conexão: em outra conexão, mesmo da mesma pessoa, não serve.
    const outraConexao = await createTestToken(dona, org);
    const alheio = await callTool(outraConexao, "registrar_organizacao", { ...pedido, confirmar: true, token_previa }, SEM_UI);
    expect(alheio.isError).toBe(true);

    const ok = await callTool(tDona, "registrar_organizacao", { ...pedido, confirmar: true, token_previa }, SEM_UI);
    expect(dados(ok)).toMatchObject({ ok: true });
    const { data: o } = await db().from("ev_organizacoes").select("nome, descricao").eq("id", org.id).single();
    expect(o).toEqual({ nome: "Clube de IA Brasil", descricao: "Encontros mensais" });
    const { data } = await db().from("ev_trilha").select("ator_tipo, origem").eq("organizacao_id", org.id).eq("tipo", "organizacao_editada").order("criado_em", { ascending: false }).limit(1).single();
    expect(data).toEqual({ ator_tipo: "agente", origem: "mcp" });
  });
});

describe("conexões (6.3)", () => {
  it("opcoes_conexoes lista as conexões da própria pessoa; salvar_conexoes revoga e o token passa a dar 401", async () => {
    const outro = await createTestToken(participante);
    const op = dados(await callTool(tParticipante, "opcoes_conexoes")) as { opcoes: { conexoes: { valor: string; rotulo: string }[] } };
    expect(op.opcoes.conexoes.length).toBe(2);
    const { data: alvo } = await db().from("ev_credenciais").select("id").eq("valor_hash", hashToken(outro)).single();
    expect(op.opcoes.conexoes.map((x) => x.valor)).toContain(alvo!.id);
    expect(dados(await callTool(tParticipante, "salvar_conexoes", { credencial: alvo!.id }))).toMatchObject({ ok: true });
    expect((await mcpRpc(outro, "tools/list")).status).toBe(401);
    expect((await mcpRpc(tParticipante, "tools/list")).status).toBe(200);
  });
  it("a conexão de outra pessoa não pode ser revogada", async () => {
    const { data } = await db().from("ev_credenciais").select("id").eq("usuario_id", dona.id).limit(1).single();
    const r = dados(await callTool(tParticipante, "salvar_conexoes", { credencial: data!.id }));
    expect(r.ok).toBe(false);
    expect((await mcpRpc(tDona, "tools/list")).status).toBe(200);
  });
});
