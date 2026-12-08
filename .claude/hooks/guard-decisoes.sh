#!/bin/bash
# Princípio 2 e regra 11.20: ação D (cancelar evento, remover inscrito, excluir organização,
# excluir os próprios dados) só em src/server/mcp/forms/<acao>/save.ts (ferramentas visibility
# ["app"]), na rota /confirmar-acao e, para os dados do titular, na rota do /i com código (8.10).
command -v jq >/dev/null || { echo "Guardrail inativo: instale o jq (apt-get install -y jq)." >&2; exit 2; }
input=$(cat)
path=$(echo "$input" | jq -r '.tool_input.file_path // empty')
content=$(echo "$input" | jq -r '.tool_input.content // .tool_input.new_string // empty')
case "$path" in
  */src/server/mcp/forms/*/save.ts|*/src/app/confirmar-acao/*|*/src/server/decisions/*|*/src/server/privacy/*|*/src/app/api/ingresso/*/dados/*|*.test.ts) exit 0 ;;
  */src/server/mcp/*|*/src/app/api/*|*/src/app/mcp/*) ;;
  *) exit 0 ;;
esac
if echo "$content" | grep -qE 'cancelEvent|removeRegistration|deleteOrganization|confirmPending|ev_fn_cancelar_evento|ev_fn_remover_inscrito|ev_fn_excluir_organizacao|ev_fn_consome_acao_pendente|deleteData|ev_fn_excluir_dados_titular'; then
  echo "Bloqueado: ação de decisão (D) fora do save.ts do formulário ou de /confirmar-acao (regra 11.20). O modelo não confirma decisões; use abrir_formulario_* ou pedir_confirmacao_por_email." >&2
  exit 2
fi
exit 0
