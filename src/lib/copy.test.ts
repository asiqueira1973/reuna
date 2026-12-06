// Teste de fumaça do esqueleto (épico 8.0): textos e limites carregam e têm os valores do spec.
import { describe, expect, it } from "vitest";
import { COPY_INICIO, NOME_PRODUTO } from "./copy";
import { FORMULARIO_HTML_MAX_BYTES } from "./limits";

describe("esqueleto", () => {
  it("usa Reuna como nome padrão do produto (seção 25.1)", () => {
    expect(NOME_PRODUTO).toBe("Reuna");
  });

  it("tem os textos da página inicial provisória", () => {
    expect(COPY_INICIO.emConstrucao).toBe("Em construção.");
  });

  it("limita o HTML do formulário a 300 KB", () => {
    expect(FORMULARIO_HTML_MAX_BYTES).toBe(300 * 1024);
  });

  it("roda no fuso de São Paulo", () => {
    expect(process.env.TZ).toBe("America/Sao_Paulo");
  });
});
