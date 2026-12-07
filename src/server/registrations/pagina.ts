// Inscrição pela página e ingresso (seções 5.1, 6.2, 11.6, 11.10, 11.13 e 11.15): inscrever com
// Turnstile e confirmação de e-mail, confirmar o e-mail, "Perdi meu ingresso", ler e cancelar pelo
// link /i/{token}. As regras de vaga, espera e prazo vivem nas funções ev_fn_* (migrations
// ev_inscricoes_fn e ev_inscricoes_pagina); aqui ficam o anti-robô, os limites por IP e por
// e-mail, os e-mails e a revalidação da página. Quem se inscreve pela página não tem conta: o link
// do ingresso é a credencial, e o banco guarda só o SHA-256 dele.
import "server-only";
import { z } from "zod";
import { EMAIL_MAX, EMAILS_CONFIRMACAO_POR_HORA, EVENTO_SLUG, LINK_ONLINE_ANTES_MS, NOME_MAX, NOME_MIN, PAGINA_INSCRICOES_POR_IP, PAGINA_JANELA_IP_S, PERGUNTAS_MAX, RESPOSTA_MAX } from "@/lib/limits";
import { clientIp, emailKey, ipKey, withinLimit } from "@/server/abuse";
import { generateToken, hashToken } from "@/server/auth/tokens";
import { db } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { errorCode } from "@/server/error-code";
import { estadoPublico, getPublicEvent, invalidar, listQuestions, tagEvento, tagOrganizacao, type EventoPublico, type Pergunta } from "@/server/events/events";
import { CamposInvalidos, DomainError } from "@/server/http";
import { verifyTurnstile } from "@/server/turnstile";
import { eventWithOrg, icsDaInscricao, notifyCancelled, notifyPending, notifyPromoted, notifyRegistered, notifyReissueRequest, notifyResent, type EventoComOrg } from "./notify";

type Situacao = Database["public"]["Enums"]["ev_situacao_inscricao"];
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const NUMEROS = [1, 2, 3, 4, 5] as const;

// Guardião da página do evento (5.1): evento publicado de organização ativa. Erro: evento_indisponivel (404).
export async function requireEventoPublicado(slug: string): Promise<EventoPublico> {
  const e = EVENTO_SLUG.test(slug) ? await getPublicEvent(slug) : null;
  if (!e || e.situacao !== "publicado") throw new DomainError("evento_indisponivel", 404);
  return e;
}

// Anti-robô e limite por IP, nesta ordem: sem Turnstile válido nada é gravado, nem o contador.
// Inscrição e "Perdi meu ingresso" dividem o mesmo contador por IP (11.15).
async function barreira(req: Request, turnstile: string): Promise<void> {
  if (!(await verifyTurnstile(turnstile, clientIp(req.headers)))) throw new DomainError("turnstile_invalido", 403);
  if (!(await withinLimit(ipKey(req), "inscricao_pagina", PAGINA_JANELA_IP_S, PAGINA_INSCRICOES_POR_IP))) throw new DomainError("limite_excedido", 429);
}

// Até 3 e-mails de confirmação ou de links por e-mail por hora (11.15). Devolve: true se pode enviar.
const podeMandarEmail = (email: string) => withinLimit(emailKey(email), "email_confirmacao", 3600, EMAILS_CONFIRMACAO_POR_HORA);

// Promove da espera onde havia pendente vencida e avisa os promovidos (11.5, 11.6).
// Recebe: o evento com a organização (EventoPublico também serve).
async function expirarPendentes(e: EventoComOrg): Promise<void> {
  const { data, error } = await db().rpc("ev_fn_expirar_pendentes", { p_evento: e.id });
  if (error) throw error;
  if (data.length) await notifyPromoted(e, data);
}

const resposta = z.string().trim().max(RESPOSTA_MAX, "resposta_invalida").optional();
export const schemaPagina = z.object({
  nome: z.string().trim().min(NOME_MIN, "nome_invalido").max(NOME_MAX, "nome_invalido"),
  email: z.string().trim().max(EMAIL_MAX, "email_invalido").pipe(z.email("email_invalido")),
  resposta_1: resposta,
  resposta_2: resposta,
  resposta_3: resposta,
  resposta_4: resposta,
  resposta_5: resposta,
  consentimento: z.literal(true, "consentimento_obrigatorio"),
  turnstile: z.string().max(2048).default(""),
});
export const schemaReenvio = z.object({
  email: z.string().trim().max(EMAIL_MAX, "email_invalido").pipe(z.email("email_invalido")),
  turnstile: z.string().max(2048).default(""),
});

