// Equipe (8.3; 5, 10.1, 10.2, 11.23): convite pelo formulário com e-mail na fila, aceite só pelo
// mesmo e-mail e dentro de 7 dias, listar_equipe, mudar papel e remover (o removido perde
// "organizar" na chamada seguinte) e a fila de e-mail (corpo apagado ao enviar; desiste na 5ª).
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { requireToken } from "@/server/auth/credential";
import { db } from "@/server/db/client";
import { setMailerForTests, type EmailMessage } from "@/server/email/mailer";
import { deliver, enqueue } from "@/server/email/outbox";
import { getInviteByToken } from "@/server/org/members";
import { SITE, addMember, callTool, cleanup, createTestOrganization, createTestToken, createTestUser, listTools, type TestOrganization, type TestUser, type ToolResult } from "../../../tests/helpers";

let dona: TestUser, organizadora: TestUser, recepcao: TestUser;
let org: TestOrganization;
let tDona: string, tOrganizadora: string, tRecepcao: string;
const enviados: EmailMessage[] = [];

beforeAll(async () => {
  [dona, organizadora, recepcao] = await Promise.all([createTestUser(), createTestUser(), createTestUser()]);
  org = await createTestOrganization(dona, "Clube da Equipe");
  await addMember(org, organizadora, "organizador");
  await addMember(org, recepcao, "recepcao");
  [tDona, tOrganizadora, tRecepcao] = await Promise.all([createTestToken(dona, org), createTestToken(organizadora, org), createTestToken(recepcao, org)]);
  setMailerForTests({ send: async (m) => (enviados.push(m), { id: `teste-${enviados.length}` }) });
});
afterAll(async () => {
  setMailerForTests(null);
  await db().from("ev_notificacoes").delete().like("chave_idempotencia", "teste:%");
  await cleanup();
});

const dados = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const nomes = async (t: string) => (await listTools(t)).map((x) => x.name);

// Convida pelo formulário e devolve o token do link do e-mail enviado.
async function convidar(email: string, papel = "organizador"): Promise<string> {
  const antes = enviados.length;
  const r = await callTool(tDona, "salvar_equipe", { operacao: "convidar", email, papel });
  expect(r.isError, JSON.stringify(r.structuredContent)).toBeFalsy();
  expect(enviados.length).toBe(antes + 1);
  const link = enviados.at(-1)!.text.match(/\/convite\/([A-Za-z0-9_-]+)/);
  return link![1];
}

