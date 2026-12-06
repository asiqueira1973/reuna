#!/bin/bash
# A trilha só aceita inserção pela função ev_fn_registra_trilha (spec 7.5 e 18.1).
command -v jq >/dev/null || { echo "Guardrail inativo: jq não está instalado. Instale o jq (apt-get install -y jq) antes de continuar." >&2; exit 2; }
input=$(cat)
path=$(echo "$input" | jq -r '.tool_input.file_path // empty')
content=$(echo "$input" | jq -r '.tool_input.content // .tool_input.new_string // empty')
case "$path" in
  */src/*|*/scripts/*) ;;
  *) exit 0 ;;
esac
# Junta as linhas: o Prettier quebra .from(...) e .update( em linhas separadas.
flat=$(echo "$content" | tr "\n" " ")
if echo "$flat" | grep -qE "from\(['\"]ev_trilha['\"]\)[[:space:]]*\.(insert|update|upsert|delete)"; then
  echo "Bloqueado: escrita direta em ev_trilha (spec 7.5). Registre só com rpc('ev_fn_registra_trilha', …) na mesma transação da mudança; a trilha nunca se altera nem se apaga." >&2
  exit 2
fi
exit 0
