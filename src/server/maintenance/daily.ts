// Rotina diária (épico 8.10; spec 7.4, 11.27, 11.28): chamada pelo cron da Vercel em
// /api/cron/diario. Ordem: expira as pendentes vencidas de todos os eventos (e manda o ingresso a
// quem subiu da espera), roda a faxina do banco (ev_fn_faxina), retenta a fila de e-mail e manda o
// alerta de tamanho do banco ao ADMIN_EMAIL (1 por dia, pela chave com a data).
import "server-only";
import { NOTIFICACAO_TENTATIVAS } from "@/lib/limits";
import { db } from "@/server/db/client";
import { deliver, enqueue } from "@/server/email/outbox";
import { alertaBanco, alertaEmailEmUso } from "@/server/email/templates";
import { invalidar, tagEvento, tagOrganizacao } from "@/server/events/events";
import { eventWithOrg, notifyPromoted, type Promovido } from "@/server/registrations/notify";

const RETENTAR_MAX = 200; // por execução
const RETENTAR_DEPOIS_MIN = 10; // não pega o que acabou de entrar na fila (ainda pode estar saindo)
const ALERTA_FRACAO = 0.7;

const hoje = () => new Date().toISOString().slice(0, 10);

// Expira as pendentes vencidas (11.6) e avisa os promovidos, agrupados por evento. Devolve: quantos subiram.
async function expirarPendentes(): Promise<number> {
  const { data, error } = await db().rpc("ev_fn_expirar_pendentes", { p_evento: null as unknown as string });
  if (error) throw error;
  if (!data?.length) return 0;
  const { data: linhas, error: e2 } = await db().from("ev_inscricoes").select("id, evento_id").in("id", data.map((p) => p.inscricao_id));
  if (e2) throw e2;
  const eventoDe = new Map(linhas.map((l) => [l.id, l.evento_id]));
  const porEvento = new Map<string, Promovido[]>();
  for (const p of data) {
    const ev = eventoDe.get(p.inscricao_id);
    if (ev) porEvento.set(ev, [...(porEvento.get(ev) ?? []), p]);
  }
  for (const [eventoId, promovidos] of porEvento) {
    const e = await eventWithOrg(eventoId);
    if (!e) continue;
    await notifyPromoted(e, promovidos);
    invalidar(tagEvento(e.slug), tagOrganizacao(e.organizacao.slug));
  }
  return data.length;
}

// Retenta e-mails pendentes ou que falharam (com corpo, abaixo do limite de tentativas), os mais
// antigos primeiro, até 200 por execução, 10 por vez. Devolve: quantos tentou.
async function retentarFila(): Promise<number> {
  const antes = new Date(Date.now() - RETENTAR_DEPOIS_MIN * 60_000).toISOString();
  const { data, error } = await db()
    .from("ev_notificacoes")
    .select("id")
    .in("situacao", ["pendente", "falhou"])
    .lt("tentativas", NOTIFICACAO_TENTATIVAS)
    .not("corpo_html", "is", null)
    .lt("criado_em", antes)
    .order("criado_em")
    .limit(RETENTAR_MAX);
  if (error) throw error;
  for (let i = 0; i < data.length; i += 10) await Promise.all(data.slice(i, i + 10).map((n) => deliver(n.id)));
  return data.length;
}

// Alerta de tamanho (11.28): banco acima de 70% de ALERTA_BANCO_LIMITE_MB. Sem as variáveis, não
// alerta. Devolve: true se mandou (ou já tinha mandado hoje).
async function alertarTamanho(): Promise<{ total_mb: number; ev_mb: number; alerta: boolean }> {
  const { data, error } = await db().rpc("ev_fn_tamanho_banco");
  if (error) throw error;
  const t = data as { total_mb: number; ev_mb: number };
  const limite = Number(process.env.ALERTA_BANCO_LIMITE_MB ?? 0);
  const admin = process.env.ADMIN_EMAIL;
  const alerta = Boolean(admin && limite > 0 && t.total_mb > limite * ALERTA_FRACAO);
  if (alerta) {
    const m = alertaBanco(t.total_mb, t.ev_mb, limite);
    await enqueue({ tipo: "alerta_banco", email: admin!, chave: `alerta_banco:${hoje()}`, assunto: m.assunto, html: m.html, texto: m.texto });
  }
  return { ...t, alerta };
}

// Roda tudo. Devolve: as contagens (vão no log e na resposta do cron; sem dado pessoal).
export async function runDaily(): Promise<Record<string, unknown>> {
  const promovidos = await expirarPendentes();
  const { data: faxina, error } = await db().rpc("ev_fn_faxina");
  if (error) throw error;
  const retentados = await retentarFila();
  const banco = await alertarTamanho();
  return { promovidos, faxina, retentados, banco };
}

// Login recusado por email_em_uso (pendência do 8.2): avisa o ADMIN_EMAIL, no máximo 1 por dia
// (chave com a data). Nunca lança: o login já falhou e o alerta é secundário.
export async function alertEmailInUse(): Promise<void> {
  const admin = process.env.ADMIN_EMAIL;
  if (!admin) return;
  try {
    const m = alertaEmailEmUso();
    await enqueue({ tipo: "alerta_email_em_uso", email: admin, chave: `alerta_email_em_uso:${hoje()}`, assunto: m.assunto, html: m.html, texto: m.texto });
  } catch (e) {
    console.error("alerta_email_em_uso_falhou", e instanceof Error ? e.name : "erro");
  }
}
