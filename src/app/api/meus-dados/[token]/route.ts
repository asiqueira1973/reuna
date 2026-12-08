// GET /api/meus-dados/{token} — JSON com os dados de inscrição da conta (14.2; 13.3
// exportar_meus_dados). O link vale 5 minutos e é assinado (privacy/link.ts); conta suspensa depois
// do pedido perde o acesso. Link vencido ou adulterado: 410. Nunca guardado em cache.
import type { NextRequest } from "next/server";
import { db } from "@/server/db/client";
import { jsonError } from "@/server/http";
import { lerLinkDados } from "@/server/privacy/link";
import { dataFileResponse, exportData } from "@/server/privacy/privacy";

export async function GET(_req: NextRequest, { params }: RouteContext<"/api/meus-dados/[token]">) {
  const { token } = await params;
  const p = lerLinkDados(token);
  if (!p) return jsonError("dados_link_vencido", 410);
  const u = await db().from("ev_usuarios").select("suspenso_em").eq("id", p.usuario).maybeSingle();
  if (u.error) throw u.error;
  if (!u.data || u.data.suspenso_em) return jsonError("nao_encontrado", 404);
  return dataFileResponse(await exportData({ usuarioId: p.usuario }));
}
