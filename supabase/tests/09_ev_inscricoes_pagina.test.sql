-- Inscrição pela página (8.6; 6.2, 11.4, 11.6, 11.8, 11.10): pendente segura a vaga e deixa de
-- segurar ao vencer (relógio injetado: pendente_ate no passado); confirmar o e-mail confirma ou põe
-- na espera; link usado não vale de novo; "Perdi meu ingresso" troca o token; cancelar pelo link
-- promove a espera; espera desligada no meio do caminho expira a pendente.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

select public.ev_fn_entra_usuario('sub-eva', 'eva@teste.dev', 'Eva');
create temp table t (k text primary key, v uuid);
insert into t select 'eva', id from public.ev_usuarios where google_sub = 'sub-eva';
insert into t values ('org', public.ev_fn_cria_organizacao((select v from t where k = 'eva'), 'Clube', 'clube-pag', 'c@clube.dev', 3));
create function pg_temp.evento(p_slug text) returns uuid language sql as $$
  select public.ev_fn_salva_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), null,
    jsonb_build_object('slug', p_slug, 'titulo', 'Meetup', 'descricao', 'Conversa.', 'formato', 'presencial',
      'local_nome', 'Sala 1', 'cidade', 'Curitiba', 'uf', 'PR',
      'inicio_em', (now() + interval '10 days')::text, 'fim_em', (now() + interval '10 days 2 hours')::text, 'capacidade', 1),
    '[]', 'formulario') $$;
insert into t values ('ev', pg_temp.evento('pag-um'));
insert into t values ('ev2', pg_temp.evento('pag-dois'));
select public.ev_fn_publica_evento((select v from t where k = 'eva'), (select v from t where k = 'org'), (select v from t where k = k2), 'formulario')
  from (values ('ev'), ('ev2')) x(k2);
create function pg_temp.h(s text) returns text language sql as $$ select encode(extensions.digest(s, 'sha256'), 'hex') $$;
create temp table r (k text primary key, inscricao_id uuid, situacao text, posicao int, token text, nova boolean);
create temp table c (k text primary key, resultado text, inscricao_id uuid, evento_id uuid, posicao int, token text);
create function pg_temp.pagina(p_ev text, p_nome text, p_email text, p_tok text) returns setof r language sql as $$
  select p_nome, * from public.ev_fn_inscrever((select v from t where k = p_ev), null, p_nome, p_email, 'pagina', '{}', pg_temp.h(p_tok), 'pagina') $$;

-- pendente segura a vaga (11.4, 11.6)
insert into r select * from pg_temp.pagina('ev', 'ana', 'ana@x.dev', 'tok-ana');
select is((select situacao::text || ':' || segura_vaga::text from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')),
  'pendente_email:true', 'página com vaga: pendente que segura a vaga');
select is(public.ev_fn_ocupadas((select v from t where k = 'ev')), 1, 'pendente no prazo ocupa a vaga');
insert into r select * from pg_temp.pagina('ev', 'bia', 'bia@x.dev', 'tok-bia');
select is((select segura_vaga from public.ev_inscricoes where id = (select inscricao_id from r where k = 'bia')), false, 'sem vaga: pendente que não segura');
select ok((select token is null from r where k = 'ana'), 'pendente não tem ingresso');

-- confirmar o e-mail (6.2)
insert into c select 'bia', * from public.ev_fn_confirmar_email(pg_temp.h('tok-bia'));
select is((select resultado || ':' || posicao from c where k = 'bia'), 'lista_espera:1', 'sem vaga, confirmar põe na espera');
select ok((select length(token) = 43 from c where k = 'bia'), 'quem vai para a espera pela página também ganha link do ingresso');
insert into c select 'ana', * from public.ev_fn_confirmar_email(pg_temp.h('tok-ana'));
select is((select resultado from c where k = 'ana'), 'confirmada', 'com vaga segura, confirma');
select is((select ingresso_token_hash from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')),
  (select pg_temp.h(token) from c where k = 'ana'), 'banco guarda só o hash do ingresso');
select ok((select email_token_hash is null and pendente_ate is null and segura_vaga is null and confirmada_em is not null
             from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')), 'campos da pendente limpos');
select is((select resultado from public.ev_fn_confirmar_email(pg_temp.h('tok-ana'))), 'invalido', 'link usado não vale de novo');
select is((select resultado from public.ev_fn_confirmar_email(pg_temp.h('nada'))), 'invalido', 'token desconhecido');
select is((select ator_tipo || '/' || origem from public.ev_trilha where inscricao_id = (select inscricao_id from r where k = 'ana') and tipo = 'email_confirmado'),
  'participante_link/pagina', 'trilha da confirmação');

-- Perdi meu ingresso (11.10)
create temp table n as select * from public.ev_fn_novo_ingresso((select inscricao_id from r where k = 'ana'));
select is((select tipo from n), 'ingresso', 'confirmada recebe ingresso novo');
select is((select ingresso_versao from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')), 2, 'versão do ingresso incrementa');
select throws_ok(format('select * from public.ev_fn_cancelar_por_ingresso(%L)', (select pg_temp.h(token) from c where k = 'ana')),
  'P0001', 'nao_encontrado', 'ingresso antigo deixa de valer');

-- cancelar pelo link promove (11.5, 11.8)
create temp table p as select * from public.ev_fn_cancelar_por_ingresso((select pg_temp.h(token) from n));
select is((select inscricao_id from p), (select inscricao_id from r where k = 'bia'), 'cancelar pelo link promove a espera');
select is((select situacao::text || '/' || cancelada_por::text from public.ev_inscricoes where id = (select inscricao_id from r where k = 'ana')),
  'cancelada/participante', 'cancelada pelo participante');
select throws_ok(format('select * from public.ev_fn_cancelar_por_ingresso(%L)', (select pg_temp.h(token) from n)),
  'P0001', 'inscricao_inativa', 'cancelar de novo recusa');

-- vence sozinha (relógio injetado: o prazo já passou)
insert into r select * from pg_temp.pagina('ev2', 'caio', 'caio@x.dev', 'tok-caio');
update public.ev_inscricoes set pendente_ate = now() - interval '1 minute' where id = (select inscricao_id from r where k = 'caio');
select is(public.ev_fn_ocupadas((select v from t where k = 'ev2')), 0, 'pendente vencida não segura mais a vaga');
select is((select resultado from public.ev_fn_confirmar_email(pg_temp.h('tok-caio'))), 'expirado', 'link vencido não confirma');
insert into r select 'duda', * from public.ev_fn_inscrever((select v from t where k = 'ev2'), null, 'Duda', 'duda@x.dev', 'agente', '{}', null, 'mcp');
select is((select situacao from r where k = 'duda'), 'confirmada', 'a vaga voltou para quem chegou depois');

-- pendente sem vaga + espera desligada no meio do caminho
insert into r select * from pg_temp.pagina('ev2', 'edu', 'edu@x.dev', 'tok-edu');
create temp table n2 as select * from public.ev_fn_novo_ingresso((select inscricao_id from r where k = 'edu'));
select is((select tipo from n2), 'confirmacao', 'pendente recebe link de confirmação novo');
update public.ev_eventos set lista_espera_ativa = false where id = (select v from t where k = 'ev2');
select is((select resultado from public.ev_fn_confirmar_email(pg_temp.h((select token from n2)))), 'esgotado', 'espera desligada: esgotado');
select is((select situacao::text from public.ev_inscricoes where id = (select inscricao_id from r where k = 'edu')), 'expirada', 'pendente vira expirada');

select * from finish();
rollback;
