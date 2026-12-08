-- LGPD e faxina (8.10; 11.27, 20.2): excluir os próprios dados (cancela as ativas de eventos que não
-- terminaram e sobe a espera, anonimiza tudo, mantém as contagens), código de 6 dígitos do /i
-- (prazo, 5 tentativas, uso único), faxina (encerra, anonimiza com 12 meses, limpa a fila, a
-- trilha, os limites e os pedidos) e o pedido excluir_meus_dados sem organização.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

select public.ev_fn_entra_usuario('sub-adm10', 'adm10@teste.dev', 'Adm');
select public.ev_fn_entra_usuario('sub-ana10', 'ana10@teste.dev', 'Ana');
create temp table t (k text primary key, v uuid);
insert into t select 'adm', id from public.ev_usuarios where google_sub = 'sub-adm10';
insert into t select 'ana', id from public.ev_usuarios where google_sub = 'sub-ana10';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Clube', 'clube-lgpd', 'c@clube.dev', 3));
create function pg_temp.evento(p_slug text) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'adm'), (select v from t where k = 'org'), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '1 day')::text, 'fim_em', (now() + interval '1 day 2 hours')::text, 'capacidade', 1),
    jsonb_build_array(jsonb_build_object('texto', 'Empresa', 'tipo', 'texto_curto', 'obrigatoria', false)), 'formulario') $$;
insert into t values ('futuro', pg_temp.evento('lgpd-futuro')), ('passado', pg_temp.evento('lgpd-passado')), ('velho', pg_temp.evento('lgpd-velho'));
select public.ev_fn_publica_evento((select v from t where k = 'adm'), (select v from t where k = 'org'), v, 'formulario')
  from t where k in ('futuro', 'passado', 'velho');
create function pg_temp.insc(p_ev text, p_nome text, p_usuario text default null, p_hash text default null) returns uuid language sql as $$
  select inscricao_id from public.ev_fn_inscrever((select v from t where k = p_ev), (select v from t where k = p_usuario), p_nome,
    case when p_usuario = 'ana' then 'ana10@teste.dev' else lower(p_nome) || '10@lgpd.dev' end,
    case when p_hash is null then 'agente' else 'pagina' end,
    jsonb_build_object((select id::text from public.ev_perguntas where evento_id = (select v from t where k = p_ev) limit 1), 'Acme'),
    p_hash, case when p_hash is null then 'mcp' else 'pagina' end) $$;
-- Ana: confirmada no futuro (Bia na espera atrás dela) e confirmada num evento que já passou.
insert into t values ('ana_fut', pg_temp.insc('futuro', 'Ana', 'ana')), ('bia', pg_temp.insc('futuro', 'Bia')),
  ('ana_pas', pg_temp.insc('passado', 'Ana', 'ana')), ('caio', pg_temp.insc('velho', 'Caio'));
-- Leva "passado" e "velho" para trás (direto: a função recusa datas passadas).
update public.ev_eventos set inicio_em = now() - interval '3 hours', fim_em = now() - interval '1 hour' where id = (select v from t where k = 'passado');
update public.ev_eventos set inicio_em = now() - interval '13 months', fim_em = now() - interval '13 months' + interval '2 hours' where id = (select v from t where k = 'velho');
update public.ev_inscricoes set checkin_em = now() - interval '2 hours' where id = (select v from t where k = 'ana_pas');
insert into public.ev_notificacoes (tipo, email, inscricao_id, assunto, corpo_html, corpo_texto, chave_idempotencia)
  values ('teste', 'ana10@teste.dev', (select v from t where k = 'ana_pas'), 'Oi', '<p>link</p>', 'link', 'lgpd-teste-1');

-- excluir os próprios dados (conta Google)
select throws_ok($$select public.ev_fn_excluir_dados_titular((select v from t where k = 'ana'), null, 'mcp')$$, 'P0001', 'invalid_request', 'nunca pela origem mcp');
create temp table r as select public.ev_fn_excluir_dados_titular((select v from t where k = 'ana'), null, 'formulario') as x;
select is((select (x ->> 'anonimizadas')::int from r), 2, 'anonimiza as duas inscrições');
select is((select (x ->> 'canceladas')::int from r), 1, 'cancela só a do evento que não terminou');
select is((select x -> 'promovidos' -> 0 ->> 'inscricao_id' from r), (select v::text from t where k = 'bia'), 'a espera sobe e o promovido volta com o evento');
select is((select situacao::text || ':' || cancelada_por from public.ev_inscricoes where id = (select v from t where k = 'ana_fut')), 'cancelada:participante', 'cancelada pela pessoa');
select is((select situacao::text from public.ev_inscricoes where id = (select v from t where k = 'ana_pas')), 'confirmada', 'evento passado: a situação fica (contagens)');
select isnt((select checkin_em from public.ev_inscricoes where id = (select v from t where k = 'ana_pas')), null, 'check-in fica');
select is((select count(*)::int from public.ev_inscricoes where id in ((select v from t where k = 'ana_fut'), (select v from t where k = 'ana_pas'))
            and nome = 'Participante' and email = ('anon-' || id || '@invalido') and usuario_id is null and ingresso_token_hash is null and anonimizada_em is not null), 2, 'nome, e-mail, usuário e ingresso apagados');
