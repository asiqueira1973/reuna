-- Decisões (8.9; 5, 7.4, 12, 13.5): cancelar evento (papel, organização, origem, motivo, cancela
-- todas as ativas e devolve quem avisar), remover inscrito (promove a espera, só ativa), excluir
-- organização (só administrador, recusa com evento em andamento) e o pedido por e-mail (papel por
-- ação, uso único, mesmo usuário, prazo).
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

select public.ev_fn_entra_usuario('sub-adm9', 'adm9@teste.dev', 'Adm');
select public.ev_fn_entra_usuario('sub-org9', 'org9@teste.dev', 'Org');
select public.ev_fn_entra_usuario('sub-rec9', 'rec9@teste.dev', 'Rec');
create temp table t (k text primary key, v uuid);
insert into t select 'adm', id from public.ev_usuarios where google_sub = 'sub-adm9';
insert into t select 'orgz', id from public.ev_usuarios where google_sub = 'sub-org9';
insert into t select 'rec', id from public.ev_usuarios where google_sub = 'sub-rec9';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Clube', 'clube-dec', 'c@clube.dev', 3));
insert into t values ('org2', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Outro', 'outro-dec', 'o@clube.dev', 3));
insert into public.ev_membros (organizacao_id, usuario_id, papel) values
  ((select v from t where k = 'org'), (select v from t where k = 'orgz'), 'organizador'),
  ((select v from t where k = 'org'), (select v from t where k = 'rec'), 'recepcao');
create function pg_temp.evento(p_org text, p_slug text) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'adm'), (select v from t where k = p_org), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '1 day')::text, 'fim_em', (now() + interval '1 day 2 hours')::text, 'capacidade', 1),
    '[]', 'formulario') $$;
insert into t values ('evA', pg_temp.evento('org', 'dec-a')), ('evB', pg_temp.evento('org', 'dec-b')), ('evC', pg_temp.evento('org2', 'dec-c'));
select public.ev_fn_publica_evento((select v from t where k = 'adm'), (select v from t where k = o), (select v from t where k = e), 'formulario')
  from (values ('org', 'evA'), ('org', 'evB'), ('org2', 'evC')) x(o, e);
create function pg_temp.insc(p_ev text, p_nome text, p_hash text default null) returns uuid language sql as $$
  select inscricao_id from public.ev_fn_inscrever((select v from t where k = p_ev), null, p_nome, lower(p_nome) || '@x.dev',
    case when p_hash is null then 'agente' else 'pagina' end, '{}', p_hash, case when p_hash is null then 'mcp' else 'pagina' end) $$;
insert into t values ('ana', pg_temp.insc('evA', 'Ana')), ('bia', pg_temp.insc('evA', 'Bia')), ('ze', pg_temp.insc('evA', 'Ze', 'hash-ze')),
  ('caio', pg_temp.insc('evB', 'Caio')), ('duda', pg_temp.insc('evB', 'Duda'));
create function pg_temp.cancelar(p_quem text, p_org text, p_ev text, p_motivo text, p_origem text) returns jsonb language sql as $$
  select public.ev_fn_cancelar_evento((select v from t where k = p_quem), (select v from t where k = p_org), (select v from t where k = p_ev), p_motivo, p_origem) $$;

-- cancelar evento
select throws_ok($$select pg_temp.cancelar('rec', 'org', 'evA', 'Chuva', 'formulario')$$, 'P0001', 'papel_insuficiente', 'recepção não cancela');
select throws_ok($$select pg_temp.cancelar('adm', 'org2', 'evA', 'Chuva', 'formulario')$$, 'P0001', 'nao_encontrado', 'evento de outra organização');
select throws_ok($$select pg_temp.cancelar('orgz', 'org', 'evA', 'Chuva', 'mcp')$$, 'P0001', 'invalid_request', 'o modelo nunca cancela (origem mcp)');
select throws_ok($$select pg_temp.cancelar('orgz', 'org', 'evA', '  ', 'formulario')$$, 'P0001', 'motivo_invalido', 'motivo obrigatório');
create temp table c as select pg_temp.cancelar('orgz', 'org', 'evA', 'Choveu muito.', 'formulario') as r;
select is((select jsonb_array_length(r -> 'afetados') from c), 2, 'avisa confirmada e espera, não a pendente');
select is((select situacao::text || ':' || motivo_cancelamento from public.ev_eventos where id = (select v from t where k = 'evA')), 'cancelado:Choveu muito.', 'evento cancelado com o motivo');
select is((select count(*)::int from public.ev_inscricoes where evento_id = (select v from t where k = 'evA') and (situacao <> 'cancelada' or cancelada_por <> 'evento_cancelado')), 0, 'todas as inscrições canceladas por evento_cancelado');
select is((select dados from public.ev_trilha where evento_id = (select v from t where k = 'evA') and tipo = 'evento_cancelado'), '{"inscricoes_canceladas": 3}'::jsonb, 'trilha com o total, sem o motivo');
select throws_ok($$select pg_temp.cancelar('orgz', 'org', 'evA', 'De novo', 'web')$$, 'P0001', 'evento_nao_cancelavel', 'cancelado não cancela de novo');

