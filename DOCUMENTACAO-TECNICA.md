# Documentação técnica — Reuna

Descreve o sistema como está (spec seção 19). Atualizada no mesmo commit de cada mudança.

## Estado: épico 8.6 (inscrição pela página e ingresso)

### 1. Modelo de dados
Migration `supabase/migrations/20261206230000_ev_fundacao.sql`; espelho em `supabase/schema.sql`. Aplicada no Producao 01 em 07/12/2026 (`apply_migration`, nome `ev_fundacao`). 8.2: `20261207120000_ev_conector.sql` e `20261207130000_ev_conector_ui.sql` (aplicadas no Producao 01 em 07/12/2026). 8.3: `20261207140000_ev_equipe.sql` (aplicada no Producao 01 em 07/12/2026). 8.4: `20261207150000_ev_eventos.sql` e `20261207160000_ev_evento_completo.sql` (aplicadas no Producao 01 em 07/12/2026). 8.5: `20261207170000_ev_inscricoes_fn.sql` e `20261207180000_ev_inscricoes_fila.sql` (aplicadas no Producao 01 em 07/12/2026). 8.6: `20261207190000_ev_inscricoes_pagina.sql` e `20261207200000_ev_inscricoes_reemissao.sql` (aplicadas no Producao 01 em 07/12/2026).

| Tabela | Para quê |
|---|---|
| `ev_usuarios` | quem entrou com Google (`google_sub`, `email` citext, `nome`, `termos_aceitos_em`, `suspenso_em`) |
| `ev_organizacoes` | quem organiza (`nome`, `slug`, `email_contato`, `criada_por`, `excluida_em`) |
| `ev_membros` | pessoa × organização com `papel` (`ev_papel`: administrador, organizador, recepcao); sai por `removido_em` |
| `ev_convites` | convite de equipe, só o hash do token; um pendente por organização e e-mail (`ev_convites_pendente`); vence em 7 dias |
| `ev_notificacoes` | fila de e-mail idempotente pela chave; corpo (`corpo_html`, `corpo_texto`) apagado ao enviar ou na 5ª falha; `situacao` pendente/enviada/falhou |
| `ev_trilha` | quem fez o quê; sem FK, imutável, sem dado pessoal |
| `ev_limites` | contadores anti-abuso (janela fixa; hoje: DCR por IP) |
| `ev_oauth_clientes` | clientes OAuth: `dcr` (registrados pelo `/oauth/registrar`) e `cimd` (documento buscado pela URL do `client_id`, com `buscado_em` e `cache_ate`) |
| `ev_oauth_codigos` | código de autorização (só o hash), 10 min, PKCE; `credencial_id` liga ao token emitido |
| `ev_eventos` | evento: `slug` global, título, descrição (markdown simples), formato, local ou link, início/fim (≤ 3 dias), `fuso`, capacidade, lista de espera, período de inscrição, `visibilidade` (nao_listado/publico), `situacao` (rascunho/publicado/cancelado/encerrado), `busca` (tsvector) |
| `ev_perguntas` | até 5 perguntas ativas por evento (`ordem` única entre as ativas); `arquivada_em` quando mudou tipo/opções com respostas |
| `ev_inscricoes` / `ev_respostas` | inscrição (situação, posição na espera, hash do ingresso, origem) e respostas; uma ativa por e-mail e evento (`ev_inscricoes_ativa`); a situação só muda pelas funções |
| `ev_credenciais` | conexões do conector: token `evm_` (só o sha256), escopos, organização (com `organizar`), `ui_cliente` (o que o cliente disse no `initialize`), `revogada_em` |

### 2. Relacionamentos
`ev_membros` → `ev_organizacoes` (cascade) e `ev_usuarios`; `ev_convites` → `ev_organizacoes` (cascade) e `ev_usuarios`; `ev_organizacoes.criada_por` → `ev_usuarios`. Um vínculo ativo por pessoa e organização. `ev_credenciais` → `ev_usuarios`, `ev_organizacoes` e `ev_oauth_clientes` (cascade); `ev_oauth_codigos` → os mesmos e `ev_credenciais` (set null). `ev_notificacoes` → `ev_organizacoes` (cascade) e `ev_inscricoes` (set null). `ev_eventos` → `ev_organizacoes` (cascade); `ev_perguntas` e `ev_inscricoes` → `ev_eventos` (cascade); `ev_respostas` → inscrição e pergunta (cascade).

