-- Inscritos e mensagens (8.8; 5, 11.16): a equipe adiciona fora do período (confirmada ou espera
-- pela mesma regra de vaga), com a trilha dizendo quem adicionou; recepção e quem é de fora não
-- adicionam; ev_fn_inscrever não aceita 'equipe' por fora; mensagem por público, 6ª em 24 h
-- recusada, sem destinatário recusada, evento de outra organização não encontrado.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select public.ev_fn_entra_usuario('sub-adm8', 'adm8@teste.dev', 'Adm');
select public.ev_fn_entra_usuario('sub-rec8', 'rec8@teste.dev', 'Rec');
create temp table t (k text primary key, v uuid);
insert into t select 'adm', id from public.ev_usuarios where google_sub = 'sub-adm8';
insert into t select 'rec', id from public.ev_usuarios where google_sub = 'sub-rec8';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Clube', 'clube-msg', 'c@clube.dev', 3));
insert into t values ('org2', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Outro', 'outro-msg', 'o@clube.dev', 3));
insert into public.ev_membros (organizacao_id, usuario_id, papel) values ((select v from t where k = 'org'), (select v from t where k = 'rec'), 'recepcao');
create function pg_temp.evento(p_org text, p_slug text, p_cap int) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'adm'), (select v from t where k = p_org), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '1 day')::text, 'fim_em', (now() + interval '1 day 2 hours')::text, 'capacidade', p_cap),
    '[]', 'formulario') $$;
insert into t values ('ev', pg_temp.evento('org', 'msg-um', 1));
insert into t values ('ev2', pg_temp.evento('org2', 'msg-dois', 5));
select public.ev_fn_publica_evento((select v from t where k = 'adm'), (select v from t where k = o), (select v from t where k = e), 'formulario')
  from (values ('org', 'ev'), ('org2', 'ev2')) x(o, e);
-- Inscrições fecham "agora": a página e o agente não entram mais; a equipe sim.
update public.ev_eventos set inscricoes_fecham_em = now() - interval '1 minute' where id = (select v from t where k = 'ev');
create function pg_temp.add(p_quem text, p_ev text, p_nome text) returns table (inscricao_id uuid, situacao text, posicao integer, token text, nova boolean)
  language sql as $$ select * from public.ev_fn_adicionar_inscrito((select v from t where k = p_quem), (select v from t where k = 'org'),
    (select v from t where k = p_ev), p_nome, lower(p_nome) || '@x.dev', '{}', 'formulario') $$;

-- adicionar (5)
select throws_ok(format('select * from public.ev_fn_inscrever(%L, null, %L, %L, %L, %L, null, %L)', (select v from t where k = 'ev'), 'Zé', 'ze@x.dev', 'agente', '{}', 'mcp'),
  'P0001', 'inscricoes_encerradas', 'pelo agente, fora do período, não entra');
create temp table a as select * from pg_temp.add('adm', 'ev', 'Ana');
select is((select situacao || ':' || (token is not null) from a), 'confirmada:true', 'a equipe adiciona fora do período: confirmada com ingresso');
select is((select origem::text from public.ev_inscricoes where id = (select inscricao_id from a)), 'equipe', 'origem equipe');
select is((select ator_usuario_id from public.ev_trilha where inscricao_id = (select inscricao_id from a) and tipo = 'inscricao_criada'),
  (select v from t where k = 'adm'), 'a trilha diz quem adicionou');
select is((select situacao || ':' || posicao from pg_temp.add('adm', 'ev', 'Bia')), 'lista_espera:1', 'sem vaga: espera');
select is((select nova from pg_temp.add('adm', 'ev', 'Ana')), false, 'mesmo e-mail: devolve a existente');
select throws_ok(format('select * from public.ev_fn_adicionar_inscrito(%L, %L, %L, %L, %L, %L, %L)', (select v from t where k = 'rec'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'Caio', 'caio@x.dev', '{}', 'mcp'),
  'P0001', 'papel_insuficiente', 'recepção não adiciona');
select throws_ok(format('select * from public.ev_fn_adicionar_inscrito(%L, %L, %L, %L, %L, %L, %L)', (select v from t where k = 'adm'), (select v from t where k = 'org'), (select v from t where k = 'ev2'), 'Caio', 'caio@x.dev', '{}', 'mcp'),
  'P0001', 'nao_encontrado', 'evento de outra organização');
select throws_ok(format('select * from public.ev_fn_inscrever(%L, null, %L, %L, %L, %L, null, %L)', (select v from t where k = 'ev'), 'Zé', 'ze@x.dev', 'equipe', '{}', 'mcp'),
  'P0001', 'invalid_request', 'origem equipe só pela função da equipe');

-- mensagens (11.16)
create function pg_temp.msg(p_publico text) returns setof uuid language sql as $$
  select (d ->> 'inscricao_id')::uuid
    from pg_catalog.jsonb_array_elements(public.ev_fn_registra_mensagem((select v from t where k = 'adm'), (select v from t where k = 'org'), (select v from t where k = 'ev'),
    p_publico, 'Aviso', 'Chegue cedo.', 'formulario') -> 'destinatarios') as d $$;
select is((select count(*)::int from pg_temp.msg('todos')), 2, 'todos: confirmada e espera');
select is((select count(*)::int from pg_temp.msg('lista_espera')), 1, 'só a espera');
select throws_ok($$select pg_temp.msg('presentes')$$, 'P0001', 'sem_destinatarios', 'ninguém fez check-in ainda');
update public.ev_inscricoes set checkin_em = now() where id = (select inscricao_id from a);
select is((select count(*)::int from pg_temp.msg('presentes')), 1, 'presentes');
select throws_ok($$select pg_temp.msg('ausentes')$$, 'P0001', 'sem_destinatarios', 'ausentes: nenhum confirmado sem check-in');
select is((select count(*)::int from pg_temp.msg('confirmados')), 1, 'confirmados');
select is((select count(*)::int from pg_temp.msg('todos')), 2, '5ª mensagem em 24 h ainda vai');
select throws_ok($$select pg_temp.msg('todos')$$, 'P0001', 'limite_mensagens', 'a 6ª é recusada');
select is((select count(*)::int from public.ev_trilha where evento_id = (select v from t where k = 'ev') and tipo = 'mensagem_enviada'), 5, 'uma linha de trilha por mensagem');

select * from finish();
rollback;
