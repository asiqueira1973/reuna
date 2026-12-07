// Validação do formulário "evento" (10.2; 7.3, 11.2, 11.25). Os campos chegam como no formulário
// (texto; data e hora separadas, no fuso do evento) e saem no formato da ev_fn_salva_evento.
// Mensagens: o `message` de cada problema é um código de ERROS (o registrador mostra a frase).
import { z } from "zod";
import { deFuso } from "@/lib/datas";
import {
  EVENTO_CAPACIDADE_MAX, EVENTO_CIDADE_MAX, EVENTO_DESCRICAO_MAX, EVENTO_DURACAO_MAX_MS, EVENTO_ENDERECO_MAX, EVENTO_LINK_MAX,
  EVENTO_LOCAL_MAX, EVENTO_SLUG, EVENTO_TITULO_MAX, EVENTO_TITULO_MIN, FORMATOS, FUSOS, PERGUNTA_OPCAO_MAX, PERGUNTA_OPCOES_MAX,
  PERGUNTA_OPCOES_MIN, PERGUNTA_TEXTO_MAX, PERGUNTAS_MAX, TIPOS_PERGUNTA, UFS, VISIBILIDADES,
} from "@/lib/limits";

const texto = (max: number) => z.string().trim().max(max).optional().default("");
const bool = z.union([z.boolean(), z.literal("true"), z.literal("false")]).transform((v) => v === true || v === "true");

export const schemaPergunta = z.object({
  id: z.string().optional().default(""),
  texto: z.string().trim().min(1).max(PERGUNTA_TEXTO_MAX),
  tipo: z.enum(TIPOS_PERGUNTA),
  opcoes: z.array(z.string().trim().min(1).max(PERGUNTA_OPCAO_MAX)).optional().default([]),
  obrigatoria: bool.optional().default(false),
});

export const schemaEvento = z
  .object({
    evento: z.string().optional().default(""),
    titulo: z.string().trim().min(EVENTO_TITULO_MIN).max(EVENTO_TITULO_MAX),
    slug: z.string().trim().toLowerCase().regex(EVENTO_SLUG, "slug_evento_invalido"),
    descricao: texto(EVENTO_DESCRICAO_MAX),
    formato: z.enum(FORMATOS),
    local_nome: texto(EVENTO_LOCAL_MAX),
    endereco: texto(EVENTO_ENDERECO_MAX),
    cidade: texto(EVENTO_CIDADE_MAX),
    uf: z.string().trim().toUpperCase().optional().default(""),
    link_online: texto(EVENTO_LINK_MAX),
    inicio_data: z.string().trim(),
    inicio_hora: z.string().trim(),
    fim_data: z.string().trim(),
    fim_hora: z.string().trim(),
    fuso: z.enum(FUSOS).optional().default("America/Sao_Paulo"),
    capacidade: z.coerce.number().int().min(1).max(EVENTO_CAPACIDADE_MAX),
    lista_espera_ativa: bool.optional().default(true),
    abre_data: z.string().trim().optional().default(""),
    abre_hora: z.string().trim().optional().default(""),
    fecha_data: z.string().trim().optional().default(""),
    fecha_hora: z.string().trim().optional().default(""),
    visibilidade: z.enum(VISIBILIDADES).optional().default("nao_listado"),
    // Ausente (só pelo registrar_evento): mantém as perguntas atuais.
    perguntas: z.array(schemaPergunta).max(PERGUNTAS_MAX, "perguntas_demais").optional(),
  })
  .superRefine((d, ctx) => {
    const erro = (campo: string | (string | number)[], codigo: string) => ctx.addIssue({ code: "custom", path: Array.isArray(campo) ? campo : [campo], message: codigo });
    const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!hora.test(d.inicio_hora)) erro("inicio_hora", "hora_invalida");
    if (!hora.test(d.fim_hora)) erro("fim_hora", "hora_invalida");
    const inicio = deFuso(d.inicio_data, d.inicio_hora, d.fuso);
    const fim = deFuso(d.fim_data, d.fim_hora, d.fuso);
    if (!deFuso(d.inicio_data, "00:00", d.fuso)) erro("inicio_data", "data_invalida");
    if (!deFuso(d.fim_data, "00:00", d.fuso)) erro("fim_data", "data_invalida");
    if (inicio && fim) {
      if (fim <= inicio) erro("fim_data", "fim_antes_do_inicio");
      else if (fim.getTime() - inicio.getTime() > EVENTO_DURACAO_MAX_MS) erro("fim_data", "duracao_maxima");
    }
    if (d.formato === "online" && d.link_online && !/^https:\/\/[^\s]+\.[^\s]+$/.test(d.link_online)) erro("link_online", "link_invalido");
    if (d.formato === "presencial" && d.uf && !(UFS as readonly string[]).includes(d.uf)) erro("uf", "campo_invalido");
    // Período de inscrição: data e hora juntas; fecha depois de abrir.
    const periodo = (dt: string, h: string, campo: string) => {
      if (!dt && !h) return null;
      const v = dt && h ? deFuso(dt, h, d.fuso) : null;
      if (!v) erro(campo, "periodo_invalido");
      return v;
    };
    const abre = periodo(d.abre_data, d.abre_hora, "abre_data");
    const fecha = periodo(d.fecha_data, d.fecha_hora, "fecha_data");
    if (abre && fecha && fecha <= abre) erro("fecha_data", "periodo_invalido");
    d.perguntas?.forEach((p, i) => {
      if (p.tipo === "escolha_unica" && (p.opcoes.length < PERGUNTA_OPCOES_MIN || p.opcoes.length > PERGUNTA_OPCOES_MAX)) erro(["perguntas", i, "opcoes"], "opcoes_pergunta");
    });
  });
export type FormEvento = z.infer<typeof schemaEvento>;

// Converte o formulário validado para os argumentos da ev_fn_salva_evento.
export function paraBanco(d: FormEvento) {
  const presencial = d.formato === "presencial";
  const ou = (v: string) => (v ? v : null);
  const iso = (dt: string, h: string) => (dt && h ? deFuso(dt, h, d.fuso)!.toISOString() : null);
  return {
    evento: d.evento || null,
    dados: {
      slug: d.slug,
      titulo: d.titulo,
      descricao: d.descricao,
      formato: d.formato,
      local_nome: presencial ? ou(d.local_nome) : null,
      endereco: presencial ? ou(d.endereco) : null,
      cidade: presencial ? ou(d.cidade) : null,
      uf: presencial ? ou(d.uf) : null,
      link_online: presencial ? null : ou(d.link_online),
      inicio_em: iso(d.inicio_data, d.inicio_hora),
      fim_em: iso(d.fim_data, d.fim_hora),
      fuso: d.fuso,
      capacidade: d.capacidade,
      lista_espera_ativa: d.lista_espera_ativa,
      inscricoes_abrem_em: iso(d.abre_data, d.abre_hora),
      inscricoes_fecham_em: iso(d.fecha_data, d.fecha_hora),
      visibilidade: d.visibilidade,
    },
    perguntas: d.perguntas?.map((p) => ({ id: p.id || null, texto: p.texto, tipo: p.tipo, opcoes: p.tipo === "escolha_unica" ? p.opcoes : null, obrigatoria: p.obrigatoria })) ?? null,
  };
}
