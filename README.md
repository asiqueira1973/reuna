# Reuna

Eventos gratuitos operados pelo agente de IA de cada pessoa, via MCP. Quem organiza cria, publica e faz check-in pelo chat; quem participa se inscreve pelo chat ou pela página do evento. Domínio: `reuna.app.br`.

A fonte única de verdade é o [spec.md](spec.md). Estado: épico 8.1 (banco, login com Google e organização) no banco local.

## Rodar na nuvem (Claude Code)
Ambiente "eventos" (Docker, Supabase CLI e pg_prove já instalados pelo setup). No início da sessão:

```bash
./scripts/sessao-nuvem.sh
```

Sobe o Docker e o Supabase local (API em 56721, banco em 56722), cria `.env.local` de teste e instala dependências. Depois:

```bash
npm run verify
```

## Comandos
| Comando | O que faz |
|---|---|
| `npm run dev` | site em http://localhost:3060 |
| `npm run verify` | typecheck, lint, guardrails, pgTAP, vitest, build e audit |
| `npm run test:guardrails` | provoca cada hook de `.claude/hooks/` e passa o repositório por eles |
| `npm run test:db` | pgTAP em `supabase/tests/` contra o Supabase local |

## Variáveis de ambiente
Lista em [.env.example](.env.example) (seção 18 do spec). Segredos reais só na Vercel. `OPERADOR_NOME` e `OPERADOR_CONTATO` aparecem no rodapé e nas páginas de privacidade e termos; sem eles, as legais avisam que são modelo.

## Google Cloud (login)
Escopos só `openid email profile` (não sensíveis, sem verificação do Google), num projeto próprio "Reuna" para a tela de consentimento mostrar o nome certo. Mesmo caminho do Assina e do Reunião.
1. Google Auth Platform → **Branding**: nome `Reuna`, e-mail de suporte de quem hospeda, sem logo (logo pede verificação). Página inicial `https://reuna.app.br`, privacidade `https://reuna.app.br/privacidade`, termos `https://reuna.app.br/termos`, domínio autorizado `reuna.app.br`.
2. **Audience**: Externo → **Publish app** ("In production").
3. **Data Access**: só `openid`, `.../auth/userinfo.email` e `.../auth/userinfo.profile`.
4. **Clients → Create client** → Aplicativo da Web, nome `Reuna web`. Origens: `http://localhost:3060` e `https://reuna.app.br`. Redirecionamento: `http://localhost:3060/api/auth/google/callback` e `https://reuna.app.br/api/auth/google/callback`.
5. ID e chave secreta direto na Vercel (Sensitive, Production): `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.

## Resend e DNS (e-mails)
1. resend.com → **Domains → Add domain** → `reuna.app.br`, região São Paulo (`sa-east-1`).
2. No DNS do registro.br, os registros que o Resend mostrar: SPF (`MX` e `TXT` no subdomínio `send`), DKIM (`TXT` em `resend._domainkey`) e DMARC (`TXT` em `_dmarc`, `v=DMARC1; p=none; rua=mailto:` + contato de quem hospeda; depois de semanas sem falha, `p=quarantine`).
3. Esperar **Verified** (se demorar, clicar em verificar: no Assina o primeiro envio falhou com `resend_403` porque a verificação nunca tinha sido disparada).
4. **API Keys → Create API key**, **Sending access** restrita ao domínio → `RESEND_API_KEY` na Vercel; `EMAIL_REMETENTE=nao-responda@reuna.app.br`.
5. Conferir no Gmail, em "Mostrar original", SPF, DKIM e DMARC como `PASS`. O plano grátis manda 100 e-mails por dia (pergunta 25.6).

## Banco
Supabase "Producao 01", compartilhado com outros apps: todo objeto leva o prefixo `ev_`. Localmente, migrations em `supabase/migrations/`; no remoto, só por `apply_migration` com o ok do responsável.

## Documentos
- [spec.md](spec.md) — especificação
- [DOCUMENTACAO-TECNICA.md](DOCUMENTACAO-TECNICA.md) — como o sistema ficou
- [docs/ambiente-nuvem.md](docs/ambiente-nuvem.md) — teste do ambiente da nuvem
- [docs/teste-clientes.md](docs/teste-clientes.md) — roteiro do teste em cada IA (matriz 17.1)
- [plans/](plans) — plano de cada épico

Licença: MIT.
