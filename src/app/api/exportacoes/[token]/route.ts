// GET /api/exportacoes/{token} — CSV dos inscritos (14.1; 13.3 exportar_inscricoes). O link vale
// 5 minutos e é assinado (export-link.ts); na hora do clique, confere de novo que quem pediu ainda
// é organizador (ou administrador) da organização, sem suspensão, e que o evento é dela, e gera o arquivo. Link
// vencido ou adulterado: 410; sem papel ou evento: 404. Nunca guardado em cache.
import type { NextRequest } from "next/server";
import { exportCsv } from "@/server/attendees/attendees";
import { lerLinkExportacao } from "@/server/attendees/export-link";
import { db } from "@/server/db/client";
import { errorCode } from "@/server/error-code";
import { findOrgEvent } from "@/server/events/events";
import { jsonError } from "@/server/http";
import type { FiltroSituacao } from "@/server/attendees/attendees";

export async function GET(_req: NextRequest, { params }: RouteContext<"/api/exportacoes/[token]">) {
  const { token } = await params;
  const p = lerLinkExportacao(token);
  if (!p) return jsonError("exportacao_vencida", 410);
  // Quem foi suspenso depois de pedir o link também perde o acesso (como no /mcp, credential.ts).
  const u = await db().from("ev_usuarios").select("suspenso_em").eq("id", p.usuario).maybeSingle();
  if (u.error) throw u.error;
  if (!u.data || u.data.suspenso_em) return jsonError("nao_encontrado", 404);
  const { error } = await db().rpc("ev_fn_exige_organizador", { p_usuario: p.usuario, p_organizacao: p.organizacao });
  if (error) {
    if (errorCode(error) === "papel_insuficiente") return jsonError("nao_encontrado", 404);
    throw error;
  }
  const e = await findOrgEvent(p.organizacao, p.evento);
  if (!e) return jsonError("nao_encontrado", 404);
  const { arquivo, csv } = await exportCsv(e, p.situacao as FiltroSituacao | null);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${arquivo}"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
}
