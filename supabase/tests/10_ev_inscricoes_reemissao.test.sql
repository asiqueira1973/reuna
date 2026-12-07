-- "Perdi meu ingresso" com confirmação (8.6; 6.2, 11.10) e contagens do resumo (11.4, 11.6): o
-- pedido só grava o link de reemissão (hash, 30 min) e não troca o ingresso; o link troca uma vez,
-- vencido não troca; pendente e cancelada não pedem; resumo não conta pendente vencida.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select public.ev_fn_entra_usuario('sub-reo', 'reo@teste.dev', 'Reo');
create temp table t (k text primary key, v uuid);
insert into t select 'reo', id from public.ev_usuarios where google_sub = 'sub-reo';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'reo'), 'Clube', 'clube-reem', 'c@clube.dev', 3));
insert into t values ('ev', public.ev_fn_salva_evento((select v from t where k = 'reo'), (select v from t where k = 'org'), null,
  jsonb_build_object('slug', 'reem-um', 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
    'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
    'inicio_em', (now() + interval '10 days')::text, 'fim_em', (now() + interval '10 days 2 hours')::text, 'capacidade', 5),
  '[]', 'formulario'));
select public.ev_fn_publica_evento((select v from t where k = 'reo'), (select v from t where k = 'org'), (select v from t where k = 'ev'), 'formulario');
create function pg_temp.h(s text) returns text language sql as $$ select encode(extensions.digest(s, 'sha256'), 'hex') $$;
create temp table r (k text primary key, inscricao_id uuid, situacao text, posicao int, token text, nova boolean);
create function pg_temp.pagina(p_nome text, p_tok text) returns setof r language sql as $$
  select p_nome, * from public.ev_fn_inscrever((select v from t where k = 'ev'), null, p_nome, p_nome || '@x.dev', 'pagina', '{}', pg_temp.h(p_tok), 'pagina') $$;
create function pg_temp.id(p_k text) returns uuid language sql as $$ select inscricao_id from r where k = p_k $$;

insert into r select * from pg_temp.pagina('ana', 'tok-ana');
insert into r select * from pg_temp.pagina('bia', 'tok-bia');
create temp table c as select * from public.ev_fn_confirmar_email(pg_temp.h('tok-ana'));

-- pedir (6.2)
select is(public.ev_fn_pede_reemissao(pg_temp.id('bia'), pg_temp.h('re-bia')), false, 'pendente não pede reemissão');
select is(public.ev_fn_pede_reemissao(pg_temp.id('ana'), pg_temp.h('re-ana-1')), true, 'confirmada pede');
select ok((select reemissao_ate between now() + interval '29 minutes' and now() + interval '31 minutes' and ingresso_versao = 1
             from public.ev_inscricoes where id = pg_temp.id('ana')), 'link vale 30 min e o ingresso ainda não trocou');
select is(public.ev_fn_pede_reemissao(pg_temp.id('ana'), pg_temp.h('re-ana-2')), true, 'pedido novo substitui o anterior');
select is((select count(*)::int from public.ev_fn_reemite_ingresso(pg_temp.h('re-ana-1'))), 0, 'link substituído não vale');

-- reemitir (11.10)
create temp table n as select * from public.ev_fn_reemite_ingresso(pg_temp.h('re-ana-2'));
select is((select inscricao_id from n), pg_temp.id('ana'), 'link no prazo reemite');
select ok((select ingresso_versao = 2 and ingresso_token_hash = (select pg_temp.h(token) from n) and reemissao_token_hash is null
             from public.ev_inscricoes where id = pg_temp.id('ana')), 'ingresso novo gravado só como hash; pedido apagado');
select is((select count(*)::int from public.ev_fn_reemite_ingresso(pg_temp.h('re-ana-2'))), 0, 'link usado não vale de novo');

-- vencido (relógio injetado)
select public.ev_fn_pede_reemissao(pg_temp.id('ana'), pg_temp.h('re-ana-3'));
update public.ev_inscricoes set reemissao_ate = now() - interval '1 minute' where id = pg_temp.id('ana');
select is((select count(*)::int from public.ev_fn_reemite_ingresso(pg_temp.h('re-ana-3'))), 0, 'link vencido não reemite');
select is((select ingresso_versao from public.ev_inscricoes where id = pg_temp.id('ana')), 2, 'e o ingresso fica como estava');

-- resumo (11.4, 11.6): pendente vencida não conta
select is((select pendentes || ':' || ocupadas from public.ev_fn_resumo_eventos((select v from t where k = 'org'))),
  '1:2', 'pendente no prazo conta como pendente e ocupa');
update public.ev_inscricoes set pendente_ate = now() - interval '1 minute' where id = pg_temp.id('bia');
select is((select pendentes || ':' || ocupadas from public.ev_fn_resumo_eventos((select v from t where k = 'org'))),
  '0:1', 'pendente vencida não conta nem ocupa');

select * from finish();
rollback;
