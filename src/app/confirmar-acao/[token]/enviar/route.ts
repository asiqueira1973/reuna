// POST /confirmar-acao/{token}/enviar — o botão da página /confirmar-acao (13.4, 13.5): consome o
// pedido (uso único, 15 min, mesma conta) e executa a decisão com a origem "web". Exige sessão e
// Origin do site. Erro de regra volta à página com ?erro=; sucesso vai para /confirmar-acao/feito.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { requireUsuario } from "@/server/auth/require-usuario";
import { confirmPending } from "@/server/decisions/pending";
import { errorCode } from "@/server/error-code";
import { DomainError, errorResponse } from "@/server/http";

export async function POST(req: NextRequest, { params }: RouteContext<"/confirmar-acao/[token]/enviar">) {
  const { token } = await params;
  const usuario = await requireUsuario(req);
  if (usuario instanceof Response) return usuario;
  try {
    const acao = await confirmPending(token, usuario.id);
    return NextResponse.redirect(new URL(`/confirmar-acao/feito?acao=${acao}`, req.url), 303);
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    if (Object.hasOwn(ERROS, codigo) && codigo !== "generico") {
      return NextResponse.redirect(new URL(`/confirmar-acao/${encodeURIComponent(token)}?erro=${codigo}`, req.url), 303);
    }
    return errorResponse(e);
  }
}
