-- Gerado por `npm run db:schema` (supabase db dump --local --schema public). Não editar à mão.




SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE TYPE "public"."ev_cancelada_por" AS ENUM (
    'participante',
    'organizacao',
    'evento_cancelado'
);


ALTER TYPE "public"."ev_cancelada_por" OWNER TO "postgres";


CREATE TYPE "public"."ev_formato" AS ENUM (
    'presencial',
    'online'
);


ALTER TYPE "public"."ev_formato" OWNER TO "postgres";


CREATE TYPE "public"."ev_origem_inscricao" AS ENUM (
    'agente',
    'pagina',
    'equipe'
);


ALTER TYPE "public"."ev_origem_inscricao" OWNER TO "postgres";


CREATE TYPE "public"."ev_papel" AS ENUM (
    'administrador',
    'organizador',
    'recepcao'
);


ALTER TYPE "public"."ev_papel" OWNER TO "postgres";


CREATE TYPE "public"."ev_publico_mensagem" AS ENUM (
    'todos',
    'confirmados',
    'lista_espera',
    'presentes',
    'ausentes'
);


ALTER TYPE "public"."ev_publico_mensagem" OWNER TO "postgres";


CREATE TYPE "public"."ev_situacao_evento" AS ENUM (
    'rascunho',
    'publicado',
    'cancelado',
    'encerrado'
);


ALTER TYPE "public"."ev_situacao_evento" OWNER TO "postgres";


CREATE TYPE "public"."ev_situacao_inscricao" AS ENUM (
    'pendente_email',
    'confirmada',
    'lista_espera',
    'cancelada',
    'expirada'
);


ALTER TYPE "public"."ev_situacao_inscricao" OWNER TO "postgres";


CREATE TYPE "public"."ev_situacao_notificacao" AS ENUM (
    'pendente',
    'enviada',
    'falhou'
);


ALTER TYPE "public"."ev_situacao_notificacao" OWNER TO "postgres";


CREATE TYPE "public"."ev_tipo_cliente" AS ENUM (
    'dcr',
    'cimd'
);


ALTER TYPE "public"."ev_tipo_cliente" OWNER TO "postgres";


CREATE TYPE "public"."ev_tipo_pergunta" AS ENUM (
    'texto_curto',
    'escolha_unica',
    'sim_nao'
);


ALTER TYPE "public"."ev_tipo_pergunta" OWNER TO "postgres";


CREATE TYPE "public"."ev_visibilidade" AS ENUM (
    'publico',
    'nao_listado'
);


ALTER TYPE "public"."ev_visibilidade" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_c public.ev_convites;
  v_slug text;
  v_email extensions.citext;
begin
  select c.* into v_c from public.ev_convites c join public.ev_organizacoes o on o.id = c.organizacao_id
   where c.token_hash = p_token_hash and c.aceito_em is null and c.cancelado_em is null and o.excluida_em is null
   for update of c;
  if v_c.id is null then
    raise exception 'convite_invalido' using errcode = 'P0001';
  end if;
  if v_c.expira_em <= pg_catalog.now() then
    raise exception 'convite_vencido' using errcode = 'P0001';
  end if;
  select email into v_email from public.ev_usuarios where id = p_usuario and suspenso_em is null;
  if v_email is null then
    raise exception 'usuario_invalido' using errcode = 'P0001';
  end if;
  if v_email operator(extensions.<>) v_c.email then
    raise exception 'convite_outro_email' using errcode = 'P0001';
  end if;
  update public.ev_convites set aceito_em = pg_catalog.now() where id = v_c.id;
  if not exists (select 1 from public.ev_membros
                  where organizacao_id = v_c.organizacao_id and usuario_id = p_usuario and removido_em is null) then
    insert into public.ev_membros (organizacao_id, usuario_id, papel) values (v_c.organizacao_id, p_usuario, v_c.papel);
    perform public.ev_fn_registra_trilha(v_c.organizacao_id, null, null, 'membro_entrou', 'usuario', p_usuario,
      'web', pg_catalog.jsonb_build_object('convite_id', v_c.id, 'papel', v_c.papel));
  end if;
  select slug into v_slug from public.ev_organizacoes where id = v_c.organizacao_id;
  return v_slug;
end $$;


ALTER FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_adicionar_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_nome" "text", "p_email" "text", "p_respostas" "jsonb", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "situacao" "text", "posicao" integer, "token" "text", "nova" boolean)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if not exists (select 1 from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao) then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('ev.ator', p_usuario::text, true);
  return query select * from public.ev_fn_inscrever(p_evento, null, p_nome, p_email, 'equipe', p_respostas, null, p_trilha_origem);
  perform pg_catalog.set_config('ev.ator', '', true);
end $$;


ALTER FUNCTION "public"."ev_fn_adicionar_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_nome" "text", "p_email" "text", "p_respostas" "jsonb", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_anonimiza_inscricoes"("p_ids" "uuid"[]) RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_n integer;
begin
  delete from public.ev_respostas r where r.inscricao_id = any (p_ids);
  update public.ev_inscricoes i
     set nome = 'Participante', email = ('anon-' || i.id::text || '@invalido')::extensions.citext, usuario_id = null,
         ingresso_token_hash = null, ingresso_chat_hash = null, email_token_hash = null, pendente_ate = null,
         reemissao_token_hash = null, reemissao_ate = null,
         dados_codigo_hash = null, dados_codigo_ate = null, dados_codigo_tentativas = 0,
         anonimizada_em = pg_catalog.now()
   where i.id = any (p_ids) and i.anonimizada_em is null;
  get diagnostics v_n = row_count;
  update public.ev_notificacoes n
     set email = ('anon-' || n.inscricao_id::text || '@invalido')::extensions.citext,
         corpo_html = null, corpo_texto = null, anexo_ics = null
   where n.inscricao_id = any (p_ids);
  return v_n;
end $$;


ALTER FUNCTION "public"."ev_fn_anonimiza_inscricoes"("p_ids" "uuid"[]) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  update public.ev_convites set cancelado_em = pg_catalog.now()
   where id = p_convite and organizacao_id = p_organizacao and aceito_em is null and cancelado_em is null;
  if not found then
    raise exception 'convite_invalido' using errcode = 'P0001';
  end if;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'convite_cancelado', 'usuario', p_usuario,
    'formulario', pg_catalog.jsonb_build_object('convite_id', p_convite));
end $$;


ALTER FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cancelar_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_motivo" "text", "p_trilha_origem" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_e public.ev_eventos;
  v_afetados jsonb;
  v_total integer;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if pg_catalog.char_length(pg_catalog.btrim(coalesce(p_motivo, ''))) not between 1 and 500 then
    raise exception 'motivo_invalido' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao <> 'publicado' or v_e.fim_em <= pg_catalog.now() then
    raise exception 'evento_nao_cancelavel' using errcode = 'P0001';
  end if;

  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('inscricao_id', i.id, 'email', i.email::text) order by i.criado_em)
    into v_afetados
    from public.ev_inscricoes i
   where i.evento_id = p_evento and i.situacao in ('confirmada', 'lista_espera');
  select count(*) into v_total from public.ev_inscricoes i
   where i.evento_id = p_evento and i.situacao in ('pendente_email', 'confirmada', 'lista_espera');

  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'evento_cancelado',
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where evento_id = p_evento and situacao in ('pendente_email', 'confirmada', 'lista_espera');
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  update public.ev_eventos
     set situacao = 'cancelado', cancelado_em = pg_catalog.now(), motivo_cancelamento = pg_catalog.btrim(p_motivo)
   where id = p_evento;
  -- Sem o motivo na trilha: é texto livre de quem cancelou (fica no evento).
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'evento_cancelado', 'usuario', p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('inscricoes_canceladas', v_total));
  return pg_catalog.jsonb_build_object('evento_id', p_evento, 'afetados', coalesce(v_afetados, '[]'::jsonb));
end $$;


ALTER FUNCTION "public"."ev_fn_cancelar_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_motivo" "text", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cancelar_inscricao"("p_inscricao" "uuid", "p_por" "text", "p_usuario" "uuid", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_evento uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_ocupava boolean;
begin
  if p_por not in ('participante', 'organizacao') or p_trilha_origem not in ('mcp', 'formulario', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select i.evento_id into v_evento from public.ev_inscricoes i where i.id = p_inscricao;
  if v_evento is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  -- Ordem das travas: evento, depois inscrição (a mesma do inscrever).
  select * into v_e from public.ev_eventos where id = v_evento for update;
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if p_por = 'participante' then
    if v_i.usuario_id is distinct from p_usuario or p_usuario is null then
      raise exception 'nao_encontrado' using errcode = 'P0001';
    end if;
  else
    perform public.ev_fn_exige_organizador(p_usuario, v_e.organizacao_id);
  end if;
  if v_i.situacao not in ('pendente_email', 'confirmada', 'lista_espera') then
    raise exception 'inscricao_inativa' using errcode = 'P0001';
  end if;
  if p_por = 'participante' and (pg_catalog.now() >= v_e.fim_em or (pg_catalog.now() >= v_e.inicio_em and v_i.checkin_em is not null)) then
    raise exception 'cancelamento_encerrado' using errcode = 'P0001';
  end if;

  v_ocupava := v_i.situacao = 'confirmada' or (v_i.situacao = 'pendente_email' and coalesce(v_i.segura_vaga, false));
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = p_por::public.ev_cancelada_por,
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where id = p_inscricao;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_evento, p_inscricao, 'inscricao_cancelada',
    case when p_trilha_origem = 'mcp' then 'agente' when p_trilha_origem = 'pagina' then 'participante_link' else 'usuario' end,
    p_usuario, p_trilha_origem, pg_catalog.jsonb_build_object('por', p_por));
  if v_ocupava and v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(v_evento, p_trilha_origem);
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_cancelar_inscricao"("p_inscricao" "uuid", "p_por" "text", "p_usuario" "uuid", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cancelar_por_ingresso"("p_token_hash" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_id uuid;
  v_ev uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
begin
  select i.id, i.evento_id into v_id, v_ev from public.ev_inscricoes i
   where i.ingresso_token_hash = p_token_hash or i.ingresso_chat_hash = p_token_hash;
  if v_id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos where id = v_ev for update;
  select * into v_i from public.ev_inscricoes where id = v_id for update;
  if v_i.ingresso_token_hash is distinct from p_token_hash and v_i.ingresso_chat_hash is distinct from p_token_hash then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_i.situacao not in ('confirmada', 'lista_espera') then
    raise exception 'inscricao_inativa' using errcode = 'P0001';
  end if;
  if pg_catalog.now() >= v_e.fim_em or (pg_catalog.now() >= v_e.inicio_em and v_i.checkin_em is not null) then
    raise exception 'cancelamento_encerrado' using errcode = 'P0001';
  end if;

  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'participante', posicao_espera = null
   where id = v_id;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_ev, v_id, 'inscricao_cancelada', 'participante_link',
    v_i.usuario_id, 'pagina', pg_catalog.jsonb_build_object('por', 'participante'));
  if v_i.situacao = 'confirmada' and v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(v_ev, 'pagina');
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_cancelar_por_ingresso"("p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_checkin"("p_usuario" "uuid", "p_evento" "uuid", "p_token_hash" "text", "p_inscricao" "uuid", "p_origem" "text") RETURNS TABLE("resultado" "text", "inscricao_id" "uuid", "nome" "text", "situacao" "text", "checkin_em" timestamp with time zone, "checkin_por" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_em timestamptz;
begin
  v_e := public.ev_fn_exige_porta(p_usuario, p_evento);
  if v_e.situacao not in ('publicado', 'encerrado') then
    resultado := 'evento_indisponivel';
    return next;
    return;
  end if;
  if p_token_hash is not null then
    select * into v_i from public.ev_inscricoes i
     where i.ingresso_token_hash = p_token_hash or i.ingresso_chat_hash = p_token_hash;
  else
    select * into v_i from public.ev_inscricoes i where i.id = p_inscricao;
  end if;
  if v_i.id is null then
    resultado := 'nao_encontrado';
    return next;
    return;
  end if;
  -- De outro evento: não diz de quem é.
  if v_i.evento_id <> p_evento then
    resultado := 'outro_evento';
    return next;
    return;
  end if;
  inscricao_id := v_i.id;
  nome := v_i.nome;

  update public.ev_inscricoes i set checkin_em = pg_catalog.now(), checkin_por = p_usuario
   where i.id = v_i.id and i.checkin_em is null and i.situacao = 'confirmada'
  returning i.checkin_em into v_em;
  if v_em is not null then
    perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_i.id, 'checkin_feito', 'usuario', p_usuario, p_origem,
      pg_catalog.jsonb_build_object('meio', case when p_token_hash is not null then 'codigo' else 'nome' end));
    resultado := 'ok';
    situacao := 'confirmada';
    checkin_em := v_em;
    return next;
    return;
  end if;

  -- Não marcou: relê depois da trava do update (outro leitor pode ter acabado de marcar).
  select * into v_i from public.ev_inscricoes where id = v_i.id;
  situacao := v_i.situacao::text;
  if v_i.situacao <> 'confirmada' then
    resultado := 'nao_confirmada';
  else
    resultado := 'ja_entrou';
    checkin_em := v_i.checkin_em;
    checkin_por := (select u.nome from public.ev_usuarios u where u.id = v_i.checkin_por);
  end if;
  return next;
