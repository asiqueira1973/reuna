#!/bin/bash
# Testa os hooks de .claude/hooks/ provocando cada violação e conferindo os casos que devem passar.
# Implementa o épico 8.0 e a seção 18.1 do spec: hook que não bloqueia dá falsa segurança.
# As violações são montadas com variáveis ($TRILHA, $SB…) para este arquivo não ser barrado pelos
# próprios hooks ao ser escrito.
# Uso: ./scripts/test-guardrails.sh — termina com código 0 só se todos os casos derem o esperado.

set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOOKS="$ROOT/.claude/hooks"
falhas=0
total=0

# Confere o código de saída de um hook. Recebe: descrição, hook, esperado (0 libera, 2 bloqueia), JSON.
confere() {
  local desc="$1" hook="$2" esperado="$3" json="$4"
  total=$((total + 1))
  echo "$json" | "$HOOKS/$hook" >/dev/null 2>&1
  local obtido=$?
  if [ "$obtido" -eq "$esperado" ]; then
    echo "ok    $hook: $desc"
  else
    echo "FALHA $hook: $desc (esperado $esperado, obtido $obtido)"
    falhas=$((falhas + 1))
  fi
}

# Caso de Write/Edit. Recebe: descrição, hook, esperado, caminho absoluto, conteúdo.
caso() {
  confere "$1" "$2" "$3" "$(jq -n --arg p "$4" --arg c "$5" '{tool_name:"Write", tool_input:{file_path:$p, content:$c}}')"
}

# Caso de Bash. Recebe: descrição, hook, esperado, comando.
caso_bash() {
  confere "$1" "$2" "$3" "$(jq -n --arg c "$4" '{tool_name:"Bash", tool_input:{command:$c}}')"
}

export CLAUDE_PROJECT_DIR="$ROOT"
P="$ROOT"
TRILHA="ev_""trilha"
SB="supa""base"
REF="jeesdmfcrm""hyufwzwzwt"

# --- guard-secrets (spec 18 e 20.3) ---
caso "service role em página" guard-secrets.sh 2 "$P/src/app/e/[slug]/page.tsx" 'const k = process.env.SUPABASE_SERVICE_ROLE_KEY'
caso "segredo do Turnstile em src/lib" guard-secrets.sh 2 "$P/src/lib/x.ts" 'process.env.TURNSTILE_SECRET_KEY'
caso "segredo da prévia em componente" guard-secrets.sh 2 "$P/src/components/x.tsx" 'process.env.MCP_PREVIEW_SECRET'
caso "NEXT_PUBLIC com SECRET" guard-secrets.sh 2 "$P/src/app/x.tsx" 'process.env.NEXT_PUBLIC_ALGO_SECRET'
caso "componente de cliente importando src/server" guard-secrets.sh 2 "$P/src/components/x.tsx" $'"use client";\nimport { db } from "@/server/db";'
caso "service role em src/server (permitido)" guard-secrets.sh 0 "$P/src/server/db/client.ts" 'process.env.SUPABASE_SERVICE_ROLE_KEY'
caso "sessão em /confirmar-acao (permitido)" guard-secrets.sh 0 "$P/src/app/confirmar-acao/[token]/route.ts" 'process.env.SESSION_SECRET'
caso "chave pública do Turnstile (permitido)" guard-secrets.sh 0 "$P/src/app/e/[slug]/Form.tsx" 'process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY'

