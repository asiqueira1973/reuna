// Eventos (seções 7.3, 10.1, 10.2, 11.2, 11.18, 11.29 e 12): gravação pelas funções do banco,
// leituras do organizador e da página pública, checklist de publicação e revalidação do cache
// de /e/{slug} (17). Nomes das colunas em português, como no banco (18).
import "server-only";
import { revalidateTag } from "next/cache";
import { capacidadeAbaixo } from "@/lib/copy";
import { noFuso } from "@/lib/datas";
import { db } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { errorCode } from "@/server/error-code";
import { CamposInvalidos } from "@/server/http";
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

// Itens que faltam para publicar (11.2), na mesma regra da ev_fn_publica_evento.
export function checklistPublicacao(e: Pick<Evento, "descricao" | "inicio_em" | "formato" | "local_nome" | "cidade" | "uf" | "link_online">, agora = new Date()): string[] {
  const falta: string[] = [];
  if (!e.descricao.trim()) falta.push("descricao");
  if (new Date(e.inicio_em) <= agora) falta.push("inicio_futuro");
  if (e.formato === "presencial" && (!e.local_nome?.trim() || !e.cidade?.trim() || !e.uf)) falta.push("local");
  if (e.formato === "online" && !e.link_online) falta.push("link_online");
  return falta;
}

// Grava (cria ou edita) pelo banco. Recebe: quem, organização, o formulário validado e a origem.
// Devolve: id e slug. Erros do banco viram erro do campo certo; capacidade abaixo leva o número.
export async function saveEvent(usuarioId: string, org: { id: string; slug: string }, form: FormEvento, origem: Origem): Promise<{ id: string; slug: string; novo: boolean }> {
  const a = paraBanco(form);
  let slugAntigo: string | null = null;
  if (a.evento) {
    const { data } = await db().from("ev_eventos").select("slug").eq("id", a.evento).eq("organizacao_id", org.id).maybeSingle();
    slugAntigo = data?.slug ?? null;
  }
  const { data, error } = await db().rpc("ev_fn_salva_evento", {
    p_usuario: usuarioId,
    p_organizacao: org.id,
    p_evento: a.evento as string,
    p_dados: a.dados,
    p_perguntas: a.perguntas,
    p_origem: origem,
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "capacidade_abaixo") throw new CamposInvalidos([{ campo: "capacidade", codigo, mensagem: capacidadeAbaixo(Number(error.details) || 0) }]);
    if (codigo === "slug_evento_em_uso") throw new CamposInvalidos([{ campo: "slug", codigo }]);
    if (codigo === "nao_encontrado") throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    throw error;
  }
  invalidar(tagEvento(form.slug), tagOrganizacao(org.slug), ...(slugAntigo && slugAntigo !== form.slug ? [tagEvento(slugAntigo)] : []), "sitemap");
  return { id: data as string, slug: form.slug, novo: !a.evento };
}

// Publica ou despublica pelo banco. Recebe: quem, organização, id do evento e a origem.
export async function setPublished(publicar: boolean, usuarioId: string, org: { id: string; slug: string }, eventoId: string, origem: Origem): Promise<string> {
  const { data: e } = await db().from("ev_eventos").select("slug").eq("id", eventoId).eq("organizacao_id", org.id).maybeSingle();
  if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
  const { error } = await db().rpc(publicar ? "ev_fn_publica_evento" : "ev_fn_despublica_evento", { p_usuario: usuarioId, p_organizacao: org.id, p_evento: eventoId, p_origem: origem });
  if (error) {
    if (errorCode(error) === "evento_incompleto") throw new CamposInvalidos([{ campo: "evento", codigo: "evento_incompleto" }]);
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
export async function listPublicEvents(opts: { organizacaoId?: string; futuros?: boolean } = {}): Promise<Pick<Evento, "slug" | "titulo" | "inicio_em" | "fim_em" | "fuso" | "formato" | "cidade" | "uf" | "atualizado_em">[]> {
  let q = db()
    .from("ev_eventos")
    .select("slug, titulo, inicio_em, fim_em, fuso, formato, cidade, uf, atualizado_em, ev_organizacoes!inner(excluida_em)")
    .eq("situacao", "publicado")
    .eq("visibilidade", "publico")
    .is("ev_organizacoes.excluida_em", null)
    .order("inicio_em", { ascending: true })
    .limit(1000);
  if (opts.organizacaoId) q = q.eq("organizacao_id", opts.organizacaoId);
  if (opts.futuros) q = q.gt("fim_em", new Date().toISOString());
  const { data, error } = await q;
  if (error) throw error;
  return data.map(({ ev_organizacoes: _o, ...e }) => e);
}