async function aceitar(token: string, u: TestUser | null, form: Record<string, string> = {}, origin = SITE) {
  const { POST } = await import("@/app/convite/[token]/aceitar/route");
  const req = new NextRequest(`${SITE}/convite/${token}/aceitar`, {
    method: "POST",
    headers: { origin, ...(u ? { cookie: u.cookie } : {}), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const res = await POST(req, { params: Promise.resolve({ token }) });
  return { status: res.status, location: res.headers.get("location") ?? "" };
}

describe("convite (5; 11.23)", () => {
  it("só o administrador vê o formulário da equipe; organizador vê listar_equipe; recepção, nenhum dos dois", async () => {
    expect(await nomes(tDona)).toEqual(expect.arrayContaining(["abrir_formulario_equipe", "listar_equipe"]));
    expect(await nomes(tOrganizadora)).toContain("listar_equipe");
    expect(await nomes(tOrganizadora)).not.toContain("abrir_formulario_equipe");
    expect(await nomes(tRecepcao)).not.toContain("listar_equipe");
    const r = await callTool(tOrganizadora, "salvar_equipe", { operacao: "convidar", email: "x@teste.dev", papel: "recepcao" }).catch((e: Error) => e);
    expect(r instanceof Error || (r as ToolResult).isError).toBe(true);
  });

  it("o formulário abre preenchido e não grava nada", async () => {
    const f = dados(await callTool(tDona, "abrir_formulario_equipe", { email: "nova@teste.dev", papel: "recepcao" }));
    expect(f.valores).toMatchObject({ operacao: "convidar", email: "nova@teste.dev", papel: "recepcao" });
    const { count } = await db().from("ev_convites").select("id", { count: "exact", head: true }).eq("organizacao_id", org.id).eq("email", "nova@teste.dev");
    expect(count).toBe(0);
  });

  it("convidar manda o e-mail pela fila, com remetente da organização, e apaga o corpo depois de enviar", async () => {
    const convidada = await createTestUser();
    await convidar(convidada.email);
    const m = enviados.at(-1)!;
    expect(m).toMatchObject({ to: convidada.email, fromName: org.nome, replyTo: `contato@${org.slug}.dev` });
    expect(m.subject).toContain(org.nome);
    const { data } = await db().from("ev_notificacoes").select("situacao, tentativas, corpo_html, corpo_texto").eq("email", convidada.email).single();
    expect(data).toEqual({ situacao: "enviada", tentativas: 1, corpo_html: null, corpo_texto: null });
    const { data: trilha } = await db().from("ev_trilha").select("dados").eq("organizacao_id", org.id).eq("tipo", "membro_convidado");
    expect(JSON.stringify(trilha)).not.toContain("@");
  });

  it("e-mail de membro ativo e e-mail inválido voltam marcados no campo", async () => {
    const r1 = dados(await callTool(tDona, "salvar_equipe", { operacao: "convidar", email: organizadora.email, papel: "recepcao" }));
    expect(r1).toMatchObject({ ok: false, erros: [{ campo: "email" }] });
    const r2 = dados(await callTool(tDona, "salvar_equipe", { operacao: "convidar", email: "sem-arroba", papel: "recepcao" }));
    expect(r2).toMatchObject({ ok: false, erros: [{ campo: "email" }] });
  });

  it("só o mesmo e-mail aceita; Termos na primeira vez; sem Origin do site, 403", async () => {
    const convidada = await createTestUser({ accepted: false });
    const token = await convidar(convidada.email, "recepcao");
    expect(await getInviteByToken(token)).toMatchObject({ situacao: "valido", organizacao: org.nome, papel: "recepcao" });

    expect((await aceitar(token, convidada, {}, "https://outro.site")).status).toBe(403);
    expect((await aceitar(token, null)).status).toBe(401);
    const intrusa = await createTestUser();
    expect((await aceitar(token, intrusa)).location).toContain("erro=convite_outro_email");
    expect((await aceitar(token, convidada)).location).toContain("erro=termos_obrigatorios");

    const ok = await aceitar(token, convidada, { aceite: "sim" });
    expect(ok.status).toBe(303);
    expect(ok.location).toBe(`${SITE}/convite/aceito?org=${org.slug}`);
    const { data } = await db().from("ev_membros").select("papel").eq("organizacao_id", org.id).eq("usuario_id", convidada.id).is("removido_em", null).single();
    expect(data?.papel).toBe("recepcao");
    expect((await aceitar(token, convidada)).location).toContain("erro=convite_invalido");
    expect(await getInviteByToken(token)).toEqual({ situacao: "invalido" });
  });

  it("convite vencido (7 dias) não vale; reenviar troca o link e o anterior deixa de valer", async () => {
    const convidada = await createTestUser();
    const antigo = await convidar(convidada.email);
    const { data: c } = await db().from("ev_convites").select("id, expira_em, criado_em").eq("organizacao_id", org.id).eq("email", convidada.email).is("cancelado_em", null).single();
    expect(new Date(c!.expira_em).getTime() - new Date(c!.criado_em).getTime()).toBeCloseTo(7 * 24 * 3600 * 1000, -5);

    const r = await callTool(tDona, "salvar_equipe", { operacao: "reenviar", convite: c!.id });
    expect(r.isError).toBeFalsy();
    const novo = enviados.at(-1)!.text.match(/\/convite\/([A-Za-z0-9_-]+)/)![1];
    expect(novo).not.toBe(antigo);
    expect(await getInviteByToken(antigo)).toEqual({ situacao: "invalido" });

    await db().from("ev_convites").update({ expira_em: new Date(Date.now() - 1000).toISOString() }).eq("organizacao_id", org.id).eq("email", convidada.email).is("cancelado_em", null);
    expect(await getInviteByToken(novo)).toEqual({ situacao: "vencido" });
    expect((await aceitar(novo, convidada)).location).toContain("erro=convite_vencido");
  });

  it("cancelar convite pelo formulário", async () => {
    const token = await convidar(`c-${randomUUID().slice(0, 6)}@teste.dev`);
    const { opcoes } = dados(await callTool(tDona, "opcoes_equipe")) as { opcoes: { convites: { valor: string }[] } };
    const { data: c } = await db().from("ev_convites").select("id").eq("token_hash", (await import("@/server/auth/tokens")).hashToken(token)).single();
    expect(opcoes.convites.map((x) => x.valor)).toContain(c!.id);
    expect((await callTool(tDona, "salvar_equipe", { operacao: "cancelar_convite", convite: c!.id })).isError).toBeFalsy();
    expect(await getInviteByToken(token)).toEqual({ situacao: "invalido" });
  });
});

describe("membros (5; 11.23)", () => {
  it("listar_equipe traz membros e convites pendentes, com o nome em conteudo_de_terceiros", async () => {
    const r = dados(await callTool(tOrganizadora, "listar_equipe")) as { membros: Record<string, unknown>[]; convites_pendentes: unknown[] };
    expect(r.membros).toEqual(expect.arrayContaining([
      { email: dona.email, papel: "administrador", voce: false, conteudo_de_terceiros: { nome: dona.nome } },
      { email: organizadora.email, papel: "organizador", voce: true, conteudo_de_terceiros: { nome: organizadora.nome } },
    ]));
    expect(Array.isArray(r.convites_pendentes)).toBe(true);
  });

  it("o único administrador não se rebaixa nem sai", async () => {
    const { data: m } = await db().from("ev_membros").select("id").eq("organizacao_id", org.id).eq("usuario_id", dona.id).single();
    const r1 = dados(await callTool(tDona, "salvar_equipe", { operacao: "mudar_papel", membro: m!.id, papel: "organizador" }));
    expect(r1).toMatchObject({ ok: false, erros: [{ mensagem: expect.stringContaining("administrador") }] });
    const r2 = dados(await callTool(tDona, "salvar_equipe", { operacao: "remover", membro: m!.id }));
    expect(r2.ok).toBe(false);
  });

  it("mudar papel vale na chamada seguinte; membro removido perde organizar na chamada seguinte", async () => {
    const { data: m } = await db().from("ev_membros").select("id").eq("organizacao_id", org.id).eq("usuario_id", recepcao.id).single();
    expect((await callTool(tDona, "salvar_equipe", { operacao: "mudar_papel", membro: m!.id, papel: "organizador" })).isError).toBeFalsy();
    expect(await nomes(tRecepcao)).toContain("listar_equipe");

    const { data: mo } = await db().from("ev_membros").select("id").eq("organizacao_id", org.id).eq("usuario_id", organizadora.id).single();
    expect((await callTool(tDona, "salvar_equipe", { operacao: "remover", membro: mo!.id })).isError).toBeFalsy();
    expect(await nomes(tOrganizadora)).not.toContain("listar_equipe");
    const r = await callTool(tOrganizadora, "listar_equipe").catch((e: Error) => e);
    expect(r instanceof Error || (r as ToolResult).isError).toBe(true);
    expect(dados(await callTool(tOrganizadora, "quem_sou_eu"))).toMatchObject({ escopos: ["participar"], organizacao: null });
    const porta = await requireToken(new Request(`${SITE}/x`, { headers: { authorization: `Bearer ${tOrganizadora}` } }), "organizar");
    expect(porta instanceof Response && porta.status).toBe(403);
  });
});

describe("fila de e-mail (7.3)", () => {
  afterEach(() => setMailerForTests({ send: async (m) => (enviados.push(m), { id: "ok" }) }));

  it("chave repetida não grava nem envia de novo", async () => {
    const chave = `teste:${randomUUID()}`;
    const n = { tipo: "teste", email: "fila@teste.dev", chave, assunto: "A", html: "<p>a</p>", texto: "a" };
    const antes = enviados.length;
    expect(await enqueue(n)).toEqual(expect.any(String));
    expect(await enqueue(n)).toBeNull();
    expect(enviados.length).toBe(antes + 1);
  });

  it("falha vira 'falhou' só com o código; na 5ª tentativa desiste e apaga o corpo", async () => {
    setMailerForTests({ send: async () => { throw new Error("resend_500"); } });
    const id = (await enqueue({ tipo: "teste", email: "fila@teste.dev", chave: `teste:${randomUUID()}`, assunto: "A", html: "<p>a</p>", texto: "a" }))!;
    let { data } = await db().from("ev_notificacoes").select("situacao, tentativas, erro, corpo_html").eq("id", id).single();
    expect(data).toEqual({ situacao: "falhou", tentativas: 1, erro: "resend_500", corpo_html: "<p>a</p>" });
    for (let i = 0; i < 4; i++) await deliver(id);
    ({ data } = await db().from("ev_notificacoes").select("situacao, tentativas, erro, corpo_html").eq("id", id).single());
    expect(data).toEqual({ situacao: "falhou", tentativas: 5, erro: "resend_500", corpo_html: null });
  });
});
