// POST /oauth/registrar — RFC 7591 (6.4): registro dinâmico de cliente público (sem segredo).
// redirect_uris: 1 a 10, só https ou http em localhost/127.0.0.1. Até 20 registros por IP por
// hora (ev_limites). Resposta 201 com o client_id.
import { z } from "zod";
import { COPY_OAUTH_ERROS } from "@/lib/copy";
import { OAUTH_CLIENTE_NOME_MAX, OAUTH_DCR_POR_IP_HORA, OAUTH_REDIRECT_URIS_MAX } from "@/lib/limits";
import { ipKey, withinLimit } from "@/server/abuse";
import { acceptableRedirectUri } from "@/server/oauth/redirect";
import { corsHeaders, oauthError, oauthJson, registerClient } from "@/server/oauth/server";

const Body = z.object({
  redirect_uris: z.array(z.string()).min(1).max(OAUTH_REDIRECT_URIS_MAX),
  client_name: z.string().trim().min(1).optional(),
});

export async function POST(req: Request) {
  const e = COPY_OAUTH_ERROS;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return oauthError("invalid_client_metadata", e.registroCorpo);
  if (!parsed.data.redirect_uris.every(acceptableRedirectUri)) return oauthError("invalid_redirect_uri", e.registroUri);
  if (!(await withinLimit(ipKey(req), "oauth_registro", 3600, OAUTH_DCR_POR_IP_HORA))) return oauthError("slow_down", e.registroLimite, 429);
  // O nome é texto de terceiros: cortado em 80 e nunca mostrado sem o domínio ao lado (6.4).
  const client = await registerClient((parsed.data.client_name ?? "Cliente MCP").slice(0, OAUTH_CLIENTE_NOME_MAX), parsed.data.redirect_uris);
  return oauthJson(
    {
      client_id: client.client_id,
      client_name: client.nome,
      redirect_uris: client.redirect_uris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    },
    201,
  );
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: corsHeaders() });
}
