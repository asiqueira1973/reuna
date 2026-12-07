// Formulário "Equipe" (10.2; 5: só administrador): convidar (e-mail e papel), mudar papel,
// remover membro, reenviar e cancelar convite. Sem prévia (13.3): mexe em acesso de outras
// pessoas, então só grava com o clique de quem administra. As regras ficam no banco
// (ev_fn_convida_membro, ev_fn_muda_papel, ev_fn_remove_membro…; 11.23).
import "server-only";
import { z } from "zod";
import { COPY_MCP, PAPEL_ROTULO } from "@/lib/copy";
import type { Opcao } from "@/lib/formularios";
import { PAPEIS } from "@/lib/limits";
import { errorCode } from "@/server/error-code";
import { CamposInvalidos, DomainError } from "@/server/http";
import { cancelInvite, changeRole, inviteMember, listTeam, removeMember, resendInvite } from "@/server/org/members";
import type { DefinicaoFormulario } from "../registrar";

const c = COPY_MCP.form.equipe;
const OPERACOES = ["convidar", "mudar_papel", "remover", "reenviar", "cancelar_convite"] as const;

// Campos que cada operação exige (os outros são ignorados).
const EXIGE: Record<(typeof OPERACOES)[number], ("email" | "papel" | "membro" | "convite")[]> = {
  convidar: ["email", "papel"],
  mudar_papel: ["membro", "papel"],
  remover: ["membro"],
  reenviar: ["convite"],
  cancelar_convite: ["convite"],
};

export const schemaEquipe = z
  .object({
    operacao: z.enum(OPERACOES),
    email: z.string().trim().toLowerCase().optional(),
    papel: z.enum(PAPEIS).optional(),
    membro: z.string().optional(),
    convite: z.string().optional(),
  })
  .superRefine((d, ctx) => {
    for (const campo of EXIGE[d.operacao]) {
      const v = d[campo];
      const ok = campo === "email" ? z.email().safeParse(v).success : campo === "papel" ? !!v : z.uuid().safeParse(v).success;
      if (!ok) ctx.addIssue({ code: "custom", path: [campo], message: "campo_invalido" });
    }
  });

const opcoesDePapel: Opcao[] = PAPEIS.map((p) => ({ valor: p, rotulo: PAPEL_ROTULO[p].rotulo, dica: PAPEL_ROTULO[p].dica }));
const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export const formularioEquipe: DefinicaoFormulario<typeof schemaEquipe> = {
  acao: "equipe",
  titulo: c.titulo,
  descricao: c.descricao,
  escopo: "organizar",
  papel: "administrador",
  entrada: z.object({
    operacao: z.enum(OPERACOES).optional().describe("o que a pessoa pediu; padrão: convidar"),
    email: z.string().optional().describe("e-mail de quem convidar, se a pessoa disse"),
    papel: z.enum(PAPEIS).optional().describe("papel pedido: administrador, organizador ou recepcao"),
  }),
  async montar(args) {
    const operacao = typeof args.operacao === "string" && (OPERACOES as readonly string[]).includes(args.operacao) ? args.operacao : "convidar";
    const se = (ops: string[]) => [{ campo: "operacao", igual: ops }];
    return {
      campos: [
        { tipo: "radio", nome: "operacao", rotulo: c.operacao, obrigatorio: true, opcoes: OPERACOES.map((o) => ({ valor: o, rotulo: c.operacoes[o] })) },
        { tipo: "email", nome: "email", rotulo: c.email, dica: c.emailDica, obrigatorio: true, mostrarSe: se(["convidar"]) },
        { tipo: "select", nome: "membro", rotulo: c.membro, opcoes: "membros", obrigatorio: true, mostrarSe: se(["mudar_papel", "remover"]) },
        { tipo: "select", nome: "convite", rotulo: c.convite, opcoes: "convites", obrigatorio: true, mostrarSe: se(["reenviar", "cancelar_convite"]) },
        { tipo: "radio", nome: "papel", rotulo: c.papel, opcoes: opcoesDePapel, obrigatorio: true, mostrarSe: se(["convidar", "mudar_papel"]) },
      ],
      valores: {
        operacao,
        email: typeof args.email === "string" ? args.email.trim() : "",
        papel: typeof args.papel === "string" ? args.papel : "organizador",
        membro: "",
        convite: "",
      },
      avisos: [c.aviso],
      botao: c.botao,
    };
  },
  async opcoes(ctx) {
    const { membros, convites } = await listTeam(ctx.organizacao!.id);
    return {
      // Nome e e-mail só como rótulo de opção, para o administrador escolher.
      membros: membros.map((m) => ({
        valor: m.id,
        rotulo: `${m.nome} · ${m.email}${m.usuario_id === ctx.usuario.id ? c.voce : ""}`,
        dica: PAPEL_ROTULO[m.papel].rotulo,
        preencher: { papel: m.papel },
      })),
      convites: convites.map((k) => ({ valor: k.id, rotulo: k.email, dica: `${PAPEL_ROTULO[k.papel].rotulo} · ${c.venceEm(dataCurta(k.expira_em))}` })),
    };
  },
  schema: schemaEquipe,
  async gravar(d, ctx) {
    const o = ctx.organizacao;
    if (!o) throw new DomainError("escopo_insuficiente", 403);
    const quem = { id: ctx.usuario.id, nome: ctx.usuario.nome };
    switch (d.operacao) {
      case "convidar": {
        const id = await inviteMember(quem, o, d.email!, d.papel!).catch((e) => {
          // ja_membro marca o campo do e-mail.
          if (errorCode(e) === "ja_membro") throw new CamposInvalidos([{ campo: "email", codigo: "ja_membro" }]);
          throw e;
        });
        return { ok: true, ids: [id], resumo: c.resumo.convidar(d.email!) };
      }
      case "reenviar":
        return { ok: true, ids: [await resendInvite(quem, o, d.convite!)], resumo: c.resumo.reenviar };
      case "cancelar_convite":
        await cancelInvite(quem.id, o.id, d.convite!);
        return { ok: true, ids: [d.convite!], resumo: c.resumo.cancelar_convite };
      case "mudar_papel":
        await changeRole(quem.id, o.id, d.membro!, d.papel!);
        return { ok: true, ids: [d.membro!], resumo: c.resumo.mudar_papel };
      case "remover":
        await removeMember(quem.id, o.id, d.membro!);
        return { ok: true, ids: [d.membro!], resumo: c.resumo.remover };
    }
  },
  previa: false,
};
