-- Equipe (8.3; seções 5, 7.3, 11.23): convidar, cancelar e aceitar convite (só o mesmo e-mail,
-- vence em 7 dias), mudar papel e remover membro (só administrador; último administrador
-- protegido), fila de e-mail com chave única.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

select public.ev_fn_entra_usuario('sub-ana', 'ana@teste.dev', 'Ana');
select public.ev_fn_entra_usuario('sub-beto', 'beto@teste.dev', 'Beto');
select public.ev_fn_entra_usuario('sub-caio', 'caio@teste.dev', 'Caio');
create temp table t (k text primary key, v uuid);
insert into t select 'ana', id from public.ev_usuarios where google_sub = 'sub-ana';
insert into t select 'beto', id from public.ev_usuarios where google_sub = 'sub-beto';
insert into t select 'caio', id from public.ev_usuarios where google_sub = 'sub-caio';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'ana'), 'Clube', 'clube-equipe', 'c@clube.dev', 3));

-- convidar
insert into t values ('c1', public.ev_fn_convida_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
  'BETO@teste.dev', 'organizador', 'h1', 604800, 20));
select is((select papel::text from public.ev_convites where id = (select v from t where k = 'c1')), 'organizador', 'administrador convida');
select ok((select expira_em between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute'
           from public.ev_convites where id = (select v from t where k = 'c1')), 'convite vence em 7 dias');
select ok((select bool_and(dados::text !~ '@') from public.ev_trilha where tipo = 'membro_convidado'
            and organizacao_id = (select v from t where k = 'org')), 'a trilha do convite não leva e-mail');
select throws_ok($$ select public.ev_fn_convida_membro((select v from t where k = 'beto'), (select v from t where k = 'org'),
                    'x@teste.dev', 'recepcao', 'hx', 604800, 20) $$, 'P0001', 'papel_insuficiente', 'quem não é administrador não convida');
select throws_ok($$ select public.ev_fn_convida_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    'ana@teste.dev', 'recepcao', 'hx', 604800, 20) $$, 'P0001', 'ja_membro', 'membro ativo não é convidado');
insert into t values ('c2', public.ev_fn_convida_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
  'beto@teste.dev', 'recepcao', 'h2', 604800, 20));
select ok((select cancelado_em is not null from public.ev_convites where id = (select v from t where k = 'c1')),
  'convidar de novo cancela o convite pendente anterior');
select throws_ok($$ select public.ev_fn_convida_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    'z@teste.dev', 'recepcao', 'hz', 604800, 1) $$, 'P0001', 'limite_convites', 'limite de convites pendentes');

-- aceitar
select throws_ok($$ select public.ev_fn_aceita_convite((select v from t where k = 'beto'), 'h1') $$,
  'P0001', 'convite_invalido', 'convite cancelado não vale');
select throws_ok($$ select public.ev_fn_aceita_convite((select v from t where k = 'caio'), 'h2') $$,
  'P0001', 'convite_outro_email', 'outro e-mail não aceita');
update public.ev_convites set expira_em = now() - interval '1 second' where id = (select v from t where k = 'c2');
select throws_ok($$ select public.ev_fn_aceita_convite((select v from t where k = 'beto'), 'h2') $$,
  'P0001', 'convite_vencido', 'convite vencido não vale');
update public.ev_convites set expira_em = now() + interval '1 day' where id = (select v from t where k = 'c2');
select is(public.ev_fn_aceita_convite((select v from t where k = 'beto'), 'h2'), 'clube-equipe', 'o convidado aceita e recebe o slug');
select is((select papel::text from public.ev_membros where organizacao_id = (select v from t where k = 'org')
           and usuario_id = (select v from t where k = 'beto') and removido_em is null), 'recepcao', 'vira membro com o papel do convite');
select throws_ok($$ select public.ev_fn_aceita_convite((select v from t where k = 'beto'), 'h2') $$,
  'P0001', 'convite_invalido', 'convite aceito não vale de novo');

-- cancelar
insert into t values ('c3', public.ev_fn_convida_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
  'caio@teste.dev', 'organizador', 'h3', 604800, 20));
select lives_ok($$ select public.ev_fn_cancela_convite((select v from t where k = 'ana'), (select v from t where k = 'org'),
                   (select v from t where k = 'c3')) $$, 'administrador cancela convite');
select throws_ok($$ select public.ev_fn_cancela_convite((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    (select v from t where k = 'c3')) $$, 'P0001', 'convite_invalido', 'cancelado não cancela de novo');

-- mudar papel e remover
insert into t select 'mbeto', id from public.ev_membros where usuario_id = (select v from t where k = 'beto') and removido_em is null;
insert into t select 'mana', id from public.ev_membros where usuario_id = (select v from t where k = 'ana') and removido_em is null;
select throws_ok($$ select public.ev_fn_muda_papel((select v from t where k = 'beto'), (select v from t where k = 'org'),
                    (select v from t where k = 'mana'), 'recepcao') $$, 'P0001', 'papel_insuficiente', 'recepção não muda papel');
select throws_ok($$ select public.ev_fn_muda_papel((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    (select v from t where k = 'mana'), 'organizador') $$, 'P0001', 'ultimo_administrador', 'o único administrador não se rebaixa');
select throws_ok($$ select public.ev_fn_remove_membro((select v from t where k = 'ana'), (select v from t where k = 'org'),
                    (select v from t where k = 'mana')) $$, 'P0001', 'ultimo_administrador', 'o único administrador não sai');
select lives_ok($$ select public.ev_fn_muda_papel((select v from t where k = 'ana'), (select v from t where k = 'org'),
                   (select v from t where k = 'mbeto'), 'administrador') $$, 'administrador promove');
select lives_ok($$ select public.ev_fn_remove_membro((select v from t where k = 'beto'), (select v from t where k = 'org'),
                   (select v from t where k = 'mana')) $$, 'com outro administrador, o primeiro pode ser removido');
select throws_ok($$ select public.ev_fn_remove_membro((select v from t where k = 'beto'), (select v from t where k = 'org'),
                    (select v from t where k = 'mana')) $$, 'P0001', 'membro_invalido', 'removido não sai de novo');
select is((select count(*)::int from public.ev_trilha where organizacao_id = (select v from t where k = 'org')
           and tipo in ('papel_mudado', 'membro_removido', 'membro_entrou')), 3, 'mudanças de equipe vão para a trilha');

-- fila de e-mail
insert into public.ev_notificacoes (tipo, email, assunto, corpo_html, corpo_texto, chave_idempotencia)
values ('convite_membro', 'x@teste.dev', 'Convite', '<p>x</p>', 'x', 'k1');
select throws_ok($$ insert into public.ev_notificacoes (tipo, email, assunto, corpo_html, corpo_texto, chave_idempotencia)
                    values ('convite_membro', 'x@teste.dev', 'Convite', '<p>x</p>', 'x', 'k1') $$,
  '23505', null, 'chave de idempotência é única');
select is((select situacao::text from public.ev_notificacoes where chave_idempotencia = 'k1'), 'pendente', 'nasce pendente');

select * from finish();
rollback;
