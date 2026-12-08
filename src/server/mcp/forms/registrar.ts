// Registrador genérico de formulários (seções 10.2, 11.19, 13.2 e 13.4), portado do Vaga Aberta.
// Para cada ação:
// - abrir_formulario_<acao> (visível ao modelo): monta o formulário já preenchido; NÃO grava;
// - opcoes_<acao> (só do formulário): listas de opções;
// - salvar_<acao> (só do formulário): revalida (zod + domínio) e grava; o clique é da pessoa;
// - registrar_<acao> (visível ao modelo, só em cliente sem MCP Apps e só quando a definição tem
//   prévia): 1ª chamada devolve a prévia e um token HMAC; 2ª, com confirmar=true, grava.
// Guardas: escopo efetivo e papel mínimo no registro (a ferramenta nem aparece, 5.1) e de novo em
// cada chamada (o vínculo pode ter mudado entre o tools/list e o tools/call).
import "server-only";
import { randomUUID } from "node:crypto";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_FORMULARIO, COPY_MCP, ERROS } from "@/lib/copy";
import type { Formulario, Opcao, RespostaSalvar } from "@/lib/formularios";
import type { Escopo, Papel } from "@/lib/limits";
import { bloqueio, comoResultado, erro, erroDoDominio, resposta, type ToolContext } from "../kit";
import { conferirTokenDePrevia, emitirTokenDePrevia } from "../preview-token";
import { FORMULARIO_URI } from "../ui";

// Quem gravou: "formulario" quando a pessoa clicou; "mcp" quando o agente confirmou a prévia.
export type Origem = "formulario" | "mcp";

export type DefinicaoFormulario<S extends z.ZodObject> = {
  acao: string;
  titulo: string;
  descricao: string;
  escopo: Escopo;
  // Papel mínimo na organização do token (só para "organizar").
  papel?: Papel;
  // Entrada de abrir_formulario_*: o que o modelo já sabe, tudo opcional.
  entrada: z.ZodObject;
  montar: (args: Record<string, unknown>, ctx: ToolContext) => Promise<Omit<Formulario, "formulario_id" | "acao" | "titulo" | "ferramentaOpcoes">>;
  opcoes: (ctx: ToolContext) => Promise<Record<string, Opcao[]>>;
  schema: S;
  // Grava. Lança erro de domínio (DomainError, CamposInvalidos ou P0001).
  gravar: (dados: z.infer<S>, ctx: ToolContext, origem: Origem) => Promise<RespostaSalvar & { ok: true }>;
  // Classe F com prévia (13.4). Sem prévia (conexões, equipe e as decisões D), cliente sem
  // formulário não tem como gravar pelo modelo.
  previa: boolean;
  // Opcional: dados a mais na prévia sem formulário (ex.: quantas pessoas recebem a mensagem, 10.2).
  // Falhar aqui não impede a prévia; a gravação confere tudo de novo.
  previaExtra?: (dados: z.infer<S>, ctx: ToolContext) => Promise<Record<string, unknown>>;
};

// Valida a entrada do salvar com o schema do formulário; erros por campo, sem valores (20.2).
function validar<S extends z.ZodObject>(schema: S, args: unknown): { ok: true; dados: z.infer<S> } | { ok: false; r: RespostaSalvar } {
  const p = schema.safeParse(args);
  if (p.success) return { ok: true, dados: p.data };
  // Um erro por campo; a mensagem da issue, quando é um código de ERROS (refinamentos do schema), vira
  // a frase da copy; senão, a genérica. Nunca o valor digitado (20.2).
  const porCampo = new Map<string, string>();
  for (const i of p.error.issues) {
    const campo = i.path.map(String).join(".");
    if (!porCampo.has(campo)) porCampo.set(campo, Object.hasOwn(ERROS, i.message) ? ERROS[i.message] : ERROS.campo_invalido);
  }
  return { ok: false, r: { ok: false, erros: [...porCampo].map(([c, m]) => ({ campo: c || null, mensagem: m })) } };
}

async function gravarComTratamento<S extends z.ZodObject>(def: DefinicaoFormulario<S>, dados: z.infer<S>, ctx: ToolContext, origem: Origem): Promise<RespostaSalvar> {
  try {
    return await def.gravar(dados, ctx, origem);
  } catch (e) {
    return { ok: false, erros: erroDoDominio(e) };
  }
}

// Diz se a definição entra no servidor desta conexão (usado também para decidir o recurso de UI).
export function formularioDisponivel(ctx: ToolContext, def: Pick<DefinicaoFormulario<z.ZodObject>, "escopo" | "papel">): boolean {
  return !bloqueio(ctx, def.escopo, def.papel);
}

