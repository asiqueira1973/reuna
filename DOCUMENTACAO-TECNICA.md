# Documentação técnica — Reuna

Descreve o sistema como está (spec seção 19). Atualizada no mesmo commit de cada mudança.

## Estado: épico 8.0 (esqueleto)

### 1. Modelo de dados
Nenhuma tabela ainda. O modelo previsto está na seção 7 do spec e em `modelo-eventos.dbml`.

### 2. Relacionamentos
Nenhum ainda.

### 3. Lógica no banco
Nenhuma. O teste `supabase/tests/00_esqueleto.test.sql` garante que toda tabela e função do schema `public` começa com `ev_`.

### 4. Mapa página/ferramenta → tabelas
| Página | Tabelas |
|---|---|
| `/` (provisória, "Em construção.") | nenhuma |

Sem rota `/mcp` ainda.

### 5. Lógica de cada ação
Nenhuma ação.

### 6. Divergências em relação ao spec
- Nenhuma de comportamento.
- O esqueleto copiou do Vaga Aberta: `ui/formulario`, `ui/shared`, `ui/dev-host`, `src/lib/formularios.ts`, `scripts/build-ui.mts`, configurações (Next, TS, ESLint, Vite, Vitest) e os hooks. Partes que só fazem sentido com MCP (ex.: `src/lib/formularios.ts`) entram em uso no 8.2.

## Guardrails (seção 18.1 e Anexo B)
- Hooks em `.claude/hooks/`, ligados em `.claude/settings.json`.
- `scripts/test-guardrails.sh`: 35 casos, cada violação provocada uma vez.
- `scripts/check-guardrails-diff.sh`: passa os arquivos do repositório pelos hooks (vale mesmo quando a sessão não dispara os hooks).
- `.claude/agents/verifier.md`: verificação de cada épico em contexto limpo.
- `REVIEW.md`: critérios de revisão.

## Ambiente local
- Supabase local: `supabase/config.toml`, project_id `reuna`, portas 5672x.
- `scripts/test-db.mjs`: tenta `supabase test db`; se falhar, usa o `pg_prove` do sistema.
- `scripts/sessao-nuvem.sh`: prepara a sessão na nuvem.
