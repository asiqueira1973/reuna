// Formulários "Inscrição" e "Cancelar inscrição" (10.2, 11.3 a 11.8; participante). Classe F com
// prévia (13.4): sem formulário, registrar_inscricao e registrar_cancelar_inscricao mostram a
// prévia antes. O e-mail é sempre o da conta conectada (nunca um parâmetro). As respostas usam os
// campos fixos resposta_1 a resposta_5, na ordem das perguntas ativas (decisão do plano 8.5): o
// formulário genérico não tem campos dinâmicos no schema.
import "server-only";
import { z } from "zod";
import { COPY_EVENTO, COPY_MCP, ERROS } from "@/lib/copy";
import { dataCurta } from "@/lib/datas";
import type { Campo, Opcao, Valores } from "@/lib/formularios";
import { NOME_MAX, NOME_MIN, PERGUNTAS_MAX, RESPOSTA_MAX } from "@/lib/limits";
import { estadoPublico } from "@/server/events/events";
import { CamposInvalidos } from "@/server/http";
import { urlIngresso } from "@/server/registrations/notify";
import { cancelRegistration, eventQuestions, findVisibleEvent, myActiveRegistration, myRegistrations, register } from "@/server/registrations/registrations";
import type { DefinicaoFormulario } from "../registrar";

const c = COPY_MCP.form.inscricao;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const NUMEROS = [1, 2, 3, 4, 5] as const;
const resposta = z.string().trim().max(RESPOSTA_MAX, "campo_invalido").optional();

const schemaInscricao = z.object({
  evento: z.string().trim().min(1, "evento_invalido").describe("slug, link ou id do evento"),
  nome: z.string().trim().min(NOME_MIN, "nome_invalido").max(NOME_MAX, "nome_invalido").describe("nome da pessoa"),
  resposta_1: resposta.describe("resposta à 1ª pergunta do evento, se houver"),
  resposta_2: resposta.describe("resposta à 2ª pergunta"),
  resposta_3: resposta.describe("resposta à 3ª pergunta"),
  resposta_4: resposta.describe("resposta à 4ª pergunta"),
  resposta_5: resposta.describe("resposta à 5ª pergunta"),
  consentimento: z.literal(true, "consentimento_obrigatorio").describe("true só se a pessoa concordou em compartilhar nome, e-mail e respostas com a organização"),
});

export const formularioInscricao: DefinicaoFormulario<typeof schemaInscricao> = {
  acao: "inscricao",
  titulo: c.titulo,
  descricao: c.descricao,
  escopo: "participar",
  entrada: z.object({
    evento: z.string().optional().describe("slug ou link do evento"),
    nome: z.string().optional().describe("nome, se a pessoa quiser outro que não o da conta"),
    resposta_1: z.string().optional(),
    resposta_2: z.string().optional(),
    resposta_3: z.string().optional(),
    resposta_4: z.string().optional(),
    resposta_5: z.string().optional(),
  }),
  async montar(args, ctx) {
    const e = await findVisibleEvent(str(args.evento));
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "informe_evento" }]);
    const perguntas = (await eventQuestions(e.id)).slice(0, PERGUNTAS_MAX);
    const estado = estadoPublico(e);
    const ja = await myActiveRegistration(ctx.usuario.id, e.id);
    const avisos: string[] = [`${c.email}: ${ctx.usuario.email} · ${c.emailDica}`];
    if (ja) avisos.push(COPY_MCP.inscricao.jaInscrito(COPY_MCP.inscricao.situacao[ja.situacao]));
    else if (estado.tipo === "esgotado") avisos.push(ERROS.esgotado);
    else if (estado.tipo === "fechado" || estado.tipo === "encerrado") avisos.push(ERROS.inscricoes_encerradas);
    else if (estado.tipo === "cancelado") avisos.push(COPY_EVENTO.cancelado);
    else if (estado.tipo === "abre_em") avisos.push(ERROS.inscricoes_ainda_fechadas);
    else if (estado.tipo === "espera") avisos.push(COPY_EVENTO.esgotadoComEspera);
    avisos.push(c.aviso(e.organizacao.nome), c.privacidade);

    // Campo de cada pergunta conforme o tipo; o rótulo é o texto da pergunta (texto de terceiros).
    const camposPerguntas: Campo[] = perguntas.map((p, k) => {
      const base = { nome: `resposta_${k + 1}`, rotulo: p.texto, obrigatorio: p.obrigatoria };
      if (p.tipo === "escolha_unica") return { ...base, tipo: "select", opcoes: (p.opcoes ?? []).map((o) => ({ valor: o, rotulo: o })) };
      if (p.tipo === "sim_nao") return { ...base, tipo: "radio", opcoes: [{ valor: "sim", rotulo: "Sim" }, { valor: "nao", rotulo: "Não" }] };
      return { ...base, tipo: "texto", max: RESPOSTA_MAX };
    });
    // O valor é o slug: abre também o evento não listado, que pelo id não se acha (13.3).
    const valores: Valores = { evento: e.slug, nome: str(args.nome) || ctx.usuario.nome, consentimento: false };
    NUMEROS.slice(0, perguntas.length).forEach((n) => (valores[`resposta_${n}`] = str(args[`resposta_${n}`])));
    return {
      campos: [
        { tipo: "select", nome: "evento", rotulo: c.evento, opcoes: [{ valor: e.slug, rotulo: `${e.titulo} · ${dataCurta(e.inicio_em, e.fuso)}` }], obrigatorio: true },
        { tipo: "texto", nome: "nome", rotulo: c.nome, obrigatorio: true, max: NOME_MAX },
        ...camposPerguntas,
        { tipo: "marcar", nome: "consentimento", rotulo: c.consentimento(e.organizacao.nome), obrigatorio: true },
      ],
      valores,
      // Título, organização e perguntas são texto de terceiros (20.3).
      conteudo_de_terceiros: { evento_titulo: e.titulo, organizacao: e.organizacao.nome, perguntas: perguntas.map((p) => p.texto) },
      avisos,
      botao: estado.tipo === "espera" ? c.botaoEspera : c.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaInscricao,
  async gravar(d, ctx, origem) {
    const e = await findVisibleEvent(d.evento);
    if (!e) throw new CamposInvalidos([{ campo: "evento", codigo: "evento_invalido" }]);
    // resposta_N → id da N-ésima pergunta ativa.
    const perguntas = await eventQuestions(e.id);
    const respostas: Record<string, string> = {};
    perguntas.slice(0, PERGUNTAS_MAX).forEach((p, k) => {
      const v = d[`resposta_${k + 1}` as `resposta_${(typeof NUMEROS)[number]}`];
      if (v) respostas[p.id] = v;
    });
    const r = await register(ctx.usuario, e.slug, d.nome, respostas, origem);
    const m = COPY_MCP.inscricao;
    let resumo: string;
    if (!r.nova) resumo = m.jaInscrito(m.situacao[r.situacao]);
    else if (r.situacao === "lista_espera") resumo = m.espera(r.posicao ?? 1);
    else resumo = `${m.confirmada}${r.token ? ` ${urlIngresso(r.token)}` : ""}`;
    return { ok: true, ids: [r.inscricaoId], resumo };
  },
  previa: true,
};

