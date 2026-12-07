// Formulário "Dados da organização" (10.2; 5: só administrador): nome, endereço (/o/{slug}),
// e-mail de contato e descrição, já preenchidos com o que está salvo e com o que o agente trouxe.
// Classe F com prévia (13.4): sem formulário, registrar_organizacao mostra a prévia antes.
import "server-only";
import { z } from "zod";
import { COPY_MCP } from "@/lib/copy";
import { ORGANIZACAO_DESCRICAO_MAX, ORGANIZACAO_NOME_MAX, ORGANIZACAO_NOME_MIN, ORGANIZACAO_SLUG } from "@/lib/limits";
import { db } from "@/server/db/client";
import { DomainError } from "@/server/http";
import type { DefinicaoFormulario } from "../registrar";

const c = COPY_MCP.form.organizacao;
export const schemaOrganizacao = z.object({
  nome: z.string().trim().min(ORGANIZACAO_NOME_MIN).max(ORGANIZACAO_NOME_MAX).describe("nome da organização"),
  slug: z.string().trim().toLowerCase().regex(ORGANIZACAO_SLUG).describe("endereço da página /o/{slug}: letras minúsculas, números e hífen, de 3 a 40"),
  email_contato: z.email().describe("e-mail de contato mostrado aos participantes"),
  descricao: z.string().trim().max(ORGANIZACAO_DESCRICAO_MAX).optional().describe("descrição curta; vazio apaga"),
});

const texto = (v: unknown, padrao: string) => (typeof v === "string" && v.trim() ? v.trim() : padrao);

export const formularioOrganizacao: DefinicaoFormulario<typeof schemaOrganizacao> = {
  acao: "organizacao",
  titulo: c.titulo,
  descricao: c.descricao,
  escopo: "organizar",
  papel: "administrador",
  entrada: z.object({
    nome: z.string().optional().describe("nome novo, se a pessoa pediu"),
    slug: z.string().optional().describe("endereço novo, se a pessoa pediu"),
    email_contato: z.string().optional().describe("e-mail de contato novo, se a pessoa pediu"),
    descricao: z.string().optional().describe("descrição nova, se a pessoa pediu"),
  }),
  async montar(args, ctx) {
    const o = ctx.organizacao!;
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    return {
      campos: [
        { tipo: "texto", nome: "nome", rotulo: c.nome, obrigatorio: true, max: ORGANIZACAO_NOME_MAX },
        { tipo: "texto", nome: "slug", rotulo: c.slug, dica: c.slugDica(site), obrigatorio: true, max: 40 },
        { tipo: "email", nome: "email_contato", rotulo: c.email, obrigatorio: true },
        { tipo: "textarea", nome: "descricao", rotulo: c.descricaoCampo, max: ORGANIZACAO_DESCRICAO_MAX },
      ],
      valores: {
        slug: texto(args.slug, o.slug),
        email_contato: texto(args.email_contato, o.email_contato),
      },
      // Nome e descrição são texto livre de quem escreveu a organização (20.3).
      conteudo_de_terceiros: {
        nome: texto(args.nome, o.nome),
        descricao: typeof args.descricao === "string" ? args.descricao : (o.descricao ?? ""),
      },
      botao: c.botao,
    };
  },
  async opcoes() {
    return {};
  },
  schema: schemaOrganizacao,
  async gravar(dados, ctx, origem) {
    const o = ctx.organizacao;
    if (!o) throw new DomainError("escopo_insuficiente", 403);
    const { error } = await db().rpc("ev_fn_edita_organizacao", {
      p_usuario: ctx.usuario.id,
      p_organizacao: o.id,
      p_nome: dados.nome,
      p_slug: dados.slug,
      p_email_contato: dados.email_contato,
      // Vazio = sem descrição (nulo; os tipos gerados não marcam argumento nulo).
      p_descricao: (dados.descricao || null) as string,
      p_origem: origem,
    });
    if (error) throw error;
    return { ok: true, ids: [o.id], resumo: c.resumo(dados.nome) };
  },
  previa: true,
};
