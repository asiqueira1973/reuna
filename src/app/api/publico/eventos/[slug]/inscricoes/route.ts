// POST /api/publico/eventos/{slug}/inscricoes — inscrição pela página (6.2, 11.15; 13.1). Exige
// Origin do site e Turnstile; a regra toda fica em registerFromPage. Resposta igual para e-mail novo
// ou já inscrito: { ok, espera } (a tela diz "falta um passo"). Erros: {codigo, mensagem, campos?}.
import type { NextRequest } from "next/server";
import { errorResponse, jsonError, originAllowed } from "@/server/http";
import { registerFromPage } from "@/server/registrations/pagina";
import { apelido, registrarUso } from "@/server/metrics/visao";

export async function POST(req: NextRequest, { params }: RouteContext<"/api/publico/eventos/[slug]/inscricoes">) {
  if (!originAllowed(req)) return jsonError("origem_invalida", 403);
  const { slug } = await params;
  const corpo = await req.json().catch(() => null);
  try {
    const r = await registerFromPage(req, slug, corpo);
    const email = (corpo as { email?: unknown } | null)?.email;
    registrarUso({ nome: "reuna_inscricao_pagina", distinctId: apelido(typeof email === "string" ? email : ""), tela: "Página do evento", descricao: "pessoa se inscreveu pela página pública do evento", propriedades: { evento: slug, espera: r.espera } });
    return Response.json({ ok: true, espera: r.espera });
  } catch (e) {
    return errorResponse(e);
  }
}
