// Consultas do MCP (classe C, 11.19): diretas, em linguagem natural. Neste épico, só quem_sou_eu;
// as do participante e do organizador entram nos épicos 8.4 a 8.8.
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import type { Escopo, Papel } from "@/lib/limits";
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
