// CIMD — Client ID Metadata Document (seção 6.4). Quando o client_id é uma URL https com caminho,
// o servidor busca o documento JSON que ela aponta e o usa como registro do cliente.
// Anti-SSRF: só https na porta 443, sem credenciais nem IP literal no endereço, sem
// redirecionamento (node:https não segue), 3 s, até 16 KB. O IP é conferido DEPOIS de resolver o
// DNS, dentro do próprio `lookup` da conexão: o endereço conferido é o mesmo em que o socket
// conecta (sem janela para DNS rebinding). Recusa privado, loopback, link-local e reservados.
import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { CIMD_CACHE_MAX_S, CIMD_MAX_BYTES, CIMD_TIMEOUT_MS, CIMD_URL_MAX, OAUTH_CLIENTE_NOME_MAX, OAUTH_REDIRECT_URIS_MAX } from "@/lib/limits";
import { acceptableRedirectUri } from "./redirect";

// Faixas que nunca podem ser destino da busca (RFC 6890 e afins). IPv4 dentro de IPv6
// (::ffff:a.b.c.d) o BlockList confere pelas regras de IPv4.
const BLOQUEADOS = new BlockList();
for (const [rede, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) BLOQUEADOS.addSubnet(rede, bits, "ipv4");
for (const [rede, bits] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) BLOQUEADOS.addSubnet(rede, bits, "ipv6");

// Diz se um IP pode ser destino da busca. Recebe: o IP em texto. Devolve: true só para IP público.
export function isPublicAddress(ip: string): boolean {
  const familia = isIP(ip);
  if (!familia) return false;
  return !BLOQUEADOS.check(ip, familia === 4 ? "ipv4" : "ipv6");
}

// Diz se um client_id é um documento CIMD (URL https com caminho) e não um id de DCR.
export function isCimdClientId(clientId: string): boolean {
  if (clientId.length > CIMD_URL_MAX || !clientId.startsWith("https://")) return false;
  try {
    const u = new URL(clientId);
    return u.protocol === "https:" && u.pathname.length > 1;
  } catch {
    return false;
  }
}

export class CimdError extends Error {}

type Resolver = (hostname: string, options: { all: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

// `lookup` da conexão: resolve todos os endereços e recusa se qualquer um não for público.
function safeLookup(resolver: Resolver): LookupFunction {
  return (hostname, options, cb) => {
    resolver(hostname, { all: true }, (err, addresses) => {
      if (err) return cb(err, "", 0);
      if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
        return cb(Object.assign(new Error("ip_bloqueado"), { code: "EIPBLOQUEADO" }), "", 0);
      }
      // Com autoSelectFamily (padrão do Node 20+), a conexão pede todos os endereços.
      if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
      cb(null, addresses[0].address, addresses[0].family);
    });
  };
}

export type RespostaHttp = { status: number; headers: IncomingHttpHeaders; corpo: AsyncIterable<Uint8Array> & { destroy?: () => void } };
export type Buscar = (url: URL, lookup: LookupFunction, signal: AbortSignal) => Promise<RespostaHttp>;

// Transporte real: um GET por node:https, sem agente compartilhado e sem seguir redirecionamento.
const buscarHttps: Buscar = (url, lookup, signal) =>
  new Promise((resolve, reject) => {
    const req = https.request(url, { method: "GET", lookup, signal, agent: false, headers: { accept: "application/json" } }, (res) =>
      resolve({ status: res.statusCode ?? 0, headers: res.headers, corpo: res }),
    );
    req.on("error", reject);
    req.end();
  });

export type DocumentoCimd = { nome: string; redirect_uris: string[]; cacheSegundos: number };

// Validade do cache pelo Cache-Control, até 24 h (6.4). no-store e no-cache: não guarda.
export function cacheSeconds(cacheControl: string | string[] | undefined): number {
  const v = (Array.isArray(cacheControl) ? cacheControl.join(",") : (cacheControl ?? "")).toLowerCase();
  if (/\bno-store\b|\bno-cache\b/.test(v)) return 0;
  const m = /\bmax-age=(\d+)/.exec(v);
  return m ? Math.min(Number(m[1]), CIMD_CACHE_MAX_S) : CIMD_CACHE_MAX_S;
}

// Busca e valida o documento. Recebe: a URL (client_id) e, nos testes, o transporte e o resolvedor
// de DNS. Devolve: nome (texto de terceiros, até 80), redirect_uris e validade do cache.
// Lança CimdError com o motivo (nunca chega ao usuário além de "pedido inválido").
export async function fetchClientMetadata(
  clientId: string,
  deps: { buscar?: Buscar; resolver?: Resolver } = {},
): Promise<DocumentoCimd> {
  if (!isCimdClientId(clientId)) throw new CimdError("url_invalida");
  const url = new URL(clientId);
  if (url.username || url.password || url.hash || (url.port && url.port !== "443")) throw new CimdError("url_invalida");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) throw new CimdError("ip_literal");

  const lookup = safeLookup(deps.resolver ?? (dnsLookup as unknown as Resolver));
  let res: RespostaHttp;
  try {
    res = await (deps.buscar ?? buscarHttps)(url, lookup, AbortSignal.timeout(CIMD_TIMEOUT_MS));
  } catch (e) {
    throw new CimdError((e as { code?: string }).code === "EIPBLOQUEADO" ? "ip_bloqueado" : "falha_de_rede");
  }
  if (res.status !== 200) {
    res.corpo.destroy?.();
    throw new CimdError("status");
  }
  if (Number(res.headers["content-length"] ?? 0) > CIMD_MAX_BYTES) {
    res.corpo.destroy?.();
    throw new CimdError("grande_demais");
  }
  // Lê contando os bytes: Content-Length pode faltar ou mentir.
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const parte of res.corpo) {
      total += parte.byteLength;
      if (total > CIMD_MAX_BYTES) {
        res.corpo.destroy?.();
        throw new CimdError("grande_demais");
      }
      partes.push(parte);
    }
  } catch (e) {
    throw e instanceof CimdError ? e : new CimdError("falha_de_rede");
  }

  let doc: unknown;
  try {
    doc = JSON.parse(Buffer.concat(partes).toString("utf8"));
  } catch {
    throw new CimdError("json_invalido");
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new CimdError("json_invalido");
  const d = doc as Record<string, unknown>;
  // O documento precisa dizer que é ele mesmo (client_id idêntico à URL buscada).
  if (d.client_id !== clientId) throw new CimdError("client_id_divergente");
  const uris = d.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > OAUTH_REDIRECT_URIS_MAX || !uris.every((u) => typeof u === "string" && acceptableRedirectUri(u))) {
    throw new CimdError("redirect_uris");
  }
  // Só cliente público (6.4): sem segredo nem chave privada.
  if (d.token_endpoint_auth_method !== undefined && d.token_endpoint_auth_method !== "none") throw new CimdError("autenticacao");
  const nome = typeof d.client_name === "string" && d.client_name.trim() ? d.client_name.trim().slice(0, OAUTH_CLIENTE_NOME_MAX) : url.host.slice(0, OAUTH_CLIENTE_NOME_MAX);
  return { nome, redirect_uris: uris as string[], cacheSegundos: cacheSeconds(res.headers["cache-control"]) };
}