select is((select count(*)::int from public.ev_respostas where inscricao_id in ((select v from t where k = 'ana_fut'), (select v from t where k = 'ana_pas'))), 0, 'respostas apagadas');
select is((select email::text || ':' || coalesce(corpo_html, '-') from public.ev_notificacoes where chave_idempotencia = 'lgpd-teste-1'),
          'anon-' || (select v from t where k = 'ana_pas') || '@invalido:-', 'fila sem endereço e sem corpo');
select is((select count(*)::int from public.ev_respostas where inscricao_id = (select v from t where k = 'bia')), 1, 'dados de outra pessoa ficam');
select is((select tipo from public.ev_trilha where tipo = 'dados_excluidos' and ator_usuario_id = (select v from t where k = 'ana')), 'dados_excluidos', 'trilha registra (sem dado pessoal)');

-- código de 6 dígitos (pelo /i)
update public.ev_inscricoes set ingresso_token_hash = 'ing-bia' where id = (select v from t where k = 'bia');
select is((select email from public.ev_fn_pede_codigo_dados('ing-bia', 'cod-certo')), 'bia10@lgpd.dev', 'pede código: devolve o e-mail da inscrição');
select throws_ok($$select * from public.ev_fn_pede_codigo_dados('nao-existe', 'x')$$, 'P0001', 'nao_encontrado', 'link trocado');
select is(public.ev_fn_confere_codigo_dados('ing-bia', 'cod-errado'), null, 'código errado: nulo');
select is((select dados_codigo_tentativas::int from public.ev_inscricoes where id = (select v from t where k = 'bia')), 1, 'soma a tentativa');
select is(public.ev_fn_confere_codigo_dados('ing-bia', 'cod-certo'), 'bia10@lgpd.dev', 'código certo: e-mail');
select throws_ok($$select public.ev_fn_confere_codigo_dados('ing-bia', 'cod-certo')$$, 'P0001', 'codigo_vencido', 'uso único');
select * from public.ev_fn_pede_codigo_dados('ing-bia', 'cod-2');
select public.ev_fn_confere_codigo_dados('ing-bia', 'x') from generate_series(1, 5);
select throws_ok($$select public.ev_fn_confere_codigo_dados('ing-bia', 'cod-2')$$, 'P0001', 'codigo_vencido', '5 erros invalidam o código');
update public.ev_inscricoes set dados_codigo_hash = 'cod-3', dados_codigo_ate = now() - interval '1 second' where id = (select v from t where k = 'bia');
select throws_ok($$select public.ev_fn_confere_codigo_dados('ing-bia', 'cod-3')$$, 'P0001', 'codigo_vencido', 'código vencido');
create temp table r2 as select public.ev_fn_excluir_dados_titular(null, 'BIA10@lgpd.dev', 'pagina') as x;
select is((select (x ->> 'anonimizadas')::int from r2), 1, 'pelo e-mail provado (maiúscula não importa)');

-- faxina
insert into public.ev_limites (chave, acao, janela_inicio, contagem) values ('lgpd', 'x', now() - interval '3 days', 1), ('lgpd', 'y', now(), 1);
insert into public.ev_trilha (organizacao_id, tipo, ator_tipo, origem, criado_em) values ((select v from t where k = 'org'), 'velho', 'sistema', 'cron', now() - interval '25 months');
insert into public.ev_notificacoes (tipo, email, assunto, corpo_html, corpo_texto, chave_idempotencia, criado_em) values
  ('teste', 'z@x.dev', 'Oi', '<p>x</p>', 'x', 'lgpd-teste-2', now() - interval '31 days'),
  ('teste', 'z@x.dev', 'Oi', null, null, 'lgpd-teste-3', now() - interval '13 months');
insert into public.ev_acoes_pendentes (usuario_id, organizacao_id, acao, resumo, token_hash, expira_em)
  values ((select v from t where k = 'adm'), (select v from t where k = 'org'), 'cancelar_evento', 'x', 'lgpd-tok', now() - interval '2 days');
create temp table f as select public.ev_fn_faxina() as x;
select is((select situacao::text from public.ev_eventos where id = (select v from t where k = 'passado')), 'encerrado', 'encerra evento passado');
select is((select situacao::text from public.ev_eventos where id = (select v from t where k = 'futuro')), 'publicado', 'evento futuro fica');
select isnt((select anonimizada_em from public.ev_inscricoes where id = (select v from t where k = 'caio')), null, 'evento de 13 meses: inscrição anonimizada');
select is((select count(*)::int from public.ev_limites where chave = 'lgpd'), 1, 'limites com mais de 2 dias apagados');
select is((select count(*)::int from public.ev_trilha where tipo = 'velho'), 0, 'trilha com 24 meses apagada');
select is((select coalesce(corpo_html, '-') from public.ev_notificacoes where chave_idempotencia = 'lgpd-teste-2'), '-', 'corpo com 30 dias apagado');
select is((select count(*)::int from public.ev_notificacoes where chave_idempotencia = 'lgpd-teste-3'), 0, 'fila com 12 meses apagada');
select is((select count(*)::int from public.ev_acoes_pendentes where token_hash = 'lgpd-tok'), 0, 'pedido D vencido apagado');

select * from finish();
rollback;
