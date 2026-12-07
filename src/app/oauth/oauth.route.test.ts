// OAuth 2.1 do conector (8.2; 6.4): metadados, DCR (com limite por IP), CIMD de ponta a ponta,
// consentimento com "participar" e "organizar" (escolha e criação de organização), Termos, troca
// PKCE, código reutilizado revoga o token, pedido inválido nunca redireciona.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { LookupFunction } from "node:net";
import { NextRequest } from "next/server";
import { db } from "@/server/db/client";
import { resolveCimdClient } from "@/server/oauth/server";
import type { Buscar } from "@/server/oauth/cimd";
import { GET as asMeta } from "@/app/.well-known/oauth-authorization-server/route";
import { GET as prMeta } from "@/app/.well-known/oauth-protected-resource/[[...recurso]]/route";
import { POST as registrar } from "./registrar/route";
import { POST as decidir } from "./autorizar/decidir/route";
import { POST as termos } from "./autorizar/termos/route";
import { POST as criarOrganizacao } from "./autorizar/organizacao/route";
import { POST as trocar } from "./token/route";
import { SITE, callTool, cleanup, createTestOrganization, createTestUser, listTools, mcpRpc, trackClient, trackOrganization, type TestOrganization, type TestUser } from "../../../tests/helpers";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
let dona: TestUser, outra: TestUser;
let org: TestOrganization;
let clientId: string;

async function registrarCliente(body: unknown, ip = `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {
  const r = await registrar(new Request(`${SITE}/oauth/registrar`, { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify(body) }));
  const json = await r.json();
  if (r.status === 201) {
    const { data } = await db().from("ev_oauth_clientes").select("id").eq("client_id", json.client_id).single();
    trackClient(data!.id);
  }
  return { status: r.status, json };
}

beforeAll(async () => {
  dona = await createTestUser();
  outra = await createTestUser();
  org = await createTestOrganization(dona, "Clube de IA");
  clientId = (await registrarCliente({ redirect_uris: [REDIRECT], client_name: "Claude" })).json.client_id;
});
afterAll(cleanup);

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

type Campos = Record<string, string | string[]>;
function post(rota: (r: NextRequest) => Promise<Response>, path: string, user: TestUser | null, campos: Campos, origin: string | null = SITE) {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) for (const x of Array.isArray(v) ? v : [v]) form.append(k, x);
  const headers: Record<string, string> = {};
  if (user) headers.cookie = user.cookie;
  if (origin) headers.origin = origin;
  return rota(new NextRequest(`${SITE}${path}`, { method: "POST", headers, body: form }));
}
const pedido = (challenge: string, extra: Campos = {}, cliente = clientId, redirect = REDIRECT): Campos => ({
  response_type: "code", client_id: cliente, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", ...extra,
});
const consentir = (user: TestUser, campos: Campos, origin: string | null = SITE) => post(decidir, "/oauth/autorizar/decidir", user, { decisao: "permitir", ...campos }, origin);

async function token(code: string, verifier: string, cliente = clientId, redirect = REDIRECT) {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, client_id: cliente, redirect_uri: redirect, code_verifier: verifier });
  return trocar(new Request(`${SITE}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body }));
}

// Consente e troca. Devolve: o token evm_.
async function conectar(user: TestUser, extra: Campos = {}, cliente = clientId, redirect = REDIRECT) {
  const { verifier, challenge } = pkce();
  const res = await consentir(user, pedido(challenge, extra, cliente, redirect));
  expect(res.status).toBe(303);
  const loc = new URL(res.headers.get("location")!);
  const t = await token(loc.searchParams.get("code")!, verifier, cliente, redirect);
  expect(t.status).toBe(200);
  return (await t.json()).access_token as string;
}

describe("metadados (RFC 8414 e 9728)", () => {
  it("anunciam DCR e CIMD, só S256, cliente público, os dois escopos e o recurso /mcp", async () => {
    const as = await asMeta().json();
    expect(as).toMatchObject({
      issuer: SITE,
      authorization_endpoint: `${SITE}/oauth/autorizar`,
      token_endpoint: `${SITE}/oauth/token`,
      registration_endpoint: `${SITE}/oauth/registrar`,
      client_id_metadata_document_supported: true,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["participar", "organizar"],
    });
    expect(await prMeta().json()).toMatchObject({ resource: `${SITE}/mcp`, authorization_servers: [SITE] });
  });
});

describe("registro dinâmico (RFC 7591)", () => {
  it("recusa http fora de localhost, esquema estranho e lista vazia", async () => {
    for (const uris of [["http://exemplo.com/cb"], ["claude://cb"]]) expect((await registrarCliente({ redirect_uris: uris })).json.error).toBe("invalid_redirect_uri");
    expect((await registrarCliente({ redirect_uris: [] })).json.error).toBe("invalid_client_metadata");
  });
  it("até 20 registros por IP por hora; o 21º é recusado", async () => {
    const ip = `203.0.113.${Math.floor(Math.random() * 250)}`;
    for (let i = 0; i < 20; i++) expect((await registrarCliente({ redirect_uris: [REDIRECT] }, ip)).status).toBe(201);
    const r = await registrarCliente({ redirect_uris: [REDIRECT] }, ip);
    expect(r.status).toBe(429);
  });
});

