// Modelos de e-mail — seções 15 (texto em copy.ts) e 16 (HTML simples, fundo branco, título
// grande, botão em pílula, rodapé discreto), como no Vaga Aberta. Todo valor variável passa por
// escapeHtml.
import "server-only";
import { COPY_EMAIL, PAPEL_ROTULO } from "@/lib/copy";
import type { Papel } from "@/lib/limits";

// Escapa texto para HTML. Recebe: texto livre. Devolve: texto seguro dentro de tags.
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Moldura comum: título, parágrafos, botão (opcional), parágrafos depois do botão e rodapé.
function layout(titulo: string, paragrafos: string[], botao: { texto: string; url: string } | null, depois: string[], rodape: string): string {
  const p = (t: string) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:#1d1d1f">${escapeHtml(t)}</p>`;
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;padding:32px 16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Helvetica Neue',sans-serif">
<div style="max-width:520px;margin:0 auto">
<h1 style="margin:0 0 20px;font-size:26px;letter-spacing:-0.02em;color:#1d1d1f">${escapeHtml(titulo)}</h1>
${paragrafos.map(p).join("")}
${botao ? `<p style="margin:24px 0"><a href="${escapeHtml(botao.url)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#0071e3;color:#ffffff;font-weight:600;text-decoration:none">${escapeHtml(botao.texto)}</a></p>` : ""}
${depois.map(p).join("")}
<p style="margin:32px 0 0;font-size:12px;color:#6e6e73">${escapeHtml(rodape)}</p>
</div></body></html>`;
}

// convite_membro (15). Recebe: organização, quem convidou, papel e o link /convite/{token}.
export function conviteMembro(p: { organizacao: string; quemConvidou: string; papel: Papel; url: string }) {
  const c = COPY_EMAIL.conviteMembro;
  const assunto = c.assunto(p.organizacao);
  const corpo = c.corpo(p.quemConvidou, p.organizacao, PAPEL_ROTULO[p.papel].rotulo.toLowerCase());
  const rodape = COPY_EMAIL.rodape(p.organizacao);
  return {
    assunto,
    html: layout(assunto, [corpo], { texto: c.botao, url: p.url }, [c.validade], rodape),
    texto: `${corpo}\n\n${c.botao}: ${p.url}\n\n${c.validade}\n\n${rodape}`,
  };
}

// Dados do evento que os e-mails de inscrição mostram (data por extenso e local ou "Online").
export type EventoDoEmail = { titulo: string; organizacao: string; quando: string; onde: string };

function emailDeInscricao(
  e: EventoDoEmail,
  assunto: string,
  antes: string[],
  botao: { texto: string; url: string } | null,
  depois: string[],
) {
  const rodape = COPY_EMAIL.rodapeParticipante(e.organizacao);
  const linhas = [...antes, COPY_EMAIL.quando(e.quando), COPY_EMAIL.onde(e.onde)];
  return {
    assunto,
    html: layout(assunto, linhas, botao, depois, rodape),
    texto: [...linhas, ...(botao ? [`${botao.texto}: ${botao.url}`] : []), ...depois, rodape].join("\n\n"),
  };
}

// Inscrição confirmada (15, 11.10). Recebe: o evento e o link /i/{token} do ingresso.
export function inscricaoConfirmada(e: EventoDoEmail, urlIngresso: string) {
  const c = COPY_EMAIL.confirmacao;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo)], { texto: COPY_EMAIL.botaoIngresso, url: urlIngresso }, [c.ingresso, COPY_EMAIL.agendaAnexa]);
}

// Lista de espera (15). Recebe: o evento, a posição e o link: o do ingresso (/i, quem veio pela
// página, para ver a posição e cancelar) ou o da página do evento.
export function inscricaoEspera(e: EventoDoEmail, posicao: number, url: { ingresso: string } | { evento: string }) {
  const c = COPY_EMAIL.espera;
  if ("ingresso" in url) return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(posicao)], { texto: COPY_EMAIL.botaoInscricao, url: url.ingresso }, [COPY_EMAIL.esperaComLink]);
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(posicao)], { texto: COPY_EMAIL.botaoEvento, url: url.evento }, []);
}

// Falta um passo (6.2, 15): o link /confirmar/{token} vale 30 min. Recebe: o evento, o link e se a
// pessoa vai para a espera ao confirmar (sem vaga quando se inscreveu).
export function inscricaoPendente(e: EventoDoEmail, urlConfirmar: string, espera: boolean) {
  const c = COPY_EMAIL.pendente;
  return emailDeInscricao(e, c.assunto(e.titulo), [espera ? c.corpoEspera(e.titulo) : c.corpo(e.titulo)], { texto: c.botao, url: urlConfirmar }, [c.depois]);
}

// Pedido de ingresso novo (6.2): o link /novo-ingresso/{token}, que vale 30 min. O ingresso atual
// continua valendo até a pessoa confirmar. Recebe: o evento e o link.
export function pedidoReemissao(e: EventoDoEmail, url: string) {
  const c = COPY_EMAIL.reemissao;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo)], { texto: c.botao, url }, [c.depois]);
}

// Ingresso novo, depois de confirmar a reemissão (6.2): o link novo; o antigo deixou de valer. Recebe: o evento, o link do
// ingresso e se a pessoa está na espera (com a posição).
export function linksReenviados(e: EventoDoEmail, urlIngresso: string, posicaoEspera: number | null) {
  const c = COPY_EMAIL.reenvio;
  const depois = posicaoEspera ? [COPY_EMAIL.espera.corpo(posicaoEspera), COPY_EMAIL.esperaComLink] : [COPY_EMAIL.confirmacao.ingresso, COPY_EMAIL.agendaAnexa];
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo), c.antigo], { texto: posicaoEspera ? COPY_EMAIL.botaoInscricao : COPY_EMAIL.botaoIngresso, url: urlIngresso }, depois);
}

// Promovido da espera (11.5). Recebe: o evento e o link do ingresso novo.
export function inscricaoPromovida(e: EventoDoEmail, urlIngresso: string) {
  const c = COPY_EMAIL.promocao;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo)], { texto: COPY_EMAIL.botaoIngresso, url: urlIngresso }, [COPY_EMAIL.confirmacao.ingresso, COPY_EMAIL.agendaAnexa]);
}

// Cancelada pela pessoa (15). Recebe: o evento e o link da página do evento.
export function inscricaoCancelada(e: EventoDoEmail, urlEvento: string) {
  const c = COPY_EMAIL.cancelamento;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo)], { texto: COPY_EMAIL.botaoEvento, url: urlEvento }, [c.depois]);
}

// Evento alterado (11.17): data, horário, local ou link mudaram. Recebe: o evento já alterado e o link da página.
export function eventoAlterado(e: EventoDoEmail, urlEvento: string) {
  const c = COPY_EMAIL.eventoAlterado;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.titulo)], { texto: COPY_EMAIL.botaoEvento, url: urlEvento }, [c.depois]);
}

// Mensagem do organizador aos inscritos (11.16). Recebe: o evento, assunto e corpo escritos pela
// organização (texto de terceiros, escapado) e o link da página do evento. O rodapé diz o motivo do
// e-mail e como cancelar (pela página do evento: o banco não tem o link do ingresso).
export function mensagemOrganizador(e: EventoDoEmail, assunto: string, corpo: string, urlEvento: string) {
  const c = COPY_EMAIL.mensagem;
  const paragrafos = corpo.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const rodape = c.rodape(e.organizacao, e.titulo);
  return {
    assunto,
    html: layout(assunto, paragrafos, { texto: COPY_EMAIL.botaoEvento, url: urlEvento }, [c.cancelar], rodape),
    texto: [...paragrafos, `${COPY_EMAIL.botaoEvento}: ${urlEvento}`, c.cancelar, rodape].join("\n\n"),
  };
}

// Evento cancelado pela organização (12; 8.9). Recebe: o evento e o motivo (texto de terceiros,
// escapado pelo layout). Sem link: o evento saiu do ar; a resposta vai à organização (reply-to).
export function eventoCancelado(e: EventoDoEmail, motivo: string) {
  const c = COPY_EMAIL.eventoCancelado;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.organizacao, e.titulo), c.motivo(motivo)], null, [c.duvida]);
}

// Inscrição removida pela organização (5; 8.9). Recebe: o evento, o link da página e o motivo
// (opcional, texto de terceiros).
export function inscricaoRemovida(e: EventoDoEmail, urlEvento: string, motivo: string | null) {
  const c = COPY_EMAIL.inscricaoRemovida;
  return emailDeInscricao(e, c.assunto(e.titulo), [c.corpo(e.organizacao, e.titulo), ...(motivo ? [c.motivo(motivo)] : [])], { texto: COPY_EMAIL.botaoEvento, url: urlEvento }, [c.duvida]);
}

// Pedido de decisão D por e-mail (13.4, 13.5): vai só a quem pediu, com o link /confirmar-acao.
// Recebe: a organização, o resumo da ação e o link (15 min).
export function confirmarAcao(p: { organizacao: string; resumo: string; url: string }) {
  const c = COPY_EMAIL.confirmarAcao;
  const assunto = c.assunto(p.organizacao);
  const corpo = c.corpo(p.resumo);
  const rodape = COPY_EMAIL.rodape(p.organizacao);
  return {
    assunto,
    html: layout(assunto, [corpo], { texto: c.botao, url: p.url }, [c.validade], rodape),
    texto: `${corpo}\n\n${c.botao}: ${p.url}\n\n${c.validade}\n\n${rodape}`,
  };
}

// Código de 6 dígitos para baixar ou excluir os dados pelo /i (20.2; 8.10). Recebe: o código.
export function codigoDados(codigo: string) {
  const c = COPY_EMAIL.codigoDados;
  const corpo = c.corpo(codigo);
  return {
    assunto: c.assunto,
    html: layout(c.assunto, [corpo], null, [c.validade], c.rodape),
    texto: `${corpo}\n\n${c.validade}\n\n${c.rodape}`,
  };
}

// Alerta de tamanho do banco ao ADMIN_EMAIL (11.28).
export function alertaBanco(totalMb: number, evMb: number, limiteMb: number) {
  const c = COPY_EMAIL.alertaBanco;
  const corpo = c.corpo(totalMb, evMb, limiteMb);
  return { assunto: c.assunto, html: layout(c.assunto, [corpo], null, [], c.rodape), texto: `${corpo}\n\n${c.rodape}` };
}

// Alerta de login recusado por email_em_uso ao ADMIN_EMAIL (pendência do 8.2). Sem dado pessoal.
export function alertaEmailEmUso() {
  const c = COPY_EMAIL.alertaEmailEmUso;
  return { assunto: c.assunto, html: layout(c.assunto, [c.corpo], null, [], c.rodape), texto: `${c.corpo}\n\n${c.rodape}` };
}
