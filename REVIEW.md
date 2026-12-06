# Instruções de revisão

## Passes
Faça três passes e marque cada achado com o passe:
- Bugs: transições proibidas da seção 12; capacidade e lista de espera (11.4 a 11.6, 11.18) sob concorrência; check-in de uso único (11.12); fuso do evento; idempotência de e-mail; retenção apagando o que não deve ou mantendo o que deve sair (11.27); relógio injetado nos testes com data.
- Segurança: matriz da seção 5 e separação da 5.1 (participante só vê o que é dele; organizador só a própria organização); guardião na primeira linha; toda consulta com organizacao_id, usuario_id ou hash (service role ignora RLS); papel relido a cada chamada; nenhuma ação D alcançável pelo modelo (11.20); tokens só como hash; CIMD sem SSRF (6.4); Turnstile e limites (11.14, 11.15); texto de terceiros como dado (20.3); nada pessoal em log, trilha ou analytics; segredo nunca no cliente.
- Conformidade: spec.md (épicos, regras sem número inventado, copy em src/lib/copy.ts, números em src/lib/limits.ts), plano em plans/, convenções da seção 18 (banco em português com prefixo ev_, rotinas comentadas com a regra).

## O que é Importante
Importante é o que vende vaga além do limite, deixa um QR valer duas vezes, expõe dado de um participante ou de uma organização a quem não devia, deixa o modelo confirmar uma ação irreversível, cria objeto fora de ev_ no banco compartilhado, guarda dado além do prazo ou viola regra do spec. Estilo e nome são detalhe.

## Limite de detalhes
No máximo cinco detalhes por revisão; resuma o resto como contagem.

## Não reportar
Arquivos gerados (src/server/mcp/ui/generated.ts, src/server/db/types.ts, supabase/schema.sql) e o que o lint e o `verify` já garantem.
