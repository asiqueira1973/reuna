// Inscrições pelo agente (seções 5, 11.3 a 11.9, 11.14, 11.29 e 13.3): inscrever, cancelar,
// minhas inscrições, achar um evento visível e a busca. As regras de vaga, espera, duplicada e
// dono vivem nas funções ev_fn_* da migration ev_inscricoes_fn; aqui ficam o limite por usuário,
// a tradução dos erros para os campos do formulário, os e-mails e a revalidação da página.
import "server-only";
import { BUSCA_POR_PAGINA, INSCRICOES_POR_DIA, INSCRICOES_POR_MINUTO } from "@/lib/limits";
import { withinLimit } from "@/server/abuse";
import { db } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { errorCode } from "@/server/error-code";
import { getPublicEvent, invalidar, listQuestions, tagEvento, tagOrganizacao, type EventoPublico, type Pergunta } from "@/server/events/events";
import { CamposInvalidos, DomainError } from "@/server/http";
import { eventWithOrg, notifyCancelled, notifyPromoted, notifyRegistered } from "./notify";

export type Origem = "formulario" | "mcp";
type Situacao = Database["public"]["Enums"]["ev_situacao_inscricao"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Lê a referência que a pessoa deu: link (…/e/slug), slug ou id. Devolve: { slug } ou { id }.
export function lerReferencia(ref: string): { slug: string } | { id: string } | null {
  const r = ref.trim();
  if (!r) return null;
  if (UUID.test(r)) return { id: r.toLowerCase() };
  const m = r.match(/\/e\/([a-z0-9-]{3,60})(?:[/?#]|$)/i);
  const slug = (m ? m[1] : r).toLowerCase();
  return /^[a-z0-9-]{3,60}$/.test(slug) ? { slug } : null;
}

// Evento que o participante pode ver (13.3 ver_evento): qualquer situação menos rascunho, de
// organização ativa. Pelo id, só os públicos: o não listado se abre só com o slug ou o link.
export async function findVisibleEvent(ref: string): Promise<EventoPublico | null> {
  const r = lerReferencia(ref);
  if (!r) return null;
  if ("slug" in r) return getPublicEvent(r.slug);
  const { data, error } = await db().from("ev_eventos").select("slug, visibilidade").eq("id", r.id).maybeSingle();
  if (error) throw error;
  if (!data || data.visibilidade !== "publico") return null;
  return getPublicEvent(data.slug);
}

export type ResultadoInscricao = { inscricaoId: string; situacao: Situacao; posicao: number | null; token: string | null; nova: boolean; evento: EventoPublico };

// Inscreve quem conectou (11.3, 11.4, 11.7). Recebe: o usuário (o e-mail é sempre o da conta,
// nunca um parâmetro), a referência do evento, o nome, as respostas {pergunta_id: valor} e a origem.
// Limite: 20 por dia e 5 por minuto por usuário (11.14). Erros de resposta voltam no campo
// resposta_{ordem}. Devolve: a inscrição (a existente, se já havia, com nova = false).
export async function register(
  usuario: { id: string; email: string },
  eventoRef: string,
  nome: string,
  respostas: Record<string, string>,
  origem: Origem,
): Promise<ResultadoInscricao> {
  const e = await findVisibleEvent(eventoRef);
  if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
  const chave = `usuario:${usuario.id}`;
  if (!(await withinLimit(chave, "inscricao_minuto", 60, INSCRICOES_POR_MINUTO)) || !(await withinLimit(chave, "inscricao_dia", 86_400, INSCRICOES_POR_DIA))) {
    throw new DomainError("limite_excedido", 429);
  }
  // Pendente vencida (da página) vira expirada antes: senão voltaria como "já inscrito" (11.6).
  const { data: promovidos, error: e0 } = await db().rpc("ev_fn_expirar_pendentes", { p_evento: e.id });
  if (e0) throw e0;
  if (promovidos.length) await notifyPromoted(e, promovidos);
  const { data, error } = await db().rpc("ev_fn_inscrever", {
    p_evento: e.id,
    p_usuario: usuario.id,
    p_nome: nome.trim(),
    p_email: usuario.email,
    p_origem: "agente",
    p_respostas: respostas,
    p_email_token_hash: null as unknown as string, // pelo agente o e-mail já é verificado pelo Google (6.1)
    p_trilha_origem: origem,
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "resposta_obrigatoria" || codigo === "resposta_invalida") throw new CamposInvalidos([{ campo: `resposta_${Number(error.details) || 1}`, codigo }]);
    throw error;
  }
  const r = data[0];
  const resultado: ResultadoInscricao = { inscricaoId: r.inscricao_id, situacao: r.situacao as Situacao, posicao: r.posicao, token: r.token, nova: r.nova, evento: e };
  if (r.nova) {
    await notifyRegistered(e, { id: r.inscricao_id, email: usuario.email }, r.situacao, r.posicao, r.token);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
  return resultado;
}

// Cancela uma inscrição da própria pessoa (11.5, 11.8) e avisa: ela recebe a confirmação do
// cancelamento e quem subiu da espera recebe o ingresso. Recebe: usuário, id da inscrição e
// origem. Inscrição de outra pessoa é igual a inexistente. Devolve: o título (uso interno).
export async function cancelRegistration(usuario: { id: string; email: string }, inscricaoId: string, origem: Origem): Promise<{ titulo: string }> {
  if (!UUID.test(inscricaoId)) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
  const { data: i, error: e1 } = await db().from("ev_inscricoes").select("id, evento_id, email").eq("id", inscricaoId).eq("usuario_id", usuario.id).maybeSingle();
  if (e1) throw e1;
  if (!i) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
  const { data, error } = await db().rpc("ev_fn_cancelar_inscricao", { p_inscricao: i.id, p_por: "participante", p_usuario: usuario.id, p_trilha_origem: origem });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "nao_encontrado") throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
    if (codigo === "inscricao_inativa" || codigo === "cancelamento_encerrado") throw new CamposInvalidos([{ campo: "inscricao", codigo }]);
    throw error;
  }
  const e = await eventWithOrg(i.evento_id);
  if (e) {
    await notifyCancelled(e, { id: i.id, email: i.email });
    await notifyPromoted(e, data);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
  return { titulo: e?.titulo ?? "" };
}

export type MinhaInscricao = {
  id: string;
  situacao: Situacao;
  posicao_espera: number | null;
  criado_em: string;
  checkin_em: string | null;
  evento: { id: string; slug: string; titulo: string; situacao: string; inicio_em: string; fim_em: string; fuso: string; formato: string; cidade: string | null; uf: string | null; organizacao: string };
};

// Inscrições de quem conectou (13.3), do evento mais próximo ao mais distante. Antes, liga as
// feitas sem conta com o mesmo e-mail (11.9). Recebe: o usuário. Devolve: a lista.
export async function myRegistrations(usuarioId: string): Promise<MinhaInscricao[]> {
  const { error: e0 } = await db().rpc("ev_fn_vincula_inscricoes", { p_usuario: usuarioId });
  if (e0) throw e0;
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("id, situacao, posicao_espera, criado_em, checkin_em, ev_eventos!inner(id, slug, titulo, situacao, inicio_em, fim_em, fuso, formato, cidade, uf, ev_organizacoes!inner(nome))")
    .eq("usuario_id", usuarioId)
    .is("anonimizada_em", null)
    .limit(500);
  if (error) throw error;
  return data
    .map(({ ev_eventos: ev, ...i }) => {
      const { ev_organizacoes: o, ...resto } = ev;
      return { ...i, evento: { ...resto, organizacao: o.nome } };
    })
    .sort((a, b) => a.evento.inicio_em.localeCompare(b.evento.inicio_em));
}

// Inscrição ativa de quem conectou num evento, se houver (ver_evento e o formulário).
export async function myActiveRegistration(usuarioId: string, eventoId: string): Promise<{ id: string; situacao: Situacao; posicao_espera: number | null } | null> {
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("id, situacao, posicao_espera")
    .eq("usuario_id", usuarioId)
    .eq("evento_id", eventoId)
    .in("situacao", ["pendente_email", "confirmada", "lista_espera"])
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Perguntas ativas do evento, na ordem (no máximo 5).
export async function eventQuestions(eventoId: string): Promise<Pergunta[]> {
  return listQuestions(eventoId);
}

export type FiltrosBusca = { texto?: string; cidade?: string; uf?: string; formato?: "presencial" | "online"; de?: string; ate?: string; pagina?: number };

// Tira acentos, como a coluna de busca (ev_fn_sem_acento).
const semAcento = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "");

// Busca de eventos (11.29): publicado + público + fim no futuro, de organização ativa; texto em
// busca web sobre título, descrição e cidade (sem acento); cidade, UF, formato e intervalo de
// datas (início entre de 00:00 e até 23:59, horário de Brasília). 20 por página, do mais próximo.
export async function searchEvents(f: FiltrosBusca, agora = new Date()) {
  const pagina = Math.max(1, Math.floor(f.pagina ?? 1));
  let q = db()
    .from("ev_eventos")
    .select("id, slug, titulo, inicio_em, fim_em, fuso, formato, cidade, uf, capacidade, ev_organizacoes!inner(nome, excluida_em)")
    .eq("situacao", "publicado")
    .eq("visibilidade", "publico")
    .is("ev_organizacoes.excluida_em", null)
    .gt("fim_em", agora.toISOString())
    .order("inicio_em", { ascending: true })
    .range((pagina - 1) * BUSCA_POR_PAGINA, pagina * BUSCA_POR_PAGINA); // um a mais, para saber se há próxima
  if (f.texto?.trim()) q = q.textSearch("busca", semAcento(f.texto.trim()), { config: "portuguese", type: "websearch" });
  if (f.cidade?.trim()) q = q.ilike("cidade", f.cidade.trim().replace(/[%_\\]/g, (c) => `\\${c}`));
  if (f.uf) q = q.eq("uf", f.uf.toUpperCase());
  if (f.formato) q = q.eq("formato", f.formato);
  if (f.de) q = q.gte("inicio_em", `${f.de}T00:00:00-03:00`);
  if (f.ate) q = q.lte("inicio_em", `${f.ate}T23:59:59-03:00`);
  const { data, error } = await q;
  if (error) throw error;
  const mais = data.length > BUSCA_POR_PAGINA;
  const eventos = data.slice(0, BUSCA_POR_PAGINA);
  const ocupadas = await Promise.all(eventos.map((e) => db().rpc("ev_fn_ocupadas", { p_evento: e.id })));
  return {
    pagina,
    proxima_pagina: mais ? pagina + 1 : null,
    eventos: eventos.map(({ ev_organizacoes: o, ...e }, k) => ({ ...e, organizacao: o.nome, vagas_restantes: Math.max(0, e.capacidade - ((ocupadas[k].data as number) ?? 0)) })),
  };
}
