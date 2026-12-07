// QR do ingresso (regra 11.11): contém só EV1:{token}. Nenhum dado pessoal e nenhuma assinatura a
// conferir offline: a validade é a consulta ao banco no check-in (8.7).
import "server-only";
import QRCode from "qrcode";
import { QR_PREFIXO } from "@/lib/limits";

// Conteúdo do QR. Recebe: o token do ingresso. Devolve: "EV1:{token}".
export function qrConteudo(token: string): string {
  return `${QR_PREFIXO}${token}`;
}

// QR em SVG, com margem e correção média (lê bem na tela de um celular).
export async function qrSvg(token: string): Promise<string> {
  return QRCode.toString(qrConteudo(token), { type: "svg", errorCorrectionLevel: "M", margin: 2 });
}
