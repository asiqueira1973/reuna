// POST /oauth/autorizar/termos — consentimento, passo 2 (6.4): grava o aceite dos Termos e da
// Política na primeira vez e volta à tela com os mesmos parâmetros. Exige sessão e Origin do site.
import { NextResponse, type NextRequest } from "next/server";
import { requireUsuario } from "@/server/auth/require-usuario";
import { db } from "@/server/db/client";
import { errorResponse } from "@/server/http";
import { authorizeParamsFrom, consentUrl } from "@/server/oauth/authorize";

export async function POST(req: NextRequest) {
  const usuario = await requireUsuario(req, { termos: false });
  if (usuario instanceof Response) return usuario;
  const form = await req.formData().catch(() => null);
  const p = authorizeParamsFrom(form);
  if (form?.get("aceite") !== "sim") return NextResponse.redirect(new URL(consentUrl(p, "termos_obrigatorios"), req.url), 303);
  const { error } = await db().from("ev_usuarios").update({ termos_aceitos_em: new Date().toISOString() }).eq("id", usuario.id).is("termos_aceitos_em", null);
  if (error) return errorResponse(error);
  return NextResponse.redirect(new URL(consentUrl(p), req.url), 303);
}