### 3. Lógica no banco
| Nome | O que faz |
|---|---|
| `ev_tg_atualizado_em` | mantém `atualizado_em` em usuários e organizações |
| `ev_fn_registra_trilha` | única escrita na trilha |
| `ev_tg_trilha_imutavel` | bloqueia update e delete; a faxina apaga só linhas com mais de 24 meses, com `ev.faxina_trilha = 'on'` |
| `ev_fn_entra_usuario` | login: cria pelo `google_sub` ou atualiza e-mail e nome; recusa `usuario_suspenso` e `email_em_uso` |
| `ev_fn_cria_organizacao` | cria a organização e o administrador; `limite_organizacoes` (ativas), `slug_em_uso`; grava `organizacao_criada` na trilha |
| `ev_fn_cria_codigo_oauth` | grava o código; recusa usuário suspenso/sem Termos e `organizar` sem vínculo ativo |
| `ev_fn_troca_codigo_oauth` | troca código por token numa transação (cliente, `redirect_uri`, validade, PKCE); reuso revoga o token; trilha `conector_conectado` |
| `ev_fn_revoga_credencial` | desconecta uma conexão do próprio usuário; trilha `conector_desconectado` |
| `ev_fn_conta_limite` | conta e diz se está dentro do limite |
| `ev_fn_registra_ui_cliente` | guarda se o cliente da conexão mostra formulários (13.4) |
| `ev_fn_edita_organizacao` | só administrador; `slug_em_uso`; trilha `organizacao_editada` com os campos mudados, ator `agente` se origem `mcp` |
| `ev_fn_exige_administrador` | guarda comum das funções de equipe: `papel_insuficiente` |
| `ev_fn_convida_membro` | só administrador; `ja_membro`; cancela o pendente anterior do mesmo e-mail; `limite_convites` (20); trilha `membro_convidado` |
| `ev_fn_cancela_convite` | só administrador; `convite_invalido`; trilha `convite_cancelado` |
| `ev_fn_aceita_convite` | `convite_invalido`, `convite_vencido`, `convite_outro_email`, `usuario_invalido`; cria o membro; trilha `membro_entrou`; devolve o slug |
| `ev_fn_muda_papel` / `ev_fn_remove_membro` | só administrador; `membro_invalido`; trilha `papel_mudado` / `membro_removido` |
| `ev_fn_ocupadas` / `ev_fn_resumo_eventos` | vagas ocupadas (11.4: confirmadas + pendentes que seguram vaga e ainda estão no prazo; desde o 8.6 a vencida não conta, mesmo antes de virar `expirada`) / contagens por evento |
| `ev_fn_exige_organizador` | guarda das funções de evento: `papel_insuficiente` |
| `ev_fn_salva_evento` | cria rascunho ou edita, com as perguntas (11.25); `slug_evento_em_uso`, `perguntas_demais`, `evento_fechado`, `capacidade_abaixo` (DETAIL = ocupadas), `evento_incompleto` (publicado que ficaria sem descrição, local ou link); trilha `evento_criado`/`evento_editado` |
| `ev_fn_publica_evento` / `ev_fn_despublica_evento` | `evento_nao_rascunho`, `evento_incompleto` (DETAIL = o que falta) / `evento_nao_publicado`, `evento_com_inscricoes`; trilha `evento_publicado`/`evento_despublicado` |
| `ev_fn_novo_token` | token do ingresso: 32 bytes em base64url (43 caracteres) e o SHA-256 em hex, como `hashToken` |
| `ev_fn_inscrever` | trava o evento; `evento_indisponivel`, `inscricoes_ainda_fechadas`, `inscricoes_encerradas`, `resposta_obrigatoria`/`resposta_invalida` (DETAIL = ordem da pergunta), `esgotado`; mesmo e-mail ativo devolve a existente (`nova = false`); com vaga e ninguém na espera, `confirmada` com token; senão `lista_espera` na próxima posição (quem chega nunca passa na frente da fila, mesmo se sobrar vaga antes da promoção); com hash de e-mail, `pendente_email` (usado no 8.6); trilha `inscricao_criada` |
| `ev_fn_cancelar_inscricao` | trava evento e inscrição; participante só a própria (`nao_encontrado`) e só antes do fim, ou depois do início sem check-in (`cancelamento_encerrado`); organização exige organizador; `inscricao_inativa`; promove na mesma transação e devolve os promovidos com o token; trilha `inscricao_cancelada` |
| `ev_fn_promove_espera` | com o evento travado, promove a menor posição enquanto houver vaga; trilha `inscricao_promovida` (ator `sistema`) |
| `ev_fn_preenche_vagas` | depois de aumentar a capacidade de um publicado (11.18): exige organizador e promove |
| `ev_fn_expirar_pendentes` | pendente vencida vira `expirada` e promove (para a faxina do 8.10 e a página do 8.6) |
| `ev_fn_confirmar_email` | clique do link `/confirmar` (8.6): trava evento e inscrição; pendente que segurava a vaga vira `confirmada`; a que não segurava vira `confirmada` se há vaga e ninguém na espera, senão `lista_espera` no fim; espera desligada no meio do caminho: `expirada` (`esgotado`). Toda confirmação ganha token de ingresso (também a espera, para o `/i`). Devolve o resultado (`confirmada`, `lista_espera`, `invalido`, `expirado`, `esgotado`, `evento_indisponivel`) em vez de erro; trilha `email_confirmado` |
| `ev_fn_novo_ingresso` | ingresso novo (8.6): confirmada ou espera (só via `ev_fn_reemite_ingresso`) ganha token novo e `ingresso_versao + 1` (o antigo deixa de valer); pendente no prazo ganha link de confirmação novo, sem mais prazo; trilha `ingresso_reenviado` |
| `ev_fn_pede_reemissao` / `ev_fn_reemite_ingresso` | "Perdi meu ingresso" com confirmação (8.6): o pedido grava só o hash do link `/novo-ingresso` (`reemissao_token_hash`, `reemissao_ate` = 30 min; o pedido novo substitui o anterior; só confirmada ou espera) e não mexe no ingresso / o clique no link, no prazo, apaga o pedido e chama `ev_fn_novo_ingresso`; link usado, vencido ou inexistente devolve nenhuma linha |
| `ev_fn_cancelar_por_ingresso` | cancelar pelo link `/i` (8.6): a mesma regra do participante (11.8), `nao_encontrado` para token trocado, `inscricao_inativa`; promove na mesma transação |
| `ev_fn_vincula_inscricoes` | liga ao usuário as inscrições sem dono com o mesmo e-mail já confirmado (11.9: fora pendente, expirada e cancelada que nunca teve ingresso nem posição); chamada no login e em `minhas_inscricoes` |
| `ev_tg_situacao_inscricao` | recusa mudar `situacao` fora das funções (`situacao_protegida`); as funções ligam `ev.via_funcao` só em volta do próprio update |
| `ev_tg_ultimo_administrador` | `ultimo_administrador` ao rebaixar ou remover o único administrador ativo, com trava |

