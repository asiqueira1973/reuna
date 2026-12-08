// POST /api/ingresso/{token}/codigo — manda o código de 6 dígitos ao e-mail da inscrição (20.2;
// 8.10), para baixar ou excluir os dados pela página /i/{token}/dados. 3 por hora por ingresso.
// Formulário HTML (POST + 303): volta a /i/{token}/dados com ?enviado=1 ou ?erro=. Exige Origin do site.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { errorCode } from "@/server/error-code";
import { DomainError, errorResponse, jsonError, originAllowed } from "@/server/http";
import { requestDataCode } from "@/server/privacy/privacy";

export async function POST(req: NextRequest, { params }: RouteContext<"/api/ingresso/[token]/codigo">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { token } = await params;
  const volta = (q: string) => NextResponse.redirect(new URL(`/i/${encodeURIComponent(token)}/dados?${q}`, req.url), 303);
  try {
    await requestDataCode(token);
    return volta("enviado=1");
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    return Object.hasOwn(ERROS, codigo) && codigo !== "generico" ? volta(`erro=${codigo}`) : errorResponse(e);
  }
}
