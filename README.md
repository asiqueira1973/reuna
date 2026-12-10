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

## Banco
Supabase "Producao 01", compartilhado com outros apps: todo objeto leva o prefixo `ev_`. Localmente, migrations em `supabase/migrations/`; no remoto, só por `apply_migration` com o ok do responsável.

## Documentos
- [spec.md](spec.md) — especificação
- [DOCUMENTACAO-TECNICA.md](DOCUMENTACAO-TECNICA.md) — como o sistema ficou
- [docs/ambiente-nuvem.md](docs/ambiente-nuvem.md) — teste do ambiente da nuvem
- [docs/teste-clientes.md](docs/teste-clientes.md) — roteiro do teste em cada IA (matriz 17.1)
- [plans/](plans) — plano de cada épico

Licença: MIT.
