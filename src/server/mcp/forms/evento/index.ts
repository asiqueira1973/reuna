// Formulário "Evento" (10.2; 5: organizador ou acima): cria um rascunho ou edita um evento em
// rascunho ou publicado, com até 5 perguntas (11.25). Classe F com prévia (13.4): sem formulário,
// registrar_evento mostra a prévia antes. As regras ficam no banco (ev_fn_salva_evento).
import "server-only";
import { z } from "zod";
import { COPY_MCP, FUSO_ROTULO } from "@/lib/copy";
import type { Campo, ItemLista, Opcao, Valores } from "@/lib/formularios";
import { EVENTO_CAPACIDADE_MAX, EVENTO_CIDADE_MAX, EVENTO_DESCRICAO_MAX, EVENTO_ENDERECO_MAX, EVENTO_LINK_MAX, EVENTO_LOCAL_MAX, EVENTO_TITULO_MAX, FORMATOS, FUSOS, PERGUNTA_TEXTO_MAX, PERGUNTAS_MAX, TIPOS_PERGUNTA, UFS, VISIBILIDADES } from "@/lib/limits";
import { findOrgEvent, formValues, listOrgEvents, listQuestions, saveEvent, type Evento } from "@/server/events/events";
import { schemaEvento } from "@/server/events/schema";
import { DomainError } from "@/server/http";
import type { DefinicaoFormulario } from "../registrar";

const c = COPY_MCP.form.evento;
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

// Perguntas como itens da lista do formulário; o id volta intacto no salvar.
async function perguntasDoEvento(eventoId: string): Promise<ItemLista[]> {
  return (await listQuestions(eventoId)).map((p) => ({
    id: p.id, texto: p.texto, tipo: p.tipo, opcoes: p.opcoes ?? [], obrigatoria: p.obrigatoria,
    ...(p.tem_respostas ? { _aviso: c.avisoRespostas } : {}),
  }));
}

// Valores de um evento salvo, separados em dado e texto de terceiros (20.3).
async function valoresDoEvento(e: Evento): Promise<{ valores: Valores; terceiros: Valores }> {
  return {
    valores: formValues(e),
    terceiros: { titulo: e.titulo, descricao: e.descricao, local_nome: e.local_nome ?? "", endereco: e.endereco ?? "", perguntas: await perguntasDoEvento(e.id) },
  };
}

// Perguntas que o agente trouxe (sem id: são novas).
function perguntasDoAgente(v: unknown): ItemLista[] | null {
  if (!Array.isArray(v)) return null;
  return v.slice(0, PERGUNTAS_MAX).map((p: Record<string, unknown>) => ({
    id: "", texto: str(p?.texto), tipo: (TIPOS_PERGUNTA as readonly string[]).includes(str(p?.tipo)) ? str(p?.tipo) : "texto_curto",
    opcoes: Array.isArray(p?.opcoes) ? p.opcoes.map(String) : [], obrigatoria: p?.obrigatoria === true,
  }));
}

const CAMPOS_DADO = ["formato", "cidade", "uf", "link_online", "inicio_data", "inicio_hora", "fim_data", "fim_hora", "fuso", "abre_data", "abre_hora", "fecha_data", "fecha_hora", "visibilidade", "slug"] as const;
const CAMPOS_TERCEIROS = ["titulo", "descricao", "local_nome", "endereco"] as const;