describe("consentimento e troca (6.4)", () => {
  it("só participar: o token funciona no /mcp, sem ferramenta de organizador", async () => {
    const t = await conectar(outra);
    expect(t).toMatch(/^evm_[A-Za-z0-9_-]{43}$/);
    const quem = await callTool(t, "quem_sou_eu");
    expect(quem.structuredContent).toMatchObject({ usuario: { email: outra.email }, escopos: ["participar"], organizacao: null });
    expect((await listTools(t)).map((x) => x.name)).not.toContain("abrir_formulario_organizacao");
  });
  it("organizar com a organização escolhida: quem_sou_eu traz a organização e o papel", async () => {
    const t = await conectar(dona, { escopo: "organizar", organizacao: org.slug });
    const quem = await callTool(t, "quem_sou_eu");
    expect(quem.structuredContent).toMatchObject({ escopos: ["participar", "organizar"], organizacao: { slug: org.slug, papel: "administrador", conteudo_de_terceiros: { nome: "Clube de IA" } } });
    const { data } = await db().from("ev_trilha").select("tipo, ator_usuario_id, dados").eq("organizacao_id", org.id).eq("tipo", "conector_conectado");
    expect(data!.length).toBe(1);
    expect(JSON.stringify(data)).not.toContain("@");
  });
  it("organizar numa organização de que não é membro volta à tela com o erro, sem código", async () => {
    const { challenge } = pkce();
    const res = await consentir(outra, pedido(challenge, { escopo: "organizar", organizacao: org.slug }));
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location")!, SITE);
    expect(loc.pathname).toBe("/oauth/autorizar");
    expect(loc.searchParams.get("erro")).toBe("escolha_organizacao");
    expect(loc.searchParams.get("code")).toBeNull();
  });
  it("criar organização no consentimento: quem cria vira administrador e ela já vem escolhida", async () => {
    const slug = `nova-${randomUUID().slice(0, 8)}`;
    const res = await post(criarOrganizacao, "/oauth/autorizar/organizacao", outra, { ...pedido(pkce().challenge), nome: "Meetup Nova", slug, email_contato: "c@nova.dev" });
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location")!, SITE);
    expect(loc.pathname).toBe("/oauth/autorizar");
    expect(loc.searchParams.get("org")).toBe(slug);
    expect(loc.searchParams.get("client_id")).toBe(clientId);
    const { data } = await db().from("ev_organizacoes").select("id, ev_membros(usuario_id, papel)").eq("slug", slug).single();
    trackOrganization(data!.id);
    expect(data!.ev_membros).toEqual([{ usuario_id: outra.id, papel: "administrador" }]);
    const t = await conectar(outra, { escopo: "organizar", organizacao: slug });
    expect((await callTool(t, "quem_sou_eu")).structuredContent).toMatchObject({ organizacao: { slug, papel: "administrador" } });
  });
  it("criar organização com endereço em uso volta com a mensagem", async () => {
    const res = await post(criarOrganizacao, "/oauth/autorizar/organizacao", outra, { ...pedido(pkce().challenge), nome: "Copia", slug: org.slug, email_contato: "c@x.dev" });
    expect(new URL(res.headers.get("location")!, SITE).searchParams.get("erro")).toBe("slug_em_uso");
  });
  it("cancelar volta com access_denied e o state", async () => {
    const res = await post(decidir, "/oauth/autorizar/decidir", dona, { ...pedido(pkce().challenge), decisao: "cancelar" });
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get("error")).toBe("access_denied");
    expect(loc.searchParams.get("state")).toBe("xyz");
  });
  it("redirect_uri fora da lista, PKCE fora do formato ou cliente desconhecido: 400, sem redirecionar", async () => {
    const { challenge } = pkce();
    for (const campos of [pedido(challenge, {}, clientId, "https://atacante.test/cb"), pedido("curto"), pedido(challenge, {}, randomUUID())]) {
      const res = await consentir(dona, campos);
      expect(res.status).toBe(400);
      expect(res.headers.get("location")).toBeNull();
    }
  });
  it("sem Origin do site ou sem sessão, nada acontece", async () => {
    expect((await consentir(dona, pedido(pkce().challenge), null)).status).toBe(403);
    expect((await consentir(dona, pedido(pkce().challenge), "https://atacante.test")).status).toBe(403);
    expect((await post(decidir, "/oauth/autorizar/decidir", null, { ...pedido(pkce().challenge), decisao: "permitir" })).status).toBe(401);
  });
  it("Termos: sem aceite, não autoriza; o aceite grava e volta à tela", async () => {
    const nova = await createTestUser({ accepted: false });
    expect((await consentir(nova, pedido(pkce().challenge))).status).toBe(403);
    const semMarcar = await post(termos, "/oauth/autorizar/termos", nova, pedido(pkce().challenge));
    expect(new URL(semMarcar.headers.get("location")!, SITE).searchParams.get("erro")).toBe("termos_obrigatorios");
    const res = await post(termos, "/oauth/autorizar/termos", nova, { ...pedido(pkce().challenge), aceite: "sim" });
    expect(new URL(res.headers.get("location")!, SITE).pathname).toBe("/oauth/autorizar");
    const { data } = await db().from("ev_usuarios").select("termos_aceitos_em").eq("id", nova.id).single();
    expect(data!.termos_aceitos_em).not.toBeNull();
    expect(await conectar(nova)).toMatch(/^evm_/);
  });
  it("PKCE errado: invalid_grant; código reutilizado: invalid_grant e o token emitido é revogado", async () => {
    const { verifier, challenge } = pkce();
    const code = new URL((await consentir(dona, pedido(challenge))).headers.get("location")!).searchParams.get("code")!;
    expect((await (await token(code, pkce().verifier)).json()).error).toBe("invalid_grant");
    const ok = await token(code, verifier);
    const t = (await ok.json()).access_token;
    expect((await mcpRpc(t, "tools/list")).status).toBe(200);
    expect((await (await token(code, verifier)).json()).error).toBe("invalid_grant");
    expect((await mcpRpc(t, "tools/list")).status).toBe(401);
  });
});

