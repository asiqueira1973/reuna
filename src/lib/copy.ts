// Copy do produto num lugar só (spec seção 18). Inclui, nos próximos épicos, as descrições das
// ferramentas MCP. Textos finais da seção 15; nada de copy espalhada pelos componentes.

// Nome exibido (spec, cabeçalho e pergunta 25.1): Reuna, por variável de ambiente.
export const NOME_PRODUTO = process.env.NEXT_PUBLIC_NOME_PRODUTO || "Reuna";
// Repositório do código (spec seção 4: código aberto, MIT).
export const URL_CODIGO = "https://github.com/asiqueira1973/eventos";

// Textos do renderizador genérico de formulários do chat (spec seção 10.2 e 16).
export const COPY_FORMULARIO = {
  cancelar: "Cancelar",
  cancelado: "Formulário fechado. Nada foi gravado.",
  salvando: "Salvando…",
  salvo: "Salvo.",
  erroOpcoes: "Não foi possível carregar as opções.",
  tentarDeNovo: "Tentar de novo",
  inesperado: "Não foi possível salvar agora. Tente de novo.",
  obrigatorio: "Preencha este campo.",
  escolha: "Escolha…",
  canceladoModelo: (titulo: string) => `A pessoa fechou o formulário "${titulo}" sem salvar. Nada foi gravado.`,
  salvoModelo: (resumo: string) => `Salvo pela pessoa no formulário: ${resumo}`,
  subir: (item: string) => `Subir ${item}`,
  descer: (item: string) => `Descer ${item}`,
  remover: (item: string) => `Remover ${item}`,
  somenteLeitura: "Só leitura",
};

// Página inicial provisória do esqueleto (épico 8.0); o site de verdade vem no 8.11.
export const COPY_INICIO = {
  titulo: "Eventos gratuitos, dentro da sua IA.",
  subtitulo: "Crie o evento, receba inscrições, mande avisos e faça o check-in conversando com o Claude, o ChatGPT ou o Grok.",
  emConstrucao: "Em construção.",
};
