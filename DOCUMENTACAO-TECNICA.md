# Documentação técnica — Reuna

Descreve o sistema como está (spec seção 19). Atualizada no mesmo commit de cada mudança.

## Estado: épico 8.1 (banco, login e organização)

### 1. Modelo de dados
Migration `supabase/migrations/20261206230000_ev_fundacao.sql`; espelho em `supabase/schema.sql`. Aplicada no Producao 01 em 07/12/2026 (`apply_migration`, nome `ev_fundacao`).

| Tabela | Para quê |
|---|---|
| `ev_usuarios` | quem entrou com Google (`google_sub`, `email` citext, `nome`, `termos_aceitos_em`, `suspenso_em`) |
| `ev_organizacoes` | quem organiza (`nome`, `slug`, `email_contato`, `criada_por`, `excluida_em`) |
| `ev_membros` | pessoa × organização com `papel` (`ev_papel`: administrador, organizador, recepcao); sai por `removido_em` |
| `ev_convites` | convite de equipe, só o hash do token (uso no 8.3) |
| `ev_trilha` | quem fez o quê; sem FK, imutável, sem dado pessoal |
| `ev_limites` | contadores anti-abuso (uso a partir do 8.2) |

### 2. Relacionamentos
`ev_membros` → `ev_organizacoes` (cascade) e `ev_usuarios`; `ev_convites` → `ev_organizacoes` (cascade) e `ev_usuarios`; `ev_organizacoes.criada_por` → `ev_usuarios`. Um vínculo ativo por pessoa e organização.

### 3. Lógica no banco
| Nome | O que faz |
|---|---|
| `ev_tg_atualizado_em` | mantém `atualizado_em` em usuários e organizações |
| `ev_fn_registra_trilha` | única escrita na trilha |
| `ev_tg_trilha_imutavel` | bloqueia update e delete; a faxina apaga só linhas com mais de 24 meses, com `ev.faxina_trilha = 'on'` |
| `ev_fn_entra_usuario` | login: cria pelo `google_sub` ou atualiza e-mail e nome; recusa `usuario_suspenso` e `email_em_uso` |
| `ev_fn_cria_organizacao` | cria a organização e o administrador; `limite_organizacoes` (ativas), `slug_em_uso`; grava `organizacao_criada` na trilha |
| `ev_tg_ultimo_administrador` | `ultimo_administrador` ao rebaixar ou remover o único administrador ativo, com trava |

Toda `ev_*`: RLS ligada, nenhuma política, nada para `anon` e `authenticated`; funções só para `service_role`, `SECURITY INVOKER`, `search_path` vazio (teste `01_ev_rls`).

### 4. Mapa página/rota → tabelas
| Página ou rota | Tabelas |
|---|---|
| `/` | nenhuma |
| `/entrar` | lê `ev_usuarios` (quem está logado) |
| `GET /api/auth/google` | nenhuma (cookie `ev_oauth_google`) |
| `GET /api/auth/google/callback` | `ev_usuarios` por `ev_fn_entra_usuario` |
| `POST /sair` | nenhuma (apaga `ev_sessao`) |

### 5. Lógica de cada ação
- **Entrar:** `/entrar` → Google (`openid email profile`, PKCE, `select_account`) → callback confere `state`, valida o `id_token` (assinatura, `aud`, `iss`, `email_verified`), recusa e-mail de `EMAILS_BLOQUEADOS`, chama `ev_fn_entra_usuario`, abre `ev_sessao` (JWT HS256, 30 dias, renovado depois de 7 pelo `src/proxy.ts`) e volta para a rota pedida (lista fechada; senão `/entrar`).
- **Sair:** `POST /sair` com `Origin` do site apaga a sessão.
- **Criar organização** (`src/server/org/organizations.ts`, usada no 8.2): zod `NovaOrganizacao` → `ev_fn_cria_organizacao` com limite 3, ou sem limite para `CRIACAO_ORG_EMAILS`.
- Guardião web: `requireUsuario()` e `getCurrentUser()` em `src/server/auth/require-usuario.ts`.

### 6. Divergências em relação ao spec
- Origem `web` na trilha (spec 7.3 atualizada).
- Alerta ao `ADMIN_EMAIL` em `email_em_uso` fica para o épico da fila de e-mail.

## Guardrails (seção 18.1 e Anexo B)
- Hooks em `.claude/hooks/`, ligados em `.claude/settings.json`.
- `scripts/test-guardrails.sh`: 36 casos, cada violação provocada uma vez.
- `scripts/check-guardrails-diff.sh`: passa os arquivos do repositório pelos hooks (vale mesmo quando a sessão não dispara os hooks).
- `.claude/agents/verifier.md`: verificação de cada épico em contexto limpo.
- `REVIEW.md`: critérios de revisão.

## Ambiente local
- Supabase local: `supabase/config.toml`, project_id `reuna`, portas 5672x.
- `scripts/test-db.mjs`: tenta `supabase test db`; se falhar, usa o `pg_prove` do sistema.
- `scripts/sessao-nuvem.sh`: prepara a sessão na nuvem (sobe o Supabase com até 3 tentativas e aplica migrations pendentes).
- `npm run db:types` / `npm run db:schema`: regeneram `src/server/db/types.ts` e `supabase/schema.sql` do banco local.
