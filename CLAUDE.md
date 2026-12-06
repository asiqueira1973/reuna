# CLAUDE.md — Reuna

Leia `docs/briefing.md` antes de qualquer coisa. Quando existir, `spec.md` passa a ser a fonte única de verdade.

## Etapa atual
Spec v0.2 aprovada. Implementação por épicos (seção 8), um plano em `plans/` por épico, `verifier` ao fim de cada um. 8.0 (guardrails e esqueleto) feito.

## Comandos
- Início de sessão na nuvem: `./scripts/sessao-nuvem.sh` (saudável: `sessao-nuvem: pronto em 8 s.`).
- `npm run verify` (saudável: `guardrails: 35 de 35 casos ok`, `Result: PASS`, `Tests 4 passed`, `found 0 vulnerabilities`).
- Hooks em `.claude/hooks/` barram strings de comando remoto mesmo dentro de texto: para escrever um arquivo que as contenha, use a ferramenta Write.

## Como trabalhar com o Alexandre
- Responda em português do Brasil, em linguagem simples. Alexandre acompanha de dois computadores e do celular: mensagens curtas, com a decisão pedida em destaque.
- Decisão técnica é sua: escolha, registre e explique em uma ou duas linhas. Pergunte só o que muda produto ou negócio.
- Nunca peça para rodar comando no terminal. Peça só o que exige um clique num painel web ou uma decisão.
- Nada pode depender do Mac dele. O que precisar durar fica neste repositório, com commit e push. A máquina da nuvem pode ser descartada.
- Nunca grave segredo no repositório nem peça para colar segredo no chat.
- Comprar domínio, criar recurso pago, publicar em produção e tornar o repositório público: só com o ok dele.

## Referência
O Vaga Aberta (asiqueira1973/contrata, privado) é o projeto de referência; a cópia local saiu no 8.0. Para consultar, anexe o repositório à sessão. Não rode nada que aponte para a produção dele.
