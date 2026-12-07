// POST /confirmar/{token}/enviar — o botão da página /confirmar (6.2): confirma o e-mail e leva ao
// ingresso (/i/{token}, 303). Erro de regra volta à página com ?erro=. Exige Origin do site: o
// clique vem da própria página, nunca de um leitor de links de e-mail (que só faz GET).
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { DomainError, errorResponse, jsonError, originAllowed } from "@/server/http";
import { errorCode } from "@/server/error-code";
import { confirmEmail } from "@/server/registrations/pagina";

export async function POST(req: NextRequest, { params }: RouteContext<"/confirmar/[token]/enviar">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { token } = await params;
  try {
    const ingresso = await confirmEmail(token);
    return NextResponse.redirect(new URL(`/i/${ingresso}`, req.url), 303);
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    if (Object.hasOwn(ERROS, codigo) && codigo !== "generico") {
      return NextResponse.redirect(new URL(`/confirmar/${encodeURIComponent(token)}?erro=${codigo}`, req.url), 303);
    }
    return errorResponse(e);
  }
}