-- remover inscrito
create function pg_temp.remover(p_quem text, p_org text, p_insc text) returns setof uuid language sql as $$
  select inscricao_id from public.ev_fn_remover_inscrito((select v from t where k = p_quem), (select v from t where k = p_org), (select v from t where k = p_insc), 'formulario') $$;
select throws_ok($$select pg_temp.remover('rec', 'org', 'caio')$$, 'P0001', 'papel_insuficiente', 'recepção não remove');
select throws_ok($$select pg_temp.remover('adm', 'org2', 'caio')$$, 'P0001', 'nao_encontrado', 'inscrição de outra organização');
select is((select array_agg(x) from pg_temp.remover('orgz', 'org', 'caio') x), array[(select v from t where k = 'duda')], 'remove e a espera sobe');
select is((select situacao::text || ':' || cancelada_por from public.ev_inscricoes where id = (select v from t where k = 'caio')), 'cancelada:organizacao', 'cancelada pela organização');
select throws_ok($$select pg_temp.remover('orgz', 'org', 'caio')$$, 'P0001', 'inscricao_inativa', 'já removida');

-- excluir organização
select throws_ok(format('select public.ev_fn_excluir_organizacao(%L, %L, %L)', (select v from t where k = 'orgz'), (select v from t where k = 'org'), 'formulario'),
  'P0001', 'papel_insuficiente', 'organizador não exclui a organização');
select throws_ok(format('select public.ev_fn_excluir_organizacao(%L, %L, %L)', (select v from t where k = 'adm'), (select v from t where k = 'org2'), 'formulario'),
  'P0001', 'organizacao_com_eventos', 'evento publicado em andamento impede');
select pg_temp.cancelar('adm', 'org2', 'evC', 'Fim do clube.', 'web');
select lives_ok(format('select public.ev_fn_excluir_organizacao(%L, %L, %L)', (select v from t where k = 'adm'), (select v from t where k = 'org2'), 'web'), 'sem evento em andamento, exclui');
select isnt((select excluida_em from public.ev_organizacoes where id = (select v from t where k = 'org2')), null, 'excluida_em gravado');
select throws_ok(format('select public.ev_fn_exige_organizador(%L, %L)', (select v from t where k = 'adm'), (select v from t where k = 'org2')),
  'P0001', 'papel_insuficiente', 'organização excluída perde o acesso na hora');

-- pedido por e-mail (13.5)
create function pg_temp.pedir(p_quem text, p_acao text, p_hash text) returns uuid language sql as $$
  select public.ev_fn_cria_acao_pendente((select v from t where k = p_quem), (select v from t where k = 'org'), p_acao, '{}', 'Resumo', p_hash) $$;
select throws_ok($$select pg_temp.pedir('rec', 'remover_inscrito', 'h0')$$, 'P0001', 'papel_insuficiente', 'recepção não pede decisão');
select throws_ok($$select pg_temp.pedir('orgz', 'excluir_organizacao', 'h0')$$, 'P0001', 'papel_insuficiente', 'excluir a organização exige administrador');
select pg_temp.pedir('orgz', 'cancelar_evento', 'h1');
select throws_ok(format('select * from public.ev_fn_consome_acao_pendente(%L, %L)', (select v from t where k = 'adm'), 'h1'), 'P0001', 'outro_usuario', 'só quem pediu confirma');
select is((select acao from public.ev_fn_consome_acao_pendente((select v from t where k = 'orgz'), 'h1')), 'cancelar_evento', 'confirma uma vez');
select throws_ok(format('select * from public.ev_fn_consome_acao_pendente(%L, %L)', (select v from t where k = 'orgz'), 'h1'), 'P0001', 'acao_usada', 'uso único');
select pg_temp.pedir('orgz', 'remover_inscrito', 'h2');
update public.ev_acoes_pendentes set expira_em = now() - interval '1 second' where token_hash = 'h2';
select throws_ok(format('select * from public.ev_fn_consome_acao_pendente(%L, %L)', (select v from t where k = 'orgz'), 'h2'), 'P0001', 'acao_vencida', 'depois de 15 min, vencido');

select * from finish();
rollback;
