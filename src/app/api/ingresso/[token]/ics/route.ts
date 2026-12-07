// GET /api/ingresso/{token}/ics — arquivo de calendário da inscrição (14.3; 13.1). Só confirmada ou
// na espera; link trocado ou inexistente: 404. Nunca guardado em cache (o link é a credencial).
import type { NextRequest } from "next/server";
import { jsonError } from "@/server/http";
import { ticketIcs } from "@/server/registrations/pagina";

export async function GET(_req: NextRequest, { params }: RouteContext<"/api/ingresso/[token]/ics">) {
  const { token } = await params;
  const ics = await ticketIcs(token);
  if (!ics) return jsonError("ingresso_invalido", 404);
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="evento.ics"',
      "cache-control": "private, no-store",
    },
  });
}
