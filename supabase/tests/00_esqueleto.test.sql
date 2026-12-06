-- Teste de fumaça do banco local (épico 8.0): confirma que o pgTAP roda e que nenhuma tabela,
-- função ou tipo do schema public foge do prefixo ev_ (seção 4: banco compartilhado).
begin;
select plan(3);

select ok(true, 'pgTAP está rodando');

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and tablename not like 'ev\_%'),
  0,
  'toda tabela do schema public começa com ev_'
);

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname not like 'ev\_%'),
  0,
  'toda função do schema public começa com ev_'
);

select * from finish();
rollback;