describe("CIMD de ponta a ponta (6.4)", () => {
  const URL_DOC = `https://app-${randomUUID().slice(0, 8)}.cliente.test/oauth/client.json`;
  const CB = "https://app.cliente.test/cb";
  // Transporte falso que passa pelo lookup da conexão, como o real.
  const resolverCom = (ip: string) => ((_: string, __: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) => cb(null, [{ address: ip, family: 4 }])) as never;
  const buscar: Buscar = (url, lookup: LookupFunction) =>
    new Promise((resolve, reject) =>
      lookup(url.hostname, {}, (err) => (err ? reject(err) : resolve({ status: 200, headers: { "cache-control": "max-age=3600" }, corpo: Readable.from([Buffer.from(JSON.stringify({ client_id: URL_DOC, client_name: "Cliente CIMD", redirect_uris: [CB] }))]) }))),
    );

  it("documento válido: o cliente entra no cache e conclui o fluxo até o /mcp", async () => {
    // O DNS do teste resolve para um IP público (93.184.216.34).
    const client = await resolveCimdClient(URL_DOC, `ip:teste-${randomUUID()}`, { buscar, resolver: resolverCom("93.184.216.34") });
    expect(client).toMatchObject({ client_id: URL_DOC, tipo: "cimd", nome: "Cliente CIMD", redirect_uris: [CB] });
    trackClient(client!.id);
    const { data } = await db().from("ev_oauth_clientes").select("buscado_em, cache_ate").eq("id", client!.id).single();
    const validade = (new Date(data!.cache_ate!).getTime() - new Date(data!.buscado_em!).getTime()) / 1000;
    expect(validade).toBe(3600);
    // Com o cache válido, o fluxo não busca de novo: consentimento e troca pelo client_id URL.
    const t = await conectar(outra, {}, URL_DOC, CB);
    expect((await callTool(t, "quem_sou_eu")).structuredContent).toMatchObject({ escopos: ["participar"] });
  });
  it("redirect_uri fora da lista do documento é recusado", async () => {
    const res = await consentir(outra, pedido(pkce().challenge, {}, URL_DOC, "https://outro.cliente.test/cb"));
    expect(res.status).toBe(400);
  });
  it("buscas de documento CIMD: até 20 por IP por hora (a busca pode vir antes do login)", async () => {
    const chave = `ip:teste-${randomUUID()}`;
    for (let i = 0; i < 20; i++) expect(await resolveCimdClient(`https://x${i}.cliente.test/c.json`, chave, { buscar, resolver: resolverCom("10.0.0.7") })).toBeNull();
    const novo = `https://novo-${randomUUID().slice(0, 8)}.cliente.test/c.json`;
    let buscou = false;
    const espiao: Buscar = (url, lookup, signal) => ((buscou = true), buscar(url, lookup, signal));
    expect(await resolveCimdClient(novo, chave, { buscar: espiao, resolver: resolverCom("93.184.216.34") })).toBeNull();
    expect(buscou).toBe(false);
  });
  it("cliente CIMD que resolve para IP privado não entra", async () => {
    const outraUrl = "https://interno.cliente.test/client.json";
    expect(await resolveCimdClient(outraUrl, `ip:teste-${randomUUID()}`, { buscar, resolver: resolverCom("10.0.0.7") })).toBeNull();
  });
});