Toda `ev_*`: RLS ligada, nenhuma política, nada para `anon` e `authenticated`; funções só para `service_role`, `SECURITY INVOKER`, `search_path` vazio (teste `01_ev_rls`).

### 4. Mapa página/rota → tabelas
| Página ou rota | Tabelas |
|---|---|
| `/` | nenhuma |
| `/entrar` | lê `ev_usuarios` (quem está logado) |
| `GET /api/auth/google` | nenhuma (cookie `ev_oauth_google`) |
| `GET /api/auth/google/callback` | `ev_usuarios` por `ev_fn_entra_usuario`; `ev_inscricoes.usuario_id` por `ev_fn_vincula_inscricoes` |
| `POST /sair` | nenhuma (apaga `ev_sessao`) |
| `/.well-known/oauth-authorization-server` e `/oauth-protected-resource` | nenhuma |
| `POST /oauth/registrar` | `ev_limites`, `ev_oauth_clientes` |
| `/oauth/autorizar` | lê `ev_usuarios`, `ev_oauth_clientes` (CIMD: grava o cache), `ev_membros`/`ev_organizacoes` |
| `POST /oauth/autorizar/termos` | `ev_usuarios.termos_aceitos_em` |
| `POST /oauth/autorizar/organizacao` | `ev_organizacoes`, `ev_membros` por `ev_fn_cria_organizacao` |
| `POST /oauth/autorizar/decidir` | `ev_oauth_codigos` por `ev_fn_cria_codigo_oauth` |
| `POST /oauth/token` | `ev_oauth_codigos`, `ev_credenciais`, `ev_trilha` por `ev_fn_troca_codigo_oauth` |
| `/mcp` | `ev_credenciais` (token e `ultimo_uso_em`), `ev_membros`, `ev_organizacoes`; formulários abaixo |
| `/convite/{token}` | lê `ev_convites`, `ev_organizacoes`, `ev_usuarios` |
| `POST /convite/{token}/aceitar` | `ev_usuarios.termos_aceitos_em` (1ª vez); `ev_convites`, `ev_membros`, `ev_trilha` por `ev_fn_aceita_convite` |
| `/convite/aceito` | lê `ev_organizacoes` |
| `/o/{slug}` | lê `ev_organizacoes` e os eventos publicados e públicos que não terminaram |
| `/e/{slug}` | lê `ev_eventos` (menos rascunho), `ev_organizacoes`, `ev_perguntas` e as ocupadas; cache 60 s com a etiqueta `evento:{slug}` |
| `POST /api/publico/eventos/{slug}/inscricoes` | `ev_limites` (IP e e-mail), `ev_inscricoes`, `ev_respostas`, `ev_trilha` por `ev_fn_expirar_pendentes` e `ev_fn_inscrever` (ou `ev_fn_novo_ingresso`, se já inscrito); `ev_notificacoes` |
| `POST /api/publico/eventos/{slug}/reenviar` | `ev_limites`, lê `ev_inscricoes`; `ev_fn_pede_reemissao` (pendente: `ev_fn_novo_ingresso`); `ev_notificacoes` |
| `/novo-ingresso/{token}` / `POST /novo-ingresso/{token}/enviar` | lê `ev_inscricoes` (pelo `reemissao_token_hash`) e `ev_eventos` / `ev_inscricoes`, `ev_trilha` por `ev_fn_reemite_ingresso`; `ev_notificacoes` |
| `/confirmar/{token}` | lê `ev_inscricoes` (pelo `email_token_hash`) e `ev_eventos` |
| `POST /confirmar/{token}/enviar` | `ev_inscricoes`, `ev_trilha` por `ev_fn_confirmar_email` (vencido: `ev_fn_expirar_pendentes`); `ev_notificacoes` |
| `/i/{token}`, `GET /api/ingresso/{token}/ics` e `/qr.svg` | lê `ev_inscricoes` (pelo `ingresso_token_hash`), `ev_eventos`, `ev_organizacoes` |
| `POST /api/ingresso/{token}/cancelar` | `ev_inscricoes`, `ev_trilha` por `ev_fn_cancelar_por_ingresso`; `ev_notificacoes` |
| `/sitemap.xml` / `/robots.txt` | eventos publicados e públicos e suas organizações (cache 1 h, etiqueta `sitemap`) / nenhuma |

