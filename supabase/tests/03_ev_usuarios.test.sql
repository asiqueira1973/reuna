-- Login (6.1): ev_fn_entra_usuario cria pelo google_sub, atualiza e-mail e nome, recusa e-mail de
-- outro usuário (sem diferenciar maiúsculas) e usuário suspenso.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select ok((public.ev_fn_entra_usuario('sub-ana', 'ana@teste.dev', 'Ana') ->> 'novo')::boolean, 'primeiro login cria');
select ok(not (public.ev_fn_entra_usuario('sub-ana', 'ana@teste.dev', 'Ana') ->> 'novo')::boolean, 'segundo login não cria');
select is((select count(*)::int from public.ev_usuarios where google_sub = 'sub-ana'), 1, 'um só usuário por google_sub');

select public.ev_fn_entra_usuario('sub-ana', 'ana.nova@teste.dev', 'Ana Souza');
select is((select email::text || '|' || nome from public.ev_usuarios where google_sub = 'sub-ana'),
  'ana.nova@teste.dev|Ana Souza', 'e-mail e nome atualizados a cada login');

select throws_ok($$ select public.ev_fn_entra_usuario('sub-outra', 'ANA.NOVA@teste.dev', 'Outra') $$,
  'P0001', 'email_em_uso', 'e-mail de outro usuário é recusado, sem diferenciar maiúsculas');
select is((select count(*)::int from public.ev_usuarios where google_sub = 'sub-outra'), 0, 'a recusa não grava nada');

update public.ev_usuarios set suspenso_em = now() where google_sub = 'sub-ana';
select throws_ok($$ select public.ev_fn_entra_usuario('sub-ana', 'ana.nova@teste.dev', 'Ana Souza') $$,
  'P0001', 'usuario_suspenso', 'usuário suspenso não entra');

select throws_ok($$ insert into public.ev_usuarios (google_sub, email, nome) values ('s2', 'x@teste.dev', '') $$,
  '23514', null, 'nome vazio é recusado');

select * from finish();
rollback;
