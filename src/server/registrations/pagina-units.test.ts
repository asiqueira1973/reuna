// Unidades do 8.6 sem banco: o .ics não deixa texto abrir linha nova (14.3), o link da transmissão
// só aparece 1 h antes e só para confirmada (11.13), e o Turnstile real falha fechado (11.15).
import { afterEach, describe, expect, it, vi } from "vitest";
import { LINK_ONLINE_ANTES_MS } from "@/lib/limits";
import { buildIcs } from "./ics";
import { linkOnlineVisivel, type Ingresso } from "./pagina";
import { verifyTurnstile } from "@/server/turnstile";

describe(".ics (14.3)", () => {
  const base = {
    inscricaoId: "11111111-1111-1111-1111-111111111111", organizacao: "Coletivo", inicio_em: "2027-01-10T22:00:00Z", fim_em: "2027-01-11T00:00:00Z",
    atualizado_em: "2026-12-07T12:00:00Z", formato: "presencial", urlEvento: "https://reuna.example/e/x",
  };
  it("CR sozinho, LF, CRLF e outros controles não abrem linha nova", () => {
    const ics = buildIcs({ ...base, titulo: "A\rB\nC\r\nD\u0007E", onde: "Sala; 2, fundos" });
    const linhas = ics.split("\r\n");
    expect(linhas.find((l) => l.startsWith("SUMMARY:"))).toBe("SUMMARY:A\\nB\\nC\\nDE");
    expect(linhas.find((l) => l.startsWith("LOCATION:"))).toBe("LOCATION:Sala\\; 2\\, fundos");
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });
});

describe("link da transmissão no /i (11.13)", () => {
  const ing = (situacao: string, formato = "online") =>
    ({ inscricao: { situacao }, evento: { formato, link_online: "https://meet.example/x", inicio_em: "2027-01-10T22:00:00Z" } }) as unknown as Ingresso;
  const inicio = new Date("2027-01-10T22:00:00Z").getTime();
  it("só a partir de 1 h antes do início, só confirmada e só online", () => {
    expect(linkOnlineVisivel(ing("confirmada"), new Date(inicio - LINK_ONLINE_ANTES_MS - 1000))).toBeNull();
    expect(linkOnlineVisivel(ing("confirmada"), new Date(inicio - LINK_ONLINE_ANTES_MS))).toBe("https://meet.example/x");
    expect(linkOnlineVisivel(ing("lista_espera"), new Date(inicio))).toBeNull();
    expect(linkOnlineVisivel(ing("confirmada", "presencial"), new Date(inicio))).toBeNull();
  });
});

describe("Turnstile real falha fechado (11.15)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("produção sem chave recusa; fora de produção sem chave aceita", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(await verifyTurnstile("qualquer", "1.2.3.4")).toBe(false);
    vi.stubEnv("NODE_ENV", "test");
    expect(await verifyTurnstile("qualquer", "1.2.3.4")).toBe(true);
  });
  it("com chave: erro de rede, resposta não-ok e success false recusam; success true aceita", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "segredo-de-teste");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("rede")));
    expect(await verifyTurnstile("tok", "1.2.3.4")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("x", { status: 500 })));
    expect(await verifyTurnstile("tok", "1.2.3.4")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ success: false })));
    expect(await verifyTurnstile("tok", "1.2.3.4")).toBe(false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ success: true })));
    expect(await verifyTurnstile("tok", "1.2.3.4")).toBe(true);
    expect(await verifyTurnstile("", "1.2.3.4")).toBe(false);
  });
});
