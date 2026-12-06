# Prompt para o Claude Design — Eventos

Cole o bloco abaixo no Claude Design. Fonte: `spec.md` v0.1, seções 9, 10, 15 e 16.

```
Desenhe as telas do "Eventos" (nome provisório), um app de eventos gratuitos operado pelo agente de IA
de cada pessoa. Não há painel de administração: quase tudo acontece no chat. Desenhe só as telas abaixo,
em celular (390 px) e desktop (1280 px), em modo claro e escuro.

Direção visual (seção 16 da spec), herdada do Vaga Aberta:
- Tokens: fundo #ffffff / #000000; superfície #f5f5f7 / #1c1c1e; texto #1d1d1f / #f5f5f7; secundário
  #6e6e73 / #98989d; hairline #d2d2d7 / #38383a; destaque #0071e3 / #0a84ff. Raio 22 px em cartões,
  toque mínimo 44 px. Sem sombras nem gradientes.
- Site: títulos em Geist, texto em Inter, réguas em vez de cartões, azul só nos pontos de ação; telas do
  produto recriadas em HTML com dados fictícios dentro de uma moldura de conversa com a IA.
- Páginas de entrada: cartão central, fonte de sistema, botão em pílula azul.
- Status em pílula com fundo a 12%: verde = confirmada/publicado/check-in; laranja = lista de espera/
  pendente; vermelho = cancelado/inválido; cinza = rascunho/encerrado/expirada; roxo = feito por agente.
  Azul nunca é status.

Telas web (seção 10.1):
1. Site "/" — hero com o pedido na conversa ("me inscreve no meetup de IA do dia 20") e o formulário
   de inscrição dentro da moldura do chat; como conectar; para quem organiza; para quem participa.
2. "/docs/conectar" — passos por cliente (Claude, ChatGPT, Grok).
3. "/entrar" e "/oauth/autorizar" — consentimento: domínio do cliente em destaque, duas caixas
   ("Encontrar eventos e gerir minhas inscrições", sempre marcada; "Organizar eventos"), escolher ou criar
   organização. Texto: "Os organizadores veem só o seu nome, e-mail e respostas dos eventos em que você se
   inscrever."
4. "/convite/{token}" — organização, papel, quem convidou, "Entrar com Google para aceitar".
5. "/e/{slug}" — evento: título, data, local ou "Online", vagas restantes, descrição, formulário de
   inscrição (nome, e-mail, até 5 perguntas, anti-robô) e "Inscrever com Google". Estados: aberto, lotado
   com lista de espera, esgotado, inscrições encerradas, cancelado (com motivo).
6. "/confirmar/{token}" — resultado: confirmada, lista de espera (posição), expirado.
7. "/i/{token}" — ingresso: QR grande (mín. 240 px), nome do titular, evento, data, situação em texto
   grande, "Adicionar ao calendário", "Cancelar inscrição". Estados: confirmada, lista de espera, cancelada,
   evento cancelado.
8. "/o/{slug}" — organização e eventos públicos próximos.
9. "/checkin/{evento}" — tela cheia escura com câmera; faixa de resultado grande: verde "Entrada liberada ·
   {nome}", laranja "Este ingresso já entrou às 19:02, registrado por Ana", vermelho "Ingresso de outro
   evento"/"Inválido"; busca por nome no rodapé; contador "52 de 80".
10. "/confirmar-acao/{token}" — resumo da ação ("Cancelar 'Meetup de IA' e avisar 80 inscritos") e
    botão Confirmar.
11. "/privacidade" e "/termos".

Dentro do chat (seção 10.2), seguindo o tema do host, uma coluna, rótulo acima do campo:
- Formulário de inscrição (evento só leitura, nome, e-mail só leitura, perguntas, caixa de consentimento,
  "Confirmar inscrição"); depois do sucesso, trava e mostra o resumo.
- Formulário de evento (título, descrição, formato, local ou link, início, fim, capacidade, lista de
  espera, período de inscrição, visibilidade, perguntas).
- Formulário de mensagem (público, assunto, corpo, botão "Enviar para 80").
- Formulário de cancelar evento (motivo, total afetado, digitar o slug, botão vermelho).
- Cartão de ingresso (QR, evento, data, local, situação em pílula), só exibição.

Fluxo (seção 9.1): organizador cria → publica → compartilha /e/{slug} → inscrições pelo agente e pela
página → lotou e foi para a espera → cancelamento promove o próximo → check-in na porta.
Copy final: use as frases da seção 15 da spec; o que não estiver lá, marque como [placeholder].
```
