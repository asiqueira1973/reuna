// Inscritos do lado da equipe (épico 8.8; spec 5, 11.16, 13.3, 14.1): listar com filtros (e a visão
// da recepção: só nome, situação e check-in), ver uma inscrição com respostas e trilha, o CSV da
// 14.1, adicionar pela equipe, mensagem aos inscritos (fila de e-mail com rodapé), mensagens
// enviadas, resumo e histórico do evento. Toda consulta parte do evento já achado na organização
// da conexão (escopo organizacao_id, seção 5).
import "server-only";
import { COPY_CSV } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { INSCRITOS_POR_PAGINA, type Papel } from "@/lib/limits";
import { db } from "@/server/db/client";
import { enqueueMany } from "@/server/email/outbox";
import { mensagemOrganizador } from "@/server/email/templates";
import { errorCode } from "@/server/error-code";
import { findOrgEvent, invalidar, tagEvento, tagOrganizacao, type Evento } from "@/server/events/events";
import { CamposInvalidos, DomainError } from "@/server/http";
import { dadosDoEmail, eventWithOrg, notifyRegistered, urlEvento } from "@/server/registrations/notify";
import { lerReferencia } from "@/server/registrations/registrations";

export type OrigemEquipe = "formulario" | "mcp";
export const SITUACOES_FILTRO = ["confirmada", "lista_espera", "pendente_email", "cancelada", "expirada", "ativas"] as const;
export type FiltroSituacao = (typeof SITUACOES_FILTRO)[number];
export const PUBLICOS = ["todos", "confirmados", "lista_espera", "presentes", "ausentes"] as const;
export type Publico = (typeof PUBLICOS)[number];

const ATIVAS = ["confirmada", "lista_espera", "pendente_email"] as const;

// Evento da organização da conexão, pelo slug, link ou id. Recepção só vê publicados e encerrados
// (matriz da seção 5). Erro: nao_encontrado.
export async function eventoDaEquipe(organizacaoId: string, ref: string, papel: Papel | null): Promise<Evento> {
  const r = lerReferencia(ref);
  const e = r ? await findOrgEvent(organizacaoId, "id" in r ? r.id : r.slug) : null;
  if (!e || (papel === "recepcao" && e.situacao !== "publicado" && e.situacao !== "encerrado")) throw new DomainError("nao_encontrado", 404);
  return e;
}

export type FiltrosInscritos = { situacao?: FiltroSituacao; checkin?: boolean; texto?: string; pagina?: number };
export type Inscrito = {
  id: string;
  nome: string;
  email?: string;
  situacao: string;
  posicao_espera?: number | null;
  origem?: string;
  inscrito_em?: string;
  confirmada_em?: string | null;
  checkin_em: string | null;
  cancelada_em?: string | null;
};

// Lista os inscritos de um evento com os filtros (situação, check-in, texto no nome ou no e-mail),
// 50 por página, por ordem de chegada. Recepção: só nome, situação e check-in, e o texto só no
// nome. Devolve: a página e se há mais.
export async function listAttendees(eventoId: string, f: FiltrosInscritos, papel: Papel | null): Promise<{ inscritos: Inscrito[]; mais: boolean }> {
  const recepcao = papel === "recepcao";
  const campos = recepcao ? "id, nome, situacao, checkin_em" : "id, nome, email, situacao, posicao_espera, origem, criado_em, confirmada_em, checkin_em, cancelada_em";
  const pagina = Math.max(1, f.pagina ?? 1);
  let q = db().from("ev_inscricoes").select(campos).eq("evento_id", eventoId).is("anonimizada_em", null);
  if (f.situacao === "ativas" || !f.situacao) q = q.in("situacao", [...ATIVAS]);
  else q = q.eq("situacao", f.situacao);
  if (f.checkin === true) q = q.not("checkin_em", "is", null);
  if (f.checkin === false) q = q.is("checkin_em", null);
  // Curingas do ilike escapados; no "or", o valor vai entre aspas (vírgula e parêntese são da sintaxe).
  const t = (f.texto ?? "").trim().replace(/[\\%_]/g, (c) => `\\${c}`);
  const aspas = (v: string) => `"${v.replace(/["\\]/g, (c) => `\\${c}`)}"`;
  if (t.length >= 2) q = recepcao ? q.ilike("nome", `%${t}%`) : q.or(`nome.ilike.${aspas(`%${t}%`)},email.ilike.${aspas(`%${t}%`)}`);
  const inicio = (pagina - 1) * INSCRITOS_POR_PAGINA;
  const { data, error } = await q.order("criado_em").order("id").range(inicio, inicio + INSCRITOS_POR_PAGINA);
  if (error) throw error;
  const linhas = data as unknown as (Inscrito & { criado_em?: string })[];
  const inscritos = linhas.slice(0, INSCRITOS_POR_PAGINA).map(({ criado_em, ...i }) => (recepcao ? i : { ...i, inscrito_em: criado_em }));
  return { inscritos, mais: linhas.length > INSCRITOS_POR_PAGINA };
}

