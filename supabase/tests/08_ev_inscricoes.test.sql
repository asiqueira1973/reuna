-- Inscrições (8.5; 7.5, 11.3 a 11.9, 11.18): inscrever confirma até a capacidade e depois põe na
-- espera; duplicada devolve a existente; respostas validadas; cancelar promove na mesma transação;
-- só o dono cancela; situação protegida; aumento de capacidade e expiração promovem; ligação por e-mail.
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

select public.ev_fn_entra_usuario('sub-eva', 'eva@teste.dev', 'Eva');
select public.ev_fn_entra_usuario('sub-ana', 'ana@teste.dev', 'Ana');
select public.ev_fn_entra_usuario('sub-bia', 'bia@teste.dev', 'Bia');
create temp table t (k text primary key, v uuid);
insert into t select 'eva', id from public.ev_usuarios where google_sub = 'sub-eva';
insert into t select 'ana', id from public.ev_usuarios where google_sub = 'sub-ana';
insert into t select 'bia', id from public.ev_usuarios where google_sub = 'sub-bia';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'eva'), 'Clube', 'clube-insc', 'c@clube.dev', 3));
insert into t values ('ev', public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
  jsonb_build_object('slug', 'meetup-insc', 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
    'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
    'inicio_em', (now() + interval '10 days')::text, 'fim_em', (now() + interval '10 days 2 hours')::text, 'capacidade', 2),
  '[{"texto":"Nível","tipo":"escolha_unica","opcoes":["Iniciante","Avançado"],"obrigatoria":true},{"texto":"Vem?","tipo":"sim_nao"}]', 'formulario'));
insert into t select 'p1', id from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and ordem = 1;
insert into t select 'p2', id from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and ordem = 2;
create temp table r (k text primary key, inscricao_id uuid, situacao text, posicao int, token text, nova boolean);
create function pg_temp.resp(n text) returns jsonb language sql as $$
  select jsonb_build_object((select v from t where k = 'p1')::text, n) $$;

-- rascunho não aceita inscrição
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Zé', 'ze@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp') $$,
  'P0001', 'evento_indisponivel', 'rascunho não aceita inscrição');
select public.ev_fn_publica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario');

-- respostas (11.3)
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Zé', 'ze@x.dev', 'agente', '{}', null, 'mcp') $$,
  'P0001', 'resposta_obrigatoria', 'obrigatória faltando');
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Zé', 'ze@x.dev', 'agente', pg_temp.resp('Mestre'), null, 'mcp') $$,
  'P0001', 'resposta_invalida', 'escolha fora das opções');
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Zé', 'ze@x.dev', 'agente',
                    pg_temp.resp('Iniciante') || jsonb_build_object((select v from t where k = 'p2')::text, 'talvez'), null, 'mcp') $$,
  'P0001', 'resposta_invalida', 'sim ou não');

-- capacidade 2: duas confirmadas, depois espera (11.4)
insert into r select 'ana', * from public.ev_fn_inscrever((select v from t where k = 'ev'), (select v from t where k = 'ana'), 'Ana', 'ana@teste.dev', 'agente',
  pg_temp.resp('Iniciante') || jsonb_build_object((select v from t where k = 'p2')::text, 'sim'), null, 'mcp');
insert into r select 'bia', * from public.ev_fn_inscrever((select v from t where k = 'ev'), (select v from t where k = 'bia'), 'Bia', 'bia@teste.dev', 'agente', pg_temp.resp('Avançado'), null, 'mcp');
insert into r select 'caio', * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Caio', 'caio@x.dev', 'agente', pg_temp.resp('Avançado'), null, 'mcp');
insert into r select 'duda', * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Duda', 'duda@x.dev', 'agente', pg_temp.resp('Avançado'), null, 'mcp');
select is((select situacao from r where k = 'ana'), 'confirmada', 'primeira confirmada');
select ok((select length(token) = 43 and nova from r where k = 'ana'), 'confirmada recebe token de 43 caracteres');
select is((select ingresso_token_hash from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')),
  (select encode(extensions.digest(token, 'sha256'), 'hex') from r where k = 'ana'), 'o banco guarda só o SHA-256 do token');
select is((select count(*)::int from public.ev_respostas where inscricao_id = (select inscricao_id from r where k = 'ana')), 2, 'respostas gravadas');
select is((select situacao || ':' || posicao from r where k = 'caio'), 'lista_espera:1', 'terceiro na espera, posição 1');
select is((select situacao || ':' || posicao from r where k = 'duda'), 'lista_espera:2', 'quarto na espera, posição 2');
select ok((select token is null from r where k = 'caio'), 'espera não tem ingresso');
select is((select ator_tipo || '/' || origem from public.ev_trilha where inscricao_id = (select inscricao_id from r where k = 'ana') and tipo = 'inscricao_criada'),
  'agente/mcp', 'trilha com ator agente');

-- duplicada (11.7)
select is((select inscricao_id::text || ':' || nova::text from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Ana', 'ANA@teste.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp')),
  (select inscricao_id::text || ':false' from r where k = 'ana'), 'mesmo e-mail (sem diferenciar maiúsculas) devolve a existente');
select is((select count(*)::int from public.ev_inscricoes where evento_id = (select v from t where k = 'ev')), 4, 'nenhuma linha a mais');

-- situação protegida (7.5)
select throws_ok($$ update public.ev_inscricoes set situacao = 'cancelada' where id = (select inscricao_id from r where k = 'bia') $$,
  'P0001', 'situacao_protegida', 'situação só muda pelas funções');

-- cancelar: só o dono (11.8) e promove (11.5)
select throws_ok($$ select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'bia'), 'participante', (select v from t where k = 'ana'), 'mcp') $$,
  'P0001', 'nao_encontrado', 'outro participante não cancela');
