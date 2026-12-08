#!/bin/bash
# Prepara uma sessão do Claude Code na nuvem para rodar o `npm run verify` (spec 22.1, épico 8.0).
# Sobe o Docker, o Supabase local pelo ghcr.io e cria um .env.local só com valores de teste.
# Idempotente: pode rodar de novo a qualquer momento. Detalhes em docs/ambiente-nuvem.md.
# Uso: ./scripts/sessao-nuvem.sh
set -euo pipefail
cd "$(dirname "$0")/.."
inicio=$(date +%s)

# Ferramentas que o script de preparo do ambiente "eventos" instala; aqui só confere.
for f in docker supabase jq pg_prove; do
  command -v "$f" >/dev/null || { echo "sessao-nuvem: falta $f (veja docs/ambiente-nuvem.md)." >&2; exit 1; }
done

# Docker: o daemon não sobe sozinho na máquina da nuvem.
if ! docker info >/dev/null 2>&1; then
  (dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
  # Máquina retomada: um containerd que sobrou da sessão anterior trava o dockerd. Limpa e tenta de novo.
  if ! docker info >/dev/null 2>&1; then
    pkill dockerd || true; pkill containerd || true; sleep 2
    rm -f /var/run/docker.pid /run/containerd/containerd.pid /var/run/docker.sock
    (dockerd >/tmp/dockerd.log 2>&1 &)
    for _ in $(seq 1 40); do docker info >/dev/null 2>&1 && break; sleep 1; done
  fi
  docker info >/dev/null 2>&1 || { echo "sessao-nuvem: o Docker não subiu (veja /tmp/dockerd.log)." >&2; exit 1; }
fi

# Supabase local pelo ghcr.io: o Docker Hub e o ECR limitam downloads anônimos.
export SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io
# Logo depois de o Docker subir, o banco pode ainda não estar pronto: tenta até 3 vezes.
for tentativa in 1 2 3; do
  supabase status >/dev/null 2>&1 && break
  supabase start || { [ "$tentativa" -lt 3 ] && sleep 10; }
done
supabase status >/dev/null 2>&1 || { echo "sessao-nuvem: o Supabase local não subiu." >&2; exit 1; }
# Banco que já existia não recebe sozinho as migrations novas: aplica as pendentes.
supabase migration up >/dev/null

# .env.local de teste: nunca segredo real (CLAUDE.md). Só cria se não existir.
if [ ! -f .env.local ]; then
  eval "$(supabase status -o env 2>/dev/null | grep -E '^(API_URL|SERVICE_ROLE_KEY)=')"
  aleatorio() { node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"; }
  cat > .env.local <<VARS
NEXT_PUBLIC_SITE_URL=http://localhost:3060
NEXT_PUBLIC_NOME_PRODUTO=Reuna
SUPABASE_URL=$API_URL
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
GOOGLE_CLIENT_ID=teste
GOOGLE_CLIENT_SECRET=teste
SESSION_SECRET=$(aleatorio)
MCP_PREVIEW_SECRET=$(aleatorio)
TOKEN_HMAC_SECRET=$(aleatorio)
CRON_SECRET=$(aleatorio)
VARS
fi

[ -d node_modules ] || npm ci
echo "sessao-nuvem: pronto em $(( $(date +%s) - inicio )) s."
