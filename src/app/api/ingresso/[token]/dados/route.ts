// POST /api/ingresso/{token}/dados — baixar ou excluir os dados com o código do e-mail (20.2; 8.10).
// O código prova o e-mail da inscrição (o link sozinho pode ter sido repassado) e vale para todas
// as inscrições desse e-mail; é de uso único. acao=exportar devolve o JSON (14.2); acao=excluir
// exige "EXCLUIR" digitado, anonimiza e vai para /dados-excluidos. Erro de regra volta a
// /i/{token}/dados com ?erro=. Exige Origin do site.
import { NextResponse, type NextRequest } from "next/server";
import { ERROS } from "@/lib/copy";
import { errorCode } from "@/server/error-code";
import { DomainError, errorResponse, jsonError, originAllowed } from "@/server/http";
import { checkDataCode, dataFileResponse, deleteData, exportData } from "@/server/privacy/privacy";

export async function POST(req: NextRequest, { params }: RouteContext<"/api/ingresso/[token]/dados">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { token } = await params;
  const volta = (q: string) => NextResponse.redirect(new URL(`/i/${encodeURIComponent(token)}/dados?${q}`, req.url), 303);
  const form = await req.formData().catch(() => null);
  const campo = (k: string) => (typeof form?.get(k) === "string" ? (form.get(k) as string) : "");
  const acao = campo("acao");
  try {
    if (acao !== "exportar" && acao !== "excluir") throw new DomainError("campo_invalido", 422);
    // Confere a palavra antes de gastar o código.
    if (acao === "excluir" && campo("confirmacao").trim().toUpperCase() !== "EXCLUIR") throw new DomainError("confirmacao_excluir", 422);
    const email = await checkDataCode(token, campo("codigo"));
    if (acao === "exportar") return dataFileResponse(await exportData({ email }));
    await deleteData({ email }, "pagina");
    return NextResponse.redirect(new URL("/dados-excluidos", req.url), 303);
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    return Object.hasOwn(ERROS, codigo) && codigo !== "generico" ? volta(`enviado=1&erro=${codigo}`) : errorResponse(e);
  }
}