// Valida o corpo; erro de campo vira CamposInvalidos (13.2).
function ler<S extends z.ZodType>(schema: S, corpo: unknown): z.infer<S> {
  const r = schema.safeParse(corpo);
  if (r.success) return r.data;
  throw new CamposInvalidos(r.error.issues.map((i) => ({ campo: String(i.path[0] ?? "formulario"), codigo: i.message })));
}

// Por que a página não aceita inscrição agora (11.3, 11.4): mesmo código que o banco levantaria.
function recusaPeloEstado(e: EventoPublico): string | null {
  const estado = estadoPublico(e);
  switch (estado.tipo) {
    case "aberto":
    case "espera":
      return null;
    case "abre_em":
      return "inscricoes_ainda_fechadas";
    case "esgotado":
      return "esgotado";
    case "cancelado":
      return "evento_indisponivel";
    default:
      return "inscricoes_encerradas";
  }
}

// Confere as respostas antes de tudo (mesma regra de ev_fn_inscrever): assim a resposta do
// servidor não muda conforme o e-mail já estar inscrito (o banco devolve a inscrição existente
// antes de olhar as respostas) e o erro de campo não gasta o limite de e-mails. Recebe: as
// perguntas ativas e o corpo. Devolve: {pergunta_id: valor}. Erro: CamposInvalidos em resposta_N.
function validarRespostas(perguntas: Pergunta[], d: z.infer<typeof schemaPagina>): Record<string, string> {
  const respostas: Record<string, string> = {};
  const erros: { campo: string; codigo: string }[] = [];
  perguntas.forEach((p, k) => {
    const campo = `resposta_${NUMEROS[k]}` as const;
    const v = d[campo];
    if (!v) {
      if (p.obrigatoria) erros.push({ campo, codigo: "resposta_obrigatoria" });
      return;
    }
    if ((p.tipo === "escolha_unica" && !(p.opcoes ?? []).includes(v)) || (p.tipo === "sim_nao" && v !== "sim" && v !== "nao")) {
      erros.push({ campo, codigo: "resposta_invalida" });
      return;
    }
    respostas[p.id] = v;
  });
  if (erros.length) throw new CamposInvalidos(erros);
  return respostas;
}

// Inscrição pela página (6.2, 11.15): Turnstile, 5 por IP a cada 10 min, nasce pendente_email
// (segura a vaga 30 min se havia vaga) e o e-mail leva o link /confirmar. Nunca diz se o e-mail já
// estava inscrito: nesse caso, os links vão de novo por e-mail e a resposta é a mesma. Passado o
// limite de e-mails por hora, não grava nem envia, e a resposta também é a mesma. Recebe: a
// requisição, o slug e o corpo. Devolve: se a pessoa vai para a espera (para a mensagem da tela).
export async function registerFromPage(req: Request, slug: string, corpo: unknown): Promise<{ espera: boolean }> {
  const d = ler(schemaPagina, corpo);
  await barreira(req, d.turnstile);
  const e = await requireEventoPublicado(slug);
  await expirarPendentes(e);
  const recusa = recusaPeloEstado(e);
  if (recusa) throw new DomainError(recusa);
  const espera = estadoPublico(e).tipo === "espera";
  const respostas = validarRespostas((await listQuestions(e.id)).slice(0, PERGUNTAS_MAX), d);
  if (!(await podeMandarEmail(d.email))) return { espera };

  const { token, hash } = generateToken();
  const { data, error } = await db().rpc("ev_fn_inscrever", {
    p_evento: e.id,
    p_usuario: null as unknown as string, // pela página não há conta (6.2)
    p_nome: d.nome,
    p_email: d.email,
    p_origem: "pagina",
    p_respostas: respostas,
    p_email_token_hash: hash,
    p_trilha_origem: "pagina",
  });
  if (error) {
    const codigo = errorCode(error);
    if (codigo === "resposta_obrigatoria" || codigo === "resposta_invalida") throw new CamposInvalidos([{ campo: `resposta_${Number(error.details) || 1}`, codigo }]);
    throw error;
  }
  const r = data[0];
  if (r.nova) {
    const { data: i, error: e2 } = await db().from("ev_inscricoes").select("segura_vaga").eq("id", r.inscricao_id).single();
    if (e2) throw e2;
    await notifyPending(e, { id: r.inscricao_id, email: d.email }, token, !i.segura_vaga);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  } else {
    await reenviarDaInscricao(e, r.inscricao_id, d.email);
  }
  return { espera };
}

