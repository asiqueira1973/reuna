// Unidades do 8.4: schema do evento (data e hora no fuso, período, perguntas), estado da página
// pública (11.3, 11.4, 12), checklist de publicação (11.2) e o texto puro da descrição.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, textoPuro } from "@/lib/markdown";
import { jsonLd } from "./json-ld";
import { checklistPublicacao, estadoPublico } from "./events";
import { paraBanco, schemaEvento } from "./schema";

const base = {
  titulo: "Meetup de IA", slug: "meetup-ia", formato: "presencial", local_nome: "Sala 1", cidade: "Curitiba", uf: "pr",
  inicio_data: "2027-03-10", inicio_hora: "19:00", fim_data: "2027-03-10", fim_hora: "21:30", capacidade: "40",
};

describe("schema do evento", () => {
  it("converte data e hora no fuso do evento e limpa o que não é do formato", () => {
    const d = schemaEvento.parse({ ...base, link_online: "https://x.dev/sala" });
    const a = paraBanco(d);
    expect(a.dados.inicio_em).toBe("2027-03-10T22:00:00.000Z");
    expect(a.dados.uf).toBe("PR");
    expect(a.dados.link_online).toBeNull();
    expect(a.dados.capacidade).toBe(40);
    expect(a.perguntas).toBeNull(); // sem lista: o servidor mantém as perguntas atuais
  });
  it("recusa fim antes do início, duração acima de 3 dias, hora ruim e escolha única sem opções", () => {
    const erro = (o: Record<string, unknown>) => schemaEvento.safeParse({ ...base, ...o }).error?.issues.map((i) => `${i.path.join(".")}:${i.message}`) ?? [];
    expect(erro({ fim_hora: "18:00" })).toContain("fim_data:fim_antes_do_inicio");
    expect(erro({ fim_data: "2027-03-14" })).toContain("fim_data:duracao_maxima");
    expect(erro({ inicio_hora: "25:00" })).toContain("inicio_hora:hora_invalida");
    expect(erro({ perguntas: [{ texto: "Nível", tipo: "escolha_unica", opcoes: ["Só uma"] }] })).toContain("perguntas.0.opcoes:opcoes_pergunta");
    expect(erro({ abre_data: "2027-03-01" })).toContain("abre_data:periodo_invalido");
    expect(erro({ formato: "online", link_online: "http://inseguro.dev" })).toContain("link_online:link_invalido");
  });
});

describe("estado da página pública", () => {
  const agora = new Date("2027-03-01T12:00:00Z");
  const e = {
    situacao: "publicado" as const, inicio_em: "2027-03-10T22:00:00Z", fim_em: "2027-03-11T00:30:00Z",
    inscricoes_abrem_em: null, inscricoes_fecham_em: null, capacidade: 10, lista_espera_ativa: true, ocupadas: 3,
  };
  it("aberto com vagas, esgotado com e sem espera, cancelado, encerrado, fechado e ainda não aberto", () => {
    expect(estadoPublico(e, agora)).toEqual({ tipo: "aberto", vagas: 7 });
    expect(estadoPublico({ ...e, ocupadas: 10 }, agora).tipo).toBe("espera");
    expect(estadoPublico({ ...e, ocupadas: 10, lista_espera_ativa: false }, agora).tipo).toBe("esgotado");
    expect(estadoPublico({ ...e, situacao: "cancelado" }, agora).tipo).toBe("cancelado");
    expect(estadoPublico(e, new Date("2027-03-12T00:00:00Z")).tipo).toBe("encerrado");
    expect(estadoPublico(e, new Date("2027-03-10T23:00:00Z")).tipo).toBe("fechado");
    expect(estadoPublico({ ...e, inscricoes_abrem_em: "2027-03-05T12:00:00Z" }, agora)).toEqual({ tipo: "abre_em", quando: "2027-03-05T12:00:00Z" });
  });
});

describe("checklist de publicação (11.2)", () => {
  it("lista descrição, data futura, local e link conforme o formato", () => {
    const agora = new Date("2027-03-01T12:00:00Z");
    const e = { descricao: "", inicio_em: "2027-02-01T12:00:00Z", formato: "presencial" as const, local_nome: null, cidade: "Curitiba", uf: "PR", link_online: null };
    expect(checklistPublicacao(e, agora)).toEqual(["descricao", "inicio_futuro", "local"]);
    expect(checklistPublicacao({ ...e, formato: "online", descricao: "x", inicio_em: "2027-04-01T12:00:00Z" }, agora)).toEqual(["link_online"]);
  });
});

describe("descrição", () => {
  it("texto puro sem marcas e com reticências", () => {
    expect(textoPuro("**Venha** ao [meetup](https://x.dev)\n- um\n- dois")).toBe("Venha ao meetup um dois");
    expect(textoPuro("a".repeat(20), 10)).toBe("aaaaaaaaa…");
  });
});

describe("página pública: markdown e Schema.org (17, 20.3)", () => {
  it("markdown vira elementos, sem HTML cru e com links só https", () => {
    const html = renderToStaticMarkup(createElement(Markdown, { texto: "<script>alert(1)</script> **forte**\n\n- [ok](https://x.dev)\n- [ruim](javascript:alert(1))" }));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<strong>forte</strong>");
    expect(html).toContain('<a href="https://x.dev" rel="nofollow ugc noopener" target="_blank">ok</a>');
    expect(html).not.toContain('href="javascript');
  });
  it("JSON-LD Event escapa < e nunca leva o link online", () => {
    const e = {
      slug: "x", titulo: "</script><b>", descricao: "d", inicio_em: "2027-03-10T22:00:00Z", fim_em: "2027-03-11T00:00:00Z", situacao: "publicado",
      formato: "online", link_online: "https://segredo.dev/sala", local_nome: null, endereco: null, cidade: null, uf: null, capacidade: 10, ocupadas: 4,
      organizacao: { nome: "Org", slug: "org", email_contato: "c@o.dev" },
    } as unknown as Parameters<typeof jsonLd>[0];
    const ld = jsonLd(e, { tipo: "aberto", vagas: 6 }, "https://site.dev");
    expect(ld).not.toContain("<");
    expect(ld).not.toContain("segredo.dev");
    const o = JSON.parse(ld);
    expect(o).toMatchObject({ "@type": "Event", name: "</script><b>", remainingAttendeeCapacity: 6, location: { "@type": "VirtualLocation", url: "https://site.dev/e/x" } });
  });
});