### 5. Lógica de cada ação
- **Entrar:** `/entrar` → Google (`openid email profile`, PKCE, `select_account`) → callback confere `state`, valida o `id_token` (assinatura, `aud`, `iss`, `email_verified`), recusa e-mail de `EMAILS_BLOQUEADOS`, chama `ev_fn_entra_usuario`, abre `ev_sessao` (JWT HS256, 30 dias, renovado depois de 7 pelo `src/proxy.ts`) e volta para a rota pedida (lista fechada; senão `/entrar`).
- **Sair:** `POST /sair` com `Origin` do site apaga a sessão.
- **Criar organização** (`src/server/org/organizations.ts`, usada no 8.2): zod `NovaOrganizacao` → `ev_fn_cria_organizacao` com limite 3, ou sem limite para `CRIACAO_ORG_EMAILS`.
- **Conectar (OAuth 2.1):** o cliente acha `/.well-known/*` pelo 401 do `/mcp`; registra-se pelo DCR (20 por IP por hora) ou usa CIMD (até 20 buscas por IP por hora; `src/server/oauth/cimd.ts`: só https/443, sem IP literal, `lookup` próprio que recusa IP não público depois de resolver, 3 s, 16 KB, sem redirect, cache pelo `Cache-Control` até 24 h). `/oauth/autorizar` mostra o domínio do cliente, pede Termos na primeira vez, escopo `participar` fixo e `organizar` opcional com a organização escolhida ou criada ali. Pedido inválido mostra erro e nunca redireciona. `/oauth/token` troca com PKCE S256 e devolve `evm_…` sem validade (vale até ser revogado).
- **`/mcp`** (`src/app/mcp/route.ts`): `requireToken` (`src/server/auth/credential.ts`) relê usuário e vínculo a cada chamada (sem vínculo ativo, `organizar` cai); o servidor é montado por requisição só com as ferramentas permitidas (`src/server/mcp/server.ts`). Ferramentas: `quem_sou_eu`, `buscar_eventos`, `ver_evento`, `minhas_inscricoes` (participante), `listar_equipe` (organizador), `listar_eventos` (recepção); formulários `inscricao` e `cancelar_inscricao` (participante; com prévia), `evento`, `publicar_evento` e `despublicar_evento` (organizador; com prévia), `conexoes` (qualquer usuário; revoga as próprias conexões; sem prévia), `organizacao` (administrador; com prévia) e `equipe` (administrador; sem prévia).
- **Suporte a formulário (13.4):** cada pedido diz `sim`/`nao` pelas capacidades; pedido que não diz usa o que a conexão guardou no `initialize`; sem nada guardado, `nao`.
- **Texto de terceiros (20.3):** nome e descrição da organização saem em `conteudo_de_terceiros` (`quem_sou_eu` e `abrir_formulario_organizacao`, que o formulário junta aos valores), com aviso na descrição da ferramenta.
- **Formulários** (`src/server/mcp/forms/registrar.ts`): `abrir_formulario_*` (modelo, não grava) → `opcoes_*` e `salvar_*` (só o app; `salvar_*` valida com o zod da definição e devolve erro por campo). Cliente sem MCP Apps ganha `registrar_*` (só quando a definição tem prévia): 1ª chamada devolve a prévia e um token HMAC ligado à conexão, à ação e aos dados; a 2ª, com `confirmar: true` e o mesmo token, grava como `agente`/`mcp`.
- **Equipe** (`src/server/org/members.ts`, formulário `src/server/mcp/forms/equipe`): convidar gera token (só o hash no banco), chama `ev_fn_convida_membro` e põe o e-mail `convite_membro` na fila com o link `/convite/{token}`, chave `convite_membro:{id}:{hash16}`, remetente "{organização} via Reuna" e resposta para o contato da organização; reenviar = convidar de novo (o link anterior deixa de valer); cancelar, mudar papel e remover chamam as funções do banco. Membro removido perde `organizar` na chamada seguinte (o guardião relê o vínculo).
- **Convite na web:** `/convite/{token}` exige login (volta pelo `/entrar?volta=`), mostra organização, papel e quem convidou; outro e-mail vê o aviso e "Entrar com outra conta"; na 1ª vez pede os Termos junto. `POST /convite/{token}/aceitar` (Origin do site) → `ev_fn_aceita_convite` → `/convite/aceito?org=`; erro de regra volta com `?erro=`.
- **Fila de e-mail** (`src/server/email/`): `enqueue` grava em `ev_notificacoes` (upsert que ignora chave repetida) e envia depois da resposta (`after`); `deliver` marca `enviada` e apaga o corpo, ou `falhou` com só o código; na 5ª falha também apaga o corpo e desiste. Driver: Resend com `RESEND_API_KEY`; sem ela, fora de produção, `.caixa-de-saida-local/`; em produção sem chave, falha. A retentativa pela faxina entra no 8.10.
- **Eventos** (`src/server/events/`; formulários `src/server/mcp/forms/evento` e `publicacao`): `schema.ts` valida data e hora separadas no fuso do evento (`src/lib/datas.ts`), período de inscrição e perguntas; `events.ts` grava pelas funções do banco (o evento pode ser apontado por id ou slug), mantém as perguntas quando o agente não manda a lista, transforma `capacidade_abaixo` na frase da 15.2 com o número e `evento_incompleto` na lista do checklist, e revalida as etiquetas da página, da organização e do sitemap. `listar_eventos` traz contagens (a recepção vê só publicados e encerrados, seção 5) e o título em `conteudo_de_terceiros`. Prévias sem UI: `registrar_evento`, `registrar_publicar_evento`, `registrar_despublicar_evento`.
- **Página do evento** (`src/app/e/[slug]`): rascunho e inexistente dão 404; não listado e cancelado têm `noindex`; Schema.org `Event` em JSON-LD (com `<` escapado, sem o link online); o botão "Inscrever-se" (ou "Entrar na lista de espera") leva ao formulário da página (8.6) e ao atalho pelo assistente; cancelado, encerrado, fechado, ainda não aberto e esgotado mostram aviso. Descrição em markdown simples renderizado como React (`src/lib/markdown.tsx`).
- **Inscrições** (`src/server/registrations/`; formulários `src/server/mcp/forms/inscricao`): `register` acha o evento (slug, link ou id; não listado só por slug ou link), aplica o limite de 5 por minuto e 20 por dia por usuário (`ev_limites`, ação `inscricao_minuto`/`inscricao_dia`), chama `ev_fn_inscrever` com o e-mail da conta (nunca um parâmetro) e manda a confirmação com o link `/i/{token}` e o `.ics` anexo, ou o aviso de espera com a posição. As respostas vão nos campos fixos `resposta_1` a `resposta_5`, na ordem das perguntas ativas; o rótulo é o texto da pergunta, que também sai em `conteudo_de_terceiros`. Consentimento obrigatório (`consentimento: true`). `cancelRegistration` só acha inscrição do próprio usuário (a de outro dá `inscricao_invalida`), cancela e manda o e-mail de cancelamento e o de promoção a quem subiu. `searchEvents`: publicado + público + fim futuro, texto sem acento na coluna `busca` (websearch, português), cidade, UF, formato, intervalo de datas (horário de Brasília), 20 por página com `proxima_pagina`.
- **Evento publicado editado** (`afterPublishedEdit` em `src/server/registrations/notify.ts`, chamado por `saveEvent`): mudou data, horário, fuso, formato, local ou link → e-mail "O evento mudou" a todos os ativos (chave `evento_alterado:{inscricao}:{atualizado_em}`); capacidade maior → `ev_fn_preenche_vagas` e e-mail de promoção.
- **Inscrição pela página** (`src/server/registrations/pagina.ts`; formulário `src/app/e/[slug]/FormularioInscricao.tsx`): `registerFromPage` valida (zod), confere o Turnstile (`src/server/turnstile.ts`: em produção sem `TURNSTILE_SECRET_KEY`, recusa; fora de produção sem a chave, aceita) e só então conta o limite de 5 por IP a cada 10 min (`inscricao_pagina`, somando inscrição e "Perdi meu ingresso"); valida as respostas às perguntas (antes do limite por e-mail e de olhar se o e-mail já está inscrito, para que resposta inválida volte igual para todos e não gaste o limite); exige evento publicado (`requireEventoPublicado`), expira as pendentes vencidas do evento (e-mail aos promovidos), recusa pelo estado público (fechado, esgotado…) e aplica 3 e-mails por e-mail por hora (`email_confirmacao`, HMAC do e-mail): passado o limite, não grava nem envia, e a resposta é a mesma. Nasce `pendente_email` (o token de confirmação é gerado no servidor, só o hash vai ao banco) e sai o e-mail "falta um passo" com `/confirmar/{token}`. E-mail já inscrito: resposta igual, e os links vão de novo por e-mail (`ev_fn_novo_ingresso`). `/confirmar/{token}` só mostra; o botão faz o POST (leitores de link de e-mail não confirmam por ninguém), que leva a `/i/{token}`. "Perdi meu ingresso" (`resendLinks`): Turnstile, o mesmo limite por IP e o limite por e-mail; resposta sempre `{ ok: true }`. Confirmada ou espera: o e-mail leva o link `/novo-ingresso/{token}` (30 min); o ingresso só troca quando a pessoa clica no botão dessa página (`reissueTicket`, POST com Origin do site), e até lá o antigo continua valendo. Pendente: o link de confirmação novo vai direto. A inscrição pelo assistente (`register`) também expira as pendentes vencidas antes.
- **Ingresso** (`/i/{token}`): `requireInscricaoPorToken` acha a inscrição pelo hash; QR em SVG (`src/server/registrations/qr.ts`, só `EV1:{token}`, 11.11) só na confirmada; espera mostra a posição; link online só confirmada a partir de 1 h antes (11.13); `.ics` (`src/server/registrations/ics.ts`: UID = id da inscrição, instantes em UTC, `SEQUENCE` = minutos de `atualizado_em`; texto escapado e sem caracteres de controle); cancelar com uma etapa de confirmação (`?cancelar=1`) e POST para `/api/ingresso/{token}/cancelar`. `/i`, `/confirmar`, `/novo-ingresso` e `/api/ingresso` levam `Referrer-Policy: same-origin` (com `no-referrer` o navegador manda `Origin: null` no POST do formulário, que a checagem de origem recusa), `X-Robots-Tag: noindex` e `Cache-Control: private, no-store` (`next.config.ts`); a CSP libera script e frame de `challenges.cloudflare.com` para o Turnstile.
- **E-mails de inscrição** (`src/server/email/templates.ts`): falta um passo, confirmação (com `.ics` anexo, coluna `anexo_ics`, apagada com o corpo depois do envio; até o envio, corpo e anexo têm o link com o token em claro, e só o servidor lê a tabela), espera (com o link `/i` para quem veio pela página), pedido de ingresso novo (link `/novo-ingresso`), ingresso novo, promoção (com `.ics`), cancelamento e evento alterado (a confirmada recebe o `.ics` atualizado, sem o link do ingresso), com data por extenso (fuso quando não é o de Brasília) e local ou "Online"; remetente "{organização} via Reuna", resposta para o contato da organização; chaves com um pedaço do hash do token, para que ingresso novo gere e-mail novo.
- Guardião web: `requireUsuario()` e `getCurrentUser()` em `src/server/auth/require-usuario.ts`.