# --- guard-audit (spec 7.5) ---
caso "update na trilha" guard-audit.sh 2 "$P/src/server/x.ts" "await db.from('$TRILHA').update({ dados: {} })"
caso "insert quebrado em duas linhas" guard-audit.sh 2 "$P/src/server/x.ts" "await db
  .from(\"$TRILHA\")
  .insert({})"
caso "registro pela função (permitido)" guard-audit.sh 0 "$P/src/server/audit/record.ts" "await db.rpc('ev_fn_registra_trilha', {})"
caso "leitura da trilha (permitido)" guard-audit.sh 0 "$P/src/server/x.ts" "db.from('$TRILHA').select('*')"

# --- guard-decisoes (princípio 2, regra 11.20) ---
caso "ferramenta do modelo cancelando evento" guard-decisoes.sh 2 "$P/src/server/mcp/tools/eventos.ts" 'await cancelEvent(id, ator)'
caso "rota de API removendo inscrito" guard-decisoes.sh 2 "$P/src/app/api/x/route.ts" 'await removeRegistration(id)'
caso "rota do MCP chamando a função do banco" guard-decisoes.sh 2 "$P/src/app/mcp/route.ts" "db.rpc('ev_fn_cancelar_evento', {})"
caso "ferramenta do modelo excluindo organização" guard-decisoes.sh 2 "$P/src/server/mcp/decisoes.ts" 'await deleteOrganization(u, o, "web")'
caso "ferramenta confirmando pedido D" guard-decisoes.sh 2 "$P/src/server/mcp/decisoes.ts" 'await confirmPending(token, u)'
caso "rota de API removendo pelo banco" guard-decisoes.sh 2 "$P/src/app/api/x/route.ts" "db().rpc(\"ev_fn_remover_inscrito\", {})"
caso "ferramenta do modelo excluindo os dados da pessoa" guard-decisoes.sh 2 "$P/src/server/mcp/privacidade.ts" 'await deleteData({ usuarioId }, "formulario")'
caso "rota do /i com código (permitido)" guard-decisoes.sh 0 "$P/src/app/api/ingresso/[token]/dados/route.ts" 'await deleteData({ email }, "pagina")'
caso "save.ts do formulário (permitido)" guard-decisoes.sh 0 "$P/src/server/mcp/forms/cancelar_evento/save.ts" 'await cancelEvent(id, ator)'
caso "página /confirmar-acao (permitido)" guard-decisoes.sh 0 "$P/src/app/confirmar-acao/[token]/route.ts" 'await cancelEvent(id, ator)'

# --- guard-prefixo (seção 4) ---
M="$P/supabase/migrations/20990101000000_ev_teste.sql"
caso "tabela sem prefixo" guard-prefixo.sh 2 "$M" 'create table public.vagas (id int);'
caso "alterar tabela de outro app" guard-prefixo.sh 2 "$M" 'alter table public.otcb_bares add column x int;'
caso "função sem prefixo" guard-prefixo.sh 2 "$M" 'create or replace function registra() returns void as $$ $$ language sql;'
caso "tabela ev_ (permitido)" guard-prefixo.sh 0 "$M" 'create table public.ev_eventos (id uuid primary key);'
caso "índice ev_ com if not exists (permitido)" guard-prefixo.sh 0 "$M" 'create index if not exists ev_eventos_inicio on public.ev_eventos (id);'
caso "fora de migrations (permitido)" guard-prefixo.sh 0 "$P/supabase/tests/x.sql" 'create table vagas (id int);'

# --- guard-remoto (seção 4) ---
caso_bash "db push" guard-remoto.sh 2 "$SB db push"
caso_bash "link ao projeto remoto" guard-remoto.sh 2 "$SB link --project-ref $REF"
caso_bash "psql no servidor remoto" guard-remoto.sh 2 "psql postgresql://postgres@db.x.$SB.co/postgres"
caso_bash "start local (permitido)" guard-remoto.sh 0 "$SB start"
caso_bash "migration local (permitido)" guard-remoto.sh 0 "$SB migration up --local"

# --- guard-migrations (spec 7.6): versionada não se edita ---
# Provoca sempre num repositório temporário com uma migration versionada, para o caso existir
# mesmo antes da primeira migration do projeto.
TMPREPO=$(mktemp -d)
git -C "$TMPREPO" init -q
mkdir -p "$TMPREPO/supabase/migrations"
echo 'select 1;' > "$TMPREPO/supabase/migrations/20990101000000_ev_x.sql"
git -C "$TMPREPO" add -A
git -C "$TMPREPO" -c user.name=t -c user.email=t@t commit -qm x
CLAUDE_PROJECT_DIR="$TMPREPO" caso "editar migration versionada" guard-migrations.sh 2 "$TMPREPO/supabase/migrations/20990101000000_ev_x.sql" 'select 2;'
rm -rf "$TMPREPO"
caso "migration nova (permitido)" guard-migrations.sh 0 "$P/supabase/migrations/20990101000000_ev_nova.sql" 'select 1;'

# --- guard-tests (spec 22.1): só com .claude/fix-mode ---
caso "teste sem modo de correção (permitido)" guard-tests.sh 0 "$P/src/lib/x.test.ts" 'it("a", () => {})'
touch "$ROOT/.claude/fix-mode"
caso "teste em modo de correção" guard-tests.sh 2 "$P/src/lib/x.test.ts" 'it("a", () => {})'
caso "pgTAP em modo de correção" guard-tests.sh 2 "$P/supabase/tests/x.test.sql" 'select 1;'
caso "código em modo de correção (permitido)" guard-tests.sh 0 "$P/src/lib/x.ts" 'export const a = 1;'
rm -f "$ROOT/.claude/fix-mode"

# --- remind-advisors (spec 7.6): o código 2 devolve o lembrete ao agente ---
caso "migration escrita gera lembrete" remind-advisors.sh 2 "$M" 'select 1;'
caso "outro arquivo sem lembrete" remind-advisors.sh 0 "$P/src/lib/x.ts" 'x'

echo "guardrails: $((total - falhas)) de $total casos ok"
[ "$falhas" -eq 0 ]
