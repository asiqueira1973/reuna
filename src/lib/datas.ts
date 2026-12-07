// Datas no fuso do evento (seção 17: pt-BR, "20 de dezembro de 2026, 19h", fuso mostrado quando
// diferente de Brasília). Sem biblioteca: Intl faz a conversão. Sem "server-only": a página e o
// formulário usam as mesmas funções.

// Diferença (ms) entre a hora local no fuso e o UTC, num instante. Recebe: instante e fuso IANA.
function offsetMs(instante: number, fuso: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: fuso, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(instante))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - instante;
}

// Converte data (AAAA-MM-DD) e hora (HH:MM) no fuso para o instante UTC. Devolve: Date, ou null se inválido.
export function deFuso(data: string, hora: string, fuso: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  const h = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hora);
  if (!d || !h) return null;
  const ingenuo = Date.UTC(+d[1], +d[2] - 1, +d[3], +h[1], +h[2]);
  const conferido = new Date(ingenuo);
  if (conferido.getUTCMonth() !== +d[2] - 1 || conferido.getUTCDate() !== +d[3]) return null; // 31/02 etc.
  // Duas passadas acertam a virada de horário de verão.
  let t = ingenuo - offsetMs(ingenuo, fuso);
  t = ingenuo - offsetMs(t, fuso);
  return new Date(t);
}

// Instante → data e hora no fuso. Devolve: { data: AAAA-MM-DD, hora: HH:MM }.
export function noFuso(iso: string | Date, fuso: string): { data: string; hora: string } {
  const local = new Date(new Date(iso).getTime() + offsetMs(new Date(iso).getTime(), fuso));
  const iso2 = local.toISOString();
  return { data: iso2.slice(0, 10), hora: iso2.slice(11, 16) };
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

// "19h" ou "19h30".
function horaCurta(hora: string): string {
  const [h, m] = hora.split(":");
  return `${+h}h${m === "00" ? "" : m}`;
}

// "20 de dezembro de 2026".
function dataLonga(data: string): string {
  const [a, m, d] = data.split("-");
  return `${+d} de ${MESES[+m - 1]} de ${a}`;
}

// Período do evento por extenso, no fuso dele: "20 de dezembro de 2026, 19h às 21h" ou, em dias
// diferentes, "20 de dezembro de 2026, 19h até 21 de dezembro de 2026, 12h".
export function periodoPorExtenso(inicio: string, fim: string, fuso: string): string {
  const a = noFuso(inicio, fuso);
  const b = noFuso(fim, fuso);
  if (a.data === b.data) return `${dataLonga(a.data)}, ${horaCurta(a.hora)} às ${horaCurta(b.hora)}`;
  return `${dataLonga(a.data)}, ${horaCurta(a.hora)} até ${dataLonga(b.data)}, ${horaCurta(b.hora)}`;
}

// Data curta para listas: "20/12/2026 19h".
export function dataCurta(iso: string, fuso: string): string {
  const { data, hora } = noFuso(iso, fuso);
  const [a, m, d] = data.split("-");
  return `${d}/${m}/${a} ${horaCurta(hora)}`;
}
