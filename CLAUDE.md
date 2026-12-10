# CLAUDE.md — Reuna

Leia `docs/briefing.md` antes de qualquer coisa. Quando existir, `spec.md` passa a ser a fonte única de verdade.

## Etapa atual
Spec v0.2 aprovada. Implementação por épicos (seção 8), um plano em `plans/` por épico, `verifier` ao fim de cada um. 8.0 e 8.1 feitos (migration `ev_fundacao` aplicada no Producao 01 em 07/12/2026). 8.2 feito (migrations `ev_conector` e `ev_conector_ui` aplicadas no Producao 01 em 07/12/2026). 8.3 feito (migration `ev_equipe` aplicada no Producao 01 em 07/12/2026). 8.4 feito (migrations `ev_eventos` e `ev_evento_completo` aplicadas no Producao 01 em 07/12/2026). 8.5 feito (migrations `ev_inscricoes_fn` e `ev_inscricoes_fila` aplicadas no Producao 01 em 07/12/2026). 8.6 feito (migrations `ev_inscricoes_pagina` e `ev_inscricoes_reemissao` aplicadas no Producao 01 em 07/12/2026). 8.7 feito (migration `ev_checkin` aplicada no Producao 01 em 08/12/2026). 8.8 feito (migrations `ev_inscritos_mensagens` e `ev_mensagens_destinatarios` aplicadas no Producao 01 em 08/12/2026). 8.9 feito (migration `ev_decisoes` aplicada no Producao 01 em 08/12/2026). 8.10 feito (migrations `ev_lgpd` e `ev_lgpd_ajustes` aplicadas no Producao 01 em 08/12/2026). 8.11 feito (sem migration; teste por cliente fica para depois do deploy). Em andamento: 8.12.

## Comandos
- Início de sessão na nuvem: `./scripts/sessao-nuvem.sh` (saudável: `sessao-nuvem: pronto em 4 s.`).
- `npm run verify` (saudável: `guardrails: 41 de 41 casos ok`, `Result: PASS`, `Tests 196 passed`, `found 0 vulnerabilities`).
- Depois de mudar o banco local: `npm run db:types` e `npm run db:schema`.
- A API do banco devolve no máximo 1000 linhas por pedido (`max_rows`): lista sem limite pagina com `.range`; função que devolve muitas linhas devolve uma linha jsonb.
- Hooks em `.claude/hooks/` barram strings de comando remoto mesmo dentro de texto: para escrever um arquivo que as contenha, use a ferramenta Write.

## Como trabalhar com o Alexandre
- Responda em português do Brasil, em linguagem simples. Alexandre acompanha de dois computadores e do celular: mensagens curtas, com a decisão pedida em destaque.
- Decisão técnica é sua: escolha, registre e explique em uma ou duas linhas. Pergunte só o que muda produto ou negócio.
- Nunca peça para rodar comando no terminal. Peça só o que exige um clique num painel web ou uma decisão.
- Nada pode depender do Mac dele. O que precisar durar fica neste repositório, com commit e push. A máquina da nuvem pode ser descartada.
- Nunca grave segredo no repositório nem peça para colar segredo no chat.
- Comprar domínio, criar recurso pago, publicar em produção e tornar o repositório público: só com o ok dele.

## Referência
O Vaga Aberta (asiqueira1973/contrata, público) é o projeto de referência; a cópia local saiu no 8.0. Para consultar, clone-o fora deste repositório (só leitura). Não rode nada que aponte para a produção dele.