// Manda de novo o link certo de uma inscrição ativa (já passou pelo limite de e-mails):
// - confirmada ou espera: link de reemissão (30 min). O ingresso só troca quando a própria pessoa
//   abre o link e confirma; até lá o atual continua valendo (quem sabe só o e-mail não derruba o QR);
// - pendente no prazo: link de confirmação novo (o anterior deixa de valer; o prazo não muda).
async function reenviarDaInscricao(ev: EventoComOrg, inscricaoId: string, email: string): Promise<void> {
  const { data: i, error: e1 } = await db().from("ev_inscricoes").select("situacao, segura_vaga").eq("id", inscricaoId).single();
  if (e1) throw e1;
  if (i.situacao === "pendente_email") {
    const { data, error } = await db().rpc("ev_fn_novo_ingresso", { p_inscricao: inscricaoId });
    if (error) throw error;
    if (data[0]?.tipo === "confirmacao") await notifyPending(ev, { id: inscricaoId, email }, data[0].token, !i.segura_vaga);
    return;
  }
  const { token, hash } = generateToken();
  const { data: ok, error } = await db().rpc("ev_fn_pede_reemissao", { p_inscricao: inscricaoId, p_token_hash: hash });
  if (error) throw error;
  if (ok) await notifyReissueRequest(ev, { id: inscricaoId, email }, token);
}

// O que a página /novo-ingresso/{token} mostra antes do clique (só leitura). Devolve: título e slug
// do evento, ou o código do motivo.
export async function previewReissue(token: string): Promise<{ titulo: string; slug: string } | { codigo: string }> {
  if (!TOKEN.test(token)) return { codigo: "reemissao_invalida" };
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("reemissao_ate, situacao, ev_eventos!inner(titulo, slug)")
    .eq("reemissao_token_hash", hashToken(token))
    .maybeSingle();
  if (error) throw error;
  if (!data || !data.reemissao_ate || new Date(data.reemissao_ate) <= new Date() || !["confirmada", "lista_espera"].includes(data.situacao)) {
    return { codigo: "reemissao_invalida" };
  }
  return { titulo: data.ev_eventos.titulo, slug: data.ev_eventos.slug };
}

// Gera o ingresso novo (6.2, 11.10): o botão da página /novo-ingresso. O antigo deixa de valer e o
// novo também vai por e-mail (com .ics na confirmada). Recebe: o token do link de reemissão.
// Devolve: o token do ingresso novo. Erro: reemissao_invalida (usado, vencido ou inexistente).
export async function reissueTicket(token: string): Promise<string> {
  if (!TOKEN.test(token)) throw new DomainError("reemissao_invalida", 410);
  const { data, error } = await db().rpc("ev_fn_reemite_ingresso", { p_token_hash: hashToken(token) });
  if (error) throw error;
  const r = data[0];
  if (!r) throw new DomainError("reemissao_invalida", 410);
  const { data: i, error: e2 } = await db().from("ev_inscricoes").select("email, posicao_espera, evento_id").eq("id", r.inscricao_id).single();
  if (e2) throw e2;
  const ev = await eventWithOrg(i.evento_id);
  if (ev) await notifyResent(ev, { id: r.inscricao_id, email: i.email, posicao_espera: i.posicao_espera }, r.token);
  return r.token;
}

// "Perdi meu ingresso" (6.2): o e-mail recebe de novo os links da inscrição daquele evento. A
// resposta é sempre a mesma, exista inscrição ou não. Turnstile, limite por IP e 3 por e-mail por hora.
export async function resendLinks(req: Request, slug: string, corpo: unknown): Promise<void> {
  const d = ler(schemaReenvio, corpo);
  await barreira(req, d.turnstile);
  const e = EVENTO_SLUG.test(slug) ? await getPublicEvent(slug) : null;
  if (!e) return;
  if (!(await podeMandarEmail(d.email))) return;
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("id")
    .eq("evento_id", e.id)
    .eq("email", d.email)
    .in("situacao", ["pendente_email", "confirmada", "lista_espera"])
    .maybeSingle();
  if (error) throw error;
  if (data) await reenviarDaInscricao(e, data.id, d.email);
}

// O que a página /confirmar/{token} mostra antes do clique (só leitura). Devolve: título e slug do
// evento, ou o código do motivo de não dar para confirmar.
export async function previewConfirmation(token: string): Promise<{ titulo: string; slug: string } | { codigo: string }> {
  if (!TOKEN.test(token)) return { codigo: "confirmacao_invalida" };
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("pendente_ate, ev_eventos!inner(titulo, slug)")
    .eq("email_token_hash", hashToken(token))
    .eq("situacao", "pendente_email")
    .maybeSingle();
  if (error) throw error;
  if (!data) return { codigo: "confirmacao_invalida" };
  if (!data.pendente_ate || new Date(data.pendente_ate) <= new Date()) return { codigo: "confirmacao_expirada" };
  return { titulo: data.ev_eventos.titulo, slug: data.ev_eventos.slug };
}

