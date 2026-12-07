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



CREATE TYPE "public"."ev_papel" AS ENUM (
    'administrador',
    'organizador',
    'recepcao'
);


ALTER TYPE "public"."ev_papel" OWNER TO "postgres";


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


CREATE OR REPLACE FUNCTION "public"."ev_tg_atualizado_em"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  new.atualizado_em := pg_catalog.now();
  return new;
end $$;


ALTER FUNCTION "public"."ev_tg_atualizado_em"() OWNER TO "postgres";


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

SET default_tablespace = '';

SET default_table_access_method = "heap";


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


ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_convites"
    ADD CONSTRAINT "ev_convites_token_hash_key" UNIQUE ("token_hash");



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_credenciais"
    ADD CONSTRAINT "ev_credenciais_valor_hash_key" UNIQUE ("valor_hash");



ALTER TABLE ONLY "public"."ev_limites"
    ADD CONSTRAINT "ev_limites_pkey" PRIMARY KEY ("chave", "acao", "janela_inicio");



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_pkey" PRIMARY KEY ("id");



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



ALTER TABLE ONLY "public"."ev_trilha"
    ADD CONSTRAINT "ev_trilha_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_google_sub_key" UNIQUE ("google_sub");



ALTER TABLE ONLY "public"."ev_usuarios"
    ADD CONSTRAINT "ev_usuarios_pkey" PRIMARY KEY ("id");



CREATE INDEX "ev_convites_convidado_por" ON "public"."ev_convites" USING "btree" ("convidado_por");



CREATE INDEX "ev_convites_organizacao" ON "public"."ev_convites" USING "btree" ("organizacao_id");



CREATE UNIQUE INDEX "ev_convites_pendente" ON "public"."ev_convites" USING "btree" ("organizacao_id", "email") WHERE (("aceito_em" IS NULL) AND ("cancelado_em" IS NULL));



CREATE INDEX "ev_credenciais_cliente" ON "public"."ev_credenciais" USING "btree" ("cliente_id");



CREATE INDEX "ev_credenciais_organizacao" ON "public"."ev_credenciais" USING "btree" ("organizacao_id");



CREATE INDEX "ev_credenciais_usuario" ON "public"."ev_credenciais" USING "btree" ("usuario_id");



CREATE UNIQUE INDEX "ev_membros_ativo" ON "public"."ev_membros" USING "btree" ("organizacao_id", "usuario_id") WHERE ("removido_em" IS NULL);



CREATE INDEX "ev_membros_usuario" ON "public"."ev_membros" USING "btree" ("usuario_id") WHERE ("removido_em" IS NULL);



CREATE INDEX "ev_notificacoes_a_enviar" ON "public"."ev_notificacoes" USING "btree" ("criado_em") WHERE ("situacao" <> 'enviada'::"public"."ev_situacao_notificacao");



CREATE INDEX "ev_notificacoes_organizacao" ON "public"."ev_notificacoes" USING "btree" ("organizacao_id");



CREATE INDEX "ev_oauth_codigos_cliente" ON "public"."ev_oauth_codigos" USING "btree" ("cliente_id");



CREATE INDEX "ev_oauth_codigos_credencial" ON "public"."ev_oauth_codigos" USING "btree" ("credencial_id");



CREATE INDEX "ev_oauth_codigos_organizacao" ON "public"."ev_oauth_codigos" USING "btree" ("organizacao_id");



CREATE INDEX "ev_oauth_codigos_usuario" ON "public"."ev_oauth_codigos" USING "btree" ("usuario_id");



CREATE INDEX "ev_organizacoes_criada_por" ON "public"."ev_organizacoes" USING "btree" ("criada_por");



CREATE INDEX "ev_trilha_evento" ON "public"."ev_trilha" USING "btree" ("evento_id", "criado_em");



CREATE INDEX "ev_trilha_inscricao" ON "public"."ev_trilha" USING "btree" ("inscricao_id");



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_organizacoes" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_atualizado_em" BEFORE UPDATE ON "public"."ev_usuarios" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_atualizado_em"();



CREATE OR REPLACE TRIGGER "ev_tg_trilha_imutavel" BEFORE DELETE OR UPDATE ON "public"."ev_trilha" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_trilha_imutavel"();



CREATE OR REPLACE TRIGGER "ev_tg_ultimo_administrador" BEFORE UPDATE OF "papel", "removido_em" ON "public"."ev_membros" FOR EACH ROW EXECUTE FUNCTION "public"."ev_tg_ultimo_administrador"();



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



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id");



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



ALTER TABLE "public"."ev_convites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_credenciais" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_limites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_membros" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_notificacoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_oauth_clientes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_oauth_codigos" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_organizacoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_trilha" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_usuarios" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_aceita_convite"("p_usuario" "uuid", "p_token_hash" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cancela_convite"("p_usuario" "uuid", "p_organizacao" "uuid", "p_convite" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_conta_limite"("p_chave" "text", "p_acao" "text", "p_janela_s" integer, "p_max" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_convida_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_email" "text", "p_papel" "public"."ev_papel", "p_token_hash" "text", "p_validade_s" integer, "p_max_pendentes" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_usuario" "uuid", "p_organizacao" "uuid", "p_escopos" "text"[], "p_redirect_uri" "text", "p_code_challenge" "text", "p_validade_s" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_edita_organizacao"("p_usuario" "uuid", "p_organizacao" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_descricao" "text", "p_origem" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_exige_administrador"("p_usuario" "uuid", "p_organizacao" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_muda_papel"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid", "p_papel" "public"."ev_papel") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_ui_cliente"("p_credencial" "uuid", "p_ui" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_remove_membro"("p_usuario" "uuid", "p_organizacao" "uuid", "p_membro" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_revoga_credencial"("p_usuario" "uuid", "p_credencial" "uuid") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_troca_codigo_oauth"("p_codigo_hash" "text", "p_cliente" "uuid", "p_redirect_uri" "text", "p_challenge_do_verifier" "text", "p_token_hash" "text", "p_token_prefixo" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_atualizado_em"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_atualizado_em"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() TO "service_role";



GRANT ALL ON TABLE "public"."ev_convites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_credenciais" TO "service_role";



GRANT ALL ON TABLE "public"."ev_limites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_membros" TO "service_role";



GRANT ALL ON TABLE "public"."ev_notificacoes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_oauth_clientes" TO "service_role";



GRANT ALL ON TABLE "public"."ev_oauth_codigos" TO "service_role";



GRANT ALL ON TABLE "public"."ev_organizacoes" TO "service_role";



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