select throws_ok($$ select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'caio'), 'participante', null, 'mcp') $$,
  'P0001', 'nao_encontrado', 'sem usuário não cancela');
create temp table promo as select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'bia'), 'participante', (select v from t where k = 'bia'), 'mcp');
select is((select count(*)::int from promo), 1, 'cancelar uma confirmada promove uma');
select is((select inscricao_id from promo), (select inscricao_id from r where k = 'caio'), 'promove a posição 1');
select is((select situacao::text || ':' || coalesce(posicao_espera::text, '-') from public.ev_inscricoes where id = (select inscricao_id from r where k = 'caio')),
  'confirmada:-', 'promovido vira confirmada sem posição');
select ok((select ingresso_token_hash = encode(extensions.digest((select token from promo), 'sha256'), 'hex') from public.ev_inscricoes where id = (select inscricao_id from r where k = 'caio')),
  'promovido recebe ingresso novo');
select is((select situacao::text || '/' || cancelada_por::text from public.ev_inscricoes where id = (select inscricao_id from r where k = 'bia')), 'cancelada/participante', 'cancelada pelo participante');
select is(public.ev_fn_ocupadas((select v from t where k = 'ev')), 2, 'capacidade não estoura');
select throws_ok($$ select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'bia'), 'participante', (select v from t where k = 'bia'), 'mcp') $$,
  'P0001', 'inscricao_inativa', 'não cancela duas vezes');
select ok(exists (select 1 from public.ev_trilha where inscricao_id = (select inscricao_id from r where k = 'caio') and tipo = 'inscricao_promovida' and ator_tipo = 'sistema'),
  'promoção na trilha');

-- cancelar pela organização: só organizador
select throws_ok($$ select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'duda'), 'organizacao', (select v from t where k = 'ana'), 'mcp') $$,
  'P0001', 'papel_insuficiente', 'quem não é da equipe não cancela pela organização');

-- capacidade aumentada promove (11.18)
select lives_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'),
  jsonb_build_object('slug', 'meetup-insc', 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
    'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
    'inicio_em', (now() + interval '10 days')::text, 'fim_em', (now() + interval '10 days 2 hours')::text, 'capacidade', 3), null, 'formulario') $$, 'aumenta para 3');
select is((select count(*)::int from public.ev_fn_preenche_vagas((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario')),
  1, 'preenche a vaga nova com a espera');
select is((select situacao::text from public.ev_inscricoes where id = (select inscricao_id from r where k = 'duda')), 'confirmada', 'Duda promovida');

-- com gente na espera, quem chega não fura a fila mesmo com vaga sobrando (11.5)
insert into r select 'edu', * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Edu', 'edu@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp');
update public.ev_eventos set capacidade = 4 where id = (select v from t where k = 'ev');
insert into r select 'fe', * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Fe', 'fe@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp');
select is((select situacao from r where k = 'fe'), 'lista_espera', 'vaga sobrando com espera: vai para o fim da fila');
select is((select inscricao_id from public.ev_fn_preenche_vagas((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario')),
  (select inscricao_id from r where k = 'edu'), 'a vaga vai para quem já esperava');

-- período (11.3) e cancelamento depois do fim (11.8)
update public.ev_eventos set inscricoes_fecham_em = now() - interval '1 minute' where id = (select v from t where k = 'ev');
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Gil', 'gil@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp') $$,
  'P0001', 'inscricoes_encerradas', 'depois do fechamento não inscreve');
update public.ev_eventos set inscricoes_fecham_em = null, inscricoes_abrem_em = now() + interval '1 day' where id = (select v from t where k = 'ev');
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Gil', 'gil@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp') $$,
  'P0001', 'inscricoes_ainda_fechadas', 'antes da abertura não inscreve');
update public.ev_eventos set inscricoes_abrem_em = null where id = (select v from t where k = 'ev');
update public.ev_eventos set inicio_em = now() - interval '3 hours', fim_em = now() - interval '1 hour' where id = (select v from t where k = 'ev');
select throws_ok($$ select * from public.ev_fn_cancelar_inscricao((select inscricao_id from r where k = 'ana'), 'participante', (select v from t where k = 'ana'), 'mcp') $$,
  'P0001', 'cancelamento_encerrado', 'depois do fim não cancela');
update public.ev_eventos set inicio_em = now() + interval '10 days', fim_em = now() + interval '10 days 2 hours' where id = (select v from t where k = 'ev');

-- esgotado sem lista de espera
update public.ev_eventos set lista_espera_ativa = false where id = (select v from t where k = 'ev');
select throws_ok($$ select * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, 'Hel', 'hel@x.dev', 'agente', pg_temp.resp('Iniciante'), null, 'mcp') $$,
  'P0001', 'esgotado', 'sem vaga e sem espera: esgotado');

-- ligação por e-mail (11.9)
select public.ev_fn_entra_usuario('sub-caio', 'caio@x.dev', 'Caio');
select is(public.ev_fn_vincula_inscricoes((select id from public.ev_usuarios where google_sub = 'sub-caio')), 1, 'liga a inscrição feita sem conta');

select * from finish();
rollback;
