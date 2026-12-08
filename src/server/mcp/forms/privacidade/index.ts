// Formulário excluir_meus_dados (épico 8.10; spec 11.27, 13.3, 20.2): qualquer pessoa conectada
// exclui os próprios dados de inscrição. Sem prévia: sem formulário, o caminho é
// pedir_confirmacao_por_email. abrir_formulario_* só monta (com o aviso de quantas inscrições); a
// gravação, no clique da pessoa, fica em ./save.ts.
import "server-only";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import { CamposInvalidos } from "@/server/http";
import { countData } from "@/server/privacy/privacy";
import type { DefinicaoFormulario } from "../registrar";
import { gravarExcluirMeusDados } from "./save";

const em = COPY_MCP.form.excluir_meus_dados;
const schema = z.object({ confirmacao: z.string().trim().min(1, "confirmacao_excluir").max(20, "confirmacao_excluir") });

export const formularioExcluirMeusDados: DefinicaoFormulario<typeof schema> = {
  acao: "excluir_meus_dados",
  titulo: em.titulo,
  descricao: em.descricao,
  escopo: "participar",
  entrada: z.object({}),
  async montar(_args, ctx) {
    const { total, ativas } = await countData({ usuarioId: ctx.usuario.id });
    if (!total) throw new CamposInvalidos([{ campo: "", codigo: "sem_dados" }]);
    return {
      campos: [{ tipo: "texto", nome: "confirmacao", rotulo: em.confirmacao, obrigatorio: true, max: 20 }],
      valores: { confirmacao: "" },
      avisos: [em.aviso(total, ativas)],
      botao: em.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema,
  gravar: (d, ctx) => gravarExcluirMeusDados(d, ctx),
  previa: false,
};
