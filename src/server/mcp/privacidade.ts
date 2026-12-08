// exportar_meus_dados (épico 8.10; spec 13.3, 14.2; classe C): qualquer pessoa conectada pede o link
// (5 min) para baixar em JSON todas as inscrições dela. O arquivo é gerado na hora do clique, em
// /api/meus-dados/{token}; o modelo só recebe o link, nunca os dados.
import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import { emitirLinkDados } from "@/server/privacy/link";
import type { ToolContext } from "./kit";
import { consulta } from "./read";

export function registrarExportarMeusDados(server: McpServer, ctx: ToolContext): void {
  consulta(server, ctx, "exportar_meus_dados", "participar", async () => {
    const { token, expira_em } = emitirLinkDados(ctx.usuario.id);
    return { url: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/api/meus-dados/${token}`, expira_em };
  });
}