// Confirma o e-mail (6.2, 12): o botão da página /confirmar. A inscrição vira confirmada ou entra
// na espera, e o e-mail do ingresso sai (confirmada com .ics). Link vencido: libera a vaga e promove
// da espera. Recebe: o token do link. Devolve: o token do ingresso (a página redireciona para /i).
// Erros: confirmacao_invalida, confirmacao_expirada, esgotado, evento_indisponivel.
export async function confirmEmail(token: string): Promise<string> {
  if (!TOKEN.test(token)) throw new DomainError("confirmacao_invalida", 410);
  const { data, error } = await db().rpc("ev_fn_confirmar_email", { p_token_hash: hashToken(token) });
  if (error) throw error;
  const r = data[0];
  const e = r.evento_id ? await eventWithOrg(r.evento_id) : null;
  if (r.resultado === "expirado") {
    if (e) await expirarPendentes(e);
    throw new DomainError("confirmacao_expirada", 410);
  }
  if (r.resultado !== "confirmada" && r.resultado !== "lista_espera") {
    throw new DomainError(r.resultado === "invalido" ? "confirmacao_invalida" : r.resultado, r.resultado === "invalido" ? 410 : 409);
  }
  const { data: i, error: e2 } = await db().from("ev_inscricoes").select("email").eq("id", r.inscricao_id).single();
  if (e2) throw e2;
  if (e) {
    await notifyRegistered(e, { id: r.inscricao_id, email: i.email }, r.resultado, r.posicao, r.token);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
  return r.token;
}

export type Ingresso = {
  inscricao: { id: string; nome: string; situacao: Situacao; posicao_espera: number | null; checkin_em: string | null };
  evento: EventoComOrg;
};

// Guardião do ingresso (5.1): o token do link /i é a credencial da inscrição. Recebe: o token.
// Devolve: a inscrição e o evento, ou null (token com formato errado, trocado ou inexistente).
export async function requireInscricaoPorToken(token: string): Promise<Ingresso | null> {
  if (!TOKEN.test(token)) return null;
  const { data, error } = await db()
    .from("ev_inscricoes")
    .select("id, nome, situacao, posicao_espera, checkin_em, evento_id, anonimizada_em")
    // O código do e-mail ou o do chat (8.7): os dois são credencial da mesma inscrição.
    .or(`ingresso_token_hash.eq.${hashToken(token)},ingresso_chat_hash.eq.${hashToken(token)}`)
    .maybeSingle();
  if (error) throw error;
  if (!data || data.anonimizada_em) return null;
  const evento = await eventWithOrg(data.evento_id);
  if (!evento) return null;
  return { inscricao: { id: data.id, nome: data.nome, situacao: data.situacao, posicao_espera: data.posicao_espera, checkin_em: data.checkin_em }, evento };
}

// Cancela pelo link do ingresso (6.2, 11.8) e avisa: a pessoa recebe a confirmação e quem subiu da
// espera recebe o ingresso. Erros: ingresso_invalido, inscricao_inativa, cancelamento_encerrado.
export async function cancelByTicket(token: string): Promise<void> {
  const ing = await requireInscricaoPorToken(token);
  if (!ing) throw new DomainError("ingresso_invalido", 404);
  const { data: i, error: e1 } = await db().from("ev_inscricoes").select("email").eq("id", ing.inscricao.id).single();
  if (e1) throw e1;
  const { data, error } = await db().rpc("ev_fn_cancelar_por_ingresso", { p_token_hash: hashToken(token) });
  if (error) {
    if (errorCode(error) === "nao_encontrado") throw new DomainError("ingresso_invalido", 404);
    throw error;
  }
  await notifyCancelled(ing.evento, { id: ing.inscricao.id, email: i.email });
  await notifyPromoted(ing.evento, data);
  invalidar(tagEvento(ing.evento.slug), tagOrganizacao(ing.evento.organizacao.slug));
}

// Link da transmissão no /i (11.13): só para confirmada, a partir de 1 h antes do início.
// Recebe: o ingresso e o instante. Devolve: o link ou null.
export function linkOnlineVisivel(ing: Ingresso, agora = new Date()): string | null {
  const e = ing.evento;
  if (e.formato !== "online" || ing.inscricao.situacao !== "confirmada" || !e.link_online) return null;
  return agora.getTime() >= new Date(e.inicio_em).getTime() - LINK_ONLINE_ANTES_MS ? e.link_online : null;
}

// .ics do ingresso (14.3). Recebe: o token. Devolve: o arquivo, ou null se o link não vale.
export async function ticketIcs(token: string): Promise<string | null> {
  const ing = await requireInscricaoPorToken(token);
  if (!ing || !["confirmada", "lista_espera"].includes(ing.inscricao.situacao)) return null;
  return icsDaInscricao(ing.evento, ing.inscricao.id, token);
}
