// POST /api/checkin — a página /checkin/{evento} (seções 5, 11.12, 11.26, 13.1). Sessão web, Origin
// do site e Termos aceitos (requireUsuario); quem pode é membro ativo da organização do evento, de
// qualquer papel (o banco confere de novo em cada função). Ações: "codigo" (o texto do QR lido),
// "inscricao" (escolhida na busca), "desfazer" e "buscar" (confirmados pelo nome).
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireUsuario } from "@/server/auth/require-usuario";
import { checkInByCode, checkInById, findByName, requireEventoDaPorta, undoCheckIn } from "@/server/checkin/checkin";
import { errorResponse, jsonError } from "@/server/http";
import { fraseDaPorta } from "@/server/checkin/frase";
import { COPY_CHECKIN } from "@/lib/copy";
import { apelidoUsuario, registrarUso } from "@/server/metrics/visao";

const UUID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const schema = z.discriminatedUnion("acao", [
  z.object({ acao: z.literal("codigo"), evento: UUID, codigo: z.string().min(1).max(500) }),
  z.object({ acao: z.literal("inscricao"), evento: UUID, inscricao: UUID }),
  z.object({ acao: z.literal("desfazer"), evento: UUID, inscricao: UUID }),
  z.object({ acao: z.literal("buscar"), evento: UUID, texto: z.string().max(120) }),
]);

export async function POST(req: NextRequest) {
  const usuario = await requireUsuario(req);
  if (usuario instanceof Response) return usuario;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return jsonError("campo_invalido", 422);
  const d = p.data;
  try {
    const e = await requireEventoDaPorta(usuario.id, d.evento);
    if (d.acao === "buscar") {
      const pessoas = await findByName(e.id, d.texto);
      return Response.json({ pessoas });
    }
    if (d.acao === "desfazer") {
      const nome = await undoCheckIn(usuario.id, e.id, d.inscricao, "checkin_web");
      return Response.json({ resultado: "desfeito", mensagem: COPY_CHECKIN.desfeito(nome) });
    }
    const r = d.acao === "codigo" ? await checkInByCode(usuario.id, e.id, d.codigo, "checkin_web") : await checkInById(usuario.id, e.id, d.inscricao, "checkin_web");
    registrarUso({ nome: "reuna_checkin_porta", distinctId: apelidoUsuario(usuario.id), tela: "Check-in", descricao: "equipe leu um ingresso na porta pelo site", propriedades: { resultado: r.resultado, por: d.acao } });
    return Response.json({ ...r, mensagem: fraseDaPorta(r, e.fuso) });
  } catch (err) {
    return errorResponse(err);
  }
}
