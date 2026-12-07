// POST /oauth/autorizar/decidir — a decisão do consentimento (6.4). Exige sessão, Termos aceitos e
// Origin do site (requireUsuario). Confere o pedido de novo (o formulário pode ter sido mexido).
// "participar" vem sempre; "organizar" só com vínculo ativo na organização escolhida (5.1).
// "Permitir" grava o código (10 min, PKCE) e volta com ?code&state; "Cancelar" volta com
// ?error=access_denied&state. Pedido inválido → 400, sem redirecionar.
import { NextResponse, type NextRequest } from "next/server";
import type { Escopo } from "@/lib/limits";
import { ipKey } from "@/server/abuse";
import { requireUsuario } from "@/server/auth/require-usuario";
import { errorResponse } from "@/server/http";
import { authorizeParamsFrom, checkAuthorizeParams, consentUrl, withParams } from "@/server/oauth/authorize";
import { createAuthorizationCode } from "@/server/oauth/server";
import { listOrganizationsForUser } from "@/server/org/organizations";

export async function POST(req: NextRequest) {
  const usuario = await requireUsuario(req);
  if (usuario instanceof Response) return usuario;
  const form = await req.formData().catch(() => null);
  const p = authorizeParamsFrom(form);
  const check = await checkAuthorizeParams(p, ipKey(req));
  if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
  const { client, redirectUri, codeChallenge, state } = check.req;
  const extra: Record<string, string> = state ? { state } : {};
  if (form?.get("decisao") !== "permitir") return NextResponse.redirect(withParams(redirectUri, { error: "access_denied", ...extra }), 303);

  const escopos: Escopo[] = ["participar"];
  let organizacaoId: string | null = null;
  if (form?.getAll("escopo").includes("organizar")) {
    // O slug vem do formulário: o vínculo ativo é conferido no banco (e de novo na função).
    const org = (await listOrganizationsForUser(usuario.id)).find((o) => o.slug === form.get("organizacao"));
    if (!org) {
      const url = new URL(consentUrl(p, "escolha_organizacao"), req.url);
      return NextResponse.redirect(url, 303);
    }
    escopos.push("organizar");
    organizacaoId = org.id;
  }
  try {
    const code = await createAuthorizationCode({ client, usuarioId: usuario.id, organizacaoId, escopos, redirectUri, codeChallenge });
    return NextResponse.redirect(withParams(redirectUri, { code, ...extra }), 303);
  } catch (e) {
    return errorResponse(e);
  }
}
