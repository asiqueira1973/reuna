# Ambiente da nuvem — teste de 06/12/2026

Pergunta: a máquina do Claude Code na nuvem roda o ciclo de testes do Vaga Aberta?
**Resposta: sim**, depois de liberar um host de rede (ver "Rede"). Tudo foi feito numa cópia de `referencia/vaga-aberta/` fora do repositório, com Supabase local e valores de teste. Nenhum serviço remoto foi alterado.

## Máquina
4 vCPU, 15 GB de RAM, Node 22.23, Docker 29.9 (cliente e daemon instalados, daemon parado), Chrome for Testing 158 em `/usr/bin/google-chrome`, `psql` 16. Sem CLI do Supabase.

## Resultado por etapa

| Etapa | Resultado | Tempo |
|---|---|---|
| Daemon do Docker (`dockerd` em segundo plano) | OK | 1 s |
| CLI do Supabase (`npm i -g supabase`, v3.5.0) | OK | 3 s |
| `npm ci` | OK | 15 s |
| `supabase start` completo, rede padrão | **Falhou** (ver abaixo) | 45 s |
| `supabase start` só com o banco (`-x` em tudo e `[auth] enabled=false`) | OK, 21 migrations e seed | 5 s (imagem já baixada; o download de 1,6 GB levou ~40 s) |
| pgTAP com `pg_prove` do apt contra o banco local | OK, 14 arquivos, 1.082 testes | 2 s |
| `supabase start` completo, depois de liberar `pkg-containers.githubusercontent.com` | OK (imagens pelo ghcr.io) | 9 s |
| `supabase test db` | OK, 1.082 testes | 19 s |
| `npm run verify` completo | 1 teste falhou (bomba de data, ver abaixo) | 92 s |
| ↳ typecheck · lint · test:guardrails | OK | 10 · 7 · 13 s |
| ↳ test:unit | 355 de 356 | 63 s |
| ↳ build | OK | 20 s (8 s com cache) |
| ↳ audit | **Falhou**: 1 crítica (`cross-spawn` 7.0.0–7.1.0, só Windows) | 1 s |
| `npm start` + screenshot com `google-chrome --headless=new` | OK | 1 s |

## Erros reais

**1. Imagens do Supabase na rede padrão.** O `supabase start` tenta três registros e todos falharam:
- `public.ecr.aws`: `error from registry: Data limit exceeded` (limite anônimo do ECR para o IP compartilhado) e o host de blobs `d2glxqk2uabbnd.cloudfront.net` recusado pelo proxy.
- `ghcr.io`: o manifesto responde, mas o blob em `pkg-containers.githubusercontent.com` dá `Forbidden (agent proxy: no rule or network setting allows this host)`.
- Docker Hub: `429 Too Many Requests` (limite anônimo por IP). A imagem do Postgres passou numa primeira tentativa; as demais, não.

Correção aplicada: ambiente pessoal **"eventos"** com `pkg-containers.githubusercontent.com` liberado e a variável `SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io` no comando. Com isso o Supabase completo sobe em segundos e não depende de limite anônimo.

**2. `supabase test db` sem a rede liberada.** Precisa da imagem `supabase/pg_prove:3.36`, que bateu nos mesmos bloqueios. Alternativa testada e que funciona: `pg_prove` do apt (`libtap-parser-sourcehandler-pgtap-perl`) apontando para o banco do container.

**3. Testes de unidade e build sem a API.** Sem PostgREST e Kong, 30+ arquivos de teste e o prerender de `/sitemap.xml` falham com `SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY ausente`. Ou seja, só o banco não basta para o `verify`; é preciso a API local. Baixar o binário do PostgREST do GitHub foi bloqueado pela política de segurança da sessão; não insisti.

**4. Bomba de data no Vaga Aberta.** `src/server/auth/auth-units.test.ts > renova depois de 7 dias` assina uma sessão em 01/11/2026 com validade de 30 dias; desde 01/12 ela expira e o teste quebra (`Cannot read properties of null (reading 'issuedAt')`). Não é problema do ambiente. No Eventos, testes com data fixa usam relógio injetado nas duas pontas.

**5. Audit.** O lockfile da referência tem `cross-spawn` vulnerável. No Eventos o lockfile nasce novo e o `audit` fica no `verify`.

## Recomendação
- **Ambiente: "eventos"** (pessoal, já criado e com o repositório associado): rede limitada + gerenciadores de pacote + `pkg-containers.githubusercontent.com`.
- **Supabase completo local**, pelo ghcr.io, como no Vaga Aberta. O PostgreSQL 16 da máquina não serve: as migrations dependem de `auth`, `extensions` e papéis do Supabase.
- **Teste do banco**: `supabase test db`; se a imagem do pg_prove falhar, `pg_prove` do apt (mesmo resultado).
- Docker e Supabase não sobrevivem a uma pausa longa: cada sessão sobe de novo (≈15 s).

### Script de preparo (salvo no ambiente "eventos"; roda em máquina nova)
```bash
#!/bin/bash
set -e
npm i -g supabase
apt-get install -y libtap-parser-sourcehandler-pgtap-perl || (apt-get update -qq && apt-get install -y libtap-parser-sourcehandler-pgtap-perl)
```
Comandos testados nesta sessão; o script em si só se prova numa sessão nova.

### Início de cada sessão (o agente faz, não o Alexandre)
```bash
pgrep dockerd || (dockerd > /tmp/dockerd.log 2>&1 &)
export SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io
supabase start
```
O daemon não pode ir no script de preparo (processo em segundo plano). Quando existir código, isso vira um script do repositório.

## Conectores na sessão (só leitura, nada criado)
- **Supabase:** conectado. Projetos: Producao 01 (`jeesdmfcrmhyufwzwzwt`, us-east-2), Agenda Psi, Visao de Produto. Nenhuma tabela `ev_` no Producao 01.
- **Vercel:** conectado, time "asiqueira1973's projects".
- **Cloudflare:** conectado (API e o servidor antigo "Developer Platform", marcado como obsoleto).
- Também aparece o conector **Vaga Aberta** de produção; não foi usado.
