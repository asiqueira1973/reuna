// POST /api/publico/eventos/{slug}/reenviar — "Perdi meu ingresso" (6.2; 13.1). Origin do site e
// Turnstile; a resposta é sempre { ok: true }, exista inscrição com o e-mail ou não.
import type { NextRequest } from "next/server";
import { errorResponse, jsonError, originAllowed } from "@/server/http";
import { resendLinks } from "@/server/registrations/pagina";

export async function POST(req: NextRequest, { params }: RouteContext<"/api/publico/eventos/[slug]/reenviar">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { slug } = await params;
  const corpo = await req.json().catch(() => null);
  try {
    await resendLinks(req, slug, corpo);
    return Response.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
