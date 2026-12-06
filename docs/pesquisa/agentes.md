# Agentes e LLMs

Leitura de documentação em 06/12/2026. Nenhum cliente foi testado. "?" = não confirmado.

| Cliente | MCP remoto próprio | OAuth | Formulários (MCP Apps) | Elicitation | Celular | Plano |
|---|---|---|---|---|---|---|
| Claude | Sim | DCR e CIMD | Sim, inclusive iOS e Android | Formulário e link; no celular ? | Sim | Todos; o gratuito tem 1 conector próprio |
| ChatGPT | Sim, configurado na web | CIMD (preferido) e DCR | Sim | Recomendado na doc; modos ? | Uso depois de conectar ? | Fontes conflitantes: MCP completo em Business, Enterprise e Edu; Pro só leitura |
| Grok | Sim | DCR só em relatos de fórum; CIMD ? | ? | ? | ? | Todos; Business e Enterprise precisam de admin |
| Grok Bot | Sim | DCR, CIMD e cliente estático | Sim, só inline | Formulário e URL | App existe; formulários no celular ? | Planos pagos; Brasil ? |

- **Muse (Meta):** chegou ao Brasil em 03/12/2026. Conector próprio e OAuth só por relatos de terceiros; formulários sem evidência. Existe um programa oficial de conectores com revisão.
- **Claude Duet:** prévia com lista de espera, inclui o Brasil. Usa conectores já configurados no Claude; conector próprio e formulários não documentados.
- **Dots (OpenAI):** identificação provável do "Dotou". Usa plugins compatíveis da conta; MCP próprio e formulários ?. Brasil ?
- **Elicitation no Claude:** há relatos de falhas no modo link. Testar antes de usar em pagamento.
- **Pix por agente:** nenhum padrão aberto utilizável encontrado. Caminho sugerido: cobrança Pix comum, QR e copia e cola no chat com link de reserva, ingresso emitido pelo webhook. Políticas de comércio de cada cliente não foram revisadas.
- **Implicação:** um servidor OAuth 2.1 com CIMD, DCR e PKCE S256, MCP Apps e reserva em texto ou link. Conferir se o código do Vaga Aberta já cobre CIMD.

Fontes: https://claude.com/docs/connectors/building/authentication · https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude · https://claude.com/changelog/mcp-elicitation · https://github.com/anthropics/claude-ai-mcp/issues/153 · https://developers.openai.com/plugins/build/auth · https://developers.openai.com/plugins/build/chatgpt-ui · https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt · https://docs.grok.com/grok/connectors.md · https://docs.grok.com/grok-bot/mcp.md · https://about.fb.com/br/news/2026/12/muse-o-agente-pessoal-de-ia-da-meta-chega-ao-brasil/ · https://platform.muse.ai/docs · https://support.claude.com/en/articles/17631495-get-started-with-claude-duet · https://learn.chatgpt.com/docs/dots · https://github.com/agentic-commerce-protocol/agentic-commerce-protocol/issues/282
