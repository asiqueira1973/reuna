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

// Conector (seção 5.1 e 6.3): os dois escopos. "participar" vem sempre; "organizar" é opcional e
// amarra o token a uma organização.
export const ESCOPOS = ["participar", "organizar"] as const;
export type Escopo = (typeof ESCOPOS)[number];
// Papéis da organização (7.2), do maior para o menor.
export const PAPEIS = ["administrador", "organizador", "recepcao"] as const;
export type Papel = (typeof PAPEIS)[number];

// OAuth 2.1 do MCP (seção 6.4).
export const OAUTH_CODIGO_SEGUNDOS = 600; // código de autorização: 10 min
export const OAUTH_CLIENTE_NOME_MAX = 80; // client_name, texto de terceiros
export const OAUTH_REDIRECT_URIS_MAX = 10;
export const OAUTH_REDIRECT_URI_MAX = 2000;
export const OAUTH_DCR_POR_IP_HORA = 20; // registros dinâmicos por IP por hora
export const PKCE_VERIFIER_MIN = 43;
export const PKCE_VERIFIER_MAX = 128;
// CIMD (6.4): documento buscado só por https na porta 443, sem redirecionamento.
export const CIMD_TIMEOUT_MS = 3000;
export const CIMD_MAX_BYTES = 16 * 1024;
export const CIMD_CACHE_MAX_S = 24 * 3600;
// Buscas de documento CIMD (cache vencido ou cliente novo) por IP por hora: a busca sai para a
// internet e pode acontecer antes do login (6.4).
export const CIMD_BUSCAS_POR_IP_HORA = 20;
export const CIMD_URL_MAX = 500;

// Credencial do conector (6.3): evm_ + 32 bytes; último uso gravado no máximo 1×/min.
export const CREDENCIAL_PREFIXO = "evm_";
export const ULTIMO_USO_INTERVALO_S = 60;

// Prévia com token do cliente sem formulário (13.4): 10 min.
export const PREVIA_SEGUNDOS = 600;

// Organização (formulário organizacao): descrição de até 1.000 caracteres.
export const ORGANIZACAO_DESCRICAO_MAX = 1000;

// Equipe (8.3): convite vale 7 dias; até 20 convites pendentes por organização.
export const CONVITE_SEGUNDOS = 7 * 24 * 3600;
export const CONVITES_PENDENTES_MAX = 20;

// E-mail (fila ev_notificacoes): tempo do Resend e tentativas antes de desistir.
export const EMAIL_TIMEOUT_MS = 10_000;
export const NOTIFICACAO_TENTATIVAS = 5;