end $$;


ALTER FUNCTION "public"."ev_fn_checkin"("p_usuario" "uuid", "p_evento" "uuid", "p_token_hash" "text", "p_inscricao" "uuid", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_confere_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_i public.ev_inscricoes;
begin
  select * into v_i from public.ev_inscricoes i
   where (i.ingresso_token_hash = p_token_hash or i.ingresso_chat_hash = p_token_hash) and i.anonimizada_em is null for update;
  if v_i.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_i.dados_codigo_hash is null or v_i.dados_codigo_ate <= pg_catalog.now() then
    raise exception 'codigo_vencido' using errcode = 'P0001';
  end if;
  if v_i.dados_codigo_hash <> p_codigo_hash then
    update public.ev_inscricoes
       set dados_codigo_tentativas = dados_codigo_tentativas + 1,
           dados_codigo_hash = case when dados_codigo_tentativas + 1 >= 5 then null else dados_codigo_hash end,
           dados_codigo_ate = case when dados_codigo_tentativas + 1 >= 5 then null else dados_codigo_ate end
     where id = v_i.id;
    -- O erro de função desfaz o update: a tentativa é devolvida como resultado, não como exceção.
    return null;
  end if;
  update public.ev_inscricoes set dados_codigo_hash = null, dados_codigo_ate = null, dados_codigo_tentativas = 0 where id = v_i.id;
  return v_i.email::text;
end $$;


ALTER FUNCTION "public"."ev_fn_confere_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_confirmar_email"("p_token_hash" "text") RETURNS TABLE("resultado" "text", "inscricao_id" "uuid", "evento_id" "uuid", "posicao" integer, "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_id uuid;
  v_ev uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_vaga boolean;
  v_situacao public.ev_situacao_inscricao;
  v_posicao integer;
  v_token text;
  v_hash text;
begin
  select i.id, i.evento_id into v_id, v_ev from public.ev_inscricoes i
   where i.email_token_hash = p_token_hash and i.situacao = 'pendente_email';
  if v_id is null then
    resultado := 'invalido';
    return next;
    return;
  end if;
  select * into v_e from public.ev_eventos where id = v_ev for update;
  select * into v_i from public.ev_inscricoes where id = v_id for update;
  inscricao_id := v_id;
  evento_id := v_ev;
  -- Outra chamada confirmou entre a busca e a trava.
  if v_i.situacao <> 'pendente_email' or v_i.email_token_hash is distinct from p_token_hash then
    resultado := 'invalido';
    return next;
    return;
  end if;
  if v_i.pendente_ate <= pg_catalog.now() then
    resultado := 'expirado';
    return next;
    return;
  end if;
  if v_e.situacao <> 'publicado'
     or exists (select 1 from public.ev_organizacoes o where o.id = v_e.organizacao_id and o.excluida_em is not null) then
    resultado := 'evento_indisponivel';
    return next;
    return;
  end if;

  v_vaga := coalesce(v_i.segura_vaga, false)
            or (public.ev_fn_ocupadas(v_ev) < v_e.capacidade
                and not exists (select 1 from public.ev_inscricoes where evento_id = v_ev and situacao = 'lista_espera'));
  if not v_vaga and not v_e.lista_espera_ativa then
    perform pg_catalog.set_config('ev.via_funcao', 'on', true);
    update public.ev_inscricoes set situacao = 'expirada', email_token_hash = null, pendente_ate = null, segura_vaga = null
     where id = v_id;
    perform pg_catalog.set_config('ev.via_funcao', 'off', true);
    perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_ev, v_id, 'inscricao_expirada', 'sistema', null, 'pagina',
      pg_catalog.jsonb_build_object('motivo', 'esgotado'));
    resultado := 'esgotado';
    return next;
    return;
  end if;

  select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
  if v_vaga then
    v_situacao := 'confirmada';
  else
    v_situacao := 'lista_espera';
    select coalesce(max(posicao_espera), 0) + 1 into v_posicao from public.ev_inscricoes
     where evento_id = v_ev and situacao = 'lista_espera';
  end if;
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = v_situacao, posicao_espera = v_posicao, ingresso_token_hash = v_hash,
         confirmada_em = case when v_situacao = 'confirmada' then pg_catalog.now() end,
         email_token_hash = null, pendente_ate = null, segura_vaga = null
   where id = v_id;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_ev, v_id, 'email_confirmado', 'participante_link', null, 'pagina',
    pg_catalog.jsonb_build_object('situacao', v_situacao));
  resultado := v_situacao::text;
  posicao := v_posicao;
  token := v_token;
  return next;
end $$;


ALTER FUNCTION "public"."ev_fn_confirmar_email"("p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_consome_acao_pendente"("p_usuario" "uuid", "p_token_hash" "text") RETURNS TABLE("acao" "text", "organizacao_id" "uuid", "parametros" "jsonb")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare v_a public.ev_acoes_pendentes;
begin
  update public.ev_acoes_pendentes a set confirmada_em = pg_catalog.now()
   where a.token_hash = p_token_hash and a.usuario_id = p_usuario and a.confirmada_em is null and a.expira_em > pg_catalog.now()
  returning a.* into v_a;
  if v_a.id is not null then
    acao := v_a.acao; organizacao_id := v_a.organizacao_id; parametros := v_a.parametros;
    return next;
    return;
  end if;
  select * into v_a from public.ev_acoes_pendentes a where a.token_hash = p_token_hash;
  if v_a.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  elsif v_a.usuario_id <> p_usuario then
    raise exception 'outro_usuario' using errcode = 'P0001';
  elsif v_a.confirmada_em is not null then
    raise exception 'acao_usada' using errcode = 'P0001';
  else
    raise exception 'acao_vencida' using errcode = 'P0001';
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_consome_acao_pendente"("p_usuario" "uuid", "p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) RETURNS boolean
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_inicio timestamptz := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.now()) / p_janela_s) * p_janela_s);
  v_n integer;
begin
  insert into public.ev_limites (chave, acao, janela_inicio, contagem)
  values (p_chave, p_acao, v_inicio, 1)
  on conflict (chave, acao, janela_inicio) do update set contagem = public.ev_limites.contagem + 1
  returning contagem into v_n;
  return v_n <= p_max;
end $$;


ALTER FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_id uuid;
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  if exists (select 1 from public.ev_membros m join public.ev_usuarios u on u.id = m.usuario_id
              where m.organizacao_id = p_organizacao and m.removido_em is null
                and u.email operator(extensions.=) p_email::extensions.citext) then
    raise exception 'ja_membro' using errcode = 'P0001';
  end if;
  update public.ev_convites set cancelado_em = pg_catalog.now()
   where organizacao_id = p_organizacao and email operator(extensions.=) p_email::extensions.citext
     and aceito_em is null and cancelado_em is null;
  if (select count(*) from public.ev_convites
       where organizacao_id = p_organizacao and aceito_em is null and cancelado_em is null
         and expira_em > pg_catalog.now()) >= p_max_pendentes then
    raise exception 'limite_convites' using errcode = 'P0001';
  end if;
  insert into public.ev_convites (organizacao_id, email, papel, token_hash, convidado_por, expira_em)
  values (p_organizacao, p_email, p_papel, p_token_hash, p_usuario,
          pg_catalog.now() + pg_catalog.make_interval(secs => p_validade_s))
  returning id into v_id;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'membro_convidado', 'usuario', p_usuario,
    'formulario', pg_catalog.jsonb_build_object('convite_id', v_id, 'papel', p_papel));
  return v_id;
end $$;


ALTER FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cria_acao_pendente"("p_usuario" "uuid", "p_organizacao" "uuid", "p_acao" "text", "p_parametros" "jsonb", "p_resumo" "text", "p_token_hash" "text") RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_id uuid;
begin
  if p_acao = 'excluir_organizacao' then
    perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  elsif p_acao in ('cancelar_evento', 'remover_inscrito') then
    perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  elsif p_acao = 'excluir_meus_dados' then
    p_organizacao := null;
  else
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into public.ev_acoes_pendentes (usuario_id, organizacao_id, acao, parametros, resumo, token_hash, expira_em)
  values (p_usuario, p_organizacao, p_acao, coalesce(p_parametros, '{}'), pg_catalog.btrim(p_resumo), p_token_hash, pg_catalog.now() + interval '15 minutes')
  returning id into v_id;
  return v_id;
end $$;


ALTER FUNCTION "public"."ev_fn_cria_acao_pendente"("p_usuario" "uuid", "p_organizacao" "uuid", "p_acao" "text", "p_parametros" "jsonb", "p_resumo" "text", "p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $_$
begin
  if not exists (select 1 from public.ev_oauth_clientes where id = p_cliente and p_redirect_uri = any (redirect_uris))
     or p_code_challenge !~ '^[A-Za-z0-9_-]{43}$'
     or not (coalesce(p_escopos, '{}') <@ array['participar', 'organizar'] and 'participar' = any (p_escopos))
     or ('organizar' = any (p_escopos)) <> (p_organizacao is not null) then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ev_usuarios
                 where id = p_usuario and suspenso_em is null and termos_aceitos_em is not null) then
    raise exception 'usuario_invalido' using errcode = 'P0001';
  end if;
  if p_organizacao is not null and not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = p_organizacao and m.usuario_id = p_usuario
          and m.removido_em is null and o.excluida_em is null) then
    raise exception 'membro_invalido' using errcode = 'P0001';
  end if;
  insert into public.ev_oauth_codigos (codigo_hash, cliente_id, usuario_id, organizacao_id, escopos,
                                       code_challenge, redirect_uri, expira_em)
  values (p_codigo_hash, p_cliente, p_usuario, p_organizacao, p_escopos, p_code_challenge, p_redirect_uri,
          pg_catalog.now() + pg_catalog.make_interval(secs => p_validade_s));
end $_$;


ALTER FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_org uuid;
begin
  -- Trava o usuário: duas criações simultâneas da mesma pessoa contam uma depois da outra.
  perform 1 from public.ev_usuarios where id = p_usuario and suspenso_em is null for update;
  if not found then
    raise exception 'usuario_invalido' using errcode = 'P0001';
  end if;
  if p_limite is not null and (select count(*) from public.ev_organizacoes
                               where criada_por = p_usuario and excluida_em is null) >= p_limite then
    raise exception 'limite_organizacoes' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_organizacoes where slug = p_slug) then
    raise exception 'slug_em_uso' using errcode = 'P0001';
  end if;
  insert into public.ev_organizacoes (nome, slug, email_contato, criada_por)
  values (p_nome, p_slug, p_email_contato, p_usuario)
  returning id into v_org;
  insert into public.ev_membros (organizacao_id, usuario_id, papel)
  values (v_org, p_usuario, 'administrador');
  perform public.ev_fn_registra_trilha(v_org, null, null, 'organizacao_criada', 'usuario', p_usuario, 'web',
    pg_catalog.jsonb_build_object('organizacao_id', v_org));
  return v_org;
end $$;


ALTER FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_desfazer_checkin"("p_usuario" "uuid", "p_inscricao" "uuid", "p_origem" "text") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_i public.ev_inscricoes;
  v_e public.ev_eventos;
begin
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if v_i.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  v_e := public.ev_fn_exige_porta(p_usuario, v_i.evento_id);
  if v_i.checkin_em is null then
    raise exception 'sem_checkin' using errcode = 'P0001';
  end if;
  if v_i.checkin_em < pg_catalog.now() - interval '24 hours' then
    raise exception 'desfazer_expirado' using errcode = 'P0001';
  end if;
  update public.ev_inscricoes set checkin_em = null, checkin_por = null where id = p_inscricao;
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_e.id, p_inscricao, 'checkin_desfeito', 'usuario', p_usuario, p_origem, '{}');
  return v_i.nome;
end $$;