// Uma inscrição da organização, com o evento, as respostas (com o texto da pergunta) e a trilha.
// Inscrição de outra organização é igual a inexistente. Erro: nao_encontrado.
export async function getAttendee(organizacaoId: string, inscricaoId: string) {
  const { data: i, error } = await db()
    .from("ev_inscricoes")
    .select("id, nome, email, situacao, posicao_espera, origem, criado_em, confirmada_em, checkin_em, cancelada_em, cancelada_por, anonimizada_em, evento_id, ev_eventos!inner(organizacao_id, slug, titulo, fuso)")
    .eq("id", inscricaoId)
    .eq("ev_eventos.organizacao_id", organizacaoId)
    .maybeSingle();
  if (error) throw error;
  if (!i) throw new DomainError("nao_encontrado", 404);
  const [r, t] = await Promise.all([
    db().from("ev_respostas").select("valor, ev_perguntas!inner(texto, ordem)").eq("inscricao_id", i.id),
    db().from("ev_trilha").select("tipo, ator_tipo, ator_usuario_id, origem, dados, criado_em").eq("inscricao_id", i.id).order("criado_em").order("id"),
  ]);
  if (r.error) throw r.error;
  if (t.error) throw t.error;
  const atores = await nomesDeUsuarios(t.data.map((x) => x.ator_usuario_id).filter((x): x is string => !!x));
  const respostas = (r.data as unknown as { valor: string; ev_perguntas: { texto: string; ordem: number } }[])
    .sort((a, b) => a.ev_perguntas.ordem - b.ev_perguntas.ordem)
    .map((x) => ({ pergunta: x.ev_perguntas.texto, resposta: x.valor }));
  const { ev_eventos: e, ...dados } = i;
  return {
    inscricao: dados,
    evento: { id: i.evento_id, slug: e.slug, titulo: e.titulo },
    respostas,
    trilha: t.data.map((x) => ({ tipo: x.tipo, ator: x.ator_tipo, quem: x.ator_usuario_id ? atores.get(x.ator_usuario_id) ?? null : null, origem: x.origem, dados: x.dados, em: x.criado_em })),
  };
}

async function nomesDeUsuarios(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await db().from("ev_usuarios").select("id, nome").in("id", [...new Set(ids)]);
  if (error) throw error;
  return new Map(data.map((u) => [u.id, u.nome]));
}

