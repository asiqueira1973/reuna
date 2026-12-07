// Números do produto num lugar só, cada um com a regra do spec (seção 18).

// Formulários MCP Apps (spec seção 17): cada HTML até 300 KB.
export const FORMULARIO_HTML_MAX_BYTES = 300 * 1024;

// Sessão web (seção 6.1): 30 dias, renovada depois de 7.
export const SESSAO_DIAS = 30;
export const SESSAO_RENOVAR_DEPOIS_DIAS = 7;
// Cookie do login com Google (state, PKCE e volta): 10 min.
export const OAUTH_GOOGLE_MINUTOS = 10;
// Tokens (ingresso, confirmação, convite, regra 11.10): 32 bytes aleatórios.
export const TOKEN_BYTES = 32;
// Organizações ativas criadas por usuário numa instância aberta (regra 11.21).
export const ORGANIZACOES_POR_USUARIO = 3;
// Organização (seção 7.3): nome de 2 a 80 caracteres; slug no formato abaixo.
export const ORGANIZACAO_NOME_MIN = 2;
export const ORGANIZACAO_NOME_MAX = 80;
export const ORGANIZACAO_SLUG = /^[a-z0-9-]{3,40}$/;
