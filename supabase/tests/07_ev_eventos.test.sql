-- Eventos (8.4; 7.3, 11.2, 11.4, 11.18, 11.25, 12): criar e editar com perguntas, capacidade não
-- abaixo das ocupadas, publicar só completo e despublicar só sem inscrições, papel mínimo.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

select public.ev_fn_entra_usuario('sub-eva', 'eva@teste.dev', 'Eva');
select public.ev_fn_entra_usuario('sub-rui', 'rui@teste.dev', 'Rui');
create temp table t (k text primary key, v uuid);
insert into t select 'eva', id from public.ev_usuarios where google_sub = 'sub-eva';
insert into t select 'rui', id from public.ev_usuarios where google_sub = 'sub-rui';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'eva'), 'Clube', 'clube-eventos', 'c@clube.dev', 3));
insert into public.ev_membros (organizacao_id, usuario_id, papel) values ((select v from t where k = 'org'), (select v from t where k = 'rui'), 'recepcao');

create temp table d (k text primary key, v jsonb);
insert into d values ('base', jsonb_build_object('slug', 'meetup-ia', 'titulo', 'Meetup de IA', 'descricao', '', 'formato', 'presencial',
  'inicio_em', (now() + interval '10 days')::text, 'fim_em', (now() + interval '10 days 2 hours')::text, 'capacidade', 3));
insert into d values ('perguntas', '[{"texto":"Empresa","tipo":"texto_curto"},{"texto":"Nível","tipo":"escolha_unica","opcoes":["Iniciante","Avançado"],"obrigatoria":true}]');

-- criar
insert into t values ('ev', public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
  (select v from d where k = 'base'), (select v from d where k = 'perguntas'), 'formulario'));
select is((select situacao::text || '/' || visibilidade::text from public.ev_eventos where id = (select v from t where k = 'ev')),
  'rascunho/nao_listado', 'nasce rascunho e não listado (24.5)');
select is((select count(*)::int from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and arquivada_em is null), 2, 'duas perguntas');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'rui'), (select v from t where k = 'org'), null,
                    (select v from d where k = 'base') || '{"slug":"outro-slug"}', '[]', 'formulario') $$, 'P0001', 'papel_insuficiente', 'recepção não cria evento');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
                    (select v from d where k = 'base'), '[]', 'formulario') $$, 'P0001', 'slug_evento_em_uso', 'slug de evento é único');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
                    (select v from d where k = 'base') || jsonb_build_object('slug', 'longo-demais', 'fim_em', (now() + interval '14 days')::text), '[]', 'formulario') $$,
  '23514', null, 'evento dura no máximo 3 dias');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
                    (select v from d where k = 'base') || '{"slug":"seis-perguntas"}',
                    '[{"texto":"a","tipo":"sim_nao"},{"texto":"b","tipo":"sim_nao"},{"texto":"c","tipo":"sim_nao"},{"texto":"d","tipo":"sim_nao"},{"texto":"e","tipo":"sim_nao"},{"texto":"f","tipo":"sim_nao"}]',
                    'formulario') $$, 'P0001', 'perguntas_demais', 'no máximo 5 perguntas');

-- publicar
select throws_ok($$ select public.ev_fn_publica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario') $$,
  'P0001', 'evento_incompleto', 'sem descrição e sem local não publica (11.2)');
select lives_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'),
                   (select v from d where k = 'base') || '{"descricao":"Conversa sobre IA.","local_nome":"Sala 1","cidade":"Curitiba","uf":"PR"}',
                   (select v from d where k = 'perguntas'), 'formulario') $$, 'completa os dados');
select lives_ok($$ select public.ev_fn_publica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'mcp') $$, 'publica');
select ok((select situacao = 'publicado' and publicado_em is not null from public.ev_eventos where id = (select v from t where k = 'ev')), 'publicado com data');
select is((select ator_tipo from public.ev_trilha where evento_id = (select v from t where k = 'ev') and tipo = 'evento_publicado'), 'agente', 'pela prévia, o ator é o agente');
select throws_ok($$ select public.ev_fn_publica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario') $$,
  'P0001', 'evento_nao_rascunho', 'não publica duas vezes');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'),
                    (select v from d where k = 'base') || '{"local_nome":"Sala 1","cidade":"Curitiba","uf":"PR"}',
                    (select v from d where k = 'perguntas'), 'formulario') $$, 'P0001', 'evento_incompleto', 'publicado não fica sem descrição (11.2)');

