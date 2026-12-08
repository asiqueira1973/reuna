// Dados do titular (épico 8.10; spec 13.3 exportar_meus_dados e excluir_meus_dados, 14.2, 20.2).
// Exportar: JSON com todas as inscrições da pessoa (pela conta Google ou pelo e-mail provado com o
// código do /i). Excluir: o banco cancela as ativas de eventos que não terminaram e anonimiza tudo
// (ev_fn_excluir_dados_titular); aqui ficam o e-mail de quem subiu da espera e o cache. Código de 6
// dígitos: guardado como HMAC (TOKEN_HMAC_SECRET + o hash do ingresso), 10 min, 5 tentativas.
import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { withinLimit } from "@/server/abuse";
import { hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import { enqueue } from "@/server/email/outbox";
import { codigoDados } from "@/server/email/templates";
import { errorCode } from "@/server/error-code";
import { invalidar, tagEvento, tagOrganizacao } from "@/server/events/events";
import { DomainError } from "@/server/http";
import { eventWithOrg, notifyPromoted, type Promovido } from "@/server/registrations/notify";

// Quem é o titular: a conta Google (inscrições ligadas a ela e as do e-mail dela) ou só o e-mail.
export type Titular = { usuarioId: string } | { email: string };
export type OrigemDados = "formulario" | "web" | "pagina";

const BLOCO = 1000; // a API devolve no máximo 1000 linhas por pedido
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

// E-mail da conta (para achar também as inscrições feitas antes de entrar com o Google).
async function emailDoTitular(t: Titular): Promise<{ usuarioId: string | null; email: string }> {
  if ("email" in t) return { usuarioId: null, email: t.email };
  const { data, error } = await db().from("ev_usuarios").select("email").eq("id", t.usuarioId).single();
  if (error) throw error;
  return { usuarioId: t.usuarioId, email: data.email };
}

type LinhaInscricao = {
  id: string; nome: string; email: string; situacao: string; posicao_espera: number | null; origem: string;
  criado_em: string; confirmada_em: string | null; checkin_em: string | null; cancelada_em: string | null; cancelada_por: string | null;
  ev_eventos: { slug: string; titulo: string; inicio_em: string; fim_em: string; fuso: string; situacao: string; ev_organizacoes: { nome: string } };
  ev_respostas: { valor: string; ev_perguntas: { texto: string; ordem: number } }[];
};

// Monta o JSON da 14.2. Recebe: o titular. Devolve: o objeto (gerado_em, titular, inscricoes).
export async function exportData(t: Titular): Promise<Record<string, unknown>> {
  const { usuarioId, email } = await emailDoTitular(t);
  const filtro = usuarioId ? `usuario_id.eq.${usuarioId},email.eq.${JSON.stringify(email)}` : `email.eq.${JSON.stringify(email)}`;
  const linhas: LinhaInscricao[] = [];
  for (let de = 0; ; de += BLOCO) {
    const { data, error } = await db()
      .from("ev_inscricoes")
      .select("id, nome, email, situacao, posicao_espera, origem, criado_em, confirmada_em, checkin_em, cancelada_em, cancelada_por, ev_eventos!inner(slug, titulo, inicio_em, fim_em, fuso, situacao, ev_organizacoes!inner(nome)), ev_respostas(valor, ev_perguntas!inner(texto, ordem))")
      .or(filtro)
      .is("anonimizada_em", null)
      .order("criado_em")
      .order("id")
      .range(de, de + BLOCO - 1);
    if (error) throw error;
    linhas.push(...(data as unknown as LinhaInscricao[]));
    if (!data || data.length < BLOCO) break;
  }
  return {
    gerado_em: new Date().toISOString(),
    titular: { email },
    inscricoes: linhas.map((i) => ({
      id: i.id,
      nome: i.nome,
      email: i.email,
      situacao: i.situacao,
      posicao_espera: i.posicao_espera,
      origem: i.origem,
      inscrito_em: i.criado_em,
      confirmado_em: i.confirmada_em,
      checkin_em: i.checkin_em,
      cancelado_em: i.cancelada_em,
      cancelado_por: i.cancelada_por,
      evento: {
        slug: i.ev_eventos.slug, titulo: i.ev_eventos.titulo, organizacao: i.ev_eventos.ev_organizacoes.nome,
        inicio_em: i.ev_eventos.inicio_em, fim_em: i.ev_eventos.fim_em, fuso: i.ev_eventos.fuso, situacao: i.ev_eventos.situacao,
      },
      respostas: [...i.ev_respostas].sort((a, b) => a.ev_perguntas.ordem - b.ev_perguntas.ordem).map((r) => ({ pergunta: r.ev_perguntas.texto, resposta: r.valor })),
    })),
  };
}

// Resposta de download do JSON (link do chat e /i com código): anexo, sem cache, fora da busca.
export function dataFileResponse(dados: Record<string, unknown>): Response {
  return new Response(JSON.stringify(dados, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="meus-dados-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
}

// Quantas inscrições a exclusão alcança (o aviso do formulário). Devolve: total e ativas em eventos
// que ainda não terminaram.
export async function countData(t: Titular): Promise<{ total: number; ativas: number }> {
  const { usuarioId, email } = await emailDoTitular(t);
  const filtro = usuarioId ? `usuario_id.eq.${usuarioId},email.eq.${JSON.stringify(email)}` : `email.eq.${JSON.stringify(email)}`;
  const base = () => db().from("ev_inscricoes").select("id, ev_eventos!inner(fim_em)", { count: "exact", head: true }).or(filtro).is("anonimizada_em", null);
  const [t1, t2] = await Promise.all([
    base(),
    base().in("situacao", ["pendente_email", "confirmada", "lista_espera"]).gt("ev_eventos.fim_em", new Date().toISOString()),
  ]);
  if (t1.error) throw t1.error;
  if (t2.error) throw t2.error;
  return { total: t1.count ?? 0, ativas: t2.count ?? 0 };
}

// Exclui (anonimiza) os dados do titular. Quem subiu da espera recebe o ingresso; as páginas dos
// eventos tocados são refeitas. Devolve: quantas inscrições ficaram anônimas.
export async function deleteData(t: Titular, origem: OrigemDados): Promise<number> {
  const { data, error } = await db().rpc("ev_fn_excluir_dados_titular", {
    p_usuario: "usuarioId" in t ? t.usuarioId : (null as unknown as string),
    p_email: "email" in t ? t.email : (null as unknown as string),
    p_trilha_origem: origem,
  });
  if (error) throw error;
  const r = data as { anonimizadas: number; canceladas: number; promovidos: (Promovido & { evento_id: string })[] };
  const porEvento = new Map<string, Promovido[]>();
  for (const p of r.promovidos ?? []) porEvento.set(p.evento_id, [...(porEvento.get(p.evento_id) ?? []), { inscricao_id: p.inscricao_id, token: p.token }]);
  for (const [eventoId, promovidos] of porEvento) {
    const e = await eventWithOrg(eventoId);
    if (!e) continue;
    await notifyPromoted(e, promovidos);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
  return r.anonimizadas;
}

// HMAC do código: sem o segredo, 6 dígitos se adivinham; com o hash do ingresso junto, o mesmo
// código de outra inscrição não serve.
function hmacCodigo(tokenHash: string, codigo: string): string {
  const secret = process.env.TOKEN_HMAC_SECRET;
  if (!secret || secret.length < 32) throw new Error("TOKEN_HMAC_SECRET ausente");
  return createHmac("sha256", secret).update(`reuna:codigo-dados:v1\n${tokenHash}:${codigo}`).digest("hex");
}

// Manda o código ao e-mail da inscrição do link /i. Limite: 3 por hora por inscrição (o link do
// e-mail e o do chat contam juntos); link que não existe não conta nem grava nada. Erros:
// ingresso_invalido, limite_excedido.
export async function requestDataCode(token: string): Promise<void> {
  if (!TOKEN.test(token)) throw new DomainError("ingresso_invalido", 404);
  const tokenHash = hashToken(token);
  const { data: i, error: e0 } = await db()
    .from("ev_inscricoes")
    .select("id")
    .or(`ingresso_token_hash.eq.${tokenHash},ingresso_chat_hash.eq.${tokenHash}`)
    .is("anonimizada_em", null)
    .maybeSingle();
  if (e0) throw e0;
  if (!i) throw new DomainError("ingresso_invalido", 404);
  if (!(await withinLimit(`inscricao:${i.id}`, "codigo_dados", 3600, 3))) throw new DomainError("limite_excedido", 429);
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data, error } = await db().rpc("ev_fn_pede_codigo_dados", { p_token_hash: tokenHash, p_codigo_hash: hmacCodigo(tokenHash, codigo) });
  if (error) {
    if (errorCode(error) === "nao_encontrado") throw new DomainError("ingresso_invalido", 404);
    throw error;
  }
  const alvo = data[0];
  const m = codigoDados(codigo);
  await enqueue({ tipo: "codigo_dados", email: alvo.email, chave: `codigo_dados:${alvo.inscricao_id}:${Date.now()}`, assunto: m.assunto, html: m.html, texto: m.texto, inscricaoId: alvo.inscricao_id });
}

// Confere o código digitado (uso único). Devolve: o e-mail da inscrição, que passa a ser o
// titular provado. Erros: ingresso_invalido, codigo_invalido, codigo_vencido.
export async function checkDataCode(token: string, codigo: string): Promise<string> {
  if (!TOKEN.test(token)) throw new DomainError("ingresso_invalido", 404);
  const limpo = codigo.replace(/\D/g, "");
  if (limpo.length !== 6) throw new DomainError("codigo_invalido", 422);
  const tokenHash = hashToken(token);
  const { data, error } = await db().rpc("ev_fn_confere_codigo_dados", { p_token_hash: tokenHash, p_codigo_hash: hmacCodigo(tokenHash, limpo) });
  if (error) {
    const c = errorCode(error);
    if (c === "nao_encontrado") throw new DomainError("ingresso_invalido", 404);
    if (c === "codigo_vencido") throw new DomainError(c, 410);
    throw error;
  }
  if (!data) throw new DomainError("codigo_invalido", 422);
  return data;
}

// Compara em tempo constante (usado pelo cron com o CRON_SECRET).
export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
