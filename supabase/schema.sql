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



ALTER TABLE ONLY "public"."ev_limites"
    ADD CONSTRAINT "ev_limites_pkey" PRIMARY KEY ("chave", "acao", "janela_inicio");



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_pkey" PRIMARY KEY ("id");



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



CREATE UNIQUE INDEX "ev_membros_ativo" ON "public"."ev_membros" USING "btree" ("organizacao_id", "usuario_id") WHERE ("removido_em" IS NULL);



CREATE INDEX "ev_membros_usuario" ON "public"."ev_membros" USING "btree" ("usuario_id") WHERE ("removido_em" IS NULL);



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



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_organizacao_id_fkey" FOREIGN KEY ("organizacao_id") REFERENCES "public"."ev_organizacoes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."ev_membros"
    ADD CONSTRAINT "ev_membros_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE ONLY "public"."ev_organizacoes"
    ADD CONSTRAINT "ev_organizacoes_criada_por_fkey" FOREIGN KEY ("criada_por") REFERENCES "public"."ev_usuarios"("id");



ALTER TABLE "public"."ev_convites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_limites" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_membros" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_organizacoes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_trilha" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."ev_usuarios" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_cria_organizacao"("p_usuario" "uuid", "p_nome" "text", "p_slug" "text", "p_email_contato" "text", "p_limite" integer) TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_entra_usuario"("p_google_sub" "text", "p_email" "text", "p_nome" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_fn_registra_trilha"("p_organizacao" "uuid", "p_evento" "uuid", "p_inscricao" "uuid", "p_tipo" "text", "p_ator_tipo" "text", "p_ator_usuario" "uuid", "p_origem" "text", "p_dados" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_atualizado_em"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_atualizado_em"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_trilha_imutavel"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() FROM PUBLIC;
GRANT ALL ON FUNCTION "public"."ev_tg_ultimo_administrador"() TO "service_role";



GRANT ALL ON TABLE "public"."ev_convites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_limites" TO "service_role";



GRANT ALL ON TABLE "public"."ev_membros" TO "service_role";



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







