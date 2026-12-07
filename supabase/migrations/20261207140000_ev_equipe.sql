-- Reuna — equipe, convites e fila de e-mail (épico 8.3; spec seções 5, 6.3, 7.3, 11.22 e 11.23).
-- Convites de equipe (ev_convites, da ev_fundacao) ganham as funções de convidar, cancelar e
-- aceitar; membros ganham mudar papel e remover (o último administrador continua protegido pelo
-- ev_tg_ultimo_administrador). A fila de e-mail (ev_notificacoes) nasce aqui: o convite é o
-- primeiro e-mail do produto. Convenções iguais às da ev_fundacao.

-- ---------------------------------------------------------------- enums (7.2)
create type public.ev_situacao_notificacao as enum ('pendente', 'enviada', 'falhou');

-- ---------------------------------------------------------------- fila de e-mail (7.3)
-- Uma linha por e-mail, idempotente pela chave. O corpo (html e texto) leva link com token em
-- claro (/convite/…, depois /i/…), então sai do banco assim que o e-mail é enviado (20.3); só fica
-- enquanto pode precisar ser reenviado (pendente ou falhou).
create table public.ev_notificacoes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  email extensions.citext not null,
  inscricao_id uuid,              -- nulo = e-mail de equipe ou alerta (a FK entra com ev_inscricoes, 8.5)
  organizacao_id uuid references public.ev_organizacoes (id) on delete cascade, -- nulo = alerta da instância
  assunto text not null,
  corpo_html text,                -- nulo = já enviado (ou desistido): o corpo foi apagado
  corpo_texto text,               -- idem
  anexo_ics text,                 -- nulo = sem anexo (só a confirmação de inscrição leva)
  remetente_nome text,            -- nulo = e-mail da própria instância ("Reuna"); senão "{organização} via Reuna"
  reply_to extensions.citext,     -- nulo = sem resposta (alerta da instância)
  chave_idempotencia text not null unique,
  situacao public.ev_situacao_notificacao not null default 'pendente',
  tentativas smallint not null default 0,
  enviada_em timestamptz,         -- nulo = ainda não saiu
  erro text,                      -- nulo = sem erro; senão só o código (nunca dado pessoal, 20.2)
  criado_em timestamptz not null default now()
);
create index ev_notificacoes_organizacao on public.ev_notificacoes (organizacao_id);
create index ev_notificacoes_a_enviar on public.ev_notificacoes (criado_em) where situacao <> 'enviada';

-- Um convite pendente por organização e e-mail (convidar de novo cancela o anterior).
create unique index ev_convites_pendente on public.ev_convites (organizacao_id, email)
  where aceito_em is null and cancelado_em is null;

-- ---------------------------------------------------------------- guarda comum
-- Confere que o usuário é administrador ativo da organização ativa. Erro: papel_insuficiente.
create function public.ev_fn_exige_administrador(p_usuario uuid, p_organizacao uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = p_organizacao and m.usuario_id = p_usuario and m.papel = 'administrador'
          and m.removido_em is null and o.excluida_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------- convites (5, 10.2)
-- Convida um e-mail com um papel. Recebe: quem convida (administrador), organização, e-mail,
-- papel, hash do token do link, validade em segundos (7 dias) e o máximo de convites pendentes.
-- Convidar de novo o mesmo e-mail cancela o pendente anterior (vale como reenviar). Erros:
-- papel_insuficiente, ja_membro (o e-mail já é de um membro ativo), limite_convites.
-- Devolve: o id do convite novo. A trilha leva só o papel (nunca o e-mail).
create function public.ev_fn_convida_membro(
  p_usuario uuid, p_organizacao uuid, p_email text, p_papel public.ev_papel, p_token_hash text,
  p_validade_s integer, p_max_pendentes integer
) returns uuid
language plpgsql set search_path = '' as $$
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

-- Cancela um convite pendente da organização. Erros: papel_insuficiente, convite_invalido.
create function public.ev_fn_cancela_convite(p_usuario uuid, p_organizacao uuid, p_convite uuid) returns void
language plpgsql set search_path = '' as $$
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

-- Aceita o convite do link /convite/{token} com o usuário logado. Recebe: usuário e hash do token.
-- Só o mesmo e-mail aceita; vence em 7 dias. Quem já é membro ativo só tem o convite marcado como
-- aceito (o papel não muda). Erros: convite_invalido (inexistente, usado, cancelado ou de
-- organização excluída), convite_vencido, convite_outro_email, usuario_invalido (suspenso).
-- Devolve: o slug da organização.
create function public.ev_fn_aceita_convite(p_usuario uuid, p_token_hash text) returns text
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- membros (5; 11.23)
-- Muda o papel de um membro ativo da organização. Erros: papel_insuficiente, membro_invalido,
-- ultimo_administrador (do trigger). Mudar para o mesmo papel não grava nada.
create function public.ev_fn_muda_papel(p_usuario uuid, p_organizacao uuid, p_membro uuid, p_papel public.ev_papel) returns void
language plpgsql set search_path = '' as $$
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

-- Remove um membro ativo (soft delete). Erros: papel_insuficiente, membro_invalido,
-- ultimo_administrador (do trigger). As conexões dele com "organizar" nesta organização perdem o
-- escopo pelo guardião (relido a cada chamada, 6.3).
create function public.ev_fn_remove_membro(p_usuario uuid, p_organizacao uuid, p_membro uuid) returns void
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- autorização (6.5)
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'ev\_%' loop
    execute format('alter table %I.%I enable row level security', 'public', t.relname);
    execute format('revoke all on table %I.%I from anon, authenticated', 'public', t.relname);
  end loop;
  for t in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'ev\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', t.fn);
    execute format('grant execute on function %s to service_role', t.fn);
  end loop;
end $$;
