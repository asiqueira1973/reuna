-- Ajustes do 8.10 (verificador): expirar pendentes não promove em evento que terminou; a versão do
-- cron devolve jsonb com o evento; excluir os dados com check-in feito não cancela (a contagem
-- fica); a faxina anonimiza evento cancelado há 12 meses e organização excluída há 30 dias.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select public.ev_fn_entra_usuario('sub-adm15', 'adm15@teste.dev', 'Adm');
select public.ev_fn_entra_usuario('sub-ana15', 'ana15@teste.dev', 'Ana');
create temp table t (k text primary key, v uuid);
insert into t select 'adm', id from public.ev_usuarios where google_sub = 'sub-adm15';
insert into t select 'ana', id from public.ev_usuarios where google_sub = 'sub-ana15';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Clube', 'clube-lgpd15', 'c@clube.dev', 3));
insert into t values ('org2', public.ev_fn_cria_organizacao((select v from t where k = 'adm'), 'Outro', 'outro-lgpd15', 'c@clube.dev', 3));
create function pg_temp.evento(p_org text, p_slug text) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'adm'), (select v from t where k = p_org), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '1 day')::text, 'fim_em', (now() + interval '1 day 2 hours')::text, 'capacidade', 1),
    '[]'::jsonb, 'formulario') $$;
insert into t values ('acabou', pg_temp.evento('org', 'l15-acabou')), ('agora', pg_temp.evento('org', 'l15-agora')),
  ('cancelado', pg_temp.evento('org', 'l15-cancelado')), ('orgx', pg_temp.evento('org2', 'l15-orgx'));
select public.ev_fn_publica_evento((select v from t where k = 'adm'), (select v from t where k = o), v, 'formulario')
  from (select k, v, case when k = 'orgx' then 'org2' else 'org' end o from t where k in ('acabou', 'agora', 'cancelado', 'orgx')) x;
create function pg_temp.insc(p_ev text, p_nome text, p_usuario text default null, p_hash text default null) returns uuid language sql as $$
  select inscricao_id from public.ev_fn_inscrever((select v from t where k = p_ev), (select v from t where k = p_usuario), p_nome,
    case when p_usuario = 'ana' then 'ana15@teste.dev' else lower(p_nome) || '15@lgpd.dev' end,
    case when p_hash is null then 'agente' else 'pagina' end, '{}'::jsonb, p_hash, case when p_hash is null then 'mcp' else 'pagina' end) $$;

-- Evento que já terminou: a pendente que segurava a vaga vence, a espera não sobe.
insert into t values ('pend', pg_temp.insc('acabou', 'Pedro', null, 'hash-pend15')), ('esp', pg_temp.insc('acabou', 'Eva'));
update public.ev_inscricoes set pendente_ate = now() - interval '1 minute' where id = (select v from t where k = 'pend');
update public.ev_eventos set inicio_em = now() - interval '3 hours', fim_em = now() - interval '1 hour' where id = (select v from t where k = 'acabou');
select is((public.ev_fn_expirar_pendentes_todas() -> 'promovidos'), '[]'::jsonb, 'evento que terminou: ninguém sobe');
select is((select situacao::text from public.ev_inscricoes where id = (select v from t where k = 'pend')), 'expirada', 'a pendente expira');
select is((select situacao::text from public.ev_inscricoes where id = (select v from t where k = 'esp')), 'lista_espera', 'a espera fica');

-- Evento em andamento com Ana já dentro (check-in) e Bia na espera: excluir não cancela.
insert into t values ('ana_agora', pg_temp.insc('agora', 'Ana', 'ana')), ('bia', pg_temp.insc('agora', 'Bia'));
update public.ev_eventos set inicio_em = now() - interval '1 hour', fim_em = now() + interval '1 hour' where id = (select v from t where k = 'agora');
update public.ev_inscricoes set checkin_em = now() - interval '30 minutes' where id = (select v from t where k = 'ana_agora');
create temp table r as select public.ev_fn_excluir_dados_titular((select v from t where k = 'ana'), null, 'formulario') as x;
select is((select (x ->> 'canceladas')::int from r), 0, 'com check-in: não cancela');
select is((select situacao::text || ':' || nome from public.ev_inscricoes where id = (select v from t where k = 'ana_agora')), 'confirmada:Participante', 'fica confirmada e anônima (contagem de check-in mantida)');
select is((select situacao::text from public.ev_inscricoes where id = (select v from t where k = 'bia')), 'lista_espera', 'ninguém sobe no meio do evento');

-- Faxina: evento cancelado há 13 meses e organização excluída há 31 dias.
insert into t values ('caio', pg_temp.insc('cancelado', 'Caio')), ('dani', pg_temp.insc('orgx', 'Dani'));
update public.ev_eventos set situacao = 'cancelado', cancelado_em = now() - interval '13 months' where id = (select v from t where k = 'cancelado');
update public.ev_organizacoes set excluida_em = now() - interval '31 days' where id = (select v from t where k = 'org2');
select public.ev_fn_faxina();
select isnt((select anonimizada_em from public.ev_inscricoes where id = (select v from t where k = 'caio')), null, 'cancelado há 13 meses: anonimizada');
select isnt((select anonimizada_em from public.ev_inscricoes where id = (select v from t where k = 'dani')), null, 'organização excluída há 31 dias: anonimizada');
select is((select situacao::text from public.ev_inscricoes where id = (select v from t where k = 'dani')), 'cancelada', 'ativa de evento futuro: cancelada antes');

select * from finish();
rollback;
