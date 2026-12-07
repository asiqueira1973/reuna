// POST /convite/{token}/aceitar — aceita o convite de equipe (5; 11.23). Exige sessão e Origin do
// site; na primeira vez, grava também o aceite dos Termos (vem marcado no formulário). As regras
// (mesmo e-mail, 7 dias, convite pendente) ficam em ev_fn_aceita_convite. Erro de regra volta à
// página do convite com ?erro=; sucesso vai para /convite/aceito.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { requireUsuario } from "@/server/auth/require-usuario";
import { db } from "@/server/db/client";
import { errorCode } from "@/server/error-code";
import { errorResponse } from "@/server/http";
import { acceptInvite } from "@/server/org/members";

export async function POST(req: NextRequest, { params }: RouteContext<"/convite/[token]/aceitar">) {
  const { token } = await params;
  const volta = (erro: string) => NextResponse.redirect(new URL(`/convite/${encodeURIComponent(token)}?erro=${erro}`, req.url), 303);
  const usuario = await requireUsuario(req, { termos: false });
  if (usuario instanceof Response) return usuario;
  if (!usuario.termos_aceitos_em) {
    const form = await req.formData().catch(() => null);
    if (form?.get("aceite") !== "sim") return volta("termos_obrigatorios");
    const { error } = await db().from("ev_usuarios").update({ termos_aceitos_em: new Date().toISOString() }).eq("id", usuario.id).is("termos_aceitos_em", null);
    if (error) return errorResponse(error);
  }
  try {
    const slug = await acceptInvite(usuario.id, token);
    return NextResponse.redirect(new URL(`/convite/aceito?org=${encodeURIComponent(slug)}`, req.url), 303);
  } catch (e) {
    const codigo = errorCode(e);
    return Object.hasOwn(ERROS, codigo) ? volta(codigo) : errorResponse(e);
  }
}