ALTER FUNCTION "public"."ev_fn_desfazer_checkin"("p_usuario" "uuid", "p_inscricao" "uuid", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_despublica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_e public.ev_eventos;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  select * into v_e from public.ev_eventos where id = p_evento and organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao <> 'publicado' then
    raise exception 'evento_nao_publicado' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_inscricoes where evento_id = p_evento
              and situacao in ('pendente_email', 'confirmada', 'lista_espera')) then
    raise exception 'evento_com_inscricoes' using errcode = 'P0001';
  end if;
  update public.ev_eventos set situacao = 'rascunho' where id = p_evento;
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'evento_despublicado',
    case when p_origem = 'mcp' then 'agente' else 'usuario' end, p_usuario, p_origem, '{}'::jsonb);
end $$;


ALTER FUNCTION "public"."ev_fn_despublica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_o public.ev_organizacoes;
  v_campos text[] := '{}';
begin
  select * into v_o from public.ev_organizacoes where id = p_organizacao and excluida_em is null for update;
  if v_o.id is null or not exists (
       select 1 from public.ev_membros where organizacao_id = p_organizacao and usuario_id = p_usuario
          and papel = 'administrador' and removido_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
  if p_slug <> v_o.slug and exists (select 1 from public.ev_organizacoes where slug = p_slug) then
    raise exception 'slug_em_uso' using errcode = 'P0001';
  end if;
  if p_nome <> v_o.nome then v_campos := pg_catalog.array_append(v_campos, 'nome'); end if;
  if p_slug <> v_o.slug then v_campos := pg_catalog.array_append(v_campos, 'slug'); end if;
  if p_email_contato::extensions.citext operator(extensions.<>) v_o.email_contato then v_campos := pg_catalog.array_append(v_campos, 'email_contato'); end if;
  if p_descricao is distinct from v_o.descricao then v_campos := pg_catalog.array_append(v_campos, 'descricao'); end if;
  if p_origem not in ('formulario', 'mcp') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if pg_catalog.cardinality(v_campos) = 0 then
    return;
  end if;
  update public.ev_organizacoes
     set nome = p_nome, slug = p_slug, email_contato = p_email_contato, descricao = p_descricao
   where id = p_organizacao;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'organizacao_editada',
    case when p_origem = 'mcp' then 'agente' else 'usuario' end, p_usuario,
    p_origem, pg_catalog.jsonb_build_object('campos', v_campos));
end $$;


ALTER FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_u public.ev_usuarios;
begin
  select * into v_u from public.ev_usuarios where google_sub = p_google_sub for update;
  if v_u.id is not null and v_u.suspenso_em is not null then
    raise exception 'usuario_suspenso' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_usuarios
             where email operator(extensions.=) p_email::extensions.citext and google_sub <> p_google_sub) then
    raise exception 'email_em_uso' using errcode = 'P0001';
  end if;
  if v_u.id is null then
    insert into public.ev_usuarios (google_sub, email, nome)
    values (p_google_sub, p_email, p_nome)
    returning * into v_u;
    return pg_catalog.jsonb_build_object('usuario_id', v_u.id, 'novo', true);
  end if;
  update public.ev_usuarios set email = p_email, nome = p_nome
   where id = v_u.id and (email operator(extensions.<>) p_email::extensions.citext or nome <> p_nome);
  return pg_catalog.jsonb_build_object('usuario_id', v_u.id, 'novo', false);
end $$;


ALTER FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_excluir_dados_titular"("p_usuario" "uuid", "p_email" "text", "p_trilha_origem" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_email extensions.citext;
  v_ids uuid[];
  v_ev uuid;
  v_e public.ev_eventos;
  v_canceladas integer := 0;
  v_n integer;
  v_ocupava boolean;
  v_promovidos jsonb := '[]'::jsonb;
  v_ator text;
begin
  if p_trilha_origem not in ('formulario', 'web', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_usuario is not null then
    select u.email into v_email from public.ev_usuarios u where u.id = p_usuario;
    if v_email is null then
      raise exception 'nao_encontrado' using errcode = 'P0001';
    end if;
    v_ator := 'usuario';
  else
    v_email := nullif(pg_catalog.btrim(coalesce(p_email, '')), '')::extensions.citext;
    if v_email is null then
      raise exception 'invalid_request' using errcode = 'P0001';
    end if;
    v_ator := 'participante_link';
  end if;

  select coalesce(pg_catalog.array_agg(i.id), '{}') into v_ids from public.ev_inscricoes i
   where i.anonimizada_em is null and (i.email operator(extensions.=) v_email or (p_usuario is not null and i.usuario_id = p_usuario));

  -- Ativas sem check-in de eventos que não terminaram: cancela, evento por evento (trava do evento primeiro).
  for v_ev in
    select distinct i.evento_id from public.ev_inscricoes i
      join public.ev_eventos e on e.id = i.evento_id
     where i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera') and i.checkin_em is null and e.fim_em > pg_catalog.now()
  loop
    select * into v_e from public.ev_eventos where id = v_ev for update;
    select bool_or(i.situacao = 'confirmada' or (i.situacao = 'pendente_email' and coalesce(i.segura_vaga, false))) into v_ocupava
      from public.ev_inscricoes i where i.evento_id = v_ev and i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera') and i.checkin_em is null;
    perform pg_catalog.set_config('ev.via_funcao', 'on', true);
    update public.ev_inscricoes i
       set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'participante',
           posicao_espera = null, segura_vaga = null
     where i.evento_id = v_ev and i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera') and i.checkin_em is null;
    get diagnostics v_n = row_count;
    perform pg_catalog.set_config('ev.via_funcao', 'off', true);
    v_canceladas := v_canceladas + v_n;
    perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_ev, null, 'inscricao_cancelada', v_ator, p_usuario, p_trilha_origem,
      pg_catalog.jsonb_build_object('por', 'participante', 'motivo', 'exclusao_de_dados', 'total', v_n));
    if v_ocupava and v_e.situacao = 'publicado' then
      select v_promovidos || coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('evento_id', v_ev, 'inscricao_id', p.inscricao_id, 'token', p.token)), '[]'::jsonb)
        into v_promovidos from public.ev_fn_promove_espera(v_ev, p_trilha_origem) p;
    end if;
  end loop;

  v_n := public.ev_fn_anonimiza_inscricoes(v_ids);
  perform public.ev_fn_registra_trilha(null, null, null, 'dados_excluidos', v_ator, p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('anonimizadas', v_n, 'canceladas', v_canceladas));
  return pg_catalog.jsonb_build_object('anonimizadas', v_n, 'canceladas', v_canceladas, 'promovidos', v_promovidos);
end $$;


ALTER FUNCTION "public"."ev_fn_excluir_dados_titular"("p_usuario" "uuid", "p_email" "text", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_excluir_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_trilha_origem" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform 1 from public.ev_organizacoes o where o.id = p_organizacao for update;
  if exists (select 1 from public.ev_eventos e
              where e.organizacao_id = p_organizacao and e.situacao = 'publicado' and e.fim_em > pg_catalog.now()) then
    raise exception 'organizacao_com_eventos' using errcode = 'P0001';
  end if;
  update public.ev_organizacoes set excluida_em = pg_catalog.now() where id = p_organizacao and excluida_em is null;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'organizacao_excluida', 'usuario', p_usuario, p_trilha_origem, '{}'::jsonb);
end $$;


ALTER FUNCTION "public"."ev_fn_excluir_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = p_organizacao and m.usuario_id = p_usuario and m.papel = 'administrador'
          and m.removido_em is null and o.excluida_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_exige_organizador"("p_usuario" "uuid", "p_organizacao" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = p_organizacao and m.usuario_id = p_usuario
          and m.papel in ('administrador', 'organizador') and m.removido_em is null and o.excluida_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_exige_organizador"("p_usuario" "uuid", "p_organizacao" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_sem_acento"("p" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE PARALLEL SAFE
    SET "search_path" TO ''
    AS $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))
$$;


ALTER FUNCTION "public"."ev_fn_sem_acento"("p" "text") OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."ev_eventos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizacao_id" "uuid" NOT NULL,
    "slug" "text" NOT NULL,
    "titulo" "text" NOT NULL,
    "descricao" "text" DEFAULT ''::"text" NOT NULL,
    "formato" "public"."ev_formato" NOT NULL,
    "local_nome" "text",
    "endereco" "text",
    "cidade" "text",
    "uf" character(2),
    "link_online" "text",
    "inicio_em" timestamp with time zone NOT NULL,
    "fim_em" timestamp with time zone NOT NULL,
    "fuso" "text" DEFAULT 'America/Sao_Paulo'::"text" NOT NULL,
    "capacidade" integer NOT NULL,
    "lista_espera_ativa" boolean DEFAULT true NOT NULL,
    "inscricoes_abrem_em" timestamp with time zone,
    "inscricoes_fecham_em" timestamp with time zone,
    "visibilidade" "public"."ev_visibilidade" DEFAULT 'nao_listado'::"public"."ev_visibilidade" NOT NULL,
    "situacao" "public"."ev_situacao_evento" DEFAULT 'rascunho'::"public"."ev_situacao_evento" NOT NULL,
    "publicado_em" timestamp with time zone,
    "cancelado_em" timestamp with time zone,
    "motivo_cancelamento" "text",
    "criado_por" "uuid" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "busca" "tsvector" GENERATED ALWAYS AS ("to_tsvector"('"portuguese"'::"regconfig", "public"."ev_fn_sem_acento"((((("titulo" || ' '::"text") || "descricao") || ' '::"text") || COALESCE("cidade", ''::"text"))))) STORED,
    CONSTRAINT "ev_eventos_capacidade_check" CHECK ((("capacidade" >= 1) AND ("capacidade" <= 10000))),
    CONSTRAINT "ev_eventos_cidade_check" CHECK (("char_length"("cidade") <= 80)),
    CONSTRAINT "ev_eventos_descricao_check" CHECK (("char_length"("descricao") <= 10000)),
    CONSTRAINT "ev_eventos_endereco_check" CHECK (("char_length"("endereco") <= 200)),
    CONSTRAINT "ev_eventos_fim" CHECK ((("fim_em" > "inicio_em") AND ("fim_em" <= ("inicio_em" + '3 days'::interval)))),
    CONSTRAINT "ev_eventos_link_online_check" CHECK ((("link_online" ~ '^https://'::"text") AND ("char_length"("link_online") <= 500))),
    CONSTRAINT "ev_eventos_local_nome_check" CHECK (("char_length"("local_nome") <= 120)),
    CONSTRAINT "ev_eventos_periodo" CHECK ((("inscricoes_fecham_em" IS NULL) OR ("inscricoes_abrem_em" IS NULL) OR ("inscricoes_fecham_em" > "inscricoes_abrem_em"))),
    CONSTRAINT "ev_eventos_slug_check" CHECK (("slug" ~ '^[a-z0-9-]{3,60}$'::"text")),
    CONSTRAINT "ev_eventos_titulo_check" CHECK ((("char_length"("titulo") >= 3) AND ("char_length"("titulo") <= 120))),
    CONSTRAINT "ev_eventos_uf_check" CHECK (("uf" ~ '^[A-Z]{2}$'::"text"))
);


ALTER TABLE "public"."ev_eventos" OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_exige_porta"("p_usuario" "uuid", "p_evento" "uuid") RETURNS "public"."ev_eventos"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_e public.ev_eventos;
begin
  select * into v_e from public.ev_eventos where id = p_evento;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = v_e.organizacao_id and m.usuario_id = p_usuario
          and m.removido_em is null and o.excluida_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
  return v_e;
end $$;


ALTER FUNCTION "public"."ev_fn_exige_porta"("p_usuario" "uuid", "p_evento" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_expirar_pendentes"("p_evento" "uuid") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_ev uuid;
begin
  for v_ev in
    select distinct i.evento_id from public.ev_inscricoes i
     where i.situacao = 'pendente_email' and i.pendente_ate <= pg_catalog.now()
       and (p_evento is null or i.evento_id = p_evento)
  loop
    perform 1 from public.ev_eventos where id = v_ev for update;
    perform pg_catalog.set_config('ev.via_funcao', 'on', true);
    update public.ev_inscricoes
       set situacao = 'expirada', email_token_hash = null, pendente_ate = null, segura_vaga = null
     where evento_id = v_ev and situacao = 'pendente_email' and pendente_ate <= pg_catalog.now();
    perform pg_catalog.set_config('ev.via_funcao', 'off', true);
    if exists (select 1 from public.ev_eventos where id = v_ev and situacao = 'publicado' and fim_em > pg_catalog.now()) then
      return query select * from public.ev_fn_promove_espera(v_ev, 'cron');
    end if;
  end loop;
end $$;


ALTER FUNCTION "public"."ev_fn_expirar_pendentes"("p_evento" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_expirar_pendentes_todas"() RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_ev uuid;
  v_promovidos jsonb := '[]'::jsonb;
begin
  for v_ev in
    select distinct i.evento_id from public.ev_inscricoes i
     where i.situacao = 'pendente_email' and i.pendente_ate <= pg_catalog.now()
     order by i.evento_id
  loop
    select v_promovidos || coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('evento_id', v_ev, 'inscricao_id', p.inscricao_id, 'token', p.token)), '[]'::jsonb)
      into v_promovidos from public.ev_fn_expirar_pendentes(v_ev) p;
  end loop;
  return pg_catalog.jsonb_build_object('promovidos', v_promovidos);
