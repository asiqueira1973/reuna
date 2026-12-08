// Formulários D (épico 8.9; spec 5, 10.2, 11.19, 11.20, 13.3, 13.4): cancelar evento, remover
// inscrito e excluir organização. Sem prévia: num cliente sem formulário, nenhuma ferramenta grava;
// o caminho é pedir_confirmacao_por_email (src/server/mcp/decisoes.ts). abrir_formulario_* só monta
// o formulário; a gravação, no clique da pessoa, fica em ./save.ts.
import "server-only";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import { dataCurta } from "@/lib/datas";
import { countAudience, eventoDaEquipe } from "@/server/attendees/attendees";
import { db } from "@/server/db/client";
import { CamposInvalidos } from "@/server/http";
import type { DefinicaoFormulario } from "../registrar";
import { gravarCancelarEvento, gravarExcluirOrganizacao, gravarRemoverInscrito } from "./save";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOTIVO_MAX = 500;

const ce = COPY_MCP.form.cancelar_evento;
const schemaCancelar = z.object({
  evento: z.string().trim().min(1, "evento_invalido"),
  motivo: z.string().trim().min(1, "motivo_invalido").max(MOTIVO_MAX, "motivo_invalido"),
  confirmacao: z.string().trim().min(1, "confirmacao_nao_confere").max(200, "confirmacao_nao_confere"),
});

export const formularioCancelarEvento: DefinicaoFormulario<typeof schemaCancelar> = {
  acao: "cancelar_evento",
  titulo: ce.titulo,
  descricao: ce.descricao,
  escopo: "organizar",
  papel: "organizador",
  entrada: z.object({ evento: z.string().optional().describe("slug do evento"), motivo: z.string().optional().describe("motivo, se a pessoa disse") }),
  async montar(args, ctx) {
    const e = await eventoDaEquipe(ctx.organizacao!.id, str(args.evento), ctx.papel).catch(() => null);
    if (!e || e.situacao !== "publicado" || new Date(e.fim_em).getTime() <= Date.now()) throw new CamposInvalidos([{ campo: "evento", codigo: str(args.evento) ? "evento_nao_cancelavel" : "informe_evento" }]);
    const n = await countAudience(e.id, "todos");
    return {
      campos: [
        { tipo: "select", nome: "evento", rotulo: ce.evento, opcoes: [{ valor: e.slug, rotulo: `${e.titulo} · ${dataCurta(e.inicio_em, e.fuso)}` }], obrigatorio: true },
        { tipo: "textarea", nome: "motivo", rotulo: ce.motivo, obrigatorio: true, max: MOTIVO_MAX },
        { tipo: "texto", nome: "confirmacao", rotulo: ce.confirmacao(e.slug), obrigatorio: true, max: 200 },
      ],
      valores: { evento: e.slug, motivo: str(args.motivo), confirmacao: "" },
      conteudo_de_terceiros: { evento_titulo: e.titulo },
      avisos: [ce.aviso(n)],
      botao: ce.botao(n),
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaCancelar,
  gravar: (d, ctx) => gravarCancelarEvento(d, ctx),
  previa: false,
};

const ri = COPY_MCP.form.remover_inscrito;
const schemaRemover = z.object({
  inscricao: z.string().trim().regex(UUID, "informe_inscricao"),
  motivo: z.string().trim().max(MOTIVO_MAX, "motivo_invalido").optional(),
});

export const formularioRemoverInscrito: DefinicaoFormulario<typeof schemaRemover> = {
  acao: "remover_inscrito",
  titulo: ri.titulo,
  descricao: ri.descricao,
  escopo: "organizar",
  papel: "organizador",
  entrada: z.object({ inscricao: z.string().optional().describe("id da inscrição (de listar_inscricoes)"), motivo: z.string().optional() }),
  async montar(args, ctx) {
    const id = str(args.inscricao);
    if (!UUID.test(id)) throw new CamposInvalidos([{ campo: "inscricao", codigo: "informe_inscricao" }]);
    const { data, error } = await db()
      .from("ev_inscricoes")
      .select("id, nome, situacao, ev_eventos!inner(titulo, organizacao_id)")
      .eq("id", id)
      .eq("ev_eventos.organizacao_id", ctx.organizacao!.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_invalida" }]);
    if (!["confirmada", "lista_espera", "pendente_email"].includes(data.situacao)) throw new CamposInvalidos([{ campo: "inscricao", codigo: "inscricao_inativa" }]);
    const situacao = COPY_MCP.inscricao.situacao[data.situacao] ?? data.situacao;
    return {
      campos: [
        { tipo: "select", nome: "inscricao", rotulo: ri.inscricao, opcoes: [{ valor: data.id, rotulo: `${data.nome} · ${situacao} · ${data.ev_eventos.titulo}` }], obrigatorio: true },
        { tipo: "textarea", nome: "motivo", rotulo: ri.motivo, max: MOTIVO_MAX },
      ],
      valores: { inscricao: data.id, motivo: str(args.motivo) },
      conteudo_de_terceiros: { nome: data.nome, evento_titulo: data.ev_eventos.titulo },
      avisos: [ri.aviso],
      botao: ri.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaRemover,
  gravar: (d, ctx) => gravarRemoverInscrito(d, ctx),
  previa: false,
};

const eo = COPY_MCP.form.excluir_organizacao;
const schemaExcluir = z.object({ confirmacao: z.string().trim().min(1, "confirmacao_nao_confere").max(200, "confirmacao_nao_confere") });

export const formularioExcluirOrganizacao: DefinicaoFormulario<typeof schemaExcluir> = {
  acao: "excluir_organizacao",
  titulo: eo.titulo,
  descricao: eo.descricao,
  escopo: "organizar",
  papel: "administrador",
  entrada: z.object({}),
  async montar(_args, ctx) {
    const o = ctx.organizacao!;
    return {
      campos: [{ tipo: "texto", nome: "confirmacao", rotulo: eo.confirmacao(o.slug), obrigatorio: true, max: 200 }],
      valores: { confirmacao: "" },
      conteudo_de_terceiros: { organizacao: o.nome },
      avisos: [eo.aviso],
      botao: eo.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaExcluir,
  gravar: (d, ctx) => gravarExcluirOrganizacao(d, ctx),
  previa: false,
};