### 6. Divergências em relação ao spec
- Origem `web` na trilha (spec 7.3 atualizada).
- `ev_oauth_clientes.cache_ate` e `ev_oauth_codigos.credencial_id` (spec 7.3 atualizada).
- Papel relido a cada chamada em vez de revogar o token ao mudar (spec 6.3 ajustada).
- Formulários `conexoes` e `organizacao` feitos no 8.2, não no 8.3 (spec 8.2/8.3 atualizada).
- Alerta ao `ADMIN_EMAIL` em `email_em_uso` fica para o 8.10 (a fila já existe).
- Corpo do e-mail apagado ao enviar, não em 30 dias; `corpo_texto`, `remetente_nome` e `reply_to` acrescentados (spec 7.3 atualizada).
- `listar_equipe` entra no 8.3.
- 8.6: `/confirmar/{token}` é uma página com botão (GET mostra, POST confirma), não um GET que confirma, como a 13.1 sugeria: leitores de link dos e-mails corporativos abrem os links sozinhos. Quem entra na espera pela página também recebe o link `/i` (a 6.2 fala só do ingresso), para ver a posição e cancelar sem conta. A inscrição pela página nunca diz se o e-mail já estava inscrito (resposta igual e os links de novo por e-mail). "Perdi meu ingresso" manda um link de confirmação e só troca o token no clique (risco aceito: para pendente, o link de confirmação novo vai direto, e um terceiro que saiba o e-mail pode trocá-lo, dentro do limite de 3 por hora; a futura anonimização precisa limpar `reemissao_token_hash` e `reemissao_ate`) (o banco só tem o hash; trocar na hora deixaria quem sabe o e-mail derrubar o ingresso alheio). `Referrer-Policy: same-origin`, não `no-referrer` como a spec pedia (que quebra o POST dos botões). O cancelamento pelo link é uma função própria, `ev_fn_cancelar_por_ingresso`, para não mexer na `ev_fn_cancelar_inscricao` já em produção. O "evento mudou" leva o `.ics` atualizado sem o link do ingresso (o servidor não tem o token). "Inscrever com Google" na página (opcional na 6.2) fica fora; `ver_ingresso` é do 8.7. Dependência nova: `qrcode`.
- 8.5: as funções rodam como `service_role` (`SECURITY INVOKER`, como todas), não `security definer` como a 7.5 dizia; continua só o servidor chamando. O token do ingresso nasce no banco (`ev_fn_novo_token`), para que o promovido dentro da transação já tenha ingresso. `ev_fn_inscrever` não roda `ev_fn_expirar_pendentes` no começo, como a 7.5 previa: pelo agente nunca nasce pendente; entra com a página (8.6), junto do e-mail aos promovidos por expiração. Assinaturas com a origem da trilha (`p_trilha_origem`) e `ev_fn_preenche_vagas`/`ev_fn_novo_token`/`ev_fn_promove_espera`/`ev_fn_vincula_inscricoes` acrescentadas (spec 7.5 atualizada). O `.ics` na confirmação fica para o 8.6, com a página `/i`.
- 8.5, decisões depois do verificador: (1) o link `/i/{token}` volta também no resumo da inscrição ao agente da própria pessoa (a copy da 15 diz "no seu e-mail e aqui", e `ver_ingresso` fará o mesmo); o banco continua só com o hash, mas o corpo do e-mail fica em `ev_notificacoes` até o envio (padrão da fila). (2) Os resumos de `salvar_*` não levam o título do evento (texto de terceiros, 20.3); no formulário aberto, o título na opção do evento, o texto das perguntas nos rótulos e o nome da organização no consentimento ficam visíveis ao modelo, como no 8.2, e também saem em `conteudo_de_terceiros`. (3) Promover por aumento de capacidade é uma chamada separada depois de salvar; a fila fica justa porque `ev_fn_inscrever` não confirma ninguém enquanto há espera. (4) O limite 11.14 conta pedidos (inclusive repetidos e recusados), não só inscrições novas.
- 8.4: `ev_inscricoes` e `ev_respostas` criadas já no 8.4 (as vagas dependem delas); prévias com o nome de cada formulário (`registrar_publicar_evento`, não `registrar_publicacao`); data e hora em campos separados; `listar_eventos` entra no 8.4; aviso de mudança aos inscritos (11.17) e promoção da espera ao aumentar a capacidade ficam para o 8.5. A descrição usa um renderizador próprio de markdown para React (lista fechada mais estrita que o `sanitize-html` da 20.3: nada de HTML cru). O guardião `requireEventoPublicado` da 5.1 entra com a inscrição pela página (8.6); a leitura de `/e` usa `getPublicEvent`, que filtra igual.

## Guardrails (seção 18.1 e Anexo B)
- Hooks em `.claude/hooks/`, ligados em `.claude/settings.json`.
- `scripts/test-guardrails.sh`: 36 casos, cada violação provocada uma vez.
- `scripts/check-guardrails-diff.sh`: passa os arquivos do repositório pelos hooks (vale mesmo quando a sessão não dispara os hooks).
- `.claude/agents/verifier.md`: verificação de cada épico em contexto limpo.
- `REVIEW.md`: critérios de revisão.

## Ambiente local
- Supabase local: `supabase/config.toml`, project_id `reuna`, portas 5672x.
- `scripts/test-db.mjs`: tenta `supabase test db`; se falhar, usa o `pg_prove` do sistema.
- `scripts/sessao-nuvem.sh`: prepara a sessão na nuvem (sobe o Supabase com até 3 tentativas e aplica migrations pendentes).
- `npm run db:types` / `npm run db:schema`: regeneram `src/server/db/types.ts` e `supabase/schema.sql` do banco local.
