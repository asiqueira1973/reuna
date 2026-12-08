// Formulários "Adicionar inscrito" e "Mensagem aos inscritos" (10.2, 11.16; organizador ou acima).
// Classe F com prévia (13.4): sem formulário, registrar_adicionar_inscrito e registrar_mensagem
// mostram a prévia antes. As respostas usam os campos fixos resposta_1 a resposta_5, na ordem das
// perguntas ativas (como no formulário de inscrição, 8.5). A regra de vaga, o período e o limite de
// mensagens ficam no banco (ev_fn_adicionar_inscrito, ev_fn_registra_mensagem).
import "server-only";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import { dataCurta } from "@/lib/datas";
import type { Campo, Opcao, Valores } from "@/lib/formularios";
import { EMAIL_MAX, MENSAGEM_ASSUNTO_MAX, MENSAGEM_CORPO_MAX, NOME_MAX, NOME_MIN, PERGUNTAS_MAX, RESPOSTA_MAX } from "@/lib/limits";
import { PUBLICOS, addAttendee, countAudience, eventoDaEquipe, sendMessage, type Publico } from "@/server/attendees/attendees";
import { findOrgEvent, listOrgEvents, type Evento } from "@/server/events/events";
import { CamposInvalidos } from "@/server/http";
import { eventQuestions } from "@/server/registrations/registrations";
import type { DefinicaoFormulario } from "../registrar";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const NUMEROS = [1, 2, 3, 4, 5] as const;
const resposta = z.string().trim().max(RESPOSTA_MAX, "campo_invalido").optional();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Evento escolhido no formulário (slug ou id) entre os da organização em certas situações; com um
// só, ele. Devolve: o evento ou null.
async function eventoDoFormulario(organizacaoId: string, ref: string, situacoes: string[]): Promise<Evento | null> {
  if (ref) {
    const e = await findOrgEvent(organizacaoId, ref);
    return e && situacoes.includes(e.situacao) ? e : null;
  }
  const lista = (await listOrgEvents(organizacaoId)).filter((e) => situacoes.includes(e.situacao) && new Date(e.fim_em).getTime() > Date.now());
  return lista.length === 1 ? lista[0] : null;
}

const a = COPY_MCP.form.adicionar_inscrito;
const schemaAdicionar = z.object({
  evento: z.string().trim().min(1, "evento_invalido").describe("slug ou id do evento"),
  nome: z.string().trim().min(NOME_MIN, "nome_invalido").max(NOME_MAX, "nome_invalido").describe("nome da pessoa"),
  email: z.string().trim().toLowerCase().max(EMAIL_MAX, "email_invalido_inscrito").regex(EMAIL, "email_invalido_inscrito").describe("e-mail da pessoa"),
  resposta_1: resposta.describe("resposta à 1ª pergunta do evento, se houver"),
  resposta_2: resposta.describe("resposta à 2ª pergunta"),
  resposta_3: resposta.describe("resposta à 3ª pergunta"),
  resposta_4: resposta.describe("resposta à 4ª pergunta"),
  resposta_5: resposta.describe("resposta à 5ª pergunta"),
});

export const formularioAdicionarInscrito: DefinicaoFormulario<typeof schemaAdicionar> = {
  acao: "adicionar_inscrito",
  titulo: a.titulo,
  descricao: a.descricao,
  escopo: "organizar",
  papel: "organizador",
  entrada: z.object({
    evento: z.string().optional().describe("slug do evento"),
    nome: z.string().optional(),
    email: z.string().optional(),
    resposta_1: z.string().optional(),
    resposta_2: z.string().optional(),
    resposta_3: z.string().optional(),
    resposta_4: z.string().optional(),
    resposta_5: z.string().optional(),
  }),
  async montar(args, ctx) {
    const e = await eventoDoFormulario(ctx.organizacao!.id, str(args.evento), ["publicado"]);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "informe_evento" }]);
    const perguntas = (await eventQuestions(e.id)).slice(0, PERGUNTAS_MAX);
    const camposPerguntas: Campo[] = perguntas.map((p, k) => {
      const base = { nome: `resposta_${k + 1}`, rotulo: p.texto, obrigatorio: p.obrigatoria };
      if (p.tipo === "escolha_unica") return { ...base, tipo: "select", opcoes: (p.opcoes ?? []).map((o) => ({ valor: o, rotulo: o })) };
      if (p.tipo === "sim_nao") return { ...base, tipo: "radio", opcoes: [{ valor: "sim", rotulo: "Sim" }, { valor: "nao", rotulo: "Não" }] };
      return { ...base, tipo: "texto", max: RESPOSTA_MAX };
    });
    const valores: Valores = { evento: e.slug, nome: str(args.nome), email: str(args.email) };
    NUMEROS.slice(0, perguntas.length).forEach((n) => (valores[`resposta_${n}`] = str(args[`resposta_${n}`])));
    return {
      campos: [
        { tipo: "select", nome: "evento", rotulo: a.evento, opcoes: [{ valor: e.slug, rotulo: `${e.titulo} · ${dataCurta(e.inicio_em, e.fuso)}` }], obrigatorio: true },
        { tipo: "texto", nome: "nome", rotulo: a.nome, obrigatorio: true, max: NOME_MAX },
        { tipo: "email", nome: "email", rotulo: a.email, obrigatorio: true, max: EMAIL_MAX },
        ...camposPerguntas,
      ],
      valores,
      conteudo_de_terceiros: { evento_titulo: e.titulo, perguntas: perguntas.map((p) => p.texto) },
      avisos: [a.aviso],
      botao: a.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaAdicionar,
  async gravar(d, ctx, origem) {
    const e = await eventoDaEquipe(ctx.organizacao!.id, d.evento, ctx.papel).catch(() => null);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    const perguntas = await eventQuestions(e.id);
    const respostas: Record<string, string> = {};
    perguntas.slice(0, PERGUNTAS_MAX).forEach((p, k) => {
      const v = d[`resposta_${k + 1}` as `resposta_${(typeof NUMEROS)[number]}`];
      if (v) respostas[p.id] = v;
    });
    const r = await addAttendee(ctx.usuario.id, ctx.organizacao!.id, e.id, { nome: d.nome, email: d.email, respostas }, origem);
    const resumo = !r.nova ? a.ja(COPY_MCP.inscricao.situacao[r.situacao] ?? r.situacao) : r.situacao === "lista_espera" ? a.espera(r.posicao) : a.confirmada;
    return { ok: true, ids: [r.inscricaoId], resumo };
  },
  previa: true,
};

