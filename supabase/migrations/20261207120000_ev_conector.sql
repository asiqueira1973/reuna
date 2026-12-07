-- Reuna — o conector (épico 8.2; spec seções 5.1, 6.3, 6.4, 7.3 e 11.14/11.15).
-- OAuth 2.1 do MCP: clientes (DCR e CIMD), códigos de autorização e credenciais do conector
-- (token evm_…, só o SHA-256 no banco). Mais o contador anti-abuso em ev_limites e a edição da
-- organização (formulário organizacao). Convenções iguais às da ev_fundacao.

-- ---------------------------------------------------------------- enums (7.2)
create type public.ev_tipo_cliente as enum ('dcr', 'cimd');

-- ---------------------------------------------------------------- tabelas (7.3)
-- Cliente OAuth. DCR: client_id é um uuid gerado no registro. CIMD: client_id é a URL do
-- documento de metadados, guardado aqui como cache até cache_ate (no máximo 24 h depois de
-- buscado_em, menos se o Cache-Control do documento pedir).
create table public.ev_oauth_clientes (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique,
  tipo public.ev_tipo_cliente not null,
  nome text not null constraint ev_oauth_clientes_nome check (char_length(nome) between 1 and 80),
  redirect_uris text[] not null constraint ev_oauth_clientes_uris check (cardinality(redirect_uris) between 1 and 10),
  buscado_em timestamptz,         -- nulo = cliente DCR (não tem documento para buscar)
  cache_ate timestamptz,          -- nulo = cliente DCR
  criado_em timestamptz not null default now(),
  constraint ev_oauth_clientes_cimd check ((tipo = 'cimd') = (buscado_em is not null) and (tipo = 'cimd') = (cache_ate is not null))
);

-- Credencial do conector (6.3): pertence a um usuário; com "organizar", a uma organização.
-- Não expira; revogada ao desconectar (formulário conexoes) ou pelo código reutilizado.
create table public.ev_credenciais (
  id uuid primary key default gen_random_uuid(),
  valor_hash text not null unique,
  prefixo text not null,
  usuario_id uuid not null references public.ev_usuarios (id) on delete cascade,
  organizacao_id uuid references public.ev_organizacoes (id) on delete cascade, -- nulo = sem "organizar"
  cliente_id uuid not null references public.ev_oauth_clientes (id) on delete cascade,
  escopos text[] not null,
  criado_em timestamptz not null default now(),
  ultimo_uso_em timestamptz,      -- nulo = nunca usada
  revogada_em timestamptz,        -- nulo = ativa
  constraint ev_credenciais_escopos check (escopos <@ array['participar', 'organizar'] and 'participar' = any (escopos)),
  constraint ev_credenciais_organizar check (('organizar' = any (escopos)) = (organizacao_id is not null))
);
create index ev_credenciais_usuario on public.ev_credenciais (usuario_id);
create index ev_credenciais_organizacao on public.ev_credenciais (organizacao_id);
create index ev_credenciais_cliente on public.ev_credenciais (cliente_id);

-- Código de autorização (6.4): só o hash; 10 min; uso único. credencial_id liga o código ao
-- token emitido, para revogá-lo se o código for apresentado de novo (RFC 9700 §4.5).
create table public.ev_oauth_codigos (
  codigo_hash text primary key,
  cliente_id uuid not null references public.ev_oauth_clientes (id) on delete cascade,
  usuario_id uuid not null references public.ev_usuarios (id) on delete cascade,
  organizacao_id uuid references public.ev_organizacoes (id) on delete cascade, -- nulo = sem "organizar"
  escopos text[] not null,
  code_challenge text not null,
  redirect_uri text not null,
  expira_em timestamptz not null,
  usado_em timestamptz,           -- nulo = ainda não trocado
  credencial_id uuid references public.ev_credenciais (id) on delete set null, -- nulo até a troca
  criado_em timestamptz not null default now(),
  constraint ev_oauth_codigos_escopos check (escopos <@ array['participar', 'organizar'] and 'participar' = any (escopos)),
  constraint ev_oauth_codigos_organizar check (('organizar' = any (escopos)) = (organizacao_id is not null))
);
create index ev_oauth_codigos_cliente on public.ev_oauth_codigos (cliente_id);
create index ev_oauth_codigos_usuario on public.ev_oauth_codigos (usuario_id);
create index ev_oauth_codigos_organizacao on public.ev_oauth_codigos (organizacao_id);
create index ev_oauth_codigos_credencial on public.ev_oauth_codigos (credencial_id);

