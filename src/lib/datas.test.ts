import { describe, expect, it } from "vitest";
import { deFuso, noFuso, periodoPorExtenso } from "./datas";

describe("datas no fuso do evento (17)", () => {
  it("converte ida e volta, inclusive em fuso diferente", () => {
    expect(deFuso("2026-12-20", "19:00", "America/Sao_Paulo")?.toISOString()).toBe("2026-12-20T22:00:00.000Z");
    expect(deFuso("2026-12-20", "19:00", "America/Manaus")?.toISOString()).toBe("2026-12-20T23:00:00.000Z");
    expect(noFuso("2026-12-20T22:00:00.000Z", "America/Sao_Paulo")).toEqual({ data: "2026-12-20", hora: "19:00" });
    expect(deFuso("2026-02-31", "10:00", "America/Sao_Paulo")).toBeNull();
    expect(deFuso("2026-02-10", "25:00", "America/Sao_Paulo")).toBeNull();
  });
  it("escreve o período por extenso", () => {
    expect(periodoPorExtenso("2026-12-20T22:00:00Z", "2026-12-21T00:30:00Z", "America/Sao_Paulo")).toBe("20 de dezembro de 2026, 19h às 21h30");
    expect(periodoPorExtenso("2026-12-20T22:00:00Z", "2026-12-21T15:00:00Z", "America/Sao_Paulo")).toBe("20 de dezembro de 2026, 19h até 21 de dezembro de 2026, 12h");
  });
});
