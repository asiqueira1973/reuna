// Formulários "Publicar evento" e "Despublicar evento" (10.2, 11.2, 12; organizador ou acima).
// Classe F com prévia (13.4): registrar_publicar_evento e registrar_despublicar_evento. Publicar só
// rascunho completo; despublicar só publicado sem inscrições ativas (regras na ev_fn_publica_evento
// e na ev_fn_despublica_evento).
import "server-only";
import { z } from "zod";
import { CHECKLIST_PUBLICACAO, COPY_MCP } from "@/lib/copy";
import type { Opcao } from "@/lib/formularios";
import { checklistPublicacao, findOrgEvent, listOrgEvents, setPublished } from "@/server/events/events";
import { DomainError } from "@/server/http";
import type { DefinicaoFormulario } from "../registrar";

const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";
const schema = z.object({ evento: z.string().trim().min(1).describe("slug (ou id) do evento") });
const entrada = z.object({ evento: z.string().optional().describe("slug do evento, se a pessoa disse") });

// Monta as duas definições, que só mudam na situação de origem, no texto e na ação.
function definicao(publicar: boolean): DefinicaoFormulario<typeof schema> {
  const c = publicar ? COPY_MCP.form.publicar_evento : COPY_MCP.form.despublicar_evento;
  const situacao = publicar ? "rascunho" : "publicado";
  // Dica de cada rascunho: pronto ou o que falta (11.2).
  const dica = (e: Parameters<typeof checklistPublicacao>[0] & { slug: string }) => {
    if (!publicar) return `/e/${e.slug}`;
    const falta = checklistPublicacao(e);
    return falta.length ? `${COPY_MCP.form.publicar_evento.falta} ${falta.map((k) => CHECKLIST_PUBLICACAO[k]).join(" ")}` : COPY_MCP.form.publicar_evento.pronto;
  };
  return {
    acao: publicar ? "publicar_evento" : "despublicar_evento",
    titulo: c.titulo,
    descricao: c.descricao,
    escopo: "organizar",
    papel: "organizador",
    entrada,
    async montar(args, ctx) {
      const ref = typeof args.evento === "string" ? args.evento.trim() : "";
      const e = ref ? await findOrgEvent(ctx.organizacao!.id, ref) : null;
      const avisos: string[] = [];
      if (!publicar) avisos.push(COPY_MCP.form.despublicar_evento.aviso);
      else if (e && e.situacao === "rascunho") avisos.push(dica(e));
      return {
        campos: [{ tipo: "select", nome: "evento", rotulo: c.evento, opcoes: "eventos", obrigatorio: true }],
        valores: { evento: e && e.situacao === situacao ? e.id : "" },
        avisos,
        botao: c.botao,
      };
    },
    async opcoes(ctx) {
      const eventos: Opcao[] = (await listOrgEvents(ctx.organizacao!.id))
        .filter((e) => e.situacao === situacao && (publicar || e.contagens.confirmadas + e.contagens.espera + e.contagens.pendentes === 0))
        .map((e) => ({ valor: e.id, rotulo: e.titulo, dica: dica(e) }));
      return { eventos };
    },
    schema,
    async gravar(d, ctx, origem) {
      const o = ctx.organizacao;
      if (!o) throw new DomainError("escopo_insuficiente", 403);
      const slug = await setPublished(publicar, ctx.usuario.id, o, d.evento, origem);
      const e = (await findOrgEvent(o.id, slug))!;
      return { ok: true, ids: [e.id], resumo: publicar ? COPY_MCP.form.publicar_evento.resumo(`${site()}/e/${slug}`) : COPY_MCP.form.despublicar_evento.resumo };
    },
    previa: true,
  };
}

export const formularioPublicarEvento = definicao(true);
export const formularioDespublicarEvento = definicao(false);