export function registrarFormulario<S extends z.ZodObject>(server: McpServer, ctx: ToolContext, def: DefinicaoFormulario<S>): void {
  if (!formularioDisponivel(ctx, def)) return; // sem permissão, a ferramenta nem aparece
  const guarda = () => bloqueio(ctx, def.escopo, def.papel);
  const c = COPY_MCP;
  const opcoesNome = `opcoes_${def.acao}`;
  // Entrada do salvar_* aberta (os mesmos campos, sem regra): quem valida é `validar`, que devolve o
  // erro por campo para o formulário marcar (com o schema real, o SDK recusaria antes, com uma
  // mensagem única em inglês). `__editado`: o formulário diz se a pessoa mudou algo do que o agente
  // preencheu (seção 21, telemetria futura); sai antes da validação.
  const schemaSalvar = z.object({
    ...Object.fromEntries(Object.keys(def.schema.shape).map((k) => [k, z.unknown().optional()])),
    __editado: z.boolean().optional(),
  });

  if (ctx.ui !== "nao") {
    registerAppTool(
      server,
      `abrir_formulario_${def.acao}`,
      { title: def.titulo, description: def.descricao, inputSchema: def.entrada, _meta: { ui: { resourceUri: FORMULARIO_URI, visibility: ["model"] } } },
      async (args: Record<string, unknown>) => {
        const b = guarda();
        if (b) return erro(b);
        try {
          const corpo = await def.montar(args, ctx);
          const formulario: Formulario = { formulario_id: randomUUID(), acao: def.acao, titulo: def.titulo, ferramentaOpcoes: opcoesNome, ...corpo };
          return resposta(formulario as unknown as Record<string, unknown>, c.formularioAberto(def.titulo));
        } catch (e) {
          return resposta({ erros: erroDoDominio(e) }, erroDoDominio(e).map((x) => x.mensagem).join(" "), true);
        }
      },
    );
    registerAppTool(
      server,
      opcoesNome,
      { title: c.tituloOpcoes(def.titulo), description: c.descricaoOpcoes(def.titulo), inputSchema: z.object({}), _meta: { ui: { resourceUri: FORMULARIO_URI, visibility: ["app"] } } },
      async () => {
        const b = guarda();
        if (b) return erro(b);
        try {
          return resposta({ opcoes: await def.opcoes(ctx) }, "ok");
        } catch (e) {
          return resposta({ erros: erroDoDominio(e) }, COPY_FORMULARIO.erroOpcoes, true);
        }
      },
    );
    registerAppTool(
      server,
      `salvar_${def.acao}`,
      { title: c.tituloSalvar(def.titulo), description: c.descricaoSalvar(def.titulo), inputSchema: schemaSalvar, _meta: { ui: { resourceUri: FORMULARIO_URI, visibility: ["app"] } } },
      async (args: unknown) => {
        const b = guarda();
        if (b) return erro(b);
        const resto = { ...((args ?? {}) as Record<string, unknown>) };
        delete resto.__editado;
        const v = validar(def.schema, resto);
        if (!v.ok) return comoResultado(v.r);
        // Quem clicou é a pessoa (11.19).
        return comoResultado(await gravarComTratamento(def, v.dados, ctx, "formulario"));
      },
    );
  }

  if (def.previa && ctx.ui !== "sim") {
    const entrada = def.schema.extend({
      confirmar: z.boolean().optional().describe("true só depois de mostrar a prévia à pessoa e ela concordar"),
      token_previa: z.string().optional().describe("o token devolvido pela prévia"),
    });
    server.registerTool(
      `registrar_${def.acao}`,
      { title: c.tituloFallback(def.titulo), description: c.descricaoFallback(def.titulo), inputSchema: entrada, _meta: { ui: { visibility: ["model"] } } },
      async (args: Record<string, unknown>) => {
        const b = guarda();
        if (b) return erro(b);
        const { confirmar, token_previa, ...resto } = args;
        const v = validar(def.schema, resto);
        if (!v.ok) return resposta(v.r as unknown as Record<string, unknown>, c.nadaGravado, true);
        const acao = `registrar_${def.acao}`;
        // Sem segredo de 32+ caracteres, a prévia não assina nada (13.4).
        const segredo = process.env.MCP_PREVIEW_SECRET ?? "";
        if (segredo.length < 32) {
          console.error("erro_interno_mcp", "MCP_PREVIEW_SECRET ausente");
          return erro("generico");
        }
        if (!confirmar) {
          const token = emitirTokenDePrevia(segredo, ctx.credencial.id, acao, v.dados);
          const extra = def.previaExtra ? await def.previaExtra(v.dados, ctx).catch(() => ({})) : {};
          return resposta({ ok: true, previa: v.dados, ...extra, token_previa: token }, c.previaPronta);
        }
        const conferencia = conferirTokenDePrevia(segredo, ctx.credencial.id, acao, v.dados, token_previa);
        if (conferencia === "divergente") return erro("previa_divergente");
        if (conferencia !== "ok") return erro("previa_invalida");
        // Sem formulário, quem grava é o agente, depois de a pessoa concordar na conversa.
        return comoResultado(await gravarComTratamento(def, v.dados, ctx, "mcp"));
      },
    );
  }
}
