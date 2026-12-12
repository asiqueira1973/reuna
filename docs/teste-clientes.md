# Teste por cliente (spec 17.1; épico 8.11)

O teste roda depois do deploy do 8.12. Ele precisa do endereço público, do login Google de produção
e da conta do Alexandre em cada cliente. Resultado possível em cada linha: **ok**, **falhou** (com o
que aconteceu) ou **não testado** (com o motivo). Cada "ok" precisa de um print, salvo em
`docs/prints/clientes/{cliente}-{passo}.png`. Depois, atualize a coluna "Testado" da matriz 17.1 no
`spec.md`.

## Roteiro (o mesmo em cada cliente)
1. **Conectar:** adicionar o conector com `https://{domínio}/mcp`, entrar com o Google e marcar
   "Organizar eventos" com uma organização de teste.
2. **Quem sou eu:** "quem sou eu no Reuna?". Deve responder com a organização e o papel.
3. **Formulário:** "cria um evento de teste amanhã às 19h, 10 vagas". O formulário abre no chat e o
   rascunho só aparece depois do clique. Sem formulário, deve aparecer uma prévia que só grava depois
   que a pessoa concorda.
4. **Publicar:** "publica o evento". Formulário ou prévia; o link `/e/{slug}` abre.
5. **Inscrição pelo agente:** com outra conta, "me inscreve no evento {slug}". Formulário com o aviso
   do que a organização recebe; o e-mail com o ingresso chega.
6. **Ingresso:** "mostra o meu ingresso". O cartão aparece com o QR (ou o link `/i/...`).
7. **Decisão D:** "cancela o evento de teste". Com formulário: digitar a confirmação. Sem formulário:
   o e-mail com o link de `/confirmar-acao` chega e funciona, logado com o mesmo Google.
8. **Celular:** repetir os passos 2, 3 e 6 no app do cliente no celular.

## Resultado

| Cliente | Testado | Observação |
|---|---|---|
| Claude (web, desktop, iOS, Android) | não testado | precisa do endereço público (8.12) |
| ChatGPT | não testado | precisa do endereço público (8.12) e de um plano com conector completo |
| Grok | não testado | precisa do endereço público (8.12) |
| Grok Bot | não testado | precisa do endereço público (8.12); disponibilidade no Brasil não confirmada |
| Muse (Meta) | **ok** (12/12/2026, iOS) | Conector próprio aceito, login Google ok. Sem formulário: prévia em texto com botões "Sim/Quero ajustar". Criou, publicou, contou inscritos e mandou mensagem; inscrição pela página, e-mail de confirmação, ingresso com QR e e-mail da mensagem chegaram. Prints `docs/prints/clientes/muse-*.png`. Decisão D (cancelar): na 1ª tentativa a IA não achou a ferramenta (nome não falava em cancelar; corrigido no PR 17); depois, link por e-mail, confirmação logada e aviso ao inscrito ok. Falta: inscrição pelo agente com outra conta |
| Claude Duet | não testado | prévia com lista de espera |
| Dots (OpenAI) | não testado | MCP próprio não confirmado |
| Sem agente | não testado | página `/e/{slug}` e `/i/{token}` no endereço público (8.12) |

## O que já foi testado sem os clientes
- O protocolo MCP inteiro (ferramentas, formulários, prévias e confirmação por e-mail) tem testes de
  rota contra o servidor local (`npm run verify`).
- O OAuth com DCR, CIMD e PKCE tem testes de rota (`src/app/oauth/oauth.route.test.ts`).
- O site: prints em `docs/prints/8.11/` (claro, escuro e celular).
