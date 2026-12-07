-- Check-in (8.7; 11.11, 11.12, 11.26) e código do chat: o mesmo QR lido duas vezes, a 2ª diz
-- "já entrou" com hora e quem fez; QR de outro evento; espera não entra; recepção pode, quem não é
-- membro não pode; desfazer até 24 h; o código do chat vale no check-in e no cancelamento, e
-- "gerar novo ingresso" derruba os dois.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

select public.ev_fn_entra_usuario('sub-adm', 'adm@teste.dev', 'Adm');
select public.ev_fn_entra_usuario('sub-rec', 'rec@teste.dev', 'Rita Recepção');
select public.ev_fn_entra_usuario('sub-fora', 'fora@teste.dev', 'Fora');
create temp table t (k text primary key, v uuid);
insert into t select 'adm', id from public.ev_usuarios where google_sub = 'sub-adm';
insert into t select 'rec', id from public.ev_usuarios where google_sub = 'sub-rec';
insert into t select 'fora', id from public.ev_usuarios where google_sub = 'sub-fora';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Clube', 'clube-porta', 'c@clube.dev', 3));
insert into public.ev_membros (organizacao_id, usuario_id, papel) values ((select v from t where k = 'org'), (select v from t where k = 'rec'), 'recepcao');
create function pg_temp.evento(p_slug text, p_cap int) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'adm'), (select v from t where k = 'org'), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '1 day')::text, 'fim_em', (now() + interval '1 day 2 hours')::text, 'capacidade', p_cap),
    '[]', 'formulario') $$;
insert into t values ('ev', pg_temp.evento('porta-um', 1));
insert into t values ('ev2', pg_temp.evento('porta-dois', 5));
select public.ev_fn_publica_evento((select v from t where k = 'adm'), (select v from t where k = 'org'), (select v from t where k = k2), 'formulario')
  from (values ('ev'), ('ev2')) x(k2);
create function pg_temp.h(s text) returns text language sql as $$ select encode(extensions.digest(s, 'sha256'), 'hex') $$;
create temp table r (k text primary key, inscricao_id uuid, situacao text, posicao int, token text, nova boolean);
create function pg_temp.agente(p_ev text, p_nome text) returns setof r language sql as $$
  select p_nome, * from public.ev_fn_inscrever((select v from t where k = p_ev), null, p_nome, p_nome || '@x.dev', 'agente', '{}', null, 'mcp') $$;
create function pg_temp.porta(p_quem text, p_ev text, p_tok text) returns table (resultado text, inscricao_id uuid, nome text, situacao text, checkin_em timestamptz, checkin_por text)
  language sql as $$ select * from public.ev_fn_checkin((select v from t where k = p_quem), (select v from t where k = p_ev), pg_temp.h(p_tok), null, 'checkin_web') $$;

insert into r select * from pg_temp.agente('ev', 'Ana');
insert into r select * from pg_temp.agente('ev', 'Bia'); -- espera
insert into r select * from pg_temp.agente('ev2', 'Caio');
create temp table tk as select k, token from r;

-- uso único (11.12)
select is((select resultado || ':' || nome from pg_temp.porta('rec', 'ev', (select token from tk where k = 'Ana'))), 'ok:Ana', 'recepção faz o check-in e vê o nome do titular');
select ok((select checkin_em is not null and checkin_por = (select v from t where k = 'rec') from public.ev_inscricoes where id = (select inscricao_id from r where k = 'Ana')), 'grava hora e quem fez');
select is((select resultado || ':' || checkin_por from pg_temp.porta('adm', 'ev', (select token from tk where k = 'Ana'))), 'ja_entrou:Rita Recepção', 'a 2ª leitura diz que já entrou e quem fez');
select ok((select checkin_em is not null from pg_temp.porta('adm', 'ev', (select token from tk where k = 'Ana'))), 'e a hora do primeiro');
select is((select count(*)::int from public.ev_trilha where inscricao_id = (select inscricao_id from r where k = 'Ana') and tipo = 'checkin_feito'), 1, 'uma linha de trilha só');

-- motivos
select is((select resultado from pg_temp.porta('rec', 'ev', (select token from tk where k = 'Caio'))), 'outro_evento', 'QR de outro evento');
select is((select nome from pg_temp.porta('rec', 'ev', (select token from tk where k = 'Caio'))), null, 'sem dizer de quem é');
select is((select resultado || ':' || situacao from public.ev_fn_checkin((select v from t where k = 'rec'), (select v from t where k = 'ev'), null, (select inscricao_id from r where k = 'Bia'), 'mcp')),
  'nao_confirmada:lista_espera', 'espera não entra');
select is((select resultado from pg_temp.porta('rec', 'ev', 'nada')), 'nao_encontrado', 'código desconhecido');
select throws_ok(format('select * from public.ev_fn_checkin(%L, %L, %L, null, %L)', (select v from t where k = 'fora'), (select v from t where k = 'ev'), pg_temp.h('x'), 'mcp'),
  'P0001', 'papel_insuficiente', 'quem não é membro não faz check-in');
select is((select resultado from public.ev_fn_checkin((select v from t where k = 'rec'), (select v from t where k = 'ev2'), null, (select inscricao_id from r where k = 'Caio'), 'mcp')),
  'ok', 'por id (busca por nome)');

-- desfazer (11.26)
select is(public.ev_fn_desfazer_checkin((select v from t where k = 'rec'), (select inscricao_id from r where k = 'Caio'), 'mcp'), 'Caio', 'desfaz');
select throws_ok(format('select public.ev_fn_desfazer_checkin(%L, %L, %L)', (select v from t where k = 'rec'), (select inscricao_id from r where k = 'Caio'), 'mcp'),
  'P0001', 'sem_checkin', 'sem check-in, nada a desfazer');
update public.ev_inscricoes set checkin_em = now() - interval '25 hours' where id = (select inscricao_id from r where k = 'Ana');
select throws_ok(format('select public.ev_fn_desfazer_checkin(%L, %L, %L)', (select v from t where k = 'rec'), (select inscricao_id from r where k = 'Ana'), 'mcp'),
  'P0001', 'desfazer_expirado', 'depois de 24 h não desfaz');

-- código do chat
create temp table ch as select public.ev_fn_ingresso_chat((select inscricao_id from r where k = 'Caio')) as token;
select ok((select length(token) = 43 from ch), 'confirmada ganha código do chat');
select is((select resultado from pg_temp.porta('rec', 'ev2', (select token from ch))), 'ok', 'o código do chat vale no check-in');
select is((select resultado from pg_temp.porta('rec', 'ev2', (select token from tk where k = 'Caio'))), 'ja_entrou', 'e o do e-mail, depois, já entrou');
select is(public.ev_fn_ingresso_chat((select inscricao_id from r where k = 'Bia')) is not null, true, 'espera também ganha (para o link)');
create temp table n as select * from public.ev_fn_novo_ingresso((select inscricao_id from r where k = 'Caio'));
select is((select ingresso_chat_hash from public.ev_inscricoes where id = (select inscricao_id from r where k = 'Caio')), null, 'gerar novo ingresso apaga o código do chat');
select throws_ok(format('select * from public.ev_fn_cancelar_por_ingresso(%L)', pg_temp.h((select token from ch))),
  'P0001', 'nao_encontrado', 'código do chat antigo não cancela');

select * from finish();
rollback;
