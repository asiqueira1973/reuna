#!/bin/bash
# Seção 4 e briefing: no Producao 01 só existem objetos ev_. Toda migration cria, altera ou remove só ev_*.
command -v jq >/dev/null || { echo "Guardrail inativo: instale o jq (apt-get install -y jq)." >&2; exit 2; }
input=$(cat)
path=$(echo "$input" | jq -r '.tool_input.file_path // empty')
case "$path" in */supabase/migrations/*.sql) ;; *) exit 0 ;; esac
content=$(echo "$input" | jq -r '.tool_input.content // .tool_input.new_string // empty')
bad=$(echo "$content" | grep -oiE '(create|alter|drop|comment on)( or replace)? +(table|view|function|type|trigger|index|sequence|policy)( if (not )?exists)? +(public\.)?"?[a-z_0-9]+' \
  | grep -viE '(public\.)?"?ev_[a-z_0-9]+$' | head -3)
if [ -n "$bad" ]; then
  echo "Bloqueado: objeto sem prefixo ev_ na migration ($bad). O banco é compartilhado com outros apps; use só ev_* (seção 4)." >&2
  exit 2
fi
exit 0
