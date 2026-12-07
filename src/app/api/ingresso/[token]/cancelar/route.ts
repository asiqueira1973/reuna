// POST /api/ingresso/{token}/cancelar — cancelar pelo link do ingresso (6.2, 11.8; 13.1). Formulário
// HTML da página /i (POST + 303): volta a /i/{token} com ?cancelada=1 ou ?erro=. Exige Origin do site.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { errorCode } from "@/server/error-code";
import { DomainError, errorResponse, jsonError, originAllowed } from "@/server/http";
import { cancelByTicket } from "@/server/registrations/pagina";

export async function POST(req: NextRequest, { params }: RouteContext<"/api/ingresso/[token]/cancelar">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { token } = await params;
  const volta = (q: string) => NextResponse.redirect(new URL(`/i/${encodeURIComponent(token)}?${q}`, req.url), 303);
  try {
    await cancelByTicket(token);
    return volta("cancelada=1");
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    return Object.hasOwn(ERROS, codigo) && codigo !== "generico" ? volta(`erro=${codigo}`) : errorResponse(e);
  }
}
