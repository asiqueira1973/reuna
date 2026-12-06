# Briefing

Data: 06/12/2026. Separa o que o Alexandre pediu do que é recomendação ainda aberta a mudança.

## O que o Alexandre pediu
- Um app de eventos parecido com o Sympla, mas primariamente **agent-first**, feito da mesma maneira que o Vaga Aberta.
- Pronto para uso via MCP, com Google OAuth, em agentes pessoais (Muse, Grok Bot, Claude Duet e "Dotou", provavelmente o Dots da OpenAI) e em LLMs (Claude, ChatGPT e Grok).
- Tela de admin só para o necessário. Esgotar a possibilidade de ser 100% headless, como o Vaga Aberta, o CRM Breakcold e o novo HubSpot.
- A linguagem visual do Vaga Aberta no site institucional, no app e no MCP.
- Formulários dentro do chat quando a entrada for determinística (regras, dropdowns etc.).
- Construção toda na nuvem, para acompanhar e decidir de qualquer computador ou do celular.

## Decidido pelo Alexandre em 06/12/2026
1. **Por agora, só eventos gratuitos, sem pagamento.** Nada de cobrança, taxa, Mercado Pago ou Pix no escopo. A pesquisa de pagamentos fica guardada para uma fase futura, sem data.
2. **O agente funciona também para os participantes**, não só para o organizador.
3. **Banco: o mesmo projeto Supabase dos outros apps, "Producao 01"** (`jeesdmfcrmhyufwzwzwt`; a spec do Vaga Aberta o chama pelo nome antigo, "BANCO DE TESTE"). Tabelas e demais objetos levam um prefixo próprio deste sistema.

### Banco compartilhado: como aplicar
- Prefixo escolhido: **`ev_`**, em tabelas, views, funções, enums, triggers, índices e sequências. Livre no schema `public` em 06/12/2026. Outros prefixos de lá: `ag_`, `as_`, `m2_`, `oc_`, `otcb_`, `rs_`; há também objetos sem prefixo. Não toque em nada que não seja `ev_`.
- O projeto tem dados de produção de outros apps. Desenvolvimento e testes rodam em banco local; no remoto só entra migration revisada, pelo `apply_migration`, nunca `supabase db push` nem `db reset`.
- Nenhuma migration no remoto antes de a spec ser aprovada.
- O banco inteiro ocupava 402 MB em 06/12/2026. A spec deve prever retenção e alerta de tamanho.

## Proposta para a primeira versão, a detalhar na spec
- Organizador: criar e publicar evento, lista de inscritos, lista de espera, mensagens e check-in.
- Participante, pelo próprio agente: encontrar o evento, inscrever-se, ver o ingresso com QR code e cancelar. Quem não usa agente faz o mesmo pela página pública.

## O que se espera que precise de navegador
- Login com Google e consentimento do conector.
- Página pública do evento e inscrição, para quem não usa agente.
- Leitura do QR code na entrada com a câmera do celular. Check-in por nome pode ser no chat.

A spec deve justificar cada tela web. Sem justificativa, a função fica no chat.

## Herdar do Vaga Aberta
- "O modelo propõe, a pessoa grava": `abrir_formulario_*` visível ao modelo, `salvar_*` visível só ao formulário, servidor revalida tudo.
- Prévia em texto com confirmação onde o cliente não mostra formulário.
- Next.js, Supabase, Vercel, Resend, R2, OAuth 2.1 próprio com login Google, domínio em `src/server/` com portas MCP e API.
- Visual: seção 16 da spec do Vaga Aberta, `globals.css`, `site.module.css` e `ui/formulario/`.
- Guardrails: hooks, verificador, `REVIEW.md` e `npm run verify`, adaptados a eventos. Regras de recrutamento não se aplicam.

## Decisões de produto em aberto
Nome e domínio · código aberto ou não · instância aberta a qualquer organizador ou por convite · como o participante se identifica pelo agente (login Google) e pela página (com ou sem conta) · catálogo público de eventos ou só link direto · tipos de evento da primeira versão (presencial, online, recorrente).
A spec deve propor um padrão para cada uma e perguntar só o que trava.
