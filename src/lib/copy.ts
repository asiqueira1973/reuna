// Copy do produto num lugar só (spec seção 18). Inclui, nos próximos épicos, as descrições das
// ferramentas MCP. Textos finais da seção 15; nada de copy espalhada pelos componentes.

// Nome exibido (spec, cabeçalho e pergunta 25.1): Reuna, por variável de ambiente.
export const NOME_PRODUTO = process.env.NEXT_PUBLIC_NOME_PRODUTO || "Reuna";
// Repositório do código (spec seção 4: código aberto, MIT).
export const URL_CODIGO = "https://github.com/asiqueira1973/reuna";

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

// Entrar com Google (seção 6.1). Os códigos de erro chegam pela URL (/entrar?erro=...).
export const COPY_LOGIN = {
  botao: "Entrar com Google",
  entrouComo: (nome: string, email: string) => `Você entrou como ${nome} (${email}).`,
  sair: "Sair",
  erros: {
    falha: "Não foi possível entrar. Tente de novo.",
    sem_acesso: "Esta conta não tem acesso a esta instância.",
    suspenso: "Esta conta está suspensa.",
    email_em_uso: "Este e-mail já pertence a outra conta. Entre com a conta Google de antes ou fale com quem hospeda esta instância.",
  },
};
export type LoginErrorCode = keyof typeof COPY_LOGIN.erros;

// Diz se um valor da URL é um código de erro de login conhecido.
export function isLoginErrorCode(v: unknown): v is LoginErrorCode {
  return typeof v === "string" && v in COPY_LOGIN.erros;
}

// Mensagens dos códigos de erro das rotas e do banco (seção 13.1: {codigo, mensagem}).
export const ERROS: Record<string, string> = {
  generico: "Algo deu errado. Tente de novo em instantes.",
  nao_autenticado: "Entre com Google para continuar.",
  origem_invalida: "Pedido recusado: ele não veio deste site.",
  sem_permissao: "Você não tem permissão para isso.",
  nao_encontrado: "Não encontrado.",
  usuario_invalido: "Esta conta não pode fazer isso.",
  limite_organizacoes: "Você já criou o máximo de organizações permitido nesta instância.",
  slug_em_uso: "Este endereço já está em uso. Escolha outro.",
  email_em_uso: COPY_LOGIN.erros.email_em_uso,
  ultimo_administrador: "A organização precisa de ao menos um administrador.",
};

// Mensagem de um código de erro, com o genérico como reserva.
export function mensagemDeErro(codigo: string): string {
  return ERROS[codigo] ?? ERROS.generico;
}
