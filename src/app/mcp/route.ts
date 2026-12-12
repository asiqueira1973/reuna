// /mcp — servidor MCP do Reuna (seções 4, 5.1, 6.3 e 13), stateless, no SDK v2.
// 1) requireToken (token evm_… do conector); sem token válido, 401 com WWW-Authenticate apontando
//    os metadados (é assim que o "Adicionar conector" acha o OAuth);
// 2) lê o corpo uma vez para saber se o cliente mostra MCP Apps (13.4) e repassa ao SDK. Pedido
//    que não diz (clientes de 2025 só dizem no `initialize`) usa o que a conexão guardou no
//    `initialize`; sem nada guardado, vale "sem formulário": salvar_* e opcoes_* nunca chegam a um
//    cliente que não confirmou que os esconde do modelo (princípio 2; 11.19);
// 3) monta um McpServer só com as ferramentas que a conexão pode usar e responde.
import type { NextRequest } from "next/server";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { requireToken } from "@/server/auth/credential";
import { db } from "@/server/db/client";
import { suporteAUi } from "@/server/mcp/client-capabilities";
import { buildMcpServer } from "@/server/mcp/server";
import { apelidoUsuario, registrarUso } from "@/server/metrics/visao";
import { corsHeaders, resourceMetadataUrl } from "@/server/oauth/server";

// Runtime Node (o padrão): o SDK usa node:crypto. Com Cache Components, "runtime" não pode ser declarado.
export const maxDuration = 60;

// Copia a resposta acrescentando o CORS (clientes de navegador também chamam /mcp).
function withCors(res: Response, extra: Record<string, string> = {}): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries({ ...corsHeaders(), ...extra })) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function handle(req: NextRequest): Promise<Response> {
  const ctx = await requireToken(req);
  if (ctx instanceof Response) {
    return withCors(ctx, ctx.status === 401 ? { "www-authenticate": `Bearer resource_metadata="${resourceMetadataUrl()}"` } : {});
  }
  const corpo: unknown = req.method === "POST" ? await req.clone().json().catch(() => undefined) : undefined;
  const dito = suporteAUi(corpo);
  if (dito !== "desconhecido" && (corpo as { method?: string } | undefined)?.method === "initialize" && dito !== ctx.credencial.ui_cliente) {
    const { error } = await db().rpc("ev_fn_registra_ui_cliente", { p_credencial: ctx.credencial.id, p_ui: dito });
    if (error) throw error;
  }
  const ui = dito !== "desconhecido" ? dito : (ctx.credencial.ui_cliente ?? "nao");
  const handler = createMcpHandler(() => buildMcpServer({ ...ctx, ui }));
  const authInfo = { token: "", clientId: ctx.credencial.id, scopes: ctx.escopos, extra: { ui } };
  // Uso pela IA: uma linha por ferramenta chamada (o nome diz a ação: salvar_evento, inscrever…).
  const chamada = corpo as { method?: string; params?: { name?: unknown } } | undefined;
  if (chamada?.method === "tools/call" && typeof chamada.params?.name === "string") {
    registrarUso({
      nome: "reuna_ferramenta_usada",
      distinctId: apelidoUsuario(ctx.usuario.id),
      tela: "Conector",
      descricao: "o assistente de IA usou uma ferramenta do Reuna",
      propriedades: { ferramenta: chamada.params.name.slice(0, 64), formulario: ui === "sim", organizador: !!ctx.organizacao },
    });
  }
  const res = await handler.fetch(req, corpo === undefined ? { authInfo } : { authInfo, parsedBody: corpo });
  return withCors(res);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}
