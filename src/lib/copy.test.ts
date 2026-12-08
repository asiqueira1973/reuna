// Teste de fumaça (épicos 8.0 e 8.11): textos e limites carregam e têm os valores do spec.
import { describe, expect, it } from "vitest";
import { COPY_SITE, NOME_PRODUTO } from "./copy";
import { FORMULARIO_HTML_MAX_BYTES } from "./limits";

describe("esqueleto", () => {
  it("usa Reuna como nome padrão do produto (seção 25.1)", () => {
    expect(NOME_PRODUTO).toBe("Reuna");
  });

  it("tem os textos do site: a inicial e as legais com e sem quem opera (8.11)", () => {
    expect(COPY_SITE.inicio.conectar).toBe("Conectar na sua IA");
    expect(COPY_SITE.legal.privacidade.secoes(null, null)[0].paragrafos?.[1]).toContain("quem hospeda esta instância");
    expect(COPY_SITE.legal.termos.secoes("Fulano", "a@b.c").at(-1)?.paragrafos?.[0]).toContain("a@b.c");
  });

  it("limita o HTML do formulário a 300 KB", () => {
    expect(FORMULARIO_HTML_MAX_BYTES).toBe(300 * 1024);
  });

  it("roda no fuso de São Paulo", () => {
    expect(process.env.TZ).toBe("America/Sao_Paulo");
  });
});
