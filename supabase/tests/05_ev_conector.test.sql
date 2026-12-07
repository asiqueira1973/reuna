-- Conector (6.3, 6.4): código OAuth com PKCE e vínculo, troca de uso único (reuso revoga o
-- token), desconectar só a própria conexão, contador anti-abuso e edição da organização.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

select public.ev_fn_entra_usuario('sub-ana', 'ana@teste.dev', 'Ana');
select public.ev_fn_entra_usuario('sub-beto', 'beto@teste.dev', 'Beto');
update public.ev_usuarios set termos_aceitos_em = now() where google_sub in ('sub-ana', 'sub-beto');
create temp table t (k text primary key, v uuid);
insert into t select 'ana', id from public.ev_usuarios where google_sub = 'sub-ana';
insert into t select 'beto', id from public.ev_usuarios where google_sub = 'sub-beto';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'ana'), 'Clube', 'clube-conector', 'c@clube.dev', 3));
insert into public.ev_oauth_clientes (client_id, tipo, nome, redirect_uris)
values ('cli-teste', 'dcr', 'Claude', array['https://claude.ai/cb']);
insert into t select 'cli', id from public.ev_oauth_clientes where client_id = 'cli-teste';
-- PKCE de teste: challenge de 43 caracteres (o servidor manda o S256 do verifier na troca).
create temp table k (n text primary key, v text);
insert into k values ('ch', repeat('a', 43)), ('ch2', repeat('b', 43));

-- ev_fn_cria_codigo_oauth
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'ana'),
                    null, array['participar'], 'https://outro.site/cb', (select v from k where n = 'ch'), 600) $$,
  'P0001', 'invalid_request', 'redirect_uri fora da lista é recusado');
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'ana'),
                    null, array['participar'], 'https://claude.ai/cb', 'curto', 600) $$,
  'P0001', 'invalid_request', 'code_challenge fora do formato é recusado');
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'ana'),
                    null, array['organizar'], 'https://claude.ai/cb', (select v from k where n = 'ch'), 600) $$,
  'P0001', 'invalid_request', 'sem participar é recusado');
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'ana'),
                    null, array['participar', 'organizar'], 'https://claude.ai/cb', (select v from k where n = 'ch'), 600) $$,
  'P0001', 'invalid_request', 'organizar sem organização é recusado');
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'beto'),
                    (select v from t where k = 'org'), array['participar', 'organizar'], 'https://claude.ai/cb', (select v from k where n = 'ch'), 600) $$,
  'P0001', 'membro_invalido', 'organizar numa organização de que não é membro é recusado');
update public.ev_usuarios set termos_aceitos_em = null where id = (select v from t where k = 'beto');
select throws_ok($$ select public.ev_fn_cria_codigo_oauth('h0', (select v from t where k = 'cli'), (select v from t where k = 'beto'),
                    null, array['participar'], 'https://claude.ai/cb', (select v from k where n = 'ch'), 600) $$,
  'P0001', 'usuario_invalido', 'sem aceitar os Termos não autoriza');
update public.ev_usuarios set termos_aceitos_em = now() where id = (select v from t where k = 'beto');

select lives_ok($$ select public.ev_fn_cria_codigo_oauth('h1', (select v from t where k = 'cli'), (select v from t where k = 'ana'),
                   (select v from t where k = 'org'), array['participar', 'organizar'], 'https://claude.ai/cb', (select v from k where n = 'ch'), 600) $$,
  'membro com organizar cria o código');
select lives_ok($$ select public.ev_fn_cria_codigo_oauth('h2', (select v from t where k = 'cli'), (select v from t where k = 'beto'),
                   null, array['participar'], 'https://claude.ai/cb', (select v from k where n = 'ch2'), 600) $$,
  'qualquer usuário cria o código só com participar');

-- ev_fn_troca_codigo_oauth
select is(public.ev_fn_troca_codigo_oauth('h1', (select v from t where k = 'cli'), 'https://claude.ai/cb', repeat('x', 43), 'tok1', 'evm_'),
  null, 'PKCE que não confere: nada');
select is(public.ev_fn_troca_codigo_oauth('h1', (select v from t where k = 'cli'), 'https://claude.ai/outro', (select v from k where n = 'ch'), 'tok1', 'evm_'),
  null, 'redirect_uri diferente: nada');
insert into t values ('cred1', public.ev_fn_troca_codigo_oauth('h1', (select v from t where k = 'cli'), 'https://claude.ai/cb', (select v from k where n = 'ch'), 'tok1', 'evm_'));
select isnt((select v from t where k = 'cred1'), null, 'troca certa devolve a credencial');
select is((select organizacao_id from public.ev_credenciais where id = (select v from t where k = 'cred1')),
  (select v from t where k = 'org'), 'a credencial guarda a organização do organizar');
