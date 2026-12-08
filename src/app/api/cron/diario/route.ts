// GET /api/cron/diario — rotina diária (7.4, 11.27, 11.28), chamada pelo cron da Vercel
// (vercel.json) com "Authorization: Bearer {CRON_SECRET}". O segredo é comparado em tempo
// constante; sem CRON_SECRET configurado, nada roda. Nunca guardado em cache.
import type { NextRequest } from "next/server";
import { errorResponse, jsonError } from "@/server/http";
import { runDaily } from "@/server/maintenance/daily";
import { sameSecret } from "@/server/privacy/privacy";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const segredo = process.env.CRON_SECRET ?? "";
  const recebido = req.headers.get("authorization") ?? "";
  if (segredo.length < 16 || !sameSecret(recebido, `Bearer ${segredo}`)) return jsonError("nao_autenticado", 401);
  try {
    const r = await runDaily();
    console.info("cron_diario", JSON.stringify(r));
    return Response.json(r, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
