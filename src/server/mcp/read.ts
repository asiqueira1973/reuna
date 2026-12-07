// Consultas do MCP (classe C, 11.19): diretas, em linguagem natural. quem_sou_eu (8.2) e
// listar_equipe (8.3), listar_eventos (8.4); as outras do participante e do organizador entram nos épicos 8.4 a 8.8.
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import type { Escopo, Papel } from "@/lib/limits";
import { listOrgEvents } from "@/server/events/events";
import { listTeam } from "@/server/org/members";
import { bloqueio, consultar, erro, type ToolContext } from "./kit";

// Registra uma consulta com título e descrição da copy e a guarda de escopo (e papel, no
// "organizar"). Sem permissão, nem aparece no tools/list (5.1).
export function consulta<E extends z.ZodObject>(
  server: McpServer, ctx: ToolContext, nome: string, escopo: Escopo, fn: (args: z.infer<E>) => Promise<Record<string, unknown>>, entrada?: E, papel?: Papel,
) {
  if (bloqueio(ctx, escopo, papel)) return;
  // O SDK não infere o tipo de um schema genérico (como em forms/registrar.ts).
  const schema = (entrada ?? z.object({})) as unknown as z.ZodObject<z.ZodRawShape>;
  server.registerTool(
    nome,
    { title: COPY_MCP.titulos[nome], description: COPY_MCP.descricoes[nome], inputSchema: schema, _meta: { ui: { visibility: ["model"] } } },
    async (args: unknown) => {
      const b = bloqueio(ctx, escopo, papel);
      return b ? erro(b) : consultar(() => fn((args ?? {}) as z.infer<E>));
    },
  );
}

// quem_sou_eu (8.2): quem conectou, os escopos efetivos e, com "organizar", a organização e o
// papel. Nunca devolve token nem id de credencial.
export function registrarQuemSouEu(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "quem_sou_eu", "participar", async () => ({
    usuario: { nome: ctx.usuario.nome, email: ctx.usuario.email },
    escopos: ctx.escopos,
    // O nome da organização é texto de terceiros (20.3).
    organizacao: ctx.organizacao ? { slug: ctx.organizacao.slug, papel: ctx.papel, conteudo_de_terceiros: { nome: ctx.organizacao.nome } } : null,
    pode: ctx.escopos.map((e) => COPY_MCP.podeFazer[e]),
  }));
}

// listar_equipe (13.3; organizador): membros ativos e convites pendentes da organização da conexão.
// Nomes são texto de terceiros (20.3); e-mail e papel vão como dado.
export function registrarListarEquipe(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "listar_equipe", "organizar", async () => {
    const { membros, convites } = await listTeam(ctx.organizacao!.id);
    return {
      membros: membros.map((m) => ({ email: m.email, papel: m.papel, voce: m.usuario_id === ctx.usuario.id, conteudo_de_terceiros: { nome: m.nome } })),
      convites_pendentes: convites.map((k) => ({ email: k.email, papel: k.papel, expira_em: k.expira_em })),
    };
  }, undefined, "organizador");
}

// listar_eventos (8.4; recepção ou acima; recepção só publicados e encerrados): eventos da organização, do mais próximo ao mais distante,
// com situação, endereço e contagens. O título é texto de terceiros (20.3).
export function registrarListarEventos(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "listar_eventos", "organizar", async () => {
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    // Recepção vê só publicados e encerrados (matriz da seção 5); os demais papéis, todos.
    const todos = await listOrgEvents(ctx.organizacao!.id);
    const eventos = ctx.papel === "recepcao" ? todos.filter((e) => e.situacao === "publicado" || e.situacao === "encerrado") : todos;
    return {
      eventos: eventos.map((e) => ({
        id: e.id,
        slug: e.slug,
        url: `${site}/e/${e.slug}`,
        situacao: e.situacao,
        visibilidade: e.visibilidade,
        formato: e.formato,
        inicio_em: e.inicio_em,
        fim_em: e.fim_em,
        fuso: e.fuso,
        capacidade: e.capacidade,
        vagas_restantes: Math.max(0, e.capacidade - e.contagens.ocupadas),
        confirmadas: e.contagens.confirmadas,
        lista_de_espera: e.contagens.espera,
        pendentes: e.contagens.pendentes,
        checkins: e.contagens.checkins,
        conteudo_de_terceiros: { titulo: e.titulo },
      })),
    };
  }, undefined, "recepcao");
}