end $$;


ALTER FUNCTION "public"."ev_fn_expirar_pendentes_todas"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_faxina"() RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_encerrados integer;
  v_ids uuid[];
  v_anon integer;
  v_orgs integer;
  v_corpos integer;
  v_fila integer;
  v_trilha integer;
  v_limites integer;
  v_acoes integer;
begin
  update public.ev_eventos set situacao = 'encerrado'
   where situacao = 'publicado' and fim_em <= pg_catalog.now();
  get diagnostics v_encerrados = row_count;

  select coalesce(pg_catalog.array_agg(x.id), '{}') into v_ids from (
    select i.id from public.ev_inscricoes i
      join public.ev_eventos e on e.id = i.evento_id
      join public.ev_organizacoes o on o.id = e.organizacao_id
     where i.anonimizada_em is null
       and ((e.situacao = 'encerrado' and e.fim_em <= pg_catalog.now() - interval '12 months')
         or (e.situacao = 'cancelado' and e.cancelado_em <= pg_catalog.now() - interval '12 months')
         or (o.excluida_em <= pg_catalog.now() - interval '30 days'))
     limit 5000
  ) x;
  -- Inscrição ativa de evento que ainda não terminou (só acontece com organização excluída) é
  -- cancelada antes; nos eventos que já terminaram a situação fica (contagens).
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes i
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'organizacao', posicao_espera = null, segura_vaga = null
   where i.id = any (v_ids)
     and i.situacao in ('pendente_email', 'confirmada', 'lista_espera')
     and exists (select 1 from public.ev_eventos e where e.id = i.evento_id and e.fim_em > pg_catalog.now());
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  v_anon := public.ev_fn_anonimiza_inscricoes(v_ids);

  with o as (select id from public.ev_organizacoes where excluida_em <= pg_catalog.now() - interval '30 days'),
       c as (delete from public.ev_convites v using o where v.organizacao_id = o.id returning 1),
       r as (update public.ev_credenciais k set revogada_em = pg_catalog.now() from o
              where k.organizacao_id = o.id and k.revogada_em is null returning 1)
  select (select count(*) from c) + (select count(*) from r) into v_orgs;

  update public.ev_notificacoes set corpo_html = null, corpo_texto = null, anexo_ics = null
   where corpo_html is not null and criado_em <= pg_catalog.now() - interval '30 days';
  get diagnostics v_corpos = row_count;
  delete from public.ev_notificacoes where criado_em <= pg_catalog.now() - interval '12 months';
  get diagnostics v_fila = row_count;

  perform pg_catalog.set_config('ev.faxina_trilha', 'on', true);
  delete from public.ev_trilha where criado_em < pg_catalog.now() - interval '24 months';
  get diagnostics v_trilha = row_count;
  perform pg_catalog.set_config('ev.faxina_trilha', 'off', true);

  delete from public.ev_limites where janela_inicio <= pg_catalog.now() - interval '2 days';
  get diagnostics v_limites = row_count;
  delete from public.ev_acoes_pendentes where expira_em <= pg_catalog.now() - interval '1 day';
  get diagnostics v_acoes = row_count;

  return pg_catalog.jsonb_build_object(
    'eventos_encerrados', v_encerrados, 'inscricoes_anonimizadas', v_anon, 'organizacoes_limpas', v_orgs,
    'corpos_apagados', v_corpos, 'notificacoes_apagadas', v_fila, 'trilha_apagada', v_trilha,
    'limites_apagados', v_limites, 'pedidos_apagados', v_acoes);
end $$;


ALTER FUNCTION "public"."ev_fn_faxina"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_ingresso_chat"("p_inscricao" "uuid") RETURNS "text"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_token text;
  v_hash text;
  v_n integer;
begin
  select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
  update public.ev_inscricoes set ingresso_chat_hash = v_hash
   where id = p_inscricao and situacao in ('confirmada', 'lista_espera');
  get diagnostics v_n = row_count;
  return case when v_n = 1 then v_token end;
end $$;


