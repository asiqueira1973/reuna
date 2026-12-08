// Utilidades das rotas HTTP — seção 13.1: erros {codigo, mensagem} em português, sem dado
// pessoal; escrita pela web só com Origin = NEXT_PUBLIC_SITE_URL (20.3).
import "server-only";
import type { NextRequest } from "next/server";
import { ERROS, mensagemDeErro } from "@/lib/copy";
import { errorCode } from "./error-code";

// Erro de regra do domínio, com o código da copy e o status HTTP.
export class DomainError extends Error {
  constructor(public codigo: string, public status = 422) {
    super(codigo);
  }
}

// Status HTTP de cada código de regra que o banco levanta (P0001) ou o domínio lança.
const STATUS: Record<string, number> = {
  nao_autenticado: 401,
  origem_invalida: 403,
  sem_permissao: 403,
  nao_encontrado: 404,
  usuario_invalido: 403,
  limite_organizacoes: 409,
  slug_em_uso: 409,
  email_em_uso: 409,
  ultimo_administrador: 409,
  credencial_invalida: 401,
  escopo_insuficiente: 403,
  papel_insuficiente: 403,
  limite_excedido: 429,
  ja_membro: 409,
  limite_convites: 409,
  membro_invalido: 404,
  convite_invalido: 410,
  convite_vencido: 410,
  convite_outro_email: 403,
  slug_evento_em_uso: 409,
  capacidade_abaixo: 409,
  evento_fechado: 409,
  evento_nao_rascunho: 409,
  evento_nao_publicado: 409,
  evento_com_inscricoes: 409,
  evento_indisponivel: 409,
  inscricoes_ainda_fechadas: 409,
  inscricoes_encerradas: 409,
  esgotado: 409,
  inscricao_inativa: 409,
  cancelamento_encerrado: 409,
  situacao_protegida: 500,
  turnstile_invalido: 403,
  confirmacao_invalida: 410,
  confirmacao_expirada: 410,
  ingresso_invalido: 404,
  reemissao_invalida: 410,
  sem_ingresso: 404,
  sem_checkin: 409,
  desfazer_expirado: 409,
  evento_nao_cancelavel: 409,
  motivo_invalido: 422,
  organizacao_com_eventos: 409,
  acao_vencida: 410,
  acao_usada: 410,
  acao_invalida: 404,
  outro_usuario: 403,
  codigo_invalido: 422,
  codigo_vencido: 410,
  confirmacao_excluir: 422,
  dados_link_vencido: 410,
  sem_dados: 409,
};

// Erro de campos do formulário (13.2): cada campo com o código da copy.
export class CamposInvalidos extends Error {
  constructor(public campos: { campo: string; codigo: string; mensagem?: string }[]) {
    super("campos_invalidos");
  }
}

// Resposta de erro padrão. Recebe: código e status (opcional). Devolve: Response JSON.
export function jsonError(codigo: string, status?: number, extra?: Record<string, unknown>): Response {
  return Response.json({ codigo, mensagem: mensagemDeErro(codigo), ...extra }, { status: status ?? STATUS[codigo] ?? 422 });
}

// Converte qualquer erro em resposta. Código de regra conhecido (DomainError ou P0001 do banco
// com mensagem na copy) vira 4xx com a copy; o resto é 500, com só o código no log (nunca a
// mensagem livre, que pode trazer dado pessoal, seção 20).
export function errorResponse(e: unknown): Response {
  if (e instanceof DomainError) return jsonError(e.codigo, e.status);
  if (e instanceof CamposInvalidos) {
    return jsonError("campos_invalidos", 422, { campos: e.campos.map((c) => ({ campo: c.campo, codigo: c.codigo, mensagem: c.mensagem ?? mensagemDeErro(c.codigo) })) });
  }
  const codigo = errorCode(e);
  if (codigo in ERROS) return jsonError(codigo);
  console.error("rota_falhou", codigo);
  return jsonError("generico", 500);
}

// Seção 20.3 (CSRF): escrita só com Origin igual ao site.
export function originAllowed(req: NextRequest): boolean {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return true;
  const origin = req.headers.get("origin");
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  return !!origin && !!site && origin === new URL(site).origin;
}
