-- Trilha (7.4, 7.5, 11.27; critério do 8.1): grava só pela função, não muda nem se apaga; a faxina
-- apaga só linhas com mais de 24 meses e só com a flag de sessão.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(public.ev_fn_registra_trilha(null, null, null, 'teste', 'sistema', null, 'cron', '{"n": 1}') > 0,
  'ev_fn_registra_trilha grava e devolve o id');

select throws_ok($$ update public.ev_trilha set tipo = 'outro' $$, 'P0001', 'trilha_imutavel', 'update na trilha é bloqueado');
select throws_ok($$ delete from public.ev_trilha $$, 'P0001', 'trilha_imutavel', 'delete na trilha é bloqueado');

select throws_ok($$ select public.ev_fn_registra_trilha(null, null, null, 'x', 'hacker', null, 'cron') $$,
  '23514', null, 'ator_tipo fora da lista é recusado');

-- Linha antiga, posta direto só para o teste.
insert into public.ev_trilha (tipo, ator_tipo, origem, criado_em) values ('antiga', 'sistema', 'cron', now() - interval '25 months');

select throws_ok($$ delete from public.ev_trilha where tipo = 'antiga' $$, 'P0001', 'trilha_imutavel',
  'sem a flag, nem a linha antiga sai');

select set_config('ev.faxina_trilha', 'on', true);
select lives_ok($$ delete from public.ev_trilha where tipo = 'antiga' $$, 'com a flag, a faxina apaga a linha de 25 meses');
select throws_ok($$ delete from public.ev_trilha where tipo = 'teste' $$, 'P0001', 'trilha_imutavel',
  'com a flag, a linha recente continua imutável');

select * from finish();
rollback;
