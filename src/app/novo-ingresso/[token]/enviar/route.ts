// POST /novo-ingresso/{token}/enviar — o botão da página /novo-ingresso (6.2, 11.10): troca o
// ingresso e leva ao novo (/i/{novo}, 303). Link usado, vencido ou inexistente volta à página com
// ?erro=. Exige Origin do site: o clique vem da própria página, nunca de um leitor de links.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { DomainError, errorResponse, jsonError, originAllowed } from "@/server/http";
import { errorCode } from "@/server/error-code";
import { reissueTicket } from "@/server/registrations/pagina";

export async function POST(req: NextRequest, { params }: RouteContext<"/novo-ingresso/[token]/enviar">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { token } = await params;
  try {
    const ingresso = await reissueTicket(token);
    return NextResponse.redirect(new URL(`/i/${ingresso}`, req.url), 303);
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    if (Object.hasOwn(ERROS, codigo) && codigo !== "generico") {
      return NextResponse.redirect(new URL(`/novo-ingresso/${encodeURIComponent(token)}?erro=${codigo}`, req.url), 303);
    }
    return errorResponse(e);
  }
}
