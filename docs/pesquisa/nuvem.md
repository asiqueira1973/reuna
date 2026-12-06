# Claude Code na nuvem

Leitura da documentação em 06/12/2026. Nada foi testado.

- A sessão continua com o computador desligado e aparece no navegador, no app desktop e no celular.
- Máquina aproximada: 4 vCPU, 16 GB de RAM, 30 GB de disco, Ubuntu 24.04. Pausa após alguns minutos sem atividade e pode ser recriada: a conversa volta, processos não.
- Docker vem instalado; não está documentado se o daemon já roda nem se o Supabase completo sobe. PostgreSQL 16 vem instalado e parado. A CLI do Supabase não vem na lista.
- Docker Hub, ghcr.io e public.ecr.aws estão na lista de domínios padrão. supabase.com, api.supabase.com, vercel.com, api.vercel.com e o CDN do Playwright não estão.
- Há Chrome for Testing em `/usr/bin/google-chrome`.
- Script de preparo do ambiente: só entra no cache se terminar em cerca de 5 minutos; o cache expira em cerca de 7 dias.
- Variáveis de ambiente são legíveis por quem usa o ambiente. "Network secrets" anexam a chave fora da máquina, por host.
- Conectores do claude.ai chegam à sessão; servidores MCP locais do Mac, não.
- Valem os arquivos do repositório (`CLAUDE.md`, `.claude/`, `.mcp.json`) em sessão de um repositório só. `~/.claude` não vale. Memória automática: não documentado.
- `gh pr` e `gh issue` são recusados pelo proxy; use `gh api` (REST) ou o botão Create PR. Auto-fix exige o Claude GitHub App no repositório.

Fontes: https://code.claude.com/docs/en/claude-code-on-the-web.md · https://code.claude.com/docs/en/cloud-environments.md · https://code.claude.com/docs/en/web-quickstart.md · https://code.claude.com/docs/en/mcp.md