ALTER FUNCTION "public"."ev_fn_ingresso_chat"("p_inscricao" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_inscrever"("p_evento" "uuid", "p_usuario" "uuid", "p_nome" "text", "p_email" "text", "p_origem" "text", "p_respostas" "jsonb", "p_email_token_hash" "text", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "situacao" "text", "posicao" integer, "token" "text", "nova" boolean)
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_ex public.ev_inscricoes;
  v_p public.ev_perguntas;
  v_valor text;
  v_vaga boolean;
  v_situacao public.ev_situacao_inscricao;
  v_posicao integer;
  v_token text;
  v_hash text;
  v_id uuid;
  v_ator text;
  v_ator_usuario uuid;
begin
  if p_origem not in ('agente', 'pagina', 'equipe') or p_trilha_origem not in ('mcp', 'formulario', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_origem = 'equipe' and coalesce(pg_catalog.current_setting('ev.ator', true), '') = '' then
    raise exception 'invalid_request' using errcode = 'P0001'; -- só por ev_fn_adicionar_inscrito
  end if;
  select * into v_e from public.ev_eventos where id = p_evento for update;
  if v_e.id is null or v_e.situacao <> 'publicado'
     or exists (select 1 from public.ev_organizacoes o where o.id = v_e.organizacao_id and o.excluida_em is not null) then
    raise exception 'evento_indisponivel' using errcode = 'P0001';
  end if;

  -- Já inscrito com este e-mail: devolve a existente (11.7).
  select * into v_ex from public.ev_inscricoes
   where evento_id = p_evento and email operator(extensions.=) p_email::extensions.citext
     and situacao in ('pendente_email', 'confirmada', 'lista_espera');
  if v_ex.id is not null then
    inscricao_id := v_ex.id; situacao := v_ex.situacao::text; posicao := v_ex.posicao_espera; token := null; nova := false;
    return next;
    return;
  end if;

  -- Período de inscrição (11.3); a equipe adiciona fora dele (quem chega na porta).
  if p_origem <> 'equipe' then
    if pg_catalog.now() < coalesce(v_e.inscricoes_abrem_em, v_e.publicado_em) then
      raise exception 'inscricoes_ainda_fechadas' using errcode = 'P0001';
    end if;
    if pg_catalog.now() >= coalesce(v_e.inscricoes_fecham_em, v_e.inicio_em) then
      raise exception 'inscricoes_encerradas' using errcode = 'P0001';
    end if;
  end if;
  if p_origem = 'equipe' and pg_catalog.now() >= v_e.fim_em then
    raise exception 'inscricoes_encerradas' using errcode = 'P0001';
  end if;

  -- Respostas: obrigatórias presentes, escolha dentro das opções, sim ou não, até 500 caracteres.
  for v_p in select * from public.ev_perguntas where evento_id = p_evento and arquivada_em is null order by ordem loop
    v_valor := nullif(pg_catalog.btrim(coalesce(p_respostas->>(v_p.id::text), '')), '');
    if v_valor is null then
      if v_p.obrigatoria then
        raise exception 'resposta_obrigatoria' using errcode = 'P0001', detail = v_p.ordem::text;
      end if;
      continue;
    end if;
    if pg_catalog.char_length(v_valor) > 500
       or (v_p.tipo = 'escolha_unica' and not (v_valor = any (v_p.opcoes)))
       or (v_p.tipo = 'sim_nao' and v_valor not in ('sim', 'nao')) then
      raise exception 'resposta_invalida' using errcode = 'P0001', detail = v_p.ordem::text;
    end if;
  end loop;

  -- Vaga (11.4): contada com o evento travado.
  -- Há vaga só se sobra lugar E ninguém espera: com gente na espera, quem chega entra no fim da
  -- fila (a vaga é da espera, promovida por ev_fn_preenche_vagas ou pela faxina).
  v_vaga := public.ev_fn_ocupadas(p_evento) < v_e.capacidade
            and not exists (select 1 from public.ev_inscricoes where evento_id = p_evento and situacao = 'lista_espera');
  if not v_vaga and not v_e.lista_espera_ativa then
    raise exception 'esgotado' using errcode = 'P0001';
  end if;
  if p_email_token_hash is not null then
    v_situacao := 'pendente_email';
  elsif v_vaga then
    v_situacao := 'confirmada';
    select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
  else
    v_situacao := 'lista_espera';
    select coalesce(max(posicao_espera), 0) + 1 into v_posicao from public.ev_inscricoes
     where evento_id = p_evento and situacao = 'lista_espera';
  end if;
  insert into public.ev_inscricoes (evento_id, usuario_id, nome, email, situacao, posicao_espera, origem,
    ingresso_token_hash, email_token_hash, pendente_ate, segura_vaga, confirmada_em)
  values (p_evento, p_usuario, pg_catalog.btrim(p_nome), p_email::extensions.citext, v_situacao, v_posicao,
    p_origem::public.ev_origem_inscricao, v_hash, p_email_token_hash,
    case when p_email_token_hash is not null then pg_catalog.now() + interval '30 minutes' end,
    case when p_email_token_hash is not null then v_vaga end,
    case when v_situacao = 'confirmada' then pg_catalog.now() end)
  returning id into v_id;

  insert into public.ev_respostas (inscricao_id, pergunta_id, valor)
  select v_id, p.id, pg_catalog.btrim(p_respostas->>(p.id::text))
    from public.ev_perguntas p
   where p.evento_id = p_evento and p.arquivada_em is null
     and nullif(pg_catalog.btrim(coalesce(p_respostas->>(p.id::text), '')), '') is not null;

  if p_origem = 'equipe' then
    v_ator := case p_trilha_origem when 'mcp' then 'agente' else 'usuario' end;
    v_ator_usuario := pg_catalog.current_setting('ev.ator', true)::uuid;
  else
    v_ator := case p_trilha_origem when 'mcp' then 'agente' when 'formulario' then 'usuario' else 'participante_link' end;
    v_ator_usuario := p_usuario;
  end if;
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_id, 'inscricao_criada', v_ator, v_ator_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao', v_situacao, 'origem', p_origem));
  inscricao_id := v_id; situacao := v_situacao::text; posicao := v_posicao; token := v_token; nova := true;
  return next;
end $$;


ALTER FUNCTION "public"."ev_fn_inscrever"("p_evento" "uuid", "p_usuario" "uuid", "p_nome" "text", "p_email" "text", "p_origem" "text", "p_respostas" "jsonb", "p_email_token_hash" "text", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_antes public.ev_papel;
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  select papel into v_antes from public.ev_membros
   where id = p_membro and organizacao_id = p_organizacao and removido_em is null for update;
  if v_antes is null then
    raise exception 'membro_invalido' using errcode = 'P0001';
  end if;
  if v_antes = p_papel then
    return;
  end if;
  update public.ev_membros set papel = p_papel where id = p_membro;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'papel_mudado', 'usuario', p_usuario,
    'formulario', pg_catalog.jsonb_build_object('membro_id', p_membro, 'de', v_antes, 'para', p_papel));
end $$;


ALTER FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_novo_ingresso"("p_inscricao" "uuid") RETURNS TABLE("tipo" "text", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_i public.ev_inscricoes;
  v_token text;
  v_hash text;
begin
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if v_i.id is null then
    return;
  end if;
  select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
  if v_i.situacao in ('confirmada', 'lista_espera') then
    update public.ev_inscricoes
       set ingresso_token_hash = v_hash, ingresso_chat_hash = null, ingresso_versao = ingresso_versao + 1
     where id = p_inscricao;
    tipo := 'ingresso';
  elsif v_i.situacao = 'pendente_email' and v_i.pendente_ate > pg_catalog.now() then
    update public.ev_inscricoes set email_token_hash = v_hash where id = p_inscricao;
    tipo := 'confirmacao';
  else
    return;
  end if;
  perform public.ev_fn_registra_trilha(
    (select e.organizacao_id from public.ev_eventos e where e.id = v_i.evento_id), v_i.evento_id, p_inscricao,
    'ingresso_reenviado', 'participante_link', null, 'pagina', pg_catalog.jsonb_build_object('tipo', tipo));
  token := v_token;
  return next;
end $$;


ALTER FUNCTION "public"."ev_fn_novo_ingresso"("p_inscricao" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_novo_token"(OUT "token" "text", OUT "hash" "text") RETURNS "record"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  token := pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  hash := pg_catalog.encode(extensions.digest(token, 'sha256'), 'hex');
end $$;


ALTER FUNCTION "public"."ev_fn_novo_token"(OUT "token" "text", OUT "hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_ocupadas"("p_evento" "uuid") RETURNS integer
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select count(*)::integer from public.ev_inscricoes
   where evento_id = p_evento
     and (situacao = 'confirmada'
          or (situacao = 'pendente_email' and segura_vaga and pendente_ate > pg_catalog.now()))
$$;


ALTER FUNCTION "public"."ev_fn_ocupadas"("p_evento" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_pede_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") RETURNS TABLE("inscricao_id" "uuid", "email" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
begin
  return query
  update public.ev_inscricoes i
     set dados_codigo_hash = p_codigo_hash, dados_codigo_ate = pg_catalog.now() + interval '10 minutes', dados_codigo_tentativas = 0
   where (i.ingresso_token_hash = p_token_hash or i.ingresso_chat_hash = p_token_hash) and i.anonimizada_em is null
  returning i.id, i.email::text;
  if not found then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_pede_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_pede_reemissao"("p_inscricao" "uuid", "p_token_hash" "text") RETURNS boolean
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_n integer;
begin
  update public.ev_inscricoes
     set reemissao_token_hash = p_token_hash, reemissao_ate = pg_catalog.now() + interval '30 minutes'
   where id = p_inscricao and situacao in ('confirmada', 'lista_espera');
  get diagnostics v_n = row_count;
  return v_n = 1;
end $$;


ALTER FUNCTION "public"."ev_fn_pede_reemissao"("p_inscricao" "uuid", "p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_preenche_vagas"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare v_e public.ev_eventos;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  select * into v_e from public.ev_eventos where id = p_evento and organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(p_evento, p_trilha_origem);
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_preenche_vagas"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_promove_espera"("p_evento" "uuid", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_token text;
  v_hash text;
begin
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  select * into v_e from public.ev_eventos where id = p_evento;
  while public.ev_fn_ocupadas(p_evento) < v_e.capacidade loop
    select * into v_i from public.ev_inscricoes
     where evento_id = p_evento and situacao = 'lista_espera'
     order by posicao_espera limit 1 for update;
    exit when v_i.id is null;
    select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
    update public.ev_inscricoes
       set situacao = 'confirmada', posicao_espera = null, confirmada_em = pg_catalog.now(), ingresso_token_hash = v_hash
     where id = v_i.id;
    perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_i.id, 'inscricao_promovida', 'sistema', null, p_trilha_origem, '{}'::jsonb);
    inscricao_id := v_i.id;
    token := v_token;
    return next;
    v_i := null;
  end loop;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
end $$;


ALTER FUNCTION "public"."ev_fn_promove_espera"("p_evento" "uuid", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_publica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_e public.ev_eventos;
  v_falta text[] := '{}';
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  select * into v_e from public.ev_eventos where id = p_evento and organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao <> 'rascunho' then
    raise exception 'evento_nao_rascunho' using errcode = 'P0001';
  end if;
  if pg_catalog.btrim(v_e.descricao) = '' then v_falta := pg_catalog.array_append(v_falta, 'descricao'); end if;
  if v_e.inicio_em <= pg_catalog.now() then v_falta := pg_catalog.array_append(v_falta, 'inicio_futuro'); end if;
  if v_e.formato = 'presencial' and (coalesce(pg_catalog.btrim(v_e.local_nome), '') = '' or coalesce(pg_catalog.btrim(v_e.cidade), '') = '' or v_e.uf is null) then
    v_falta := pg_catalog.array_append(v_falta, 'local');
  end if;
  if v_e.formato = 'online' and v_e.link_online is null then v_falta := pg_catalog.array_append(v_falta, 'link_online'); end if;
  if pg_catalog.cardinality(v_falta) > 0 then
    raise exception 'evento_incompleto' using errcode = 'P0001', detail = pg_catalog.array_to_string(v_falta, ',');
  end if;
  update public.ev_eventos set situacao = 'publicado', publicado_em = coalesce(publicado_em, pg_catalog.now()) where id = p_evento;
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'evento_publicado',
    case when p_origem = 'mcp' then 'agente' else 'usuario' end, p_usuario, p_origem, '{}'::jsonb);
end $$;


ALTER FUNCTION "public"."ev_fn_publica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_reemite_ingresso"("p_token_hash" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_i public.ev_inscricoes;
  v_token text;
begin
  select * into v_i from public.ev_inscricoes where reemissao_token_hash = p_token_hash for update;
  if v_i.id is null or v_i.reemissao_ate <= pg_catalog.now() or v_i.situacao not in ('confirmada', 'lista_espera') then
    return;
  end if;
  update public.ev_inscricoes set reemissao_token_hash = null, reemissao_ate = null where id = v_i.id;
  select n.token into v_token from public.ev_fn_novo_ingresso(v_i.id) n;
  inscricao_id := v_i.id;
  token := v_token;
  return next;
end $$;


ALTER FUNCTION "public"."ev_fn_reemite_ingresso"("p_token_hash" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_registra_mensagem"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_publico" "text", "p_assunto" "text", "p_corpo" "text", "p_trilha_origem" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_e public.ev_eventos;
  v_id uuid;
  v_total integer;
  v_ids uuid[];
  v_emails text[];
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_publico not in ('todos', 'confirmados', 'lista_espera', 'presentes', 'ausentes') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_trilha_origem not in ('mcp', 'formulario') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao for update;
  if v_e.id is null or v_e.situacao not in ('publicado', 'encerrado') then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ev_mensagens m where m.evento_id = p_evento and m.criado_em > pg_catalog.now() - interval '24 hours') >= 5 then
    raise exception 'limite_mensagens' using errcode = 'P0001';
  end if;

  select pg_catalog.array_agg(i.id order by i.criado_em), pg_catalog.array_agg(i.email::text order by i.criado_em)
    into v_ids, v_emails
    from public.ev_inscricoes i
   where i.evento_id = p_evento and i.anonimizada_em is null
     and case p_publico
           when 'todos' then i.situacao in ('confirmada', 'lista_espera')
           when 'confirmados' then i.situacao = 'confirmada'
           when 'lista_espera' then i.situacao = 'lista_espera'
           when 'presentes' then i.situacao = 'confirmada' and i.checkin_em is not null
           when 'ausentes' then i.situacao = 'confirmada' and i.checkin_em is null
         end;
  v_total := coalesce(pg_catalog.array_length(v_ids, 1), 0);
  if v_total = 0 then
    raise exception 'sem_destinatarios' using errcode = 'P0001';
  end if;

  insert into public.ev_mensagens (evento_id, enviada_por, publico, assunto, corpo, total_destinatarios)
  values (p_evento, p_usuario, p_publico::public.ev_publico_mensagem, pg_catalog.btrim(p_assunto), pg_catalog.btrim(p_corpo), v_total)
  returning id into v_id;
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'mensagem_enviada',
    case p_trilha_origem when 'mcp' then 'agente' else 'usuario' end, p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('mensagem_id', v_id, 'publico', p_publico, 'total', v_total));
  return pg_catalog.jsonb_build_object('mensagem_id', v_id, 'destinatarios',
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('inscricao_id', x.i, 'email', x.e) order by x.n)
       from unnest(v_ids, v_emails) with ordinality as x(i, e, n)));
end $$;


ALTER FUNCTION "public"."ev_fn_registra_mensagem"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_publico" "text", "p_assunto" "text", "p_corpo" "text", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb" DEFAULT '{}'::"jsonb") RETURNS bigint
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_id bigint;
begin
  insert into public.ev_trilha (organizacao_id, evento_id, inscricao_id, tipo, ator_tipo, ator_usuario_id, origem, dados)
  values (p_organizacao, p_evento, p_inscricao, p_tipo, p_ator_tipo, p_ator_usuario, p_origem, coalesce(p_dados, '{}'))
  returning id into v_id;
  return v_id;
end $$;


ALTER FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if p_ui is null or p_ui not in ('sim', 'nao') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update public.ev_credenciais
     set ui_cliente = p_ui
   where id = p_credencial
     and revogada_em is null
     and ui_cliente is distinct from p_ui;
end;
$$;


ALTER FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  update public.ev_membros set removido_em = pg_catalog.now()
   where id = p_membro and organizacao_id = p_organizacao and removido_em is null;
  if not found then
    raise exception 'membro_invalido' using errcode = 'P0001';
  end if;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'membro_removido', 'usuario', p_usuario,
    'formulario', pg_catalog.jsonb_build_object('membro_id', p_membro));
end $$;


ALTER FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_remover_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_inscricao" "uuid", "p_trilha_origem" "text") RETURNS TABLE("inscricao_id" "uuid", "token" "text")
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
#variable_conflict use_column
declare
  v_evento uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_ocupava boolean;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select i.evento_id into v_evento from public.ev_inscricoes i
    join public.ev_eventos e on e.id = i.evento_id
   where i.id = p_inscricao and e.organizacao_id = p_organizacao;
  if v_evento is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  -- Ordem das travas: evento, depois inscrição (a mesma do inscrever).
  select * into v_e from public.ev_eventos where id = v_evento for update;
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if v_i.situacao not in ('pendente_email', 'confirmada', 'lista_espera') then
    raise exception 'inscricao_inativa' using errcode = 'P0001';
  end if;
  v_ocupava := v_i.situacao = 'confirmada' or (v_i.situacao = 'pendente_email' and coalesce(v_i.segura_vaga, false));
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'organizacao',
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where id = p_inscricao;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(p_organizacao, v_evento, p_inscricao, 'inscricao_removida', 'usuario', p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao_antes', v_i.situacao));
  if v_ocupava and v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(v_evento, p_trilha_origem);
  end if;
end $$;


ALTER FUNCTION "public"."ev_fn_remover_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_inscricao" "uuid", "p_trilha_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_resumo_eventos"("p_organizacao" "uuid") RETURNS TABLE("evento_id" "uuid", "confirmadas" integer, "espera" integer, "pendentes" integer, "checkins" integer, "ocupadas" integer)
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select e.id,
         (count(*) filter (where i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'lista_espera'))::integer,
         (count(*) filter (where i.situacao = 'pendente_email' and i.pendente_ate > pg_catalog.now()))::integer,
         (count(*) filter (where i.checkin_em is not null and i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'confirmada'
                           or (i.situacao = 'pendente_email' and i.segura_vaga and i.pendente_ate > pg_catalog.now())))::integer
    from public.ev_eventos e left join public.ev_inscricoes i on i.evento_id = e.id
   where e.organizacao_id = p_organizacao
   group by e.id
$$;


ALTER FUNCTION "public"."ev_fn_resumo_eventos"("p_organizacao" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_org uuid;
begin
  update public.ev_credenciais set revogada_em = pg_catalog.now()
   where id = p_credencial and usuario_id = p_usuario and revogada_em is null
  returning organizacao_id into v_org;
  if not found then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  perform public.ev_fn_registra_trilha(v_org, null, null, 'conector_desconectado', 'usuario', p_usuario,
    'formulario', pg_catalog.jsonb_build_object('credencial_id', p_credencial));
end $$;


ALTER FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_salva_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_dados" "jsonb", "p_perguntas" "jsonb", "p_origem" "text") RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_e public.ev_eventos;
  v_id uuid;
  v_ocupadas integer;
  v_p jsonb;
  v_ordem smallint := 0;
  v_antiga public.ev_perguntas;
  v_tem_resposta boolean;
  v_ids uuid[] := '{}';
  v_opcoes text[];
  v_falta text[];
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_origem not in ('formulario', 'mcp') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if pg_catalog.jsonb_array_length(coalesce(p_perguntas, '[]')) > 5 then
    raise exception 'perguntas_demais' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.ev_eventos where slug = p_dados->>'slug' and id is distinct from p_evento) then
    raise exception 'slug_evento_em_uso' using errcode = 'P0001';
  end if;

  if p_evento is null then
    insert into public.ev_eventos (organizacao_id, slug, titulo, descricao, formato, local_nome, endereco, cidade, uf,
      link_online, inicio_em, fim_em, fuso, capacidade, lista_espera_ativa, inscricoes_abrem_em, inscricoes_fecham_em,
      visibilidade, criado_por)
    values (p_organizacao, p_dados->>'slug', p_dados->>'titulo', coalesce(p_dados->>'descricao', ''),
      (p_dados->>'formato')::public.ev_formato, p_dados->>'local_nome', p_dados->>'endereco', p_dados->>'cidade',
      p_dados->>'uf', p_dados->>'link_online', (p_dados->>'inicio_em')::timestamptz, (p_dados->>'fim_em')::timestamptz,
      coalesce(p_dados->>'fuso', 'America/Sao_Paulo'), (p_dados->>'capacidade')::integer,
      coalesce((p_dados->>'lista_espera_ativa')::boolean, true), (p_dados->>'inscricoes_abrem_em')::timestamptz,
      (p_dados->>'inscricoes_fecham_em')::timestamptz,
      coalesce((p_dados->>'visibilidade')::public.ev_visibilidade, 'nao_listado'), p_usuario)
    returning id into v_id;
    perform public.ev_fn_registra_trilha(p_organizacao, v_id, null, 'evento_criado',
      case when p_origem = 'mcp' then 'agente' else 'usuario' end, p_usuario, p_origem, '{}'::jsonb);
  else
    -- Trava o evento: a contagem de ocupadas e a nova capacidade valem juntas (11.18).
    select * into v_e from public.ev_eventos where id = p_evento and organizacao_id = p_organizacao for update;
    if v_e.id is null then
      raise exception 'nao_encontrado' using errcode = 'P0001';
    end if;
    if v_e.situacao in ('cancelado', 'encerrado') then
      raise exception 'evento_fechado' using errcode = 'P0001';
    end if;
    v_ocupadas := public.ev_fn_ocupadas(p_evento);
    if (p_dados->>'capacidade')::integer < v_ocupadas then
      raise exception 'capacidade_abaixo' using errcode = 'P0001', detail = v_ocupadas::text;
    end if;
    update public.ev_eventos set
      slug = p_dados->>'slug', titulo = p_dados->>'titulo', descricao = coalesce(p_dados->>'descricao', ''),
      formato = (p_dados->>'formato')::public.ev_formato, local_nome = p_dados->>'local_nome',
      endereco = p_dados->>'endereco', cidade = p_dados->>'cidade', uf = p_dados->>'uf',
      link_online = p_dados->>'link_online', inicio_em = (p_dados->>'inicio_em')::timestamptz,
      fim_em = (p_dados->>'fim_em')::timestamptz, fuso = coalesce(p_dados->>'fuso', 'America/Sao_Paulo'),
      capacidade = (p_dados->>'capacidade')::integer,
      lista_espera_ativa = coalesce((p_dados->>'lista_espera_ativa')::boolean, true),
      inscricoes_abrem_em = (p_dados->>'inscricoes_abrem_em')::timestamptz,
      inscricoes_fecham_em = (p_dados->>'inscricoes_fecham_em')::timestamptz,
      visibilidade = coalesce((p_dados->>'visibilidade')::public.ev_visibilidade, 'nao_listado')
     where id = p_evento;
    v_id := p_evento;
    -- Publicado continua completo (11.2): descrição e local (presencial) ou link (online). O início
    -- no passado não entra aqui: um evento em andamento ainda pode ser corrigido.
    if v_e.situacao = 'publicado' then
      select * into v_e from public.ev_eventos where id = p_evento;
      v_falta := '{}';
      if pg_catalog.btrim(v_e.descricao) = '' then v_falta := pg_catalog.array_append(v_falta, 'descricao'); end if;
      if v_e.formato = 'presencial' and (coalesce(pg_catalog.btrim(v_e.local_nome), '') = '' or coalesce(pg_catalog.btrim(v_e.cidade), '') = '' or v_e.uf is null) then
        v_falta := pg_catalog.array_append(v_falta, 'local');
      end if;
      if v_e.formato = 'online' and v_e.link_online is null then v_falta := pg_catalog.array_append(v_falta, 'link_online'); end if;
      if pg_catalog.cardinality(v_falta) > 0 then
        raise exception 'evento_incompleto' using errcode = 'P0001', detail = pg_catalog.array_to_string(v_falta, ',');
      end if;
    end if;
    perform public.ev_fn_registra_trilha(p_organizacao, v_id, null, 'evento_editado',
      case when p_origem = 'mcp' then 'agente' else 'usuario' end, p_usuario, p_origem, '{}'::jsonb);
  end if;

  -- Perguntas. Primeiro tira todas as ativas da ordem (arquivando), para que a nova ordem não
  -- esbarre no índice único; depois reativa as que continuam, na posição nova.
  update public.ev_perguntas set arquivada_em = pg_catalog.now() where evento_id = v_id and arquivada_em is null;
  for v_p in select * from pg_catalog.jsonb_array_elements(coalesce(p_perguntas, '[]')) loop
    v_ordem := v_ordem + 1;
    v_opcoes := case when v_p->>'tipo' = 'escolha_unica'
                     then array(select pg_catalog.jsonb_array_elements_text(v_p->'opcoes')) end;
    v_antiga := null;
    if v_p->>'id' is not null and v_p->>'id' <> '' then
      select * into v_antiga from public.ev_perguntas where id = (v_p->>'id')::uuid and evento_id = v_id;
    end if;
    if v_antiga.id is not null then
      v_tem_resposta := exists (select 1 from public.ev_respostas where pergunta_id = v_antiga.id);
      if not v_tem_resposta or (v_antiga.tipo::text = v_p->>'tipo' and v_antiga.opcoes is not distinct from v_opcoes) then
        update public.ev_perguntas
           set ordem = v_ordem, texto = v_p->>'texto', tipo = (v_p->>'tipo')::public.ev_tipo_pergunta,
               opcoes = v_opcoes, obrigatoria = coalesce((v_p->>'obrigatoria')::boolean, false), arquivada_em = null
         where id = v_antiga.id;
        v_ids := pg_catalog.array_append(v_ids, v_antiga.id);
        continue;
      end if;
    end if;
    insert into public.ev_perguntas (evento_id, ordem, texto, tipo, opcoes, obrigatoria)
    values (v_id, v_ordem, v_p->>'texto', (v_p->>'tipo')::public.ev_tipo_pergunta, v_opcoes,
            coalesce((v_p->>'obrigatoria')::boolean, false))
    returning id into v_antiga.id;
    v_ids := pg_catalog.array_append(v_ids, v_antiga.id);
  end loop;
  -- As que saíram: sem resposta, apagadas; com resposta, ficam arquivadas.
  delete from public.ev_perguntas p
   where p.evento_id = v_id and p.arquivada_em is not null and not (p.id = any (v_ids))
     and not exists (select 1 from public.ev_respostas r where r.pergunta_id = p.id);
  return v_id;
end $$;


ALTER FUNCTION "public"."ev_fn_salva_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_dados" "jsonb", "p_perguntas" "jsonb", "p_origem" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_tamanho_banco"() RETURNS "jsonb"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select pg_catalog.jsonb_build_object(
    'total_mb', pg_catalog.round(pg_catalog.pg_database_size(pg_catalog.current_database()) / 1048576.0, 1),
    'ev_mb', pg_catalog.round(coalesce((select sum(pg_catalog.pg_total_relation_size(c.oid)) from pg_catalog.pg_class c
                                          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                                         where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'ev\_%'), 0) / 1048576.0, 1));
$$;


ALTER FUNCTION "public"."ev_fn_tamanho_banco"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") RETURNS "uuid"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_c public.ev_oauth_codigos;
  v_cred uuid;
begin
  select * into v_c from public.ev_oauth_codigos where codigo_hash = p_codigo_hash for update;
  if v_c.codigo_hash is null then
    return null;
  end if;
  if v_c.usado_em is not null then
    update public.ev_credenciais set revogada_em = pg_catalog.now()
     where id = v_c.credencial_id and revogada_em is null;
    return null;
  end if;
  if v_c.expira_em <= pg_catalog.now() or v_c.cliente_id <> p_cliente or v_c.redirect_uri <> p_redirect_uri
     or v_c.code_challenge <> p_challenge_do_verifier then
    return null;
  end if;
  if not exists (select 1 from public.ev_usuarios where id = v_c.usuario_id and suspenso_em is null) then
    return null;
  end if;
  if v_c.organizacao_id is not null and not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = v_c.organizacao_id and m.usuario_id = v_c.usuario_id
          and m.removido_em is null and o.excluida_em is null) then
    return null;
  end if;
  insert into public.ev_credenciais (valor_hash, prefixo, usuario_id, organizacao_id, cliente_id, escopos)
  values (p_token_hash, p_token_prefixo, v_c.usuario_id, v_c.organizacao_id, v_c.cliente_id, v_c.escopos)
  returning id into v_cred;
  update public.ev_oauth_codigos set usado_em = pg_catalog.now(), credencial_id = v_cred
   where codigo_hash = p_codigo_hash;
  perform public.ev_fn_registra_trilha(v_c.organizacao_id, null, null, 'conector_conectado', 'usuario',
    v_c.usuario_id, 'web', pg_catalog.jsonb_build_object('credencial_id', v_cred, 'escopos', v_c.escopos));
  return v_cred;
end $$;


ALTER FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_fn_vincula_inscricoes"("p_usuario" "uuid") RETURNS integer
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_n integer;
begin
  update public.ev_inscricoes i set usuario_id = p_usuario
    from public.ev_usuarios u
   where u.id = p_usuario and i.usuario_id is null and i.email operator(extensions.=) u.email and i.anonimizada_em is null
     and i.situacao in ('confirmada', 'lista_espera', 'cancelada')
     and (i.situacao <> 'cancelada' or i.confirmada_em is not null or i.ingresso_token_hash is not null);
  get diagnostics v_n = row_count;
  return v_n;
end $$;


ALTER FUNCTION "public"."ev_fn_vincula_inscricoes"("p_usuario" "uuid") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_tg_atualizado_em"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.atualizado_em := pg_catalog.now();
  return new;
end $$;


ALTER FUNCTION "public"."ev_tg_atualizado_em"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_tg_situacao_inscricao"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if new.situacao is distinct from old.situacao
     and coalesce(pg_catalog.current_setting('ev.via_funcao', true), '') <> 'on' then
    raise exception 'situacao_protegida' using errcode = 'P0001';
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."ev_tg_situacao_inscricao"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_tg_trilha_imutavel"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE'
     and pg_catalog.current_setting('ev.faxina_trilha', true) = 'on'
     and old.criado_em < pg_catalog.now() - interval '24 months' then
    return old;
  end if;
  raise exception 'trilha_imutavel' using errcode = 'P0001';
end $$;


ALTER FUNCTION "public"."ev_tg_trilha_imutavel"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."ev_tg_ultimo_administrador"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare v_outros integer;
begin
  if old.papel <> 'administrador' or old.removido_em is not null then
    return new;
  end if;
  if new.papel = 'administrador' and new.removido_em is null then
    return new;
  end if;
  perform 1 from public.ev_membros
   where organizacao_id = old.organizacao_id and papel = 'administrador' and removido_em is null
   order by id
   for update;
  select count(*) into v_outros from public.ev_membros
   where organizacao_id = old.organizacao_id and id <> old.id
     and papel = 'administrador' and removido_em is null;
  if v_outros = 0 then
    raise exception 'ultimo_administrador' using errcode = 'P0001';
  end if;
  return new;
end $$;


ALTER FUNCTION "public"."ev_tg_ultimo_administrador"() OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_acoes_pendentes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "usuario_id" "uuid" NOT NULL,
    "organizacao_id" "uuid",
    "acao" "text" NOT NULL,
    "parametros" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "resumo" "text" NOT NULL,
    "token_hash" "text" NOT NULL,
    "expira_em" timestamp with time zone NOT NULL,
    "confirmada_em" timestamp with time zone,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_acoes_pendentes_acao_check" CHECK (("acao" = ANY (ARRAY['cancelar_evento'::"text", 'remover_inscrito'::"text", 'excluir_organizacao'::"text", 'excluir_meus_dados'::"text"]))),
    CONSTRAINT "ev_acoes_pendentes_organizacao_check" CHECK ((("acao" = 'excluir_meus_dados'::"text") = ("organizacao_id" IS NULL))),
    CONSTRAINT "ev_acoes_pendentes_resumo_check" CHECK ((("char_length"("resumo") >= 1) AND ("char_length"("resumo") <= 300)))
);