export const formularioEvento: DefinicaoFormulario<typeof schemaEvento> = {
  acao: "evento",
  titulo: c.titulo,
  descricao: c.descricao,
  escopo: "organizar",
  papel: "organizador",
  entrada: z.object({
    evento: z.string().optional().describe("slug do evento a editar; vazio cria um novo"),
    titulo: z.string().optional(),
    slug: z.string().optional().describe("endereço da página /e/{slug}"),
    descricao: z.string().optional(),
    formato: z.enum(FORMATOS).optional(),
    local_nome: z.string().optional(),
    endereco: z.string().optional(),
    cidade: z.string().optional(),
    uf: z.string().optional(),
    link_online: z.string().optional(),
    inicio_data: z.string().optional().describe("AAAA-MM-DD"),
    inicio_hora: z.string().optional().describe("HH:MM, no fuso do evento"),
    fim_data: z.string().optional().describe("AAAA-MM-DD"),
    fim_hora: z.string().optional().describe("HH:MM"),
    fuso: z.enum(FUSOS).optional(),
    capacidade: z.number().int().optional(),
    lista_espera_ativa: z.boolean().optional(),
    visibilidade: z.enum(VISIBILIDADES).optional(),
    perguntas: z.array(z.object({ texto: z.string(), tipo: z.enum(TIPOS_PERGUNTA), opcoes: z.array(z.string()).optional(), obrigatoria: z.boolean().optional() })).optional(),
  }),
  async montar(args, ctx) {
    const o = ctx.organizacao!;
    // Editar: o evento pedido; senão, um rascunho novo com o que o agente trouxe.
    const existente = str(args.evento) ? await findOrgEvent(o.id, str(args.evento)) : null;
    if (str(args.evento) && !existente) throw new DomainError("evento_invalido", 404);
    const base = existente ? await valoresDoEvento(existente) : { valores: { evento: "", formato: "presencial", fuso: "America/Sao_Paulo", capacidade: "50", lista_espera_ativa: true, visibilidade: "nao_listado", uf: "" } as Valores, terceiros: { perguntas: [] } as Valores };
    const valores: Valores = { ...base.valores };
    const terceiros: Valores = { ...base.terceiros };
    for (const k of CAMPOS_DADO) if (str(args[k])) valores[k] = str(args[k]);
    for (const k of CAMPOS_TERCEIROS) if (typeof args[k] === "string") terceiros[k] = args[k] as string;
    if (typeof args.capacidade === "number") valores.capacidade = String(args.capacidade);
    if (typeof args.lista_espera_ativa === "boolean") valores.lista_espera_ativa = args.lista_espera_ativa;
    const novas = perguntasDoAgente(args.perguntas);
    if (novas) terceiros.perguntas = novas;
    const presencial = [{ campo: "formato", igual: "presencial" }];
    const campos: Campo[] = [
      { tipo: "select", nome: "evento", rotulo: c.evento, opcoes: "eventos", vazio: c.novo },
      { tipo: "texto", nome: "titulo", rotulo: c.titulo_campo, obrigatorio: true, max: EVENTO_TITULO_MAX },
      { tipo: "texto", nome: "slug", rotulo: c.slug, dica: c.slugDica(site()), obrigatorio: true, max: 60 },
      { tipo: "textarea", nome: "descricao", rotulo: c.descricao_campo, dica: c.descricaoDica, max: EVENTO_DESCRICAO_MAX },
      { tipo: "radio", nome: "formato", rotulo: c.formato, obrigatorio: true, opcoes: FORMATOS.map((f) => ({ valor: f, rotulo: c.formatos[f] })) },
      { tipo: "texto", nome: "local_nome", rotulo: c.local_nome, max: EVENTO_LOCAL_MAX, mostrarSe: presencial },
      { tipo: "texto", nome: "endereco", rotulo: c.endereco, max: EVENTO_ENDERECO_MAX, mostrarSe: presencial },
      { tipo: "texto", nome: "cidade", rotulo: c.cidade, max: EVENTO_CIDADE_MAX, mostrarSe: presencial },
      { tipo: "select", nome: "uf", rotulo: c.uf, opcoes: UFS.map((u) => ({ valor: u, rotulo: u })), vazio: "—", mostrarSe: presencial },
      { tipo: "texto", nome: "link_online", rotulo: c.link_online, dica: c.linkDica, max: EVENTO_LINK_MAX, mostrarSe: [{ campo: "formato", igual: "online" }] },
      { tipo: "data", nome: "inicio_data", rotulo: c.inicio_data, obrigatorio: true },
      { tipo: "texto", nome: "inicio_hora", rotulo: c.inicio_hora, dica: c.hora, obrigatorio: true, max: 5 },
      { tipo: "data", nome: "fim_data", rotulo: c.fim_data, obrigatorio: true },
      { tipo: "texto", nome: "fim_hora", rotulo: c.fim_hora, dica: c.hora, obrigatorio: true, max: 5 },
      { tipo: "select", nome: "fuso", rotulo: c.fuso, opcoes: FUSOS.map((f) => ({ valor: f, rotulo: FUSO_ROTULO[f] })) },
      { tipo: "numero", nome: "capacidade", rotulo: c.capacidade, obrigatorio: true, min: 1, max: EVENTO_CAPACIDADE_MAX, passo: 1 },
      { tipo: "marcar", nome: "lista_espera_ativa", rotulo: c.lista_espera_ativa },
      { tipo: "data", nome: "abre_data", rotulo: c.abre_data, dica: c.abreDica },
      { tipo: "texto", nome: "abre_hora", rotulo: c.abre_hora, dica: c.hora, max: 5 },
      { tipo: "data", nome: "fecha_data", rotulo: c.fecha_data, dica: c.fechaDica },
      { tipo: "texto", nome: "fecha_hora", rotulo: c.fecha_hora, dica: c.hora, max: 5 },
      { tipo: "radio", nome: "visibilidade", rotulo: c.visibilidade, opcoes: VISIBILIDADES.map((v) => ({ valor: v, rotulo: c.visibilidades[v] })) },
      {
        tipo: "lista", nome: "perguntas", rotulo: c.perguntas, rotuloItem: c.pergunta, adicionar: c.adicionarPergunta, max: PERGUNTAS_MAX,
        novo: { id: "", texto: "", tipo: "texto_curto", opcoes: [], obrigatoria: false },
        subcampos: [
          { tipo: "texto", nome: "texto", rotulo: c.texto, obrigatorio: true, max: PERGUNTA_TEXTO_MAX },
          { tipo: "select", nome: "tipo", rotulo: c.tipo, opcoes: TIPOS_PERGUNTA.map((t) => ({ valor: t, rotulo: c.tipos[t] })) },
          { tipo: "linhas", nome: "opcoes", rotulo: c.opcoes, mostrarSe: [{ campo: "tipo", igual: "escolha_unica" }] },
          { tipo: "marcar", nome: "obrigatoria", rotulo: c.obrigatoria },
        ],
      },
    ];
    return { campos, valores, conteudo_de_terceiros: terceiros, botao: c.botao };
  },
  // Eventos que ainda dá para editar (rascunho e publicado); escolher um preenche o formulário.
  async opcoes(ctx) {
    const eventos = (await listOrgEvents(ctx.organizacao!.id)).filter((e) => e.situacao === "rascunho" || e.situacao === "publicado");
    const eventosOpcoes: Opcao[] = await Promise.all(
      eventos.map(async (e) => {
        const v = await valoresDoEvento(e);
        return { valor: e.id, rotulo: e.titulo, dica: `/e/${e.slug} · ${e.situacao}`, preencher: { ...v.valores, ...v.terceiros } };
      }),
    );
    return { eventos: eventosOpcoes };
  },
  schema: schemaEvento,
  async gravar(dados, ctx, origem) {
    const o = ctx.organizacao;
    if (!o) throw new DomainError("escopo_insuficiente", 403);
    const r = await saveEvent(ctx.usuario.id, o, dados, origem);
    return { ok: true, ids: [r.id], resumo: `${c.resumo(dados.titulo, r.novo)} ${site()}/e/${r.slug}` };
  },
  previa: true,
};
