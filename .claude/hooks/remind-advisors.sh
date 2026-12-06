#!/bin/bash
# Depois de escrever uma migration, lembra o caminho do remoto, os advisors e o schema (spec 7.6 e 20.3).
command -v jq >/dev/null || { echo "Guardrail inativo: jq não está instalado. Instale o jq (apt-get install -y jq) antes de continuar." >&2; exit 2; }
input=$(cat)
path=$(echo "$input" | jq -r '.tool_input.file_path // empty')
case "$path" in
  */supabase/migrations/*)
    echo "Migration escrita. Aplique no local (supabase migration up --local). No Producao 01 só pelo apply_migration do conector e com o ok do Alexandre; nunca db push. Depois rode get_advisors (security e performance) olhando só objetos ev_ e regenere supabase/schema.sql filtrado a ev_ (spec 7.6 e 20.3)." >&2
    exit 2 ;;
esac
exit 0