ALTER TABLE "public"."ev_acoes_pendentes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_convites" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizacao_id" "uuid" NOT NULL,
    "email" "extensions"."citext" NOT NULL,
    "papel" "public"."ev_papel" NOT NULL,
    "token_hash" "text" NOT NULL,
    "convidado_por" "uuid" NOT NULL,
    "expira_em" timestamp with time zone NOT NULL,
    "aceito_em" timestamp with time zone,
    "cancelado_em" timestamp with time zone,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."ev_convites" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_credenciais" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "valor_hash" "text" NOT NULL,
    "prefixo" "text" NOT NULL,
    "usuario_id" "uuid" NOT NULL,
    "organizacao_id" "uuid",
    "cliente_id" "uuid" NOT NULL,
    "escopos" "text"[] NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "ultimo_uso_em" timestamp with time zone,
    "revogada_em" timestamp with time zone,
    "ui_cliente" "text",
    CONSTRAINT "ev_credenciais_escopos" CHECK ((("escopos" <@ ARRAY['participar'::"text", 'organizar'::"text"]) AND ('participar'::"text" = ANY ("escopos")))),
    CONSTRAINT "ev_credenciais_organizar" CHECK ((('organizar'::"text" = ANY ("escopos")) = ("organizacao_id" IS NOT NULL))),
    CONSTRAINT "ev_credenciais_ui_cliente" CHECK ((("ui_cliente" IS NULL) OR ("ui_cliente" = ANY (ARRAY['sim'::"text", 'nao'::"text"]))))
);