-- capacidade (11.18)
insert into public.ev_inscricoes (evento_id, nome, email, situacao, origem) values
  ((select v from t where k = 'ev'), 'Ana', 'ana@x.dev', 'confirmada', 'agente'),
  ((select v from t where k = 'ev'), 'Bia', 'bia@x.dev', 'confirmada', 'agente');
insert into public.ev_inscricoes (evento_id, nome, email, situacao, origem, segura_vaga, pendente_ate) values
  ((select v from t where k = 'ev'), 'Caio', 'caio@x.dev', 'pendente_email', 'pagina', true, now() + interval '30 minutes'),
  ((select v from t where k = 'ev'), 'Duda', 'duda@x.dev', 'pendente_email', 'pagina', false, now() + interval '30 minutes');
select is(public.ev_fn_ocupadas((select v from t where k = 'ev')), 3, 'ocupadas = confirmadas + pendentes que seguram vaga (11.4)');
select throws_ok($$ select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'),
                    (select v from d where k = 'base') || '{"descricao":"x","local_nome":"Sala 1","cidade":"Curitiba","uf":"PR","capacidade":2}',
                    (select v from d where k = 'perguntas'), 'formulario') $$, 'P0001', 'capacidade_abaixo', 'capacidade abaixo das ocupadas é recusada');
select throws_ok($$ select public.ev_fn_despublica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario') $$,
  'P0001', 'evento_com_inscricoes', 'com inscrições, não despublica');

-- perguntas com resposta (11.25)
insert into public.ev_respostas select i.id, p.id, 'Iniciante' from public.ev_inscricoes i, public.ev_perguntas p
 where i.email = 'ana@x.dev' and p.evento_id = (select v from t where k = 'ev') and p.ordem = 2 and p.arquivada_em is null;
insert into t select 'p2', id from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and ordem = 2 and arquivada_em is null;
insert into t select 'p1', id from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and ordem = 1 and arquivada_em is null;
-- troca a ordem e muda o texto da que tem resposta: mantém o id
select lives_ok(format($$ select public.ev_fn_salva_evento(%L, %L, %L,
    (select v from d where k = 'base') || '{"descricao":"x","local_nome":"Sala 1","cidade":"Curitiba","uf":"PR"}',
    '[{"id":"%s","texto":"Seu nível","tipo":"escolha_unica","opcoes":["Iniciante","Avançado"]},{"id":"%s","texto":"Empresa","tipo":"texto_curto"}]', 'formulario') $$,
  (select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), (select v from t where k = 'p2'), (select v from t where k = 'p1')),
  'reordena e muda o texto');
select is((select ordem::int || ':' || texto from public.ev_perguntas where id = (select v from t where k = 'p2')), '1:Seu nível', 'pergunta com resposta muda só texto e ordem');
-- muda as opções da que tem resposta e tira a outra: a antiga é arquivada, a nova nasce, a sem resposta é apagada
select lives_ok(format($$ select public.ev_fn_salva_evento(%L, %L, %L,
    (select v from d where k = 'base') || '{"descricao":"x","local_nome":"Sala 1","cidade":"Curitiba","uf":"PR"}',
    '[{"id":"%s","texto":"Seu nível","tipo":"escolha_unica","opcoes":["Básico","Médio","Avançado"]}]', 'formulario') $$,
  (select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), (select v from t where k = 'p2')),
  'muda opções');
select ok((select arquivada_em is not null from public.ev_perguntas where id = (select v from t where k = 'p2')), 'com resposta e opção mudada: arquivada');
select ok(not exists (select 1 from public.ev_perguntas where id = (select v from t where k = 'p1')), 'sem resposta e fora da lista: apagada');
select is((select count(*)::int from public.ev_perguntas where evento_id = (select v from t where k = 'ev') and arquivada_em is null), 1, 'uma pergunta ativa');

-- despublicar sem inscrições ativas
select set_config('ev.via_funcao', 'on', true);
update public.ev_inscricoes set situacao = 'cancelada', cancelada_em = now(), cancelada_por = 'participante' where evento_id = (select v from t where k = 'ev');
select lives_ok($$ select public.ev_fn_despublica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario') $$,
  'sem inscrições ativas, despublica');

select * from finish();
rollback;
