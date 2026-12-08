// Monta o servidor MCP de uma requisição (stateless, seção 4): um McpServer novo por chamada, só
// com as ferramentas que a conexão pode usar (5.1: sem "organizar", as do organizador nem
// aparecem). Formulários (MCP Apps) se o cliente mostra ou não diz; prévia se não mostra ou não diz.
import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { NOME_PRODUTO } from "@/lib/copy";
import { formularioConexoes } from "./forms/conexoes";
import { formularioCancelarEvento, formularioExcluirOrganizacao, formularioRemoverInscrito } from "./forms/decisoes";
import { formularioEquipe } from "./forms/equipe";
import { formularioEvento } from "./forms/evento";
import { formularioCancelarInscricao, formularioInscricao } from "./forms/inscricao";
import { formularioAdicionarInscrito, formularioMensagem } from "./forms/inscritos";
import { formularioOrganizacao } from "./forms/organizacao";
import { formularioExcluirMeusDados } from "./forms/privacidade";
import { formularioDespublicarEvento, formularioPublicarEvento } from "./forms/publicacao";
import { formularioDisponivel, registrarFormulario, type DefinicaoFormulario } from "./forms/registrar";
import { exigirAnotacoes, type ToolContext } from "./kit";
import { registrarConsultasDeInscritos } from "./inscritos";
import { registrarPedirConfirmacao } from "./decisoes";
import { registrarExportarMeusDados } from "./privacidade";
import { registrarCheckin, registrarDesfazerCheckin, registrarVerIngresso } from "./checkin";
import { registrarBuscarEventos, registrarListarEquipe, registrarListarEventos, registrarMinhasInscricoes, registrarQuemSouEu, registrarVerEvento } from "./read";
import { registrarRecursoDoFormulario } from "./ui";

export const SERVER_INFO = { name: NOME_PRODUTO.toLowerCase().replace(/\s+/g, "-"), version: "0.2.0" } as const;

// Formulários do produto, na ordem em que aparecem no tools/list.
export const FORMULARIOS = [formularioInscricao, formularioCancelarInscricao, formularioConexoes, formularioOrganizacao, formularioEquipe, formularioEvento, formularioPublicarEvento, formularioDespublicarEvento, formularioAdicionarInscrito, formularioMensagem, formularioCancelarEvento, formularioRemoverInscrito, formularioExcluirOrganizacao, formularioExcluirMeusDados] as unknown as DefinicaoFormulario<z.ZodObject>[];

export function buildMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(SERVER_INFO);
  exigirAnotacoes(server);
  registrarQuemSouEu(server, ctx);
  registrarBuscarEventos(server, ctx);
  registrarVerEvento(server, ctx);
  registrarMinhasInscricoes(server, ctx);
  registrarListarEquipe(server, ctx);
  registrarListarEventos(server, ctx);
  registrarVerIngresso(server, ctx);
  registrarCheckin(server, ctx);
  registrarDesfazerCheckin(server, ctx);
  registrarConsultasDeInscritos(server, ctx);
  registrarPedirConfirmacao(server, ctx);
  registrarExportarMeusDados(server, ctx);
  const formularios = FORMULARIOS.filter((f) => formularioDisponivel(ctx, f));
  if (ctx.ui !== "nao" && formularios.length) registrarRecursoDoFormulario(server);
  for (const f of formularios) registrarFormulario(server, ctx, f);
  return server;
}
