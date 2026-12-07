// E-mails das inscrições (seções 11.5, 11.10, 11.17 e 15): confirmação, espera, promoção,
// cancelamento e "o evento mudou". Remetente "{organização} via {produto}" e reply-to no contato
// da organização. O token do ingresso só existe no link do e-mail; a chave de idempotência leva
// um pedaço do hash, para que um ingresso novo gere e-mail novo.
import "server-only";
import { COPY_EVENTO, FUSO_ROTULO } from "@/lib/copy";
import { periodoPorExtenso } from "@/lib/datas";
import { FUSO_PADRAO } from "@/lib/limits";
import { hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { enqueue } from "@/server/email/outbox";
import { eventoAlterado, inscricaoCancelada, inscricaoConfirmada, inscricaoEspera, inscricaoPendente, inscricaoPromovida, linksReenviados, pedidoReemissao, type EventoDoEmail } from "@/server/email/templates";
import { buildIcs } from "./ics";

type Evento = Database["public"]["Tables"]["ev_eventos"]["Row"];
export type EventoComOrg = Evento & { organizacao: { nome: string; slug: string; email_contato: string } };
export type Promovido = { inscricao_id: string; token: string };

const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";
export const urlEvento = (slug: string) => `${site()}/e/${slug}`;
export const urlIngresso = (token: string) => `${site()}/i/${token}`;
export const urlConfirmar = (token: string) => `${site()}/confirmar/${token}`;
export const urlReemissao = (token: string) => `${site()}/novo-ingresso/${token}`;

// Data por extenso (com o fuso quando não é o de Brasília, 17) e local ou "Online".
export function dadosDoEmail(e: EventoComOrg): EventoDoEmail {
  const periodo = periodoPorExtenso(e.inicio_em, e.fim_em, e.fuso);
  const quando = e.fuso === FUSO_PADRAO ? periodo : `${periodo} (${FUSO_ROTULO[e.fuso] ?? e.fuso})`;
  const onde =
    e.formato === "online"
      ? COPY_EVENTO.online
      : [e.local_nome, e.endereco, [e.cidade, e.uf].filter(Boolean).join("/")].filter((x) => x && x.trim()).join(", ");
  return { titulo: e.titulo, organizacao: e.organizacao.nome, quando, onde };
}

// .ics da inscrição (14.3). Recebe: o evento, o id da inscrição e o token do ingresso (sem token,
// o arquivo leva o link da página do evento). Devolve: o texto do arquivo.
export function icsDaInscricao(e: EventoComOrg, inscricaoId: string, token?: string): string {
  return buildIcs({
    inscricaoId,
    titulo: e.titulo,
    organizacao: e.organizacao.nome,
    inicio_em: e.inicio_em,
    fim_em: e.fim_em,
    atualizado_em: e.atualizado_em,
    formato: e.formato,
    onde: dadosDoEmail(e).onde,
    urlEvento: urlEvento(e.slug),
    urlIngresso: token ? urlIngresso(token) : undefined,
  });
}

// Evento com a organização, pelo id (para e-mails disparados fora da página).
export async function eventWithOrg(eventoId: string): Promise<EventoComOrg | null> {
  const { data, error } = await db().from("ev_eventos").select("*, ev_organizacoes!inner(nome, slug, email_contato)").eq("id", eventoId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { ev_organizacoes: o, ...e } = data;
  return { ...e, organizacao: o };
}

function remetente(e: EventoComOrg) {
  return { organizacaoId: e.organizacao_id, replyTo: e.organizacao.email_contato, fromName: e.organizacao.nome };
}

// Confirmada ou na espera, logo depois de inscrever (agente) ou de confirmar o e-mail (página).
// Recebe: evento, inscrição (id, e-mail), situação, posição e o token do ingresso (na confirmada; na
// espera, só quem veio pela página tem, e o e-mail leva o link /i para ver a posição e cancelar).
// A confirmada leva o .ics anexo (14.3).
export async function notifyRegistered(e: EventoComOrg, i: { id: string; email: string }, situacao: string, posicao: number | null, token: string | null): Promise<void> {
  const dados = dadosDoEmail(e);
  if (situacao === "confirmada" && token) {
    const m = inscricaoConfirmada(dados, urlIngresso(token));
    await enqueue({ tipo: "inscricao_confirmada", email: i.email, chave: `inscricao_confirmada:${i.id}:${hashToken(token).slice(0, 16)}`, assunto: m.assunto, html: m.html, texto: m.texto, ics: icsDaInscricao(e, i.id, token), inscricaoId: i.id, ...remetente(e) });
  } else if (situacao === "lista_espera" && posicao) {
    const m = inscricaoEspera(dados, posicao, token ? { ingresso: urlIngresso(token) } : { evento: urlEvento(e.slug) });
    await enqueue({ tipo: "lista_espera", email: i.email, chave: `lista_espera:${i.id}`, assunto: m.assunto, html: m.html, texto: m.texto, inscricaoId: i.id, ...remetente(e) });
  }
}

// Falta um passo (6.2): o link de confirmação de quem se inscreveu pela página. Recebe: evento,
// inscrição, o token do link e se vai para a espera ao confirmar.
export async function notifyPending(e: EventoComOrg, i: { id: string; email: string }, token: string, espera: boolean): Promise<void> {
  const m = inscricaoPendente(dadosDoEmail(e), urlConfirmar(token), espera);
  await enqueue({ tipo: "confirmacao_email", email: i.email, chave: `confirmacao_email:${i.id}:${hashToken(token).slice(0, 16)}`, assunto: m.assunto, html: m.html, texto: m.texto, inscricaoId: i.id, ...remetente(e) });
}

// "Perdi meu ingresso" (6.2): o link para gerar o ingresso novo (o atual continua valendo).
export async function notifyReissueRequest(e: EventoComOrg, i: { id: string; email: string }, token: string): Promise<void> {
  const m = pedidoReemissao(dadosDoEmail(e), urlReemissao(token));
  await enqueue({ tipo: "pedido_reemissao", email: i.email, chave: `pedido_reemissao:${i.id}:${hashToken(token).slice(0, 16)}`, assunto: m.assunto, html: m.html, texto: m.texto, inscricaoId: i.id, ...remetente(e) });
}

// Ingresso novo, depois de a pessoa confirmar a reemissão: o link novo do ingresso (confirmada leva o .ics) ou da espera.
export async function notifyResent(e: EventoComOrg, i: { id: string; email: string; posicao_espera: number | null }, token: string): Promise<void> {
  const m = linksReenviados(dadosDoEmail(e), urlIngresso(token), i.posicao_espera);
  await enqueue({ tipo: "ingresso_reenviado", email: i.email, chave: `ingresso_reenviado:${i.id}:${hashToken(token).slice(0, 16)}`, assunto: m.assunto, html: m.html, texto: m.texto, ics: i.posicao_espera ? undefined : icsDaInscricao(e, i.id, token), inscricaoId: i.id, ...remetente(e) });
}

// Cancelada pela própria pessoa.
export async function notifyCancelled(e: EventoComOrg, i: { id: string; email: string }): Promise<void> {
  const m = inscricaoCancelada(dadosDoEmail(e), urlEvento(e.slug));
  await enqueue({ tipo: "inscricao_cancelada", email: i.email, chave: `inscricao_cancelada:${i.id}`, assunto: m.assunto, html: m.html, texto: m.texto, inscricaoId: i.id, ...remetente(e) });
}

// Promovidos da espera (11.5): cada um recebe o e-mail com o ingresso novo. Recebe: o evento e a
// lista que a função do banco devolveu (id e token em claro).
export async function notifyPromoted(e: EventoComOrg, promovidos: Promovido[]): Promise<void> {
  if (!promovidos.length) return;
  const { data, error } = await db().from("ev_inscricoes").select("id, email").in("id", promovidos.map((p) => p.inscricao_id));
  if (error) throw error;
  const email = new Map(data.map((x) => [x.id, x.email]));
  const dados = dadosDoEmail(e);
  for (const p of promovidos) {
    const para = email.get(p.inscricao_id);
    if (!para) continue;
    const m = inscricaoPromovida(dados, urlIngresso(p.token));
    await enqueue({ tipo: "inscricao_promovida", email: para, chave: `inscricao_promovida:${p.inscricao_id}:${hashToken(p.token).slice(0, 16)}`, assunto: m.assunto, html: m.html, texto: m.texto, ics: icsDaInscricao(e, p.inscricao_id, p.token), inscricaoId: p.inscricao_id, ...remetente(e) });
  }
}

// Campos cuja mudança num evento publicado avisa os inscritos (11.17): data, horário, local e link.
const CAMPOS_AVISADOS = ["inicio_em", "fim_em", "fuso", "formato", "local_nome", "endereco", "cidade", "uf", "link_online"] as const;

// Diz se a edição mudou algo que os inscritos precisam saber. Compara instantes como datas.
export function mudouParaInscritos(antes: Evento, depois: Evento): boolean {
  return CAMPOS_AVISADOS.some((k) => {
    const a = antes[k];
    const b = depois[k];
    if (k === "inicio_em" || k === "fim_em") return new Date(a as string).getTime() !== new Date(b as string).getTime();
    return (a ?? "") !== (b ?? "");
  });
}

// "O evento mudou" (11.17) para todos os ativos (confirmada, espera e pendente). A chave leva o
// instante da edição: duas edições, dois avisos; a mesma edição, um só. A confirmada recebe o .ics
// atualizado (mesmo UID, SEQUENCE maior; 14.3), sem o link do ingresso, que o servidor não tem.
export async function notifyEventChanged(e: EventoComOrg): Promise<number> {
  const { data, error } = await db().from("ev_inscricoes").select("id, email, situacao").eq("evento_id", e.id).in("situacao", ["confirmada", "lista_espera", "pendente_email"]);
  if (error) throw error;
  const m = eventoAlterado(dadosDoEmail(e), urlEvento(e.slug));
  const versao = new Date(e.atualizado_em).getTime();
  for (const i of data) {
    const ics = i.situacao === "confirmada" ? icsDaInscricao(e, i.id) : undefined;
    await enqueue({ tipo: "evento_alterado", email: i.email, chave: `evento_alterado:${i.id}:${versao}`, assunto: m.assunto, html: m.html, texto: m.texto, ics, inscricaoId: i.id, ...remetente(e) });
  }
  return data.length;
}

// Depois de editar um evento publicado: avisa os inscritos se data, horário, local ou link mudaram
// (11.17) e, se a capacidade aumentou, promove da espera até encher (11.18). Recebe: o evento
// antes da edição, quem editou e a origem.
export async function afterPublishedEdit(antes: Evento, usuarioId: string, origem: "formulario" | "mcp"): Promise<void> {
  const depois = await eventWithOrg(antes.id);
  if (!depois || depois.situacao !== "publicado") return;
  // Primeiro promove (a vaga é da espera; enquanto houver espera, ev_fn_inscrever não confirma
  // quem chega), depois avisa.
  if (depois.capacidade > antes.capacidade) {
    const { data, error } = await db().rpc("ev_fn_preenche_vagas", { p_usuario: usuarioId, p_organizacao: depois.organizacao_id, p_evento: depois.id, p_trilha_origem: origem });
    if (error) throw error;
    await notifyPromoted(depois, data);
  }
  if (mudouParaInscritos(antes, depois)) await notifyEventChanged(depois);
}
