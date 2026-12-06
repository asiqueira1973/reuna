#!/bin/bash
# Seção 4: o remoto só recebe migration revisada pelo apply_migration. Bloqueia db push, db reset
# remoto, link ao projeto e psql/pg_dump apontando para supabase.co.
command -v jq >/dev/null || { echo "Guardrail inativo: instale o jq (apt-get install -y jq)." >&2; exit 2; }
cmd=$(jq -r '.tool_input.command // empty')
if echo "$cmd" | grep -qE 'supabase +(db +push|link|db +reset +--linked|db +reset +--db-url)|supabase\.co|jeesdmfcrmhyufwzwzwt'; then
  echo "Bloqueado: comando contra o Supabase remoto. No Producao 01 só entra migration revisada, pelo apply_migration do conector, com o ok do Alexandre (seção 4)." >&2
  exit 2
fi
exit 0