ALTER TABLE "public"."ev_credenciais" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_inscricoes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "evento_id" "uuid" NOT NULL,
    "usuario_id" "uuid",
    "nome" "text" NOT NULL,
    "email" "extensions"."citext" NOT NULL,
    "situacao" "public"."ev_situacao_inscricao" NOT NULL,
    "posicao_espera" integer,
    "origem" "public"."ev_origem_inscricao" NOT NULL,
    "ingresso_token_hash" "text",
    "ingresso_versao" integer DEFAULT 1 NOT NULL,
    "email_token_hash" "text",
    "pendente_ate" timestamp with time zone,
    "segura_vaga" boolean,
    "confirmada_em" timestamp with time zone,
    "checkin_em" timestamp with time zone,
    "checkin_por" "uuid",
    "cancelada_em" timestamp with time zone,
    "cancelada_por" "public"."ev_cancelada_por",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "anonimizada_em" timestamp with time zone,
    "reemissao_token_hash" "text",
    "reemissao_ate" timestamp with time zone,
    "ingresso_chat_hash" "text",
    "dados_codigo_hash" "text",
    "dados_codigo_ate" timestamp with time zone,
    "dados_codigo_tentativas" smallint DEFAULT 0 NOT NULL,
    CONSTRAINT "ev_inscricoes_nome_check" CHECK ((("char_length"("nome") >= 2) AND ("char_length"("nome") <= 120)))
);


ALTER TABLE "public"."ev_inscricoes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_limites" (
    "chave" "text" NOT NULL,
    "acao" "text" NOT NULL,
    "janela_inicio" timestamp with time zone NOT NULL,
    "contagem" integer DEFAULT 0 NOT NULL
);


ALTER TABLE "public"."ev_limites" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_membros" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organizacao_id" "uuid" NOT NULL,
    "usuario_id" "uuid" NOT NULL,
    "papel" "public"."ev_papel" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "removido_em" timestamp with time zone
);


ALTER TABLE "public"."ev_membros" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_mensagens" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "evento_id" "uuid" NOT NULL,
    "enviada_por" "uuid" NOT NULL,
    "publico" "public"."ev_publico_mensagem" NOT NULL,
    "assunto" "text" NOT NULL,
    "corpo" "text" NOT NULL,
    "total_destinatarios" integer NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_mensagens_assunto_check" CHECK ((("char_length"("assunto") >= 1) AND ("char_length"("assunto") <= 120))),
    CONSTRAINT "ev_mensagens_corpo_check" CHECK ((("char_length"("corpo") >= 1) AND ("char_length"("corpo") <= 5000))),
    CONSTRAINT "ev_mensagens_total_destinatarios_check" CHECK (("total_destinatarios" > 0))
);


ALTER TABLE "public"."ev_mensagens" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_notificacoes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "tipo" "text" NOT NULL,
    "email" "extensions"."citext" NOT NULL,
    "inscricao_id" "uuid",
    "organizacao_id" "uuid",
    "assunto" "text" NOT NULL,
    "corpo_html" "text",
    "corpo_texto" "text",
    "anexo_ics" "text",
    "remetente_nome" "text",
    "reply_to" "extensions"."citext",
    "chave_idempotencia" "text" NOT NULL,
    "situacao" "public"."ev_situacao_notificacao" DEFAULT 'pendente'::"public"."ev_situacao_notificacao" NOT NULL,
    "tentativas" smallint DEFAULT 0 NOT NULL,
    "enviada_em" timestamp with time zone,
    "erro" "text",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."ev_notificacoes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_oauth_clientes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "client_id" "text" NOT NULL,
    "tipo" "public"."ev_tipo_cliente" NOT NULL,
    "nome" "text" NOT NULL,
    "redirect_uris" "text"[] NOT NULL,
    "buscado_em" timestamp with time zone,
    "cache_ate" timestamp with time zone,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_oauth_clientes_cimd" CHECK (((("tipo" = 'cimd'::"public"."ev_tipo_cliente") = ("buscado_em" IS NOT NULL)) AND (("tipo" = 'cimd'::"public"."ev_tipo_cliente") = ("cache_ate" IS NOT NULL)))),
    CONSTRAINT "ev_oauth_clientes_nome" CHECK ((("char_length"("nome") >= 1) AND ("char_length"("nome") <= 80))),
    CONSTRAINT "ev_oauth_clientes_uris" CHECK ((("cardinality"("redirect_uris") >= 1) AND ("cardinality"("redirect_uris") <= 10)))
);


ALTER TABLE "public"."ev_oauth_clientes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_oauth_codigos" (
    "codigo_hash" "text" NOT NULL,
    "cliente_id" "uuid" NOT NULL,
    "usuario_id" "uuid" NOT NULL,
    "organizacao_id" "uuid",
    "escopos" "text"[] NOT NULL,
    "code_challenge" "text" NOT NULL,
    "redirect_uri" "text" NOT NULL,
    "expira_em" timestamp with time zone NOT NULL,
    "usado_em" timestamp with time zone,
    "credencial_id" "uuid",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_oauth_codigos_escopos" CHECK ((("escopos" <@ ARRAY['participar'::"text", 'organizar'::"text"]) AND ('participar'::"text" = ANY ("escopos")))),
    CONSTRAINT "ev_oauth_codigos_organizar" CHECK ((('organizar'::"text" = ANY ("escopos")) = ("organizacao_id" IS NOT NULL)))
);


ALTER TABLE "public"."ev_oauth_codigos" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_organizacoes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "nome" "text" NOT NULL,
    "slug" "text" NOT NULL,
    "email_contato" "extensions"."citext" NOT NULL,
    "descricao" "text",
    "criada_por" "uuid" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "excluida_em" timestamp with time zone,
    CONSTRAINT "ev_organizacoes_nome_tamanho" CHECK ((("char_length"("nome") >= 2) AND ("char_length"("nome") <= 80))),
    CONSTRAINT "ev_organizacoes_slug_formato" CHECK (("slug" ~ '^[a-z0-9-]{3,40}$'::"text"))
);


ALTER TABLE "public"."ev_organizacoes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_perguntas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "evento_id" "uuid" NOT NULL,
    "ordem" smallint NOT NULL,
    "texto" "text" NOT NULL,
    "tipo" "public"."ev_tipo_pergunta" NOT NULL,
    "opcoes" "text"[],
    "obrigatoria" boolean DEFAULT false NOT NULL,
    "arquivada_em" timestamp with time zone,
    CONSTRAINT "ev_perguntas_opcoes" CHECK (((("tipo" = 'escolha_unica'::"public"."ev_tipo_pergunta") AND (("cardinality"("opcoes") >= 2) AND ("cardinality"("opcoes") <= 10))) OR (("tipo" <> 'escolha_unica'::"public"."ev_tipo_pergunta") AND ("opcoes" IS NULL)))),
    CONSTRAINT "ev_perguntas_ordem_check" CHECK ((("ordem" >= 1) AND ("ordem" <= 5))),
    CONSTRAINT "ev_perguntas_texto_check" CHECK ((("char_length"("texto") >= 1) AND ("char_length"("texto") <= 200)))
);


ALTER TABLE "public"."ev_perguntas" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_respostas" (
    "inscricao_id" "uuid" NOT NULL,
    "pergunta_id" "uuid" NOT NULL,
    "valor" "text" NOT NULL,
    CONSTRAINT "ev_respostas_valor_check" CHECK (("char_length"("valor") <= 500))
);


ALTER TABLE "public"."ev_respostas" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."ev_trilha" (
    "id" bigint NOT NULL,
    "organizacao_id" "uuid",
    "evento_id" "uuid",
    "inscricao_id" "uuid",
    "tipo" "text" NOT NULL,
    "ator_tipo" "text" NOT NULL,
    "ator_usuario_id" "uuid",
    "origem" "text" NOT NULL,
    "dados" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_trilha_ator_tipo" CHECK (("ator_tipo" = ANY (ARRAY['usuario'::"text", 'agente'::"text", 'participante_link'::"text", 'sistema'::"text"]))),
    CONSTRAINT "ev_trilha_origem" CHECK (("origem" = ANY (ARRAY['mcp'::"text", 'formulario'::"text", 'pagina'::"text", 'checkin_web'::"text", 'cron'::"text", 'web'::"text"])))
);


ALTER TABLE "public"."ev_trilha" OWNER TO "postgres";


ALTER TABLE "public"."ev_trilha" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."ev_trilha_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."ev_usuarios" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "google_sub" "text" NOT NULL,
    "email" "extensions"."citext" NOT NULL,
    "nome" "text" NOT NULL,
    "termos_aceitos_em" timestamp with time zone,
    "suspenso_em" timestamp with time zone,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "ev_usuarios_nome_tamanho" CHECK ((("char_length"("nome") >= 1) AND ("char_length"("nome") <= 120)))
);


ALTER TABLE "public"."ev_usuarios" OWNER TO "postgres";


ALTER TABLE ONLY "public"."ev_acoes_pendentes"
    ADD CONSTRAINT "ev_acoes_pendentes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_acoes_pendentes"
    ADD CONSTRAINT "ev_acoes_pendentes_token_hash_key" UNIQUE ("token_hash");



ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_token_hash_key" UNIQUE ("token_hash");



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_valor_hash_key" UNIQUE ("valor_hash");



ALTER TABLE ONLY "public"."ev_eventos"
    ADD CONSTRAINT "ev_eventos_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_eventos"
    ADD CONSTRAINT "ev_eventos_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_ingresso_chat_hash_key" UNIQUE ("ingresso_chat_hash");



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_ingresso_token_hash_key" UNIQUE ("ingresso_token_hash");



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_reemissao_token_hash_key" UNIQUE ("reemissao_token_hash");



ALTER TABLE ONLY "public"."ev_limites"
    ADD CONSTRAINT "ev_limites_pkey" PRIMARY KEY ("chave", "acao", "janela_inicio");



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_mensagens"
    ADD CONSTRAINT "ev_mensagens_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_notificacoes"
    ADD CONSTRAINT "ev_notificacoes_chave_idempotencia_key" UNIQUE ("chave_idempotencia");



ALTER TABLE ONLY "public"."ev_notificacoes"
    ADD CONSTRAINT "ev_notificacoes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_oauth_clientes"
    ADD CONSTRAINT "ev_oauth_clientes_client_id_key" UNIQUE ("client_id");



ALTER TABLE ONLY "public"."ev_oauth_clientes"
    ADD CONSTRAINT "ev_oauth_clientes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_oauth_codigos"
    ADD CONSTRAINT "ev_oauth_codigos_pkey" PRIMARY KEY ("codigo_hash");



ALTER TABLE ONLY "public"."ev_organizacoes"
    ADD CONSTRAINT "ev_organizacoes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_organizacoes"
    ADD CONSTRAINT "ev_organizacoes_slug_key" UNIQUE ("slug");



ALTER TABLE ONLY "public"."ev_perguntas"
    ADD CONSTRAINT "ev_perguntas_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_respostas"
    ADD CONSTRAINT "ev_respostas_pkey" PRIMARY KEY ("inscricao_id", "pergunta_id");



ALTER TABLE ONLY "public"."ev_trilha"
    ADD CONSTRAINT "ev_trilha_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_google_sub_key" UNIQUE ("google_sub");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_pkey" PRIMARY KEY ("id");



CREATE INDEX "ev_acoes_pendentes_organizacao" ON "public"."ev_acoes_pendentes" USING "btree" ("organizacao_id");



CREATE INDEX "ev_acoes_pendentes_usuario" ON "public"."ev_acoes_pendentes" USING "btree" ("usuario_id");



CREATE INDEX "ev_convites_convidado_por" ON "public"."ev_convites" USING "btree" ("convidado_por");



CREATE INDEX "ev_convites_organizacao" ON "public"."ev_convites" USING "btree" ("organizacao_id");



CREATE UNIQUE INDEX "ev_convites_pendente" ON "public"."ev_convites" USING "btree" ("organizacao_id", "email") WHERE (("aceito_em" IS NULL) AND ("cancelado_em" IS NULL));



CREATE INDEX "ev_credenciais_cliente" ON "public"."ev_credenciais" USING "btree" ("cliente_id");



CREATE INDEX "ev_credenciais_organizacao" ON "public"."ev_credenciais" USING "btree" ("organizacao_id");



