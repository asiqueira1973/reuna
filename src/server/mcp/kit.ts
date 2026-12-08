// Peças comuns das ferramentas do MCP (seção 13.2): formato das respostas, título e dicas de
// toda ferramenta num lugar só, guarda de escopo e papel (5.1) e a conversão de erros do domínio
// em mensagens da copy (sem dado pessoal, 20.2).
import "server-only";
import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { COPY_FORMULARIO, ERROS, mensagemDeErro } from "@/lib/copy";
import type { ErroDeCampo, RespostaSalvar } from "@/lib/formularios";
import type { Escopo, Papel } from "@/lib/limits";
import { papelAtende, type ContextoToken } from "@/server/auth/credential";
import { errorCode } from "@/server/error-code";
import { CamposInvalidos, DomainError } from "@/server/http";
import type { SuporteAUi } from "./client-capabilities";

export type ToolContext = ContextoToken & { ui: SuporteAUi };

// Resultado MCP com texto curto e estrutura.
export function resposta(estrutura: Record<string, unknown>, texto: string, isError = false): CallToolResult {
  return { content: [{ type: "text", text: texto }], structuredContent: estrutura, ...(isError ? { isError } : {}) };
}

// Erro de ferramenta para o modelo se corrigir: texto curto da copy.
export function erro(codigo: string): CallToolResult {
  return resposta({ codigo }, mensagemDeErro(codigo), true);
}

// Converte uma resposta de salvar_* em resultado MCP.
export function comoResultado(r: RespostaSalvar): CallToolResult {
  const texto = r.ok ? r.resumo : r.erros.map((e) => e.mensagem).join(" ");
  return { content: [{ type: "text", text: texto }], structuredContent: r as unknown as Record<string, unknown>, ...(r.ok ? {} : { isError: true }) };
}

// Erro do domínio (DomainError, CamposInvalidos ou P0001 do banco) vira a mensagem da copy; o resto, a genérica.
export function erroDoDominio(e: unknown): ErroDeCampo[] {
  if (e instanceof CamposInvalidos) return e.campos.map((c) => ({ campo: c.campo || null, mensagem: c.mensagem ?? (Object.hasOwn(ERROS, c.codigo) ? ERROS[c.codigo] : ERROS.campo_invalido) }));
  const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
  if (codigo in ERROS) return [{ campo: null, mensagem: ERROS[codigo] }];
  console.error("erro_interno_mcp", codigo);
  return [{ campo: null, mensagem: COPY_FORMULARIO.inesperado }];
}

// A conexão pode usar a ferramenta? Escopo efetivo e, no "organizar", papel mínimo (5.1).
// Devolve: o código do erro ou null.
export function bloqueio(ctx: ContextoToken, escopo: Escopo, papel?: Papel): string | null {
  if (!ctx.escopos.includes(escopo)) return "escopo_insuficiente";
  if (papel && !papelAtende(ctx.papel, papel)) return "papel_insuficiente";
  return null;
}

// Executa uma consulta e devolve texto (JSON) + structuredContent; exceção vira mensagem da copy.
export async function consultar(fn: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    const r = await fn();
    return resposta(r, JSON.stringify(r));
  } catch (e) {
    const codigo = e instanceof DomainError ? e.codigo : errorCode(e);
    if (codigo in ERROS) return erro(codigo);
    console.error("erro_interno_mcp", codigo);
    return erro("generico");
  }
}

type Config = { title?: string; annotations?: Record<string, unknown> } & Record<string, unknown>;

// Operações diretas do agente (classe O, 11.19): gravam sem formulário, então são escrita.
// Entram com o check-in (8.7). O nome registrar_checkin vem da spec (13.3); não é a prévia de um
// formulário (registrar_<acao>).
export const OPERACOES = new Set<string>(["registrar_checkin", "desfazer_checkin", "pedir_confirmacao_por_email"]);

// Todo registro de ferramenta ganha título e dicas: leitura (consultas, opções e
// abrir_formulario_*, que não gravam) ou escrita (salvar_*, registrar_* e as operações da classe
// O). openWorldHint é sempre false: a ferramenta só age no próprio Reuna. Ferramenta sem título
// faz o registro falhar.
export function exigirAnotacoes(server: McpServer): void {
  const original = server.registerTool.bind(server) as (nome: string, config: Config, cb: unknown) => unknown;
  (server as unknown as { registerTool: typeof original }).registerTool = (nome, config, cb) => {
    const title = config.title;
    if (!title) throw new Error(`ferramenta sem título: ${nome}`);
    const formulario = /^(salvar|registrar)_/.test(nome) && !OPERACOES.has(nome);
    const escrita = formulario || OPERACOES.has(nome);
    const annotations = { ...config.annotations, title, readOnlyHint: !escrita, destructiveHint: formulario, openWorldHint: false };
    return original(nome, { ...config, annotations }, cb);
  };
}
