-- Reuna — fundação do banco (épico 8.1; spec seções 6.5, 7.2, 7.3, 7.5 e regras 11.21 a 11.23).
-- Banco compartilhado (Producao 01): só objetos ev_. No remoto, só pelo apply_migration com o ok
-- do Alexandre (seção 4).
-- Convenções (iguais às do Vaga Aberta): plpgsql, SECURITY INVOKER, search_path = '', EXECUTE só
-- para service_role. Erro de regra: raise exception com errcode P0001 e mensagem = código
-- snake_case (o servidor traduz para a copy). Nenhuma linha da trilha leva dado pessoal (7.3).
-- E-mails são citext; com search_path = '' o "=" cairia no operador de text, então toda
-- comparação de e-mail usa operator(extensions.=).

-- Extensões já instaladas no Producao 01 (premissa 4(a), conferida em 06/12/2026): no remoto
-- estas linhas não fazem nada; no banco local, instalam.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------- enums (7.2)
create type public.ev_papel as enum ('administrador', 'organizador', 'recepcao');

-- ---------------------------------------------------------------- tabelas (7.3)
-- Pessoa que entrou com Google (6.1). Organizador e participante são a mesma tabela.
create table public.ev_usuarios (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email extensions.citext not null unique,
  nome text not null constraint ev_usuarios_nome_tamanho check (char_length(nome) between 1 and 120),
  termos_aceitos_em timestamptz,  -- nulo antes do primeiro consentimento
  suspenso_em timestamptz,        -- nulo = não suspenso
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Quem organiza eventos. Soft delete por excluida_em (7.4).
create table public.ev_organizacoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null constraint ev_organizacoes_nome_tamanho check (char_length(nome) between 2 and 80),
  slug text not null unique constraint ev_organizacoes_slug_formato check (slug ~ '^[a-z0-9-]{3,40}$'),
  email_contato extensions.citext not null,
  descricao text,                 -- nulo = sem descrição
  criada_por uuid not null references public.ev_usuarios (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  excluida_em timestamptz         -- nulo = ativa
);
create index ev_organizacoes_criada_por on public.ev_organizacoes (criada_por);

-- Vínculo pessoa × organização, com papel. Soft delete por removido_em (7.4).
create table public.ev_membros (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.ev_organizacoes (id) on delete cascade,
  usuario_id uuid not null references public.ev_usuarios (id),
  papel public.ev_papel not null,
  criado_em timestamptz not null default now(),
  removido_em timestamptz         -- nulo = ativo
);
create unique index ev_membros_ativo on public.ev_membros (organizacao_id, usuario_id) where removido_em is null;
create index ev_membros_usuario on public.ev_membros (usuario_id) where removido_em is null;

-- Convite de equipe (aceito em /convite/{token} no épico 8.3). Só o hash do token fica aqui.
create table public.ev_convites (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.ev_organizacoes (id) on delete cascade,
  email extensions.citext not null,
  papel public.ev_papel not null,
  token_hash text not null unique,
  convidado_por uuid not null references public.ev_usuarios (id),
  expira_em timestamptz not null,  -- 7 dias depois do convite
  aceito_em timestamptz,           -- nulo = pendente
  cancelado_em timestamptz,        -- nulo = não cancelado
  criado_em timestamptz not null default now()
);
create index ev_convites_organizacao on public.ev_convites (organizacao_id);
create index ev_convites_convidado_por on public.ev_convites (convidado_por);

-- Trilha de quem fez o quê (7.3). Sem FK (as referências ficam mesmo depois da faxina), imutável
-- (ev_tg_trilha_imutavel) e gravada só por ev_fn_registra_trilha. "dados" nunca leva nome,
-- e-mail nem respostas.
create table public.ev_trilha (
  id bigint generated always as identity primary key,
  organizacao_id uuid,            -- nulo = ação só de participante
  evento_id uuid,
  inscricao_id uuid,
  tipo text not null,
  ator_tipo text not null constraint ev_trilha_ator_tipo check (ator_tipo in ('usuario', 'agente', 'participante_link', 'sistema')),
  ator_usuario_id uuid,           -- nulo = sistema ou link do ingresso
  origem text not null constraint ev_trilha_origem check (origem in ('mcp', 'formulario', 'pagina', 'checkin_web', 'cron', 'web')),
  dados jsonb not null default '{}',
  criado_em timestamptz not null default now()
);
create index ev_trilha_evento on public.ev_trilha (evento_id, criado_em);
create index ev_trilha_inscricao on public.ev_trilha (inscricao_id);

-- Contadores anti-abuso por janela (11.14, 11.15). A faxina apaga o que tem mais de 2 dias.
create table public.ev_limites (
  chave text not null,            -- ip:{hmac}, usuario:{id} ou email:{hmac}; nunca o valor em claro
  acao text not null,
  janela_inicio timestamptz not null,
  contagem int not null default 0,
  primary key (chave, acao, janela_inicio)
);

-- ---------------------------------------------------------------- utilidades (7.5)
-- Mantém atualizado_em em toda linha alterada (ev_tg_atualizado_em).
create function public.ev_tg_atualizado_em() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := pg_catalog.now();
  return new;
end $$;

create trigger ev_tg_atualizado_em before update on public.ev_usuarios
  for each row execute function public.ev_tg_atualizado_em();
create trigger ev_tg_atualizado_em before update on public.ev_organizacoes
  for each row execute function public.ev_tg_atualizado_em();

-- ---------------------------------------------------------------- trilha (7.5)
-- Única porta de escrita na trilha. Recebe: organização, evento e inscrição (opcionais), tipo,
-- ator (tipo e usuário), origem e dados sem dado pessoal. Devolve: o id da linha.
create function public.ev_fn_registra_trilha(
  p_organizacao uuid, p_evento uuid, p_inscricao uuid, p_tipo text,
  p_ator_tipo text, p_ator_usuario uuid, p_origem text, p_dados jsonb default '{}'
) returns bigint
language plpgsql set search_path = '' as $$
declare v_id bigint;
begin
  insert into public.ev_trilha (organizacao_id, evento_id, inscricao_id, tipo, ator_tipo, ator_usuario_id, origem, dados)
  values (p_organizacao, p_evento, p_inscricao, p_tipo, p_ator_tipo, p_ator_usuario, p_origem, coalesce(p_dados, '{}'))
  returning id into v_id;
  return v_id;
end $$;

-- A trilha não muda nem se apaga (7.4, 7.5). Única exceção: a faxina apaga linhas com mais de
-- 24 meses (11.27), liberada pela variável de sessão ev.faxina_trilha = 'on' só na transação dela.
create function public.ev_tg_trilha_imutavel() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE'
     and pg_catalog.current_setting('ev.faxina_trilha', true) = 'on'
     and old.criado_em < pg_catalog.now() - interval '24 months' then
    return old;
  end if;
  raise exception 'trilha_imutavel' using errcode = 'P0001';
end $$;
create trigger ev_tg_trilha_imutavel before update or delete on public.ev_trilha
  for each row execute function public.ev_tg_trilha_imutavel();

-- ---------------------------------------------------------------- login (6.1)
-- Entrada pelo Google: cria o usuário pelo google_sub ou atualiza e-mail e nome a cada login.
-- Recebe: sub, e-mail verificado e nome. Devolve: {usuario_id, novo}.
-- Recusa usuário suspenso (usuario_suspenso) e e-mail que já é de outro usuário (email_em_uso).
create function public.ev_fn_entra_usuario(p_google_sub text, p_email text, p_nome text)
returns jsonb
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- organização (11.21 a 11.23)
-- Cria a organização e faz de quem criou o administrador (11.22). Recebe: usuário, nome, slug,
-- e-mail de contato e o limite de organizações ativas criadas por ele (11.21; nulo = sem
-- limite, para quem está em CRIACAO_ORG_EMAILS). Devolve: o id da organização.
-- Erros: usuario_invalido, limite_organizacoes, slug_em_uso.
create function public.ev_fn_cria_organizacao(
  p_usuario uuid, p_nome text, p_slug text, p_email_contato text, p_limite integer
) returns uuid
language plpgsql set search_path = '' as $$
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

-- Sempre ao menos um administrador ativo (11.23). Antes de rebaixar ou remover um administrador
-- ativo, trava os administradores ativos da organização e conta os outros: duas transações
-- simultâneas não deixam a organização sem nenhum (a segunda espera e conta de novo).
-- Membro só sai por soft delete (removido_em); o delete físico é só da faxina, em cascata.
create function public.ev_tg_ultimo_administrador() returns trigger
language plpgsql set search_path = '' as $$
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
create trigger ev_tg_ultimo_administrador before update of papel, removido_em on public.ev_membros
  for each row execute function public.ev_tg_ultimo_administrador();

-- ---------------------------------------------------------------- autorização (6.5)
-- Toda ev_*: RLS ligada, nenhuma política, nada para anon e authenticated. Funções ev_ só para
-- a service role. Cada migration nova repete este bloco para os objetos dela.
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
