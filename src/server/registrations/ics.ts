// Arquivo de calendário da inscrição (seção 14.3): UID = id da inscrição, SUMMARY, DTSTART e DTEND
// em UTC (o "Z" fixa o instante sem depender do fuso de quem abre), LOCATION (ou "Online") e URL =
// /i/{token} quando houver. SEQUENCE sobe a cada edição do evento, para que o "evento mudou" (11.17)
// atualize o mesmo compromisso na agenda. Linhas com CRLF e dobradas em 75 bytes (RFC 5545).
import { COPY_EVENTO } from "@/lib/copy";

export type DadosIcs = {
  inscricaoId: string;
  titulo: string;
  organizacao: string;
  inicio_em: string;
  fim_em: string;
  atualizado_em: string;
  formato: string;
  onde: string; // local por extenso (presencial); ignorado no online
  urlEvento: string;
  urlIngresso?: string; // ausente quando o servidor não tem o token (e-mail de evento alterado)
};

// Instante em UTC no formato do iCalendar (AAAAMMDDTHHMMSSZ).
function utc(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Escapa texto (RFC 5545, 3.3.11): barra, ponto e vírgula, vírgula e quebra de linha (CRLF, CR ou
// LF); os demais caracteres de controle saem, para que nenhum texto abra uma linha nova no arquivo.
function texto(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}

// Dobra a linha em pedaços de até 75 bytes, sem cortar um caractere UTF-8 ao meio.
function dobra(linha: string): string {
  const partes: string[] = [];
  let atual = "";
  let bytes = 0;
  for (const ch of linha) {
    const n = Buffer.byteLength(ch, "utf8");
    if (bytes + n > (partes.length ? 74 : 75)) {
      partes.push(atual);
      atual = "";
      bytes = 0;
    }
    atual += ch;
    bytes += n;
  }
  partes.push(atual);
  return partes.join("\r\n ");
}

// Monta o .ics. Recebe: os dados da inscrição e do evento. Devolve: o texto do arquivo.
export function buildIcs(d: DadosIcs): string {
  const host = (() => {
    try {
      return new URL(d.urlEvento).host || "reuna";
    } catch {
      return "reuna";
    }
  })();
  const local = d.formato === "online" ? COPY_EVENTO.online : d.onde;
  const descricao = [COPY_EVENTO.porOrganizacao(d.organizacao), d.urlIngresso ?? d.urlEvento].join("\n");
  const linhas = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Reuna//Eventos//PT-BR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${d.inscricaoId}@${host}`,
    `DTSTAMP:${utc(new Date().toISOString())}`,
    `SEQUENCE:${Math.floor(new Date(d.atualizado_em).getTime() / 60_000)}`,
    `DTSTART:${utc(d.inicio_em)}`,
    `DTEND:${utc(d.fim_em)}`,
    `SUMMARY:${texto(d.titulo)}`,
    `LOCATION:${texto(local)}`,
    `DESCRIPTION:${texto(descricao)}`,
    `URL:${d.urlIngresso ?? d.urlEvento}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return linhas.map(dobra).join("\r\n") + "\r\n";
}
