// Retorno do Google (6.1; critério do 8.1): com o Google simulado e o banco local real.
import { afterAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/server/db/client";
import { encodeOAuthCookie } from "@/server/auth/oauth-state";
import { verifySession } from "@/server/auth/session";
import { cleanup, createTestUser, SITE } from "../../../../../../tests/helpers";

// Google simulado por função comum controlada por variável (não vi.fn): no Vitest 5, uma
// rejeição de vi.fn é dada como falha do teste mesmo quando a rota a trata.
let googleResponde: () => Promise<{ sub: string; email: string; name: string }> = async () => {
  throw new Error("sem_simulacao");
};
vi.mock("@/server/auth/google", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/auth/google")>()),
  exchangeCode: async () => "id-token",
  verifyIdToken: () => googleResponde(),
}));
const { GET } = await import("./route");

const subs: string[] = [];
function mockGoogle(identity: { sub: string; email: string; name?: string } | string) {
  googleResponde = async () => {
    // Recusa do Google (e-mail não verificado, token inválido): a validação rejeita com o código.
    if (typeof identity === "string") throw new Error(identity);
    subs.push(identity.sub);
    return { name: "Pessoa Teste", ...identity };
  };
}
function callback(volta = "/oauth/autorizar") {
  return new NextRequest(`${SITE}/api/auth/google/callback?code=c&state=s1`, {
    headers: { cookie: `ev_oauth_google=${encodeOAuthCookie({ state: "s1", verifier: "v", volta })}` },
  });
}
async function contaUsuarios(sub: string) {
  const { count } = await db().from("ev_usuarios").select("id", { count: "exact", head: true }).eq("google_sub", sub);
  return count;
}

afterAll(async () => {
  await cleanup();
  if (subs.length) await db().from("ev_usuarios").delete().in("google_sub", subs);
});

describe("GET /api/auth/google/callback", () => {
  it("state diferente do cookie: volta com erro e não grava nada", async () => {
    const req = new NextRequest(`${SITE}/api/auth/google/callback?code=c&state=outro`, {
      headers: { cookie: `ev_oauth_google=${encodeOAuthCookie({ state: "s1", verifier: "v", volta: "/oauth/autorizar" })}` },
    });
    const res = await GET(req);
    expect(res.headers.get("location")).toContain("/entrar?erro=falha");
  });

  it("e-mail não verificado no Google é recusado e não abre sessão (critério do 8.1)", async () => {
    mockGoogle("email_nao_verificado");
    const res = await GET(callback());
    expect(res.headers.get("location")).toContain("/entrar?erro=falha");
    expect(res.cookies.get("ev_sessao")).toBeUndefined();
  });

  it("e-mail bloqueado não grava usuário", async () => {
    const sub = `sub-${randomUUID()}`;
    mockGoogle({ sub, email: "bloqueado@teste.dev" });
    const res = await GET(callback());
    expect(res.headers.get("location")).toContain("erro=sem_acesso");
    expect(await contaUsuarios(sub)).toBe(0);
  });

  it("login com Google cria ev_usuarios, abre a sessão e o segundo login não duplica (critério do 8.1)", async () => {
    const sub = `sub-${randomUUID()}`;
    const email = `novo-${randomUUID().slice(0, 6)}@teste.dev`;
    mockGoogle({ sub, email, name: "MARIA DA SILVA" });
    const res = await GET(callback("/oauth/autorizar?client_id=x"));
    expect(res.headers.get("location")).toBe(`${SITE}/oauth/autorizar?client_id=x`);
    const session = await verifySession(res.cookies.get("ev_sessao")?.value);
    const { data } = await db().from("ev_usuarios").select("id, email, nome").eq("google_sub", sub).single();
    expect(session?.usuarioId).toBe(data!.id);
    expect(data).toMatchObject({ email, nome: "Maria da Silva" });
    await GET(callback());
    expect(await contaUsuarios(sub)).toBe(1);
  });

  it("volta para fora da lista cai em /entrar", async () => {
    mockGoogle({ sub: `sub-${randomUUID()}`, email: `v-${randomUUID().slice(0, 6)}@teste.dev` });
    const res = await GET(callback("https://outro.site/roubo"));
    expect(res.headers.get("location")).toBe(`${SITE}/entrar`);
  });

  it("e-mail que já pertence a outro usuário é recusado", async () => {
    const outro = await createTestUser();
    mockGoogle({ sub: `sub-${randomUUID()}`, email: outro.email });
    const res = await GET(callback());
    expect(res.headers.get("location")).toContain("erro=email_em_uso");
  });

  it("usuário suspenso não entra", async () => {
    const u = await createTestUser();
    await db().from("ev_usuarios").update({ suspenso_em: new Date().toISOString() }).eq("id", u.id);
    const { data } = await db().from("ev_usuarios").select("google_sub").eq("id", u.id).single();
    mockGoogle({ sub: data!.google_sub, email: u.email });
    const res = await GET(callback());
    expect(res.headers.get("location")).toContain("erro=suspenso");
  });
});