CREATE INDEX "ev_credenciais_usuario" ON "public"."ev_credenciais" USING "btree" ("usuario_id");



CREATE INDEX "ev_eventos_busca" ON "public"."ev_eventos" USING "gin" ("busca");



CREATE INDEX "ev_eventos_criado_por" ON "public"."ev_eventos" USING "btree" ("criado_por");



CREATE INDEX "ev_eventos_organizacao" ON "public"."ev_eventos" USING "btree" ("organizacao_id", "inicio_em");



CREATE INDEX "ev_eventos_vitrine" ON "public"."ev_eventos" USING "btree" ("situacao", "visibilidade", "inicio_em");



CREATE UNIQUE INDEX "ev_inscricoes_ativa" ON "public"."ev_inscricoes" USING "btree" ("evento_id", "email") WHERE ("situacao" = ANY (ARRAY['pendente_email'::"public"."ev_situacao_inscricao", 'confirmada'::"public"."ev_situacao_inscricao", 'lista_espera'::"public"."ev_situacao_inscricao"]));



CREATE INDEX "ev_inscricoes_checkin_por" ON "public"."ev_inscricoes" USING "btree" ("checkin_por");



CREATE INDEX "ev_inscricoes_email" ON "public"."ev_inscricoes" USING "btree" ("email");



CREATE INDEX "ev_inscricoes_evento" ON "public"."ev_inscricoes" USING "btree" ("evento_id", "situacao", "posicao_espera");



CREATE INDEX "ev_inscricoes_usuario" ON "public"."ev_inscricoes" USING "btree" ("usuario_id");



CREATE UNIQUE INDEX "ev_membros_ativo" ON "public"."ev_membros" USING "btree" ("organizacao_id", "usuario_id") WHERE ("removido_em" IS NULL);



CREATE INDEX "ev_membros_usuario" ON "public"."ev_membros" USING "btree" ("usuario_id") WHERE ("removido_em" IS NULL);



CREATE INDEX "ev_mensagens_enviada_por" ON "public"."ev_mensagens" USING "btree" ("enviada_por");



CREATE INDEX "ev_mensagens_evento" ON "public"."ev_mensagens" USING "btree" ("evento_id", "criado_em" DESC);



CREATE INDEX "ev_notificacoes_a_enviar" ON "public"."ev_notificacoes" USING "btree" ("criado_em") WHERE ("situacao" <> 'enviada'::"public"."ev_situacao_notificacao");



CREATE INDEX "ev_notificacoes_inscricao" ON "public"."ev_notificacoes" USING "btree" ("inscricao_id");



CREATE INDEX "ev_notificacoes_organizacao" ON "public"."ev_notificacoes" USING "btree" ("organizacao_id");



CREATE INDEX "ev_oauth_codigos_cliente" ON "public"."ev_oauth_codigos" USING "btree" ("cliente_id");



CREATE INDEX "ev_oauth_codigos_credencial" ON "public"."ev_oauth_codigos" USING "btree" ("credencial_id");



CREATE INDEX "ev_oauth_codigos_organizacao" ON "public"."ev_oauth_codigos" USING "btree" ("organizacao_id");



CREATE INDEX "ev_oauth_codigos_usuario" ON "public"."ev_oauth_codigos" USING "btree" ("usuario_id");



CREATE INDEX "ev_organizacoes_criada_por" ON "public"."ev_organizacoes" USING "btree" ("criada_por");



CREATE UNIQUE INDEX "ev_perguntas_ordem" ON "public"."ev_perguntas" USING "btree" ("evento_id", "ordem") WHERE ("arquivada_em" IS NULL);



CREATE INDEX "ev_respostas_pergunta" ON "public"."ev_respostas" USING "btree" ("pergunta_id");



CREATE INDEX "ev_trilha_evento" ON "public"."ev_trilha" USING "btree" ("evento_id", "criado_em");



CREATE INDEX "ev_trilha_inscricao" ON "public"."ev_trilha" USING "btree" ("inscricao_id");



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_eventos" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_inscricoes" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_organizacoes" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_usuarios" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_situacao_inscricao" BEFORE UPDATE ON "public"."ev_inscricoes" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_situacao_inscricao"();



CREATE OR REPLACE TRIGGER "ev_tg_trilha_imutavel" BEFORE DELETE OR UPDATE ON "public"."ev_trilha" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_trilha_imutavel"();



CREATE OR REPLACE TRIGGER "ev_tg_ultimo_administrador" BEFORE UPDATE OF "papel", "removido_em" ON "public"."ev_membros" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_ultimo_administrador"();



ALTER TABLE ONLY "public"."ev_acoes_pendentes"
    ADD CONSTRAINT "ev_acoes_pendentes_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id");



ALTER TABLE ONLY "public"."ev_acoes_pendentes"
    ADD CONSTRAINT "ev_acoes_pendentes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_convidado_por_fkey" FOREIGN KEY ("convidado_por") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."ev_oauth_clientes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_eventos"
    ADD CONSTRAINT "ev_eventos_criado_por_fkey" FOREIGN KEY ("criado_por") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_eventos"
    ADD CONSTRAINT "ev_eventos_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_checkin_por_fkey" FOREIGN KEY ("checkin_por") REFERENCES "public"."ev_usuarios"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "public"."ev_eventos"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_inscricoes"
    ADD CONSTRAINT "ev_inscricoes_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_mensagens"
    ADD CONSTRAINT "ev_mensagens_enviada_por_fkey" FOREIGN KEY ("enviada_por") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_mensagens"
    ADD CONSTRAINT "ev_mensagens_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "public"."ev_eventos"("id");



ALTER TABLE ONLY "public"."ev_notificacoes"
    ADD CONSTRAINT "ev_notificacoes_inscricao_fk" FOREIGN KEY ("inscricao_id") REFERENCES "public"."ev_inscricoes"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ev_notificacoes"
    ADD CONSTRAINT "ev_notificacoes_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_oauth_codigos"
    ADD CONSTRAINT "ev_oauth_codigos_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "public"."ev_oauth_clientes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_oauth_codigos"
    ADD CONSTRAINT "ev_oauth_codigos_credencial_id_fkey" FOREIGN KEY ("credencial_id") REFERENCES "public"."ev_credenciais"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."ev_oauth_codigos"
    ADD CONSTRAINT "ev_oauth_codigos_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_oauth_codigos"
    ADD CONSTRAINT "ev_oauth_codigos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_organizacoes"
    ADD CONSTRAINT "ev_organizacoes_criada_por_fkey" FOREIGN KEY ("criada_por") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_perguntas"
    ADD CONSTRAINT "ev_perguntas_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "public"."ev_eventos"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_respostas"
    ADD CONSTRAINT "ev_respostas_inscricao_id_fkey" FOREIGN KEY ("inscricao_id") REFERENCES "public"."ev_inscricoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_respostas"
    ADD CONSTRAINT "ev_respostas_pergunta_id_fkey" FOREIGN KEY ("pergunta_id") REFERENCES "public"."ev_perguntas"("id") ON DELETE CASCADE;



ALTER TABLE "public"."ev_acoes_pendentes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_convites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_credenciais" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_eventos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_inscricoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_limites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_membros" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_mensagens" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_notificacoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_oauth_clientes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_oauth_codigos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_organizacoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_perguntas" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_respostas" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_trilha" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_usuarios" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_adicionar_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_nome" "text", "p_email" "text", "p_respostas" "jsonb", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_adicionar_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_nome" "text", "p_email" "text", "p_respostas" "jsonb", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_anonimiza_inscricoes"("p_ids" "uuid"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_anonimiza_inscricoes"("p_ids" "uuid"[]) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cancelar_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_motivo" "text", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cancelar_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_motivo" "text", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cancelar_inscricao"("p_inscricao" "uuid", "p_por" "text", "p_usuario" "uuid", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cancelar_inscricao"("p_inscricao" "uuid", "p_por" "text", "p_usuario" "uuid", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cancelar_por_ingresso"("p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cancelar_por_ingresso"("p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_checkin"("p_usuario" "uuid", "p_evento" "uuid", "p_token_hash" "text", "p_inscricao" "uuid", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_checkin"("p_usuario" "uuid", "p_evento" "uuid", "p_token_hash" "text", "p_inscricao" "uuid", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_confere_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_confere_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_confirmar_email"("p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_confirmar_email"("p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_consome_acao_pendente"("p_usuario" "uuid", "p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_consome_acao_pendente"("p_usuario" "uuid", "p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_acao_pendente"("p_usuario" "uuid", "p_organizacao" "uuid", "p_acao" "text", "p_parametros" "jsonb", "p_resumo" "text", "p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_acao_pendente"("p_usuario" "uuid", "p_organizacao" "uuid", "p_acao" "text", "p_parametros" "jsonb", "p_resumo" "text", "p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_desfazer_checkin"("p_usuario" "uuid", "p_inscricao" "uuid", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_desfazer_checkin"("p_usuario" "uuid", "p_inscricao" "uuid", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_despublica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_despublica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_excluir_dados_titular"("p_usuario" "uuid", "p_email" "text", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_excluir_dados_titular"("p_usuario" "uuid", "p_email" "text", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_excluir_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_excluir_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_exige_organizador"("p_usuario" "uuid", "p_organizacao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_exige_organizador"("p_usuario" "uuid", "p_organizacao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_sem_acento"("p" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_sem_acento"("p" "text") TO "service_role";



GRANT ALL ON TABLE "public"."ev_eventos" TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_exige_porta"("p_usuario" "uuid", "p_evento" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_exige_porta"("p_usuario" "uuid", "p_evento" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_expirar_pendentes"("p_evento" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_expirar_pendentes"("p_evento" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_expirar_pendentes_todas"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_expirar_pendentes_todas"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_faxina"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_faxina"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_ingresso_chat"("p_inscricao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_ingresso_chat"("p_inscricao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_inscrever"("p_evento" "uuid", "p_usuario" "uuid", "p_nome" "text", "p_email" "text", "p_origem" "text", "p_respostas" "jsonb", "p_email_token_hash" "text", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_inscrever"("p_evento" "uuid", "p_usuario" "uuid", "p_nome" "text", "p_email" "text", "p_origem" "text", "p_respostas" "jsonb", "p_email_token_hash" "text", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_novo_ingresso"("p_inscricao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_novo_ingresso"("p_inscricao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_novo_token"(OUT "token" "text", OUT "hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_novo_token"(OUT "token" "text", OUT "hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_ocupadas"("p_evento" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_ocupadas"("p_evento" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_pede_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_pede_codigo_dados"("p_token_hash" "text", "p_codigo_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_pede_reemissao"("p_inscricao" "uuid", "p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_pede_reemissao"("p_inscricao" "uuid", "p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_preenche_vagas"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_preenche_vagas"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_promove_espera"("p_evento" "uuid", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_promove_espera"("p_evento" "uuid", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_publica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_publica_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_reemite_ingresso"("p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_reemite_ingresso"("p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_mensagem"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_publico" "text", "p_assunto" "text", "p_corpo" "text", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_mensagem"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_publico" "text", "p_assunto" "text", "p_corpo" "text", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_remover_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_inscricao" "uuid", "p_trilha_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_remover_inscrito"("p_usuario" "uuid", "p_organizacao" "uuid", "p_inscricao" "uuid", "p_trilha_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_resumo_eventos"("p_organizacao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_resumo_eventos"("p_organizacao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_salva_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_dados" "jsonb", "p_perguntas" "jsonb", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_salva_evento"("p_usuario" "uuid", "p_organizacao" "uuid", "p_evento" "uuid", "p_dados" "jsonb", "p_perguntas" "jsonb", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_tamanho_banco"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_tamanho_banco"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_vincula_inscricoes"("p_usuario" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_vincula_inscricoes"("p_usuario" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_atualizado_em"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_atualizado_em"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_situacao_inscricao"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_situacao_inscricao"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() TO "service_role";



GRANT ALL ON TABLE "public"."ev_acoes_pendentes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_convites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_credenciais" TO "service_role";



GRANT ALL ON TABLE "public"."ev_inscricoes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_limites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_membros" TO "service_role";



GRANT ALL ON TABLE "public"."ev_mensagens" TO "service_role";



GRANT ALL ON TABLE "public"."ev_notificacoes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_oauth_clientes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_oauth_codigos" TO "service_role";



GRANT ALL ON TABLE "public"."ev_organizacoes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_perguntas" TO "service_role";



GRANT ALL ON TABLE "public"."ev_respostas" TO "service_role";



GRANT ALL ON TABLE "public"."ev_trilha" TO "service_role";



GRANT ALL ON SEQUENCE "public"."ev_trilha_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."ev_usuarios" TO "service_role";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";







