// Check-in e ingresso no chat (épico 8.7; spec 5, 11.11, 11.12, 11.26, 13.3). A regra fica no
// banco (ev_fn_checkin: uso único num update só; ev_fn_desfazer_checkin: 24 h); aqui só se lê o
// código do QR, se acha a pessoa por nome e se monta o ingresso do chat.
import "server-only";
import { QR_PREFIXO } from "@/lib/limits";
import { hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import { findOrgEvent } from "@/server/events/events";
import { DomainError } from "@/server/http";
import { lerReferencia, myRegistrations } from "@/server/registrations/registrations";

export type OrigemPorta = "checkin_web" | "mcp";
// Resposta da porta: ok, ja_entrou, nao_confirmada, outro_evento, nao_encontrado ou
// evento_indisponivel; nome só quando o código é deste evento (conferência visual, 11.12).
export type ResultadoCheckin = { resultado: string; inscricao_id: string | null; nome: string | null; situacao: string | null; checkin_em: string | null; checkin_por: string | null };

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

// Lê o que o leitor de QR (ou a pessoa, no chat) entregou: "EV1:{token}" (11.11), o token puro ou
// o link /i/{token}. Devolve: o token ou null.
export function lerCodigo(texto: string): string | null {
  const t = texto.trim();
  if (t.startsWith(QR_PREFIXO)) return TOKEN.test(t.slice(QR_PREFIXO.length)) ? t.slice(QR_PREFIXO.length) : null;
  if (TOKEN.test(t)) return t;
  const m = t.match(/\/i\/([A-Za-z0-9_-]{43})(?:[/?#]|$)/);
  return m ? m[1] : null;
}

// Evento da porta (5): membro ativo de qualquer papel da organização do evento. Recebe: o usuário
// e o id do evento. Devolve: o evento. Erros: nao_encontrado, papel_insuficiente.
export async function requireEventoDaPorta(usuarioId: string, eventoId: string) {
  const { data, error } = await db().rpc("ev_fn_exige_porta", { p_usuario: usuarioId, p_evento: eventoId });
  if (error) throw error;
  return data;
}

// Evento da organização da conexão (MCP), pelo slug, link ou id; só publicado ou encerrado (a
// recepção não vê rascunho, 5). Erro: nao_encontrado.
export async function eventoDaOrganizacao(organizacaoId: string, ref: string) {
  const r = lerReferencia(ref);
  const e = r ? await findOrgEvent(organizacaoId, "id" in r ? r.id : r.slug) : null;
  if (!e || (e.situacao !== "publicado" && e.situacao !== "encerrado")) throw new DomainError("nao_encontrado", 404);
  return e;
}

// A inscrição é deste evento? (5.1: id de outro evento ou de outra organização é nao_encontrado,
// sem confirmar que existe.)
async function inscricaoDoEvento(inscricaoId: string, eventoId: string): Promise<boolean> {
  const { data, error } = await db().from("ev_inscricoes").select("id").eq("id", inscricaoId).eq("evento_id", eventoId).maybeSingle();
  if (error) throw error;
  return !!data;
}

// Evento da inscrição, só se for da organização dada (desfazer pelo MCP, 5.1). Erro: nao_encontrado.
export async function eventoDaInscricao(organizacaoId: string, inscricaoId: string): Promise<string> {
  const { data, error } = await db().from("ev_inscricoes").select("evento_id, ev_eventos!inner(organizacao_id)").eq("id", inscricaoId).eq("ev_eventos.organizacao_id", organizacaoId).maybeSingle();
  if (error) throw error;
  if (!data) throw new DomainError("nao_encontrado", 404);
  return data.evento_id;
}

const NAO_ENCONTRADO: ResultadoCheckin = { resultado: "nao_encontrado", inscricao_id: null, nome: null, situacao: null, checkin_em: null, checkin_por: null };

async function checkin(usuarioId: string, eventoId: string, tokenHash: string | null, inscricaoId: string | null, origem: OrigemPorta): Promise<ResultadoCheckin> {
  const { data, error } = await db().rpc("ev_fn_checkin", {
    p_usuario: usuarioId,
    p_evento: eventoId,
    p_token_hash: tokenHash as string,
    p_inscricao: inscricaoId as string,
    p_origem: origem,
  });
  if (error) throw error;
  return data[0];
}

// Check-in pelo código lido (11.12). Código que não é de ingresso: nao_encontrado, sem ir ao banco.
export async function checkInByCode(usuarioId: string, eventoId: string, codigo: string, origem: OrigemPorta): Promise<ResultadoCheckin> {
  const token = lerCodigo(codigo);
  if (!token) {
    await requireEventoDaPorta(usuarioId, eventoId); // quem não é da equipe não sabe nem isso
    return NAO_ENCONTRADO;
  }
  return checkin(usuarioId, eventoId, hashToken(token), null, origem);
}

// Check-in pela inscrição escolhida (busca por nome ou id). Id de outro evento: nao_encontrado.
export async function checkInById(usuarioId: string, eventoId: string, inscricaoId: string, origem: OrigemPorta): Promise<ResultadoCheckin> {
  await requireEventoDaPorta(usuarioId, eventoId);
  if (!(await inscricaoDoEvento(inscricaoId, eventoId))) return NAO_ENCONTRADO;
  return checkin(usuarioId, eventoId, null, inscricaoId, origem);
}

// Desfaz o check-in (11.26: até 24 h) de uma inscrição do evento dado. Devolve: o nome do titular.
// Erros: sem_checkin, desfazer_expirado, nao_encontrado, papel_insuficiente.
export async function undoCheckIn(usuarioId: string, eventoId: string, inscricaoId: string, origem: OrigemPorta): Promise<string> {
  await requireEventoDaPorta(usuarioId, eventoId);
  if (!(await inscricaoDoEvento(inscricaoId, eventoId))) throw new DomainError("nao_encontrado", 404);
  const { data, error } = await db().rpc("ev_fn_desfazer_checkin", { p_usuario: usuarioId, p_inscricao: inscricaoId, p_origem: origem });
  if (error) throw error;
  return data;
}

export type Achado = { id: string; nome: string; checkin_em: string | null };

// Confirmados do evento cujo nome contém o texto (sem diferenciar maiúsculas), até 20. A
// conferência de quem pode fica com quem chama (requireEventoDaPorta). Recebe: o evento e o texto.
export async function findByName(eventoId: string, texto: string): Promise<Achado[]> {
  const t = texto.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
  if (t.length < 2) return [];
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("id, nome, checkin_em")
    .eq("evento_id", eventoId)
    .eq("situacao", "confirmada")
    .ilike("nome", `%${t}%`)
    .order("nome")
    .limit(20);
  if (error) throw error;
  return data;
}

export type IngressoChat = {
  inscricao_id: string;
  situacao: "confirmada" | "lista_espera";
  posicao_espera: number | null;
  token: string;
  evento: Awaited<ReturnType<typeof myRegistrations>>[number]["evento"];
};

// Ingresso do chat (13.3 ver_ingresso): a inscrição ativa de quem conectou no evento pedido (ou a
// única próxima, sem pedido). Gera um código só do chat (o do e-mail continua valendo).
// Devolve: o ingresso, ou a lista de eventos para escolher. Erro: sem_ingresso.
export async function chatTicket(usuarioId: string, ref?: string): Promise<IngressoChat | { escolher: { slug: string; titulo: string; inicio_em: string }[] }> {
  const r = ref ? lerReferencia(ref) : null;
  if (ref && !r) throw new DomainError("sem_ingresso", 404);
  const agora = Date.now();
  const ativas = (await myRegistrations(usuarioId)).filter(
    (i) => (i.situacao === "confirmada" || i.situacao === "lista_espera") && (r ? ("id" in r ? i.evento.id === r.id : i.evento.slug === r.slug) : new Date(i.evento.fim_em).getTime() > agora),
  );
  if (!ativas.length) throw new DomainError("sem_ingresso", 404);
  if (ativas.length > 1) return { escolher: ativas.map((i) => ({ slug: i.evento.slug, titulo: i.evento.titulo, inicio_em: i.evento.inicio_em })) };
  const i = ativas[0];
  const { data: token, error } = await db().rpc("ev_fn_ingresso_chat", { p_inscricao: i.id });
  if (error) throw error;
  if (!token) throw new DomainError("sem_ingresso", 404);
  return { inscricao_id: i.id, situacao: i.situacao as IngressoChat["situacao"], posicao_espera: i.posicao_espera, token, evento: i.evento };
}