const m = COPY_MCP.form.mensagem;
const schemaMensagem = z.object({
  evento: z.string().trim().min(1, "evento_invalido").describe("slug ou id do evento"),
  publico: z.enum(PUBLICOS, "campo_invalido").describe("todos, confirmados, lista_espera, presentes ou ausentes"),
  assunto: z.string().trim().min(1, "campo_invalido").max(MENSAGEM_ASSUNTO_MAX, "campo_invalido").describe("assunto do e-mail"),
  corpo: z.string().trim().min(1, "campo_invalido").max(MENSAGEM_CORPO_MAX, "campo_invalido").describe("texto da mensagem (parágrafos separados por linha em branco)"),
});

export const formularioMensagem: DefinicaoFormulario<typeof schemaMensagem> = {
  acao: "mensagem",
  titulo: m.titulo,
  descricao: m.descricao,
  escopo: "organizar",
  papel: "organizador",
  entrada: z.object({
    evento: z.string().optional().describe("slug do evento"),
    publico: z.enum(PUBLICOS).optional(),
    assunto: z.string().optional(),
    corpo: z.string().optional(),
  }),
  async montar(args, ctx) {
    const e = await eventoDoFormulario(ctx.organizacao!.id, str(args.evento), ["publicado", "encerrado"]);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "informe_evento" }]);
    const publico = (PUBLICOS as readonly string[]).includes(str(args.publico)) ? (str(args.publico) as Publico) : "todos";
    const contagens = await Promise.all(PUBLICOS.map(async (p) => [p, await countAudience(e.id, p)] as const));
    const n = new Map(contagens);
    const opcoes: Opcao[] = PUBLICOS.map((p) => ({ valor: p, rotulo: m.publicos[p], dica: String(n.get(p)) }));
    return {
      campos: [
        { tipo: "select", nome: "evento", rotulo: m.evento, opcoes: [{ valor: e.slug, rotulo: `${e.titulo} · ${dataCurta(e.inicio_em, e.fuso)}` }], obrigatorio: true },
        { tipo: "select", nome: "publico", rotulo: m.publico, opcoes, obrigatorio: true },
        { tipo: "texto", nome: "assunto", rotulo: m.assunto, obrigatorio: true, max: MENSAGEM_ASSUNTO_MAX },
        { tipo: "textarea", nome: "corpo", rotulo: m.corpo, obrigatorio: true, max: MENSAGEM_CORPO_MAX },
      ],
      valores: { evento: e.slug, publico, assunto: str(args.assunto), corpo: str(args.corpo) },
      conteudo_de_terceiros: { evento_titulo: e.titulo },
      avisos: [m.aviso, ...PUBLICOS.map((p) => `${m.publicos[p]}: ${n.get(p)}`)],
      botao: m.botao(n.get(publico) ?? 0),
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaMensagem,
  async gravar(d, ctx, origem) {
    const e = await eventoDaEquipe(ctx.organizacao!.id, d.evento, ctx.papel).catch(() => null);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    const total = await sendMessage(ctx.usuario.id, ctx.organizacao!.id, e.id, { publico: d.publico, assunto: d.assunto, corpo: d.corpo }, origem);
    return { ok: true, ids: [e.id], resumo: m.resumo(total) };
  },
  previa: true,
  // Sem formulário, a prévia diz quantas pessoas recebem (o "Enviar para N" do formulário, 10.2).
  async previaExtra(d, ctx) {
    const e = await eventoDaEquipe(ctx.organizacao!.id, d.evento, ctx.papel);
    return { destinatarios: await countAudience(e.id, d.publico) };
  },
};