select is((select count(*)::int from public.ev_trilha where tipo = 'conector_conectado'
           and dados->>'credencial_id' = (select v from t where k = 'cred1')::text), 1, 'conexão vai para a trilha');
select is(public.ev_fn_troca_codigo_oauth('h1', (select v from t where k = 'cli'), 'https://claude.ai/cb', (select v from k where n = 'ch'), 'tok1b', 'evm_'),
  null, 'código reutilizado: nada');
select isnt((select revogada_em from public.ev_credenciais where id = (select v from t where k = 'cred1')), null,
  'e o token emitido com ele é revogado');
update public.ev_oauth_codigos set expira_em = now() - interval '1 second' where codigo_hash = 'h2';
select is(public.ev_fn_troca_codigo_oauth('h2', (select v from t where k = 'cli'), 'https://claude.ai/cb', (select v from k where n = 'ch2'), 'tok2', 'evm_'),
  null, 'código vencido: nada');

-- ev_fn_revoga_credencial
insert into public.ev_credenciais (valor_hash, prefixo, usuario_id, cliente_id, escopos)
values ('tok3', 'evm_', (select v from t where k = 'beto'), (select v from t where k = 'cli'), array['participar']);
select throws_ok($$ select public.ev_fn_revoga_credencial((select v from t where k = 'ana'),
                    (select id from public.ev_credenciais where valor_hash = 'tok3')) $$,
  'P0001', 'nao_encontrado', 'não revoga a conexão de outra pessoa');
select lives_ok($$ select public.ev_fn_revoga_credencial((select v from t where k = 'beto'),
                   (select id from public.ev_credenciais where valor_hash = 'tok3')) $$, 'revoga a própria conexão');

-- ev_fn_conta_limite
select is(array[public.ev_fn_conta_limite('ip:x', 'teste', 3600, 2), public.ev_fn_conta_limite('ip:x', 'teste', 3600, 2),
                public.ev_fn_conta_limite('ip:x', 'teste', 3600, 2)], array[true, true, false],
  'a terceira ação na janela passa do limite de 2');

-- ev_fn_edita_organizacao
insert into public.ev_membros (organizacao_id, usuario_id, papel)
values ((select v from t where k = 'org'), (select v from t where k = 'beto'), 'organizador');
select throws_ok($$ select public.ev_fn_edita_organizacao((select v from t where k = 'beto'), (select v from t where k = 'org'),
                    'Novo', 'clube-conector', 'c@clube.dev', null, 'formulario') $$,
  'P0001', 'papel_insuficiente', 'organizador não edita a organização');
select public.ev_fn_cria_organizacao((select v from t where k = 'beto'), 'Outra', 'outra-org', 'o@o.dev', 3);
select throws_ok($$ select public.ev_fn_edita_organizacao((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    'Clube', 'outra-org', 'c@clube.dev', null, 'formulario') $$,
  'P0001', 'slug_em_uso', 'endereço de outra organização é recusado');
select public.ev_fn_edita_organizacao((select v from t where k = 'ana'), (select v from t where k = 'org'),
  'Clube de IA', 'clube-conector', 'novo@clube.dev', 'Encontros mensais', 'mcp');
select is((select dados from public.ev_trilha where tipo = 'organizacao_editada' and organizacao_id = (select v from t where k = 'org')),
  '{"campos": ["nome", "email_contato", "descricao"]}'::jsonb, 'a trilha leva só os nomes dos campos que mudaram');
select is((select ator_tipo || '/' || origem from public.ev_trilha where tipo = 'organizacao_editada'
           and organizacao_id = (select v from t where k = 'org')), 'agente/mcp', 'pela prévia, a trilha marca o agente');

-- ev_fn_registra_ui_cliente (13.4)
select lives_ok($$ select public.ev_fn_registra_ui_cliente((select id from public.ev_credenciais where valor_hash = 'tok3'), 'sim') $$,
  'grava o que o cliente disse');
select throws_ok($$ select public.ev_fn_registra_ui_cliente((select id from public.ev_credenciais where valor_hash = 'tok3'), 'talvez') $$,
  'P0001', 'invalid_request', 'só sim ou nao');
select throws_ok($$ update public.ev_credenciais set ui_cliente = 'x' where valor_hash = 'tok3' $$,
  '23514', null, 'a coluna só aceita sim ou nao');

select * from finish();
rollback;
