// Frase da porta (11.12) para o resultado do banco, com a hora no fuso do evento: a mesma no chat
// (registrar_checkin) e na página /checkin/{evento}.
import { COPY_CHECKIN, COPY_MCP } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import type { ResultadoCheckin } from "./checkin";

export function fraseDaPorta(r: ResultadoCheckin, fuso: string): string {
  const c = COPY_CHECKIN.resultado;
  switch (r.resultado) {
    case "ok":
      return c.ok(r.nome ?? "");
    case "ja_entrou":
      return c.ja_entrou(r.checkin_em ? noFuso(r.checkin_em, fuso).hora : "", r.checkin_por);
    case "nao_confirmada":
      return c.nao_confirmada(COPY_MCP.inscricao.situacao[r.situacao ?? ""] ?? r.situacao ?? "");
    default:
      return c[r.resultado as "outro_evento" | "nao_encontrado" | "evento_indisponivel"] ?? c.nao_encontrado;
  }
}
