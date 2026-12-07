// GET /api/ingresso/{token}/qr.svg — QR do ingresso em SVG (11.11; 13.1): contém só EV1:{token}.
// Só para inscrição confirmada; link trocado, inexistente ou de outra situação: 404.
import type { NextRequest } from "next/server";
import { jsonError } from "@/server/http";
import { requireInscricaoPorToken } from "@/server/registrations/pagina";
import { qrSvg } from "@/server/registrations/qr";

export async function GET(_req: NextRequest, { params }: RouteContext<"/api/ingresso/[token]/qr.svg">) {
  const { token } = await params;
  const ing = await requireInscricaoPorToken(token);
  if (!ing || ing.inscricao.situacao !== "confirmada") return jsonError("ingresso_invalido", 404);
  return new Response(await qrSvg(token), { headers: { "content-type": "image/svg+xml", "cache-control": "private, no-store" } });
}
