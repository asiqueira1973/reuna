// Formulário "Conexões" (6.3; 10.2): o usuário vê as conexões do conector que ele autorizou e
// desconecta uma. Escopo "participar" basta: desconectar não mexe em dado de organização.
// Sem prévia (13.3): mexe em acesso, então só com o clique da pessoa.
import "server-only";
import { z } from "zod";
import { COPY_MCP, COPY_OAUTH } from "@/lib/copy";
import type { Escopo } from "@/lib/limits";
import { db } from "@/server/db/client";
import type { ToolContext } from "../../kit";
import type { DefinicaoFormulario } from "../registrar";

const c = COPY_MCP.form.conexoes;
export const schemaConexoes = z.object({ credencial: z.uuid() });

// Conexões ativas do próprio usuário, a mais recente primeiro. A conexão desta conversa vem marcada.
async function listarConexoes(ctx: ToolContext) {
  const { data, error } = await db()
    .from("ev_credenciais")
    .select("id, escopos, criado_em, ev_oauth_clientes(nome), ev_organizacoes(nome)")
    .eq("usuario_id", ctx.usuario.id)
    .is("revogada_em", null)
    .order("criado_em", { ascending: false });
  if (error) throw error;
  return data;
}

export const formularioConexoes: DefinicaoFormulario<typeof schemaConexoes> = {
  acao: "conexoes",
  titulo: c.titulo,
  descricao: c.descricao,
  escopo: "participar",
  entrada: z.object({}),
  async montar() {
    return {
      campos: [{ tipo: "select", nome: "credencial", rotulo: c.conexao, opcoes: "conexoes", obrigatorio: true }],
      valores: { credencial: "" },
      botao: c.botao,
    };
  },
  async opcoes(ctx) {
    const lista = await listarConexoes(ctx);
    return {
      conexoes: lista.map((k) => {
        const escopos = (k.escopos as Escopo[]).map((e) => (e === "organizar" && k.ev_organizacoes ? `${COPY_OAUTH.escopo.organizar} (${k.ev_organizacoes.nome})` : COPY_OAUTH.escopo[e])).join(" + ");
        const desde = new Date(k.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
        // O nome do cliente é texto de terceiros (20.3): vai só como rótulo, cortado em 80 no cadastro.
        const rotulo = c.rotulo(k.ev_oauth_clientes?.nome ?? "MCP", escopos, desde) + (k.id === ctx.credencial.id ? c.estaConexao : "");
        return { valor: k.id, rotulo };
      }),
    };
  },
  schema: schemaConexoes,
  async gravar(dados, ctx) {
    const { error } = await db().rpc("ev_fn_revoga_credencial", { p_usuario: ctx.usuario.id, p_credencial: dados.credencial });
    if (error) throw error;
    return { ok: true, ids: [dados.credencial], resumo: c.resumo };
  },
  previa: false,
};