const k = COPY_MCP.form.cancelar_inscricao;
const schemaCancelar = z.object({ inscricao: z.string().trim().min(1, "inscricao_invalida").describe("id da inscrição (de minhas_inscricoes)") });

// Inscrições que a pessoa ainda pode cancelar: ativas, de evento que não terminou.
async function cancelaveis(usuarioId: string) {
  const agora = Date.now();
  return (await myRegistrations(usuarioId)).filter(
    (i) => ["confirmada", "lista_espera", "pendente_email"].includes(i.situacao) && new Date(i.evento.fim_em).getTime() > agora,
  );
}

export const formularioCancelarInscricao: DefinicaoFormulario<typeof schemaCancelar> = {
  acao: "cancelar_inscricao",
  titulo: k.titulo,
  descricao: k.descricao,
  escopo: "participar",
  entrada: z.object({ evento: z.string().optional().describe("slug ou link do evento, se a pessoa disse"), inscricao: z.string().optional().describe("id da inscrição") }),
  async montar(args, ctx) {
    const lista = await cancelaveis(ctx.usuario.id);
    const ref = str(args.evento).toLowerCase();
    const escolhida = lista.find((i) => i.id === str(args.inscricao)) ?? (ref ? lista.find((i) => ref.includes(i.evento.slug) || i.evento.id === ref) : undefined);
    return {
      campos: [{ tipo: "select", nome: "inscricao", rotulo: k.inscricao, opcoes: "inscricoes", obrigatorio: true }],
      valores: { inscricao: escolhida?.id ?? (lista.length === 1 ? lista[0].id : "") },
      avisos: [k.aviso],
      botao: k.botao,
    };
  },
  async opcoes(ctx) {
    const inscricoes: Opcao[] = (await cancelaveis(ctx.usuario.id)).map((i) => ({
      valor: i.id,
      rotulo: `${i.evento.titulo} · ${dataCurta(i.evento.inicio_em, i.evento.fuso)}`,
      dica: COPY_MCP.inscricao.situacao[i.situacao] + (i.posicao_espera ? ` · ${i.posicao_espera}ª` : ""),
    }));
    return { inscricoes };
  },
  schema: schemaCancelar,
  async gravar(d, ctx, origem) {
    await cancelRegistration(ctx.usuario, d.inscricao, origem);
    return { ok: true, ids: [d.inscricao], resumo: k.resumo };
  },
  previa: true,
};