// Célula do CSV (14.1): aspas quando precisa e "'" na frente de =, +, - ou @ (injeção de fórmula).
export function celula(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const dataBr = (iso: string | null, fuso: string) => {
  if (!iso) return "";
  const { data, hora } = noFuso(iso, fuso);
  const [a, m, d] = data.split("-");
  return `${d}/${m}/${a} ${hora}`;
};

const BLOCO = 1000;

// Um bloco de até 1000 inscrições do evento (com as respostas), na ordem de chegada.
async function blocoDeInscritos(eventoId: string, situacao: FiltroSituacao | null, inicio: number) {
  let q = db()
    .from("ev_inscricoes")
    .select("id, nome, email, situacao, posicao_espera, origem, criado_em, confirmada_em, checkin_em, cancelada_em, ev_respostas(pergunta_id, valor)")
    .eq("evento_id", eventoId)
    .is("anonimizada_em", null);
  if (situacao === "ativas") q = q.in("situacao", [...ATIVAS]);
  else if (situacao) q = q.eq("situacao", situacao);
  const { data, error } = await q.order("criado_em").order("id").range(inicio, inicio + BLOCO - 1);
  if (error) throw error;
  return data;
}

// CSV dos inscritos (14.1): nome inscritos-{slug}-{AAAA-MM-DD}.csv, UTF-8 com BOM, ";", datas
// DD/MM/AAAA HH:mm no fuso do evento, uma coluna por pergunta (ativas e arquivadas que têm
// resposta, na ordem), respeitando o filtro de situação. Devolve: nome do arquivo, conteúdo e total.
export async function exportCsv(evento: Evento, situacao: FiltroSituacao | null): Promise<{ arquivo: string; csv: string; n: number }> {
  const per = await db().from("ev_perguntas").select("id, texto, ordem, arquivada_em").eq("evento_id", evento.id).order("ordem");
  if (per.error) throw per.error;
  // A API do banco devolve no máximo 1000 linhas por pedido (max_rows); um evento vai até 10.000:
  // busca em blocos de 1000 até acabar.
  const ins = { data: [] as Awaited<ReturnType<typeof blocoDeInscritos>> };
  for (let inicio = 0; ; inicio += BLOCO) {
    const bloco = await blocoDeInscritos(evento.id, situacao, inicio);
    ins.data.push(...bloco);
    if (bloco.length < BLOCO) break;
  }
  const usadas = new Set(ins.data.flatMap((i) => i.ev_respostas.map((r) => r.pergunta_id)));
  const perguntas = per.data.filter((p) => !p.arquivada_em || usadas.has(p.id));
  const c = COPY_CSV;
  const cabecalho = ["nome", "email", "situacao", "posicao_espera", "origem", "inscrito_em", "confirmado_em", "checkin_em", "cancelado_em", ...perguntas.map((p) => p.texto)];
  const linhas = ins.data.map((i) =>
    [
      i.nome, i.email, c.situacao[i.situacao] ?? i.situacao, i.posicao_espera ?? "", c.origem[i.origem] ?? i.origem,
      dataBr(i.criado_em, evento.fuso), dataBr(i.confirmada_em, evento.fuso), dataBr(i.checkin_em, evento.fuso), dataBr(i.cancelada_em, evento.fuso),
      ...perguntas.map((p) => i.ev_respostas.find((r) => r.pergunta_id === p.id)?.valor ?? ""),
    ].map(celula).join(";"),
  );
  const csv = "﻿" + [cabecalho.map(celula).join(";"), ...linhas].join("\r\n") + "\r\n";
  const hoje = noFuso(new Date(), evento.fuso).data;
  return { arquivo: `inscritos-${evento.slug}-${hoje}.csv`, csv, n: linhas.length };
}

// Registra o pedido de exportação na trilha (quem, filtro). Não grava dado pessoal.
export async function logExport(organizacaoId: string, eventoId: string, usuarioId: string, situacao: string | null, origem: OrigemEquipe): Promise<void> {
  const { error } = await db().rpc("ev_fn_registra_trilha", {
    p_organizacao: organizacaoId, p_evento: eventoId, p_inscricao: null as unknown as string, p_tipo: "inscritos_exportados",
    p_ator_tipo: origem === "mcp" ? "agente" : "usuario", p_ator_usuario: usuarioId, p_origem: origem, p_dados: { situacao },
  });
  if (error) throw error;
}

// Adiciona uma pessoa pela equipe (5, 10.2): confirmada ou espera pela regra de vaga, e o e-mail de
// confirmação com o ingresso (ou da espera) vai para ela. Mesmo e-mail ativo devolve a existente,
// sem e-mail novo. Erros de campo: resposta_N, esgotado, inscricoes_encerradas, evento_indisponivel.
export async function addAttendee(
  usuarioId: string, organizacaoId: string, eventoId: string, pessoa: { nome: string; email: string; respostas: Record<string, string> }, origem: OrigemEquipe,
) {
  const { data, error } = await db().rpc("ev_fn_adicionar_inscrito", {
    p_usuario: usuarioId, p_organizacao: organizacaoId, p_evento: eventoId, p_nome: pessoa.nome, p_email: pessoa.email, p_respostas: pessoa.respostas, p_trilha_origem: origem,
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "resposta_obrigatoria" || codigo === "resposta_invalida") throw new CamposInvalidos([{ campo: `resposta_${Number(error.details) || 1}`, codigo }]);
    if (codigo === "nao_encontrado" || codigo === "evento_indisponivel") throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    throw error;
  }
  const r = data[0];
  if (r.nova) {
    const e = await eventWithOrg(eventoId);
    if (e) {
      await notifyRegistered(e, { id: r.inscricao_id, email: pessoa.email }, r.situacao, r.posicao, r.token);
      invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
    }
  }
  return { inscricaoId: r.inscricao_id, situacao: r.situacao, posicao: r.posicao as number | null, nova: r.nova };
}

// Mensagem aos inscritos (11.16): o banco confere o papel, o limite de 5 em 24 h e quem recebe; cada
// destinatário ganha um e-mail na fila, com o motivo e o link da página do evento no rodapé.
// Devolve: o total de destinatários. Erros: limite_mensagens, sem_destinatarios, nao_encontrado.
export async function sendMessage(
  usuarioId: string, organizacaoId: string, eventoId: string, m: { publico: Publico; assunto: string; corpo: string }, origem: OrigemEquipe,
): Promise<number> {
  const { data, error } = await db().rpc("ev_fn_registra_mensagem", {
    p_usuario: usuarioId, p_organizacao: organizacaoId, p_evento: eventoId, p_publico: m.publico, p_assunto: m.assunto, p_corpo: m.corpo, p_trilha_origem: origem,
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "limite_mensagens") throw new DomainError(codigo, 429);
    if (codigo === "sem_destinatarios") throw new CamposInvalidos([{ campo: "publico", codigo }]);
    throw error;
  }
  // Uma linha jsonb com todos os destinatários (a API corta respostas acima de 1000 linhas).
  const r = data as unknown as { mensagem_id: string; destinatarios: { inscricao_id: string; email: string }[] | null };
  const destinatarios = r.destinatarios ?? [];
  const e = await eventWithOrg(eventoId);
  if (!e || !destinatarios.length) return destinatarios.length;
  const email = mensagemOrganizador(dadosDoEmail(e), m.assunto.trim(), m.corpo.trim(), urlEvento(e.slug));
  // Todos de uma vez na fila (lotes de 100): a mensagem já foi registrada.
  await enqueueMany(destinatarios.map((d) => ({
    tipo: "mensagem_organizador", email: d.email, chave: `mensagem:${r.mensagem_id}:${d.inscricao_id}`, assunto: email.assunto, html: email.html, texto: email.texto,
    inscricaoId: d.inscricao_id, organizacaoId: e.organizacao_id, replyTo: e.organizacao.email_contato, fromName: e.organizacao.nome,
  })));
  return destinatarios.length;
}

// Quantos receberiam a mensagem (o botão "Enviar para N", 10.2). Mesma regra do banco.
export async function countAudience(eventoId: string, publico: Publico): Promise<number> {
  let q = db().from("ev_inscricoes").select("id", { count: "exact", head: true }).eq("evento_id", eventoId).is("anonimizada_em", null);
  if (publico === "todos") q = q.in("situacao", ["confirmada", "lista_espera"]);
  else if (publico === "lista_espera") q = q.eq("situacao", "lista_espera");
  else q = q.eq("situacao", "confirmada");
  if (publico === "presentes") q = q.not("checkin_em", "is", null);
  if (publico === "ausentes") q = q.is("checkin_em", null);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

// Mensagens enviadas num evento, da mais nova para a mais antiga (listar_mensagens).
export async function listMessages(eventoId: string) {
  const { data, error } = await db().from("ev_mensagens").select("id, publico, assunto, corpo, total_destinatarios, criado_em, enviada_por").eq("evento_id", eventoId).order("criado_em", { ascending: false }).limit(50);
  if (error) throw error;
  const nomes = await nomesDeUsuarios(data.map((m) => m.enviada_por));
  return data.map(({ enviada_por, ...m }) => ({ ...m, enviada_por: nomes.get(enviada_por) ?? null }));
}

// Trilha do evento (historico_do_evento), da mais nova para a mais antiga, até 100 linhas. Leva o
// nome de quem fez (equipe) e o da pessoa da inscrição, quando houver.
export async function eventHistory(eventoId: string) {
  const { data, error } = await db()
    .from("ev_trilha")
    .select("tipo, ator_tipo, ator_usuario_id, origem, dados, criado_em, inscricao_id")
    .eq("evento_id", eventoId)
    .order("criado_em", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  if (error) throw error;
  const nomes = await nomesDeUsuarios(data.map((x) => x.ator_usuario_id).filter((x): x is string => !!x));
  // A trilha não tem chave estrangeira para a inscrição (é imutável e sobrevive a ela): nomes à parte.
  const ids = [...new Set(data.map((x) => x.inscricao_id).filter((x): x is string => !!x))];
  const pessoas = new Map<string, string>();
  if (ids.length) {
    const r = await db().from("ev_inscricoes").select("id, nome").in("id", ids);
    if (r.error) throw r.error;
    for (const i of r.data) pessoas.set(i.id, i.nome);
  }
  return data.map((x) => ({
    tipo: x.tipo, ator: x.ator_tipo, origem: x.origem, dados: x.dados, em: x.criado_em, inscricao: x.inscricao_id,
    quem: x.ator_usuario_id ? nomes.get(x.ator_usuario_id) ?? null : null,
    pessoa: x.inscricao_id ? pessoas.get(x.inscricao_id) ?? null : null,
  }));
}
