// CIMD (8.2; 6.4): documento válido, anti-SSRF (IP privado depois do DNS, localhost, IP literal,
// porta e esquema), limite de 16 KB (pelo Content-Length e contando os bytes), client_id e
// redirect_uris conferidos, cache pelo Cache-Control. Nada aqui sai para a rede.
import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import type { LookupFunction } from "node:net";
import { CimdError, cacheSeconds, fetchClientMetadata, isCimdClientId, isPublicAddress, type Buscar } from "./cimd";

const URL_DOC = "https://app.cliente.test/oauth/client.json";
const DOC = { client_id: URL_DOC, client_name: "Cliente Teste", redirect_uris: ["https://app.cliente.test/cb"] };

// Transporte falso: confere o DNS como o real (o IP vem do resolvedor do teste) (pelo lookup da conexão) e devolve o corpo dado.
function fake(corpo: string | Buffer[], headers: Record<string, string> = {}, status = 200): Buscar {
  return (url, lookup: LookupFunction) =>
    new Promise((resolve, reject) => {
      lookup(url.hostname, {}, (err) => {
        if (err) return reject(err);
        resolve({ status, headers, corpo: Readable.from(typeof corpo === "string" ? [Buffer.from(corpo)] : corpo) });
      });
    }).then((r) => r as Awaited<ReturnType<Buscar>>);
}
const resolverCom = (...ips: string[]) => ((_: string, __: unknown, cb: (e: null, a: { address: string; family: number }[]) => void) =>
  cb(null, ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })))) as never;
const motivo = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => (e instanceof CimdError ? e.message : `outro: ${e.message}`));

describe("endereços (anti-SSRF)", () => {
  it("privado, loopback, link-local, reservados e IPv4 dentro de IPv6 não são públicos", () => {
    for (const ip of ["10.1.2.3", "172.16.0.1", "192.168.0.10", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1", "224.0.0.1"]) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });
  it("client_id CIMD é só URL https com caminho", () => {
    expect(isCimdClientId(URL_DOC)).toBe(true);
    expect(isCimdClientId("https://cliente.test/")).toBe(false);
    expect(isCimdClientId("http://cliente.test/doc.json")).toBe(false);
    expect(isCimdClientId("0b6b8f5e-3c1a-4b7e-9d65-0f3f3f3f3f3f")).toBe(false);
  });
});

describe("busca do documento (6.4)", () => {
  it("documento válido: nome, redirect_uris e cache de 24 h", async () => {
    const d = await fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify(DOC)), resolver: resolverCom("93.184.216.34") });
    expect(d).toEqual({ nome: "Cliente Teste", redirect_uris: DOC.redirect_uris, cacheSegundos: 86400 });
  });
  it("URL que resolve para IP privado é recusada, mesmo com um IP público junto", async () => {
    expect(await motivo(fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify(DOC)), resolver: resolverCom("10.0.0.5") }))).toBe("ip_bloqueado");
    expect(await motivo(fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify(DOC)), resolver: resolverCom("93.184.216.34", "127.0.0.1") }))).toBe("ip_bloqueado");
  });
  it("no transporte real, o lookup recusa antes de conectar (IP privado e localhost)", async () => {
    expect(await motivo(fetchClientMetadata(URL_DOC, { resolver: resolverCom("192.168.1.1") }))).toBe("ip_bloqueado");
    expect(await motivo(fetchClientMetadata("https://localhost/client.json"))).toBe("ip_bloqueado");
  });
  it("IP literal, outra porta, credenciais e fragmento são recusados", async () => {
    const buscar = fake(JSON.stringify(DOC));
    expect(await motivo(fetchClientMetadata("https://127.0.0.1/client.json", { buscar }))).toBe("ip_literal");
    expect(await motivo(fetchClientMetadata("https://[::1]/client.json", { buscar }))).toBe("ip_literal");
    expect(await motivo(fetchClientMetadata("https://cliente.test:8443/client.json", { buscar }))).toBe("url_invalida");
    expect(await motivo(fetchClientMetadata("https://a:b@cliente.test/client.json", { buscar }))).toBe("url_invalida");
  });
  it("documento maior que 16 KB é recusado (pelo Content-Length e contando os bytes)", async () => {
    const grande = JSON.stringify({ ...DOC, client_name: "x".repeat(17 * 1024) });
    const r = resolverCom("93.184.216.34");
    expect(await motivo(fetchClientMetadata(URL_DOC, { buscar: fake(grande, { "content-length": String(grande.length) }), resolver: r }))).toBe("grande_demais");
    // Sem Content-Length, em pedaços de 4 KB: para ao passar de 16 KB.
    const pedacos = Array.from({ length: 5 }, () => Buffer.alloc(4096, 32));
    expect(await motivo(fetchClientMetadata(URL_DOC, { buscar: fake(pedacos), resolver: r }))).toBe("grande_demais");
  });
  it("client_id diferente da URL, redirect_uri inválido, status e autenticação confidencial são recusados", async () => {
    const r = resolverCom("93.184.216.34");
    const com = (doc: object, status = 200) => motivo(fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify(doc), {}, status), resolver: r }));
    expect(await com({ ...DOC, client_id: "https://outro.test/client.json" })).toBe("client_id_divergente");
    expect(await com({ ...DOC, redirect_uris: ["http://cliente.test/cb"] })).toBe("redirect_uris");
    expect(await com({ ...DOC, redirect_uris: [] })).toBe("redirect_uris");
    expect(await com({ ...DOC, token_endpoint_auth_method: "private_key_jwt" })).toBe("autenticacao");
    expect(await com(DOC, 302)).toBe("status");
    expect(await motivo(fetchClientMetadata(URL_DOC, { buscar: fake("não é json"), resolver: r }))).toBe("json_invalido");
  });
  it("nome do cliente cortado em 80 caracteres; sem nome, o domínio", async () => {
    const r = resolverCom("93.184.216.34");
    const longo = await fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify({ ...DOC, client_name: "y".repeat(200) })), resolver: r });
    expect(longo.nome).toHaveLength(80);
    const semNome = await fetchClientMetadata(URL_DOC, { buscar: fake(JSON.stringify({ client_id: URL_DOC, redirect_uris: DOC.redirect_uris })), resolver: r });
    expect(semNome.nome).toBe("app.cliente.test");
  });
  it("cache pelo Cache-Control, até 24 h", () => {
    expect(cacheSeconds("public, max-age=600")).toBe(600);
    expect(cacheSeconds("max-age=999999")).toBe(86400);
    expect(cacheSeconds("no-store")).toBe(0);
    expect(cacheSeconds(undefined)).toBe(86400);
  });
});
