// Fila de e-mail idempotente (ev_notificacoes, seção 7.3), portada do Vaga Aberta: grava a
// notificação com uma chave única e tenta enviar logo depois da resposta. O que falhar fica
// "falhou" e a faxina (8.10) retenta; na 5ª falha desiste (tentativas = NOTIFICACAO_TENTATIVAS).
// Chave repetida não grava nem envia de novo. O corpo leva link com token em claro (/convite/…),
// então sai do banco assim que o e-mail é enviado ou quando desiste (20.3; decisão do 8.3).
import "server-only";
import { after } from "next/server";
import { NOTIFICACAO_TENTATIVAS } from "@/lib/limits";
import { db } from "@/server/db/client";
import { errorCode } from "@/server/error-code";
import { mailer } from "./mailer";

export type NovaNotificacao = {
  tipo: string;
  email: string;
  chave: string;
  assunto: string;
  html: string;
  texto: string;
  // Anexo .ics (14.3). Leva o link do ingresso: sai do banco junto com o corpo.
  ics?: string;
  // Sem organização: alerta da instância ao ADMIN_EMAIL.
  organizacaoId?: string;
  inscricaoId?: string;
  replyTo?: string;
  fromName?: string;
};

// Envia uma notificação já gravada e marca o resultado. Nunca lança: o erro vira "falhou" com só
// o código (sem dado pessoal, 20.2).
export async function deliver(id: string): Promise<void> {
  const { data: n, error } = await db().from("ev_notificacoes").select("*").eq("id", id).maybeSingle();
  if (error || !n || n.situacao === "enviada" || n.tentativas >= NOTIFICACAO_TENTATIVAS || !n.corpo_html) return;
  try {
    await mailer().send({ to: n.email, fromName: n.remetente_nome ?? undefined, replyTo: n.reply_to ?? undefined, subject: n.assunto, html: n.corpo_html, text: n.corpo_texto ?? "", ics: n.anexo_ics ?? undefined });
    await db()
      .from("ev_notificacoes")
      .update({ situacao: "enviada", enviada_em: new Date().toISOString(), tentativas: n.tentativas + 1, erro: null, corpo_html: null, corpo_texto: null, anexo_ics: null })
      .eq("id", id);
  } catch (e) {
    const desiste = n.tentativas + 1 >= NOTIFICACAO_TENTATIVAS;
    await db()
      .from("ev_notificacoes")
      .update({ situacao: "falhou", erro: errorCode(e), tentativas: n.tentativas + 1, ...(desiste ? { corpo_html: null, corpo_texto: null, anexo_ics: null } : {}) })
      .eq("id", id);
  }
}

// Roda depois da resposta (after do Next); fora de uma requisição (testes, scripts), roda já.
export function afterResponse(task: () => Promise<void>): Promise<void> | void {
  try {
    after(task);
  } catch {
    return task();
  }
}

const linha = (n: NovaNotificacao) => ({
  tipo: n.tipo,
  email: n.email,
  chave_idempotencia: n.chave,
  assunto: n.assunto,
  corpo_html: n.html,
  corpo_texto: n.texto,
  anexo_ics: n.ics ?? null,
  organizacao_id: n.organizacaoId ?? null,
  inscricao_id: n.inscricaoId ?? null,
  reply_to: n.replyTo ?? null,
  remetente_nome: n.fromName ?? null,
});

const LOTE_FILA = 100;
const ENVIOS_PARALELOS = 10;

// Grava muitas notificações de uma vez (cancelar evento, mensagem aos inscritos): um insert por
// lote de 100, para que um evento com milhares de pessoas caiba no tempo da requisição e ninguém
// fique fora da fila. Chave repetida é ignorada. O envio vem depois da resposta, 10 por vez; o que
// não sair a tempo fica pendente na fila (a faxina do 8.10 retenta). Devolve: quantas gravou.
export async function enqueueMany(ns: NovaNotificacao[]): Promise<number> {
  const ids: string[] = [];
  for (let i = 0; i < ns.length; i += LOTE_FILA) {
    const { data, error } = await db()
      .from("ev_notificacoes")
      .upsert(ns.slice(i, i + LOTE_FILA).map(linha), { onConflict: "chave_idempotencia", ignoreDuplicates: true })
      .select("id");
    if (error) throw error;
    ids.push(...(data ?? []).map((d) => d.id));
  }
  if (ids.length) {
    await afterResponse(async () => {
      for (let i = 0; i < ids.length; i += ENVIOS_PARALELOS) await Promise.all(ids.slice(i, i + ENVIOS_PARALELOS).map(deliver));
    });
  }
  return ids.length;
}

// Grava a notificação (idempotente pela chave) e agenda o envio. Devolve: o id, ou null se a
// chave já existia (nada é enviado de novo).
export async function enqueue(n: NovaNotificacao): Promise<string | null> {
  const { data, error } = await db()
    .from("ev_notificacoes")
    .upsert(
      linha(n),
      { onConflict: "chave_idempotencia", ignoreDuplicates: true },
    )
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  await afterResponse(() => deliver(data.id));
  return data.id;
}
