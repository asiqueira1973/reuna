-- Organização (11.21 a 11.23): quem cria vira administrador, slug único, limite de organizações
-- por usuário e sempre ao menos um administrador ativo.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

select public.ev_fn_entra_usuario('sub-dona', 'dona@teste.dev', 'Dona');
select public.ev_fn_entra_usuario('sub-bia', 'bia@teste.dev', 'Bia');
create temp table t (k text primary key, v uuid);
insert into t select 'dona', id from public.ev_usuarios where google_sub = 'sub-dona';
insert into t select 'bia', id from public.ev_usuarios where google_sub = 'sub-bia';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Clube de IA', 'clube-ia', 'contato@clube.dev', 3));

select is((select papel::text from public.ev_membros where organizacao_id = (select v from t where k = 'org')
           and usuario_id = (select v from t where k = 'dona')), 'administrador', 'quem cria vira administrador (11.22)');
select is((select count(*)::int from public.ev_trilha where organizacao_id = (select v from t where k = 'org')
           and tipo = 'organizacao_criada'), 1, 'criação vai para a trilha');
select ok((select dados::text from public.ev_trilha where organizacao_id = (select v from t where k = 'org')) !~ '@',
  'a trilha não leva e-mail');

select throws_ok($$ select public.ev_fn_cria_organizacao((select v from t where k = 'bia'), 'Outro', 'clube-ia', 'b@b.dev', 3) $$,
  'P0001', 'slug_em_uso', 'slug repetido é recusado');
select throws_ok($$ select public.ev_fn_cria_organizacao((select v from t where k = 'bia'), 'Outro', 'Clube IA', 'b@b.dev', 3) $$,
  '23514', null, 'slug fora do formato é recusado');

select public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Dois', 'org-dois', 'd@d.dev', 3);
select public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Três', 'org-tres', 'd@d.dev', 3);
select throws_ok($$ select public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Quatro', 'org-quatro', 'd@d.dev', 3) $$,
  'P0001', 'limite_organizacoes', 'a quarta organização passa do limite de 3 (11.21)');
select lives_ok($$ select public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Quatro', 'org-quatro', 'd@d.dev', null) $$,
  'sem limite (CRIACAO_ORG_EMAILS), cria a quarta');

update public.ev_organizacoes set excluida_em = now() where slug = 'org-dois';
select lives_ok($$ select public.ev_fn_cria_organizacao((select v from t where k = 'dona'), 'Cinco', 'org-cinco', 'd@d.dev', 4) $$,
  'organização excluída não conta no limite');

-- 11.23: último administrador.
select throws_ok($$ update public.ev_membros set papel = 'organizador' where organizacao_id = (select v from t where k = 'org') $$,
  'P0001', 'ultimo_administrador', 'o único administrador não é rebaixado');
select throws_ok($$ update public.ev_membros set removido_em = now() where organizacao_id = (select v from t where k = 'org') $$,
  'P0001', 'ultimo_administrador', 'o único administrador não sai');

insert into public.ev_membros (organizacao_id, usuario_id, papel)
values ((select v from t where k = 'org'), (select v from t where k = 'bia'), 'administrador');
select lives_ok($$ update public.ev_membros set papel = 'organizador' where organizacao_id = (select v from t where k = 'org')
                   and usuario_id = (select v from t where k = 'dona') $$, 'com dois administradores, um pode ser rebaixado');
select throws_ok($$ update public.ev_membros set removido_em = now() where organizacao_id = (select v from t where k = 'org')
                    and usuario_id = (select v from t where k = 'bia') $$,
  'P0001', 'ultimo_administrador', 'depois, o que sobrou não sai');

select throws_ok($$ insert into public.ev_membros (organizacao_id, usuario_id, papel)
                    values ((select v from t where k = 'org'), (select v from t where k = 'bia'), 'recepcao') $$,
  '23505', null, 'a mesma pessoa não tem dois vínculos ativos na organização');

select * from finish();
rollback;
