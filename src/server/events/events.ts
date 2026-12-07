// Eventos (seções 7.3, 10.1, 10.2, 11.2, 11.17, 11.18, 11.29 e 12): gravação pelas funções do banco,
// leituras do organizador e da página pública, checklist de publicação e revalidação do cache
// de /e/{slug} (17). Nomes das colunas em português, como no banco (18).
import "server-only";
import { revalidateTag } from "next/cache";
import { capacidadeAbaixo, CHECKLIST_PUBLICACAO, ERROS } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { errorCode } from "@/server/error-code";
import { CamposInvalidos } from "@/server/http";
import { afterPublishedEdit } from "@/server/registrations/notify";
import { paraBanco, type FormEvento } from "./schema";

export type Evento = Database["public"]["Tables"]["ev_eventos"]["Row"];
export type Pergunta = Database["public"]["Tables"]["ev_perguntas"]["Row"];
export type Origem = "formulario" | "mcp";

// Etiquetas do cache das páginas públicas (17: revalida ao salvar).
export const tagEvento = (slug: string) => `evento:${slug}`;
export const tagOrganizacao = (slug: string) => `organizacao:${slug}`;

// Invalida as páginas de um evento e da organização. Fora de uma requisição (testes), não faz nada.
export function invalidar(...tags: string[]): void {
  for (const t of tags) {
    try {
      revalidateTag(t, "max");
    } catch {
      // sem contexto do Next (vitest, scripts)
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Acha um evento da organização pelo id ou pelo slug (o agente sem formulário conhece o slug).
// Devolve: o evento ou null.
export async function findOrgEvent(organizacaoId: string, ref: string): Promise<Evento | null> {
  const q = db().from("ev_eventos").select("*").eq("organizacao_id", organizacaoId);
  const { data, error } = await (UUID.test(ref) ? q.eq("id", ref) : q.eq("slug", ref.trim().toLowerCase())).maybeSingle();
  if (error) throw error;
  return data;
}

// Itens que faltam para publicar (11.2), na mesma regra da ev_fn_publica_evento.
export function checklistPublicacao(e: Pick<Evento, "descricao" | "inicio_em" | "formato" | "local_nome" | "cidade" | "uf" | "link_online">, agora = new Date()): string[] {
  const falta: string[] = [];
  if (!e.descricao.trim()) falta.push("descricao");
  if (new Date(e.inicio_em) <= agora) falta.push("inicio_futuro");
  if (e.formato === "presencial" && (!e.local_nome?.trim() || !e.cidade?.trim() || !e.uf)) falta.push("local");
  if (e.formato === "online" && !e.link_online) falta.push("link_online");
  return falta;
}

// evento_incompleto do banco (DETAIL = csv do que falta) vira o erro do campo com a lista (11.2).
function incompleto(details: unknown): CamposInvalidos {
  const falta = String(details ?? "").split(",").filter(Boolean).map((k) => CHECKLIST_PUBLICACAO[k] ?? k);
  return new CamposInvalidos([{ campo: "evento", codigo: "evento_incompleto", mensagem: [ERROS.evento_incompleto, ...falta].join(" ") }]);
}

// Grava (cria ou edita) pelo banco. Recebe: quem, organização, o formulário validado e a origem.
// Devolve: id e slug. Erros do banco viram erro do campo certo; capacidade abaixo leva o número.
export async function saveEvent(usuarioId: string, org: { id: string; slug: string }, form: FormEvento, origem: Origem): Promise<{ id: string; slug: string; novo: boolean }> {
  const a = paraBanco(form);
  let atual: Evento | null = null;
  if (a.evento) {
    atual = await findOrgEvent(org.id, a.evento);
    if (!atual) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    a.evento = atual.id;
  }
  const slugAntigo = atual?.slug ?? null;
  // Sem a lista de perguntas, ficam as atuais (o agente editou só outros campos).
  const perguntas =
    a.perguntas ??
    (a.evento ? (await listQuestions(a.evento)).map((p) => ({ id: p.id, texto: p.texto, tipo: p.tipo, opcoes: p.opcoes, obrigatoria: p.obrigatoria })) : []);
  const { data, error } = await db().rpc("ev_fn_salva_evento", {
    p_usuario: usuarioId,
    p_organizacao: org.id,
    p_evento: a.evento as string,
    p_dados: a.dados,
    p_perguntas: perguntas,
    p_origem: origem,
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "capacidade_abaixo") throw new CamposInvalidos([{ campo: "capacidade", codigo, mensagem: capacidadeAbaixo(Number(error.details) || 0) }]);
    // 23505: dois pedidos com o mesmo slug ao mesmo tempo; o segundo esbarra no índice único.
    if (codigo === "slug_evento_em_uso" || error.code === "23505") throw new CamposInvalidos([{ campo: "slug", codigo: "slug_evento_em_uso" }]);
    if (codigo === "evento_incompleto") throw incompleto(error.details);
    if (codigo === "nao_encontrado") throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    throw error;
  }
  // Publicado: avisa os inscritos da mudança (11.17) e preenche vagas novas com a espera (11.18).
  if (atual?.situacao === "publicado") await afterPublishedEdit(atual, usuarioId, origem);
  invalidar(tagEvento(form.slug), tagOrganizacao(org.slug), ...(slugAntigo && slugAntigo !== form.slug ? [tagEvento(slugAntigo)] : []), "sitemap");
  return { id: data as string, slug: form.slug, novo: !a.evento };
}

// Publica ou despublica pelo banco. Recebe: quem, organização, id do evento e a origem.
export async function setPublished(publicar: boolean, usuarioId: string, org: { id: string; slug: string }, eventoId: string, origem: Origem): Promise<string> {
  const e = await findOrgEvent(org.id, eventoId);
  if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
  const { error } = await db().rpc(publicar ? "ev_fn_publica_evento" : "ev_fn_despublica_evento", { p_usuario: usuarioId, p_organizacao: org.id, p_evento: e.id, p_origem: origem });
  if (error) {
    const codigo = errorCode(error);
    // O banco diz o que falta (csv); a mensagem lista os itens do checklist (11.2).
    if (codigo === "evento_incompleto") throw incompleto(error.details);
    if (codigo === "evento_nao_rascunho" || codigo === "evento_nao_publicado" || codigo === "evento_com_inscricoes") throw new CamposInvalidos([{ campo: "evento", codigo }]);
    throw error;
  }
  invalidar(tagEvento(e.slug), tagOrganizacao(org.slug), "sitemap");
  return e.slug;
}

export type Contagens = { confirmadas: number; espera: number; pendentes: number; checkins: number; ocupadas: number };

// Eventos da organização com contagens, do mais próximo ao mais distante (listar_eventos, formulários).
export async function listOrgEvents(organizacaoId: string): Promise<(Evento & { contagens: Contagens })[]> {
  const [ev, resumo] = await Promise.all([
    db().from("ev_eventos").select("*").eq("organizacao_id", organizacaoId).order("inicio_em", { ascending: true }),
    db().rpc("ev_fn_resumo_eventos", { p_organizacao: organizacaoId }),
  ]);
  if (ev.error) throw ev.error;
  if (resumo.error) throw resumo.error;
  const porId = new Map(resumo.data.map((r) => [r.evento_id, r]));
  return ev.data.map((e) => {
    const r = porId.get(e.id);
    return { ...e, contagens: { confirmadas: r?.confirmadas ?? 0, espera: r?.espera ?? 0, pendentes: r?.pendentes ?? 0, checkins: r?.checkins ?? 0, ocupadas: r?.ocupadas ?? 0 } };
  });
}

// Perguntas ativas de um evento, na ordem, com a marca de quais já têm respostas.
export async function listQuestions(eventoId: string): Promise<(Pergunta & { tem_respostas: boolean })[]> {
  const { data, error } = await db().from("ev_perguntas").select("*, ev_respostas(count)").eq("evento_id", eventoId).is("arquivada_em", null).order("ordem");
  if (error) throw error;
  return data.map(({ ev_respostas, ...p }) => ({ ...p, tem_respostas: ((ev_respostas as unknown as { count: number }[])[0]?.count ?? 0) > 0 }));
}

// Valores do formulário a partir de um evento salvo (editar).
export function formValues(e: Evento) {
  const i = noFuso(e.inicio_em, e.fuso);
  const f = noFuso(e.fim_em, e.fuso);
  const a = e.inscricoes_abrem_em ? noFuso(e.inscricoes_abrem_em, e.fuso) : { data: "", hora: "" };
  const c = e.inscricoes_fecham_em ? noFuso(e.inscricoes_fecham_em, e.fuso) : { data: "", hora: "" };
  return {
    evento: e.id, slug: e.slug, formato: e.formato, cidade: e.cidade ?? "", uf: e.uf ?? "", link_online: e.link_online ?? "",
    inicio_data: i.data, inicio_hora: i.hora, fim_data: f.data, fim_hora: f.hora, fuso: e.fuso, capacidade: String(e.capacidade),
    lista_espera_ativa: e.lista_espera_ativa, abre_data: a.data, abre_hora: a.hora, fecha_data: c.data, fecha_hora: c.hora, visibilidade: e.visibilidade,
  };
}

export type EventoPublico = Evento & { organizacao: { nome: string; slug: string; email_contato: string }; ocupadas: number };

// Evento para a página /e/{slug}: qualquer situação menos rascunho, de organização ativa, com as
// vagas ocupadas. Devolve: o evento ou null (rascunho e inexistente são iguais: 404).
export async function getPublicEvent(slug: string): Promise<EventoPublico | null> {
  const { data, error } = await db()
    .from("ev_eventos")
    .select("*, ev_organizacoes!inner(nome, slug, email_contato, excluida_em)")
    .eq("slug", slug)
    .neq("situacao", "rascunho")
    .is("ev_organizacoes.excluida_em", null)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: ocupadas, error: e2 } = await db().rpc("ev_fn_ocupadas", { p_evento: data.id });
  if (e2) throw e2;
  const { ev_organizacoes: o, ...e } = data;
  return { ...e, organizacao: { nome: o.nome, slug: o.slug, email_contato: o.email_contato }, ocupadas: ocupadas as number };
}

// Vitrine (11.29, 24.5): publicado + público. Com organização, só os que não terminaram (/o/{slug}).
export async function listPublicEvents(opts: { organizacaoSlug?: string; futuros?: boolean; agora?: Date } = {}): Promise<Pick<Evento, "slug" | "titulo" | "inicio_em" | "fim_em" | "fuso" | "formato" | "cidade" | "uf" | "atualizado_em">[]> {
  let q = db()
    .from("ev_eventos")
    .select("slug, titulo, inicio_em, fim_em, fuso, formato, cidade, uf, atualizado_em, ev_organizacoes!inner(slug, excluida_em)")
    .eq("situacao", "publicado")
    .eq("visibilidade", "publico")
    .is("ev_organizacoes.excluida_em", null)
    .order("inicio_em", { ascending: true })
    .limit(1000);
  if (opts.organizacaoSlug) q = q.eq("ev_organizacoes.slug", opts.organizacaoSlug);
  if (opts.futuros) q = q.gt("fim_em", (opts.agora ?? new Date()).toISOString());
  const { data, error } = await q;
  if (error) throw error;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- tira o join da resposta
  return data.map(({ ev_organizacoes: _o, ...e }) => e);
}

export type EstadoPublico =
  | { tipo: "cancelado" | "encerrado" | "fechado" | "esgotado" }
  | { tipo: "abre_em"; quando: string }
  | { tipo: "aberto" | "espera"; vagas: number };

// O que a página /e/{slug} mostra no lugar do botão (11.3, 11.4, 12): cancelado, encerrado,
// inscrições ainda não abertas, já fechadas, esgotado (com ou sem espera) ou aberto com as vagas.
// Recebe: o evento com as ocupadas e o instante. Devolve: o estado.
export function estadoPublico(e: Pick<Evento, "situacao" | "fim_em" | "inicio_em" | "inscricoes_abrem_em" | "inscricoes_fecham_em" | "capacidade" | "lista_espera_ativa"> & { ocupadas: number }, agora = new Date()): EstadoPublico {
  if (e.situacao === "cancelado") return { tipo: "cancelado" };
  if (e.situacao === "encerrado" || new Date(e.fim_em) <= agora) return { tipo: "encerrado" };
  if (e.inscricoes_abrem_em && new Date(e.inscricoes_abrem_em) > agora) return { tipo: "abre_em", quando: e.inscricoes_abrem_em };
  if (new Date(e.inscricoes_fecham_em ?? e.inicio_em) <= agora) return { tipo: "fechado" };
  const vagas = Math.max(0, e.capacidade - e.ocupadas);
  if (vagas > 0) return { tipo: "aberto", vagas };
  return e.lista_espera_ativa ? { tipo: "espera", vagas: 0 } : { tipo: "esgotado" };
}

// Entradas do sitemap (17, 11.29): eventos publicados e públicos de organizações ativas e as páginas
// dessas organizações. Rascunho, não listado, cancelado e encerrado nunca entram.
export async function listSitemapEntries(): Promise<{ eventos: { slug: string; atualizado_em: string }[]; organizacoes: string[] }> {
  const { data, error } = await db()
    .from("ev_eventos")
    .select("slug, atualizado_em, ev_organizacoes!inner(slug, excluida_em)")
    .eq("situacao", "publicado")
    .eq("visibilidade", "publico")
    .is("ev_organizacoes.excluida_em", null)
    .order("inicio_em", { ascending: true })
    .limit(5000);
  if (error) throw error;
  return { eventos: data.map((e) => ({ slug: e.slug, atualizado_em: e.atualizado_em })), organizacoes: [...new Set(data.map((e) => e.ev_organizacoes.slug))] };
}
