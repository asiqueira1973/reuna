// Criação de organização pelo servidor (11.21, 11.22) contra o banco local.
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { errorCode } from "@/server/error-code";
import { cleanup, createTestUser, trackOrganization } from "../../../tests/helpers";
import { NovaOrganizacao, createOrganization } from "./organizations";

afterAll(cleanup);

const slug = () => `t-${randomUUID().slice(0, 12)}`;

describe("createOrganization", () => {
  it("quem cria vira administrador (11.22)", async () => {
    const u = await createTestUser();
    const id = await createOrganization(u, { nome: "Clube", slug: slug(), email_contato: u.email });
    trackOrganization(id);
    const { data } = await db().from("ev_membros").select("papel").eq("organizacao_id", id).eq("usuario_id", u.id).single();
    expect(data?.papel).toBe("administrador");
  });

  it("fora de CRIACAO_ORG_EMAILS: a quarta é recusada; na lista: sem limite (11.21)", async () => {
    const comum = await createTestUser();
    for (let i = 0; i < 3; i++) trackOrganization(await createOrganization(comum, { nome: "Org", slug: slug(), email_contato: comum.email }));
    const erro = await createOrganization(comum, { nome: "Org", slug: slug(), email_contato: comum.email }).catch((e) => e);
    expect(errorCode(erro)).toBe("limite_organizacoes");

    const liberado = await createTestUser({ email: `l-${randomUUID().slice(0, 6)}@criador.test` });
    for (let i = 0; i < 4; i++) trackOrganization(await createOrganization(liberado, { nome: "Org", slug: slug(), email_contato: liberado.email }));
  });

  it("schema: slug minúsculo no formato e nome de 2 a 80", () => {
    expect(NovaOrganizacao.safeParse({ nome: "Clube", slug: "Clube-IA", email_contato: "a@b.dev" }).data?.slug).toBe("clube-ia");
    expect(NovaOrganizacao.safeParse({ nome: "C", slug: "clube", email_contato: "a@b.dev" }).success).toBe(false);
    expect(NovaOrganizacao.safeParse({ nome: "Clube", slug: "a b", email_contato: "a@b.dev" }).success).toBe(false);
  });
});