-- ---------------------------------------------------------------- OAuth (6.4)
-- "Permitir" no consentimento: grava o código (só o hash). Recebe: hash do código, cliente,
-- usuário, organização (nula sem "organizar"), escopos, redirect_uri, code_challenge S256 e a
-- validade em segundos. Erros: invalid_request (cliente, redirect_uri, PKCE ou escopos),
-- usuario_invalido (suspenso ou sem Termos), membro_invalido (sem vínculo ativo na organização).
create function public.ev_fn_cria_codigo_oauth(
  p_codigo_hash text, p_cliente uuid, p_usuario uuid, p_organizacao uuid, p_escopos text[],
  p_redirect_uri text, p_code_challenge text, p_validade_s integer
) returns void
language plpgsql set search_path = '' as $$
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
end $$;

-- Troca do código pelo token (6.4), numa transação: código existente, não usado, não vencido, do
-- mesmo cliente e redirect_uri, PKCE conferido (o servidor manda o S256 do verifier), usuário
-- ativo e, com "organizar", vínculo ainda ativo. Código reutilizado revoga o token já emitido.
-- Recebe: hashes e o prefixo do token novo. Devolve: o id da credencial, ou null (invalid_grant).
create function public.ev_fn_troca_codigo_oauth(
  p_codigo_hash text, p_cliente uuid, p_redirect_uri text, p_challenge_do_verifier text,
  p_token_hash text, p_token_prefixo text
) returns uuid
language plpgsql set search_path = '' as $$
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

-- Desconectar (formulário conexoes, 6.3): o usuário revoga uma conexão dele. Recebe: usuário e
-- credencial. Erro: nao_encontrado (de outro usuário, inexistente ou já revogada).
create function public.ev_fn_revoga_credencial(p_usuario uuid, p_credencial uuid) returns void
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- anti-abuso (11.14, 11.15)
-- Conta uma ação na janela fixa atual e diz se ainda está no limite. Recebe: chave (ip:{hmac},
-- usuario:{id}, email:{hmac}; nunca o valor em claro), ação, tamanho da janela em segundos e o
-- máximo. Devolve: true se esta é no máximo a p_max-ésima da janela. Atômico (insert … on conflict).
create function public.ev_fn_conta_limite(p_chave text, p_acao text, p_janela_s integer, p_max integer)
returns boolean
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- organização (formulário organizacao)
-- O administrador edita nome, endereço (slug), e-mail de contato e descrição. Recebe: o usuário
-- que edita, a organização, os valores novos (descrição nula = sem descrição) e a origem
-- ('formulario' quando a pessoa clicou; 'mcp' quando o agente confirmou a prévia). Erros:
-- papel_insuficiente (não é administrador ativo), slug_em_uso. A trilha leva só os nomes dos
-- campos que mudaram (nunca o e-mail).
create function public.ev_fn_edita_organizacao(
  p_usuario uuid, p_organizacao uuid, p_nome text, p_slug text, p_email_contato text, p_descricao text, p_origem text
) returns void
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- autorização (6.5)
-- Mesmo bloco da ev_fundacao, para os objetos novos (reaplicar nos antigos não muda nada).
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'ev\_%' loop
    execute format('alter table %I.%I enable row level security', 'public', t.relname);
    execute format('revoke all on table %I.%I from anon, authenticated', 'public', t.relname);
  end loop;
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'S' and c.relname like 'ev\_%' loop
    execute format('revoke all on sequence %I.%I from anon, authenticated', 'public', t.relname);
  end loop;
  for t in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'ev\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', t.fn);
    execute format('grant execute on function %s to service_role', t.fn);
  end loop;
end $$;
