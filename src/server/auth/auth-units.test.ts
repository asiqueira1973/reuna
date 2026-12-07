// Unidades do login (seção 6.1, regra 11.21): sessão, rota de volta, listas de e-mail, tokens e
// a validação do id_token do Google com chaves locais.
import { describe, expect, it } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { isEmailBlocked, limiteDeOrganizacoes } from "./allowlist";
import { verifyIdToken } from "./google";
import { safeReturnPath } from "./oauth-state";
import { shouldRenew, signSession, verifySession } from "./session";
import { generateToken, hashToken } from "./tokens";

describe("sessão (6.1)", () => {
  it("assina e lê o usuario_id; segredo errado não vale", async () => {
    const token = await signSession("u-1");
    expect((await verifySession(token))?.usuarioId).toBe("u-1");
    expect(await verifySession(token, "x".repeat(40))).toBeNull();
    expect(await verifySession("lixo")).toBeNull();
  });
  it("renova depois de 7 dias", async () => {
    // Emitida há 1 h (a sessão precisa estar válida para ser lida); o relógio do teste anda a partir dela.
    const issued = new Date(Date.now() - 3600_000);
    const s = (await verifySession(await signSession("u-1", issued)))!;
    const depois = (horas: number) => new Date(issued.getTime() + horas * 3600_000);
    expect(shouldRenew(s, depois(7 * 24 - 1))).toBe(false);
    expect(shouldRenew(s, depois(7 * 24 + 1))).toBe(true);
  });
});

describe("rota de volta do login", () => {
  it("aceita só as páginas que exigem sessão; o resto volta para /entrar", () => {
    expect(safeReturnPath("/convite/abc_DEF-1")).toBe("/convite/abc_DEF-1");
    expect(safeReturnPath("/oauth/autorizar?x=1")).toBe("/oauth/autorizar?x=1");
    expect(safeReturnPath("/checkin/evento-1")).toBe("/checkin/evento-1");
    expect(safeReturnPath("/confirmar-acao/tok")).toBe("/confirmar-acao/tok");
    expect(safeReturnPath("/painel")).toBe("/entrar");
    expect(safeReturnPath("https://outro.site/x")).toBe("/entrar");
    expect(safeReturnPath("//outro.site")).toBe("/entrar");
    expect(safeReturnPath("/convite//outro")).toBe("/entrar");
    expect(safeReturnPath(null)).toBe("/entrar");
  });
});

describe("CRIACAO_ORG_EMAILS e EMAILS_BLOQUEADOS (11.21)", () => {
  it("fora da lista: até 3 organizações; na lista: sem limite", () => {
    expect(limiteDeOrganizacoes("ana@gmail.com", "")).toBe(3);
    expect(limiteDeOrganizacoes("Ana@Empresa.com.br", " ana@empresa.com.br , outro@x.com")).toBeNull();
  });
  it("@dominio vale para o domínio inteiro e só ele", () => {
    expect(limiteDeOrganizacoes("bruno@empresa.com.br", "@EMPRESA.com.br")).toBeNull();
    expect(limiteDeOrganizacoes("bruno@sub.empresa.com.br", "@empresa.com.br")).toBe(3);
  });
  it("bloqueados usam a mesma lógica", () => {
    expect(isEmailBlocked("x@spam.test", "@spam.test")).toBe(true);
    expect(isEmailBlocked("x@ok.test", "@spam.test")).toBe(false);
    expect(isEmailBlocked("x@ok.test", undefined)).toBe(false);
  });
});

describe("tokens (11.10)", () => {
  it("32 bytes em base64url; o banco guarda só o SHA-256", () => {
    const { token, hash } = generateToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(hash).toBe(hashToken(token));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("id_token do Google (6.1)", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), alg: "RS256", kid: "k1" }] });
  const sign = (claims: Record<string, unknown>) =>
    new SignJWT({ sub: "g-1", email: "Ana@Teste.dev", name: "Ana", ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer("https://accounts.google.com")
      .setAudience(process.env.GOOGLE_CLIENT_ID!)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

  it("e-mail verificado entra, em minúsculas", async () => {
    const id = await verifyIdToken(await sign({ email_verified: true }), jwks);
    expect(id).toEqual({ sub: "g-1", email: "ana@teste.dev", name: "Ana" });
  });
  it("email_verified = false é recusado (critério do 8.1)", async () => {
    await expect(verifyIdToken(await sign({ email_verified: false }), jwks)).rejects.toThrow("email_nao_verificado");
  });
  it("sem email_verified é recusado", async () => {
    await expect(verifyIdToken(await sign({}), jwks)).rejects.toThrow("email_nao_verificado");
  });
  it("audiência de outro cliente é recusada", async () => {
    const outro = await new SignJWT({ sub: "g-1", email: "a@b.c", email_verified: true })
      .setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://accounts.google.com").setAudience("outro").setExpirationTime("5m").sign(privateKey);
    await expect(verifyIdToken(outro, jwks)).rejects.toThrow();
  });
});
