-- Reuna — eventos, perguntas e o modelo das inscrições (épico 8.4; spec 7.2, 7.3, 7.5, 11.1,
-- 11.2, 11.4, 11.18, 11.25 e 12). As inscrições nascem aqui só como modelo: as vagas ocupadas
-- (11.4) entram na capacidade e nas "vagas restantes" da página; inscrever, cancelar e promover a
-- espera são funções do 8.5. Convenções iguais às da ev_fundacao.

-- ---------------------------------------------------------------- enums (7.2)
create type public.ev_formato as enum ('presencial', 'online');
create type public.ev_visibilidade as enum ('publico', 'nao_listado');
create type public.ev_situacao_evento as enum ('rascunho', 'publicado', 'cancelado', 'encerrado');
create type public.ev_tipo_pergunta as enum ('texto_curto', 'escolha_unica', 'sim_nao');
create type public.ev_situacao_inscricao as enum ('pendente_email', 'confirmada', 'lista_espera', 'cancelada', 'expirada');
create type public.ev_origem_inscricao as enum ('agente', 'pagina', 'equipe');
create type public.ev_cancelada_por as enum ('participante', 'organizacao', 'evento_cancelado');

-- ---------------------------------------------------------------- eventos (7.3)
-- unaccent não é imutável; a busca precisa de uma versão imutável para a coluna gerada.
create function public.ev_fn_sem_acento(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p, ''))
$$;

create table public.ev_eventos (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references public.ev_organizacoes (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  titulo text not null check (pg_catalog.char_length(titulo) between 3 and 120),
  descricao text not null default '' check (pg_catalog.char_length(descricao) <= 10000), -- markdown; vazio só em rascunho (11.2)
  formato public.ev_formato not null,
  local_nome text check (pg_catalog.char_length(local_nome) <= 120),   -- nulo = online (ou rascunho ainda sem local)
  endereco text check (pg_catalog.char_length(endereco) <= 200),       -- nulo = online
  cidade text check (pg_catalog.char_length(cidade) <= 80),            -- nulo = online
  uf char(2) check (uf ~ '^[A-Z]{2}$'),                                -- nulo = online
  link_online text check (link_online ~ '^https://' and pg_catalog.char_length(link_online) <= 500), -- nulo = presencial (11.13)
  inicio_em timestamptz not null,
  fim_em timestamptz not null,
  fuso text not null default 'America/Sao_Paulo',
  capacidade integer not null check (capacidade between 1 and 10000),
  lista_espera_ativa boolean not null default true,
  inscricoes_abrem_em timestamptz,   -- nulo = abre ao publicar
  inscricoes_fecham_em timestamptz,  -- nulo = fecha no início do evento
  visibilidade public.ev_visibilidade not null default 'nao_listado',
  situacao public.ev_situacao_evento not null default 'rascunho',
  publicado_em timestamptz,          -- nulo = nunca publicado
  cancelado_em timestamptz,          -- nulo = não cancelado
  motivo_cancelamento text,          -- nulo = não cancelado
  criado_por uuid not null references public.ev_usuarios (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  busca tsvector generated always as (
    pg_catalog.to_tsvector('pg_catalog.portuguese'::regconfig,
      public.ev_fn_sem_acento(titulo || ' ' || descricao || ' ' || coalesce(cidade, '')))
  ) stored,
  constraint ev_eventos_fim check (fim_em > inicio_em and fim_em <= inicio_em + interval '3 days'),
  constraint ev_eventos_periodo check (inscricoes_fecham_em is null or inscricoes_abrem_em is null or inscricoes_fecham_em > inscricoes_abrem_em)
);
create index ev_eventos_organizacao on public.ev_eventos (organizacao_id, inicio_em);
create index ev_eventos_vitrine on public.ev_eventos (situacao, visibilidade, inicio_em);
create index ev_eventos_busca on public.ev_eventos using gin (busca);
create index ev_eventos_criado_por on public.ev_eventos (criado_por);
create trigger ev_tg_atualizado_em before update on public.ev_eventos
  for each row execute function public.ev_tg_atualizado_em();

-- Perguntas da inscrição (até 5 ativas; 11.25). Com resposta, a pergunta é arquivada, não apagada.
create table public.ev_perguntas (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.ev_eventos (id) on delete cascade,
  ordem smallint not null check (ordem between 1 and 5),
  texto text not null check (pg_catalog.char_length(texto) between 1 and 200),
  tipo public.ev_tipo_pergunta not null,
  opcoes text[],                     -- nulo = não é escolha única
  obrigatoria boolean not null default false,
  arquivada_em timestamptz,          -- nulo = ativa
  constraint ev_perguntas_opcoes check (
    (tipo = 'escolha_unica' and pg_catalog.cardinality(opcoes) between 2 and 10)
    or (tipo <> 'escolha_unica' and opcoes is null))
);
create unique index ev_perguntas_ordem on public.ev_perguntas (evento_id, ordem) where arquivada_em is null;

-- ---------------------------------------------------------------- inscrições (7.3; funções no 8.5)
create table public.ev_inscricoes (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.ev_eventos (id) on delete cascade,
  usuario_id uuid references public.ev_usuarios (id) on delete set null, -- nulo = pela página sem Google
  nome text not null check (pg_catalog.char_length(nome) between 2 and 120),
  email extensions.citext not null,
  situacao public.ev_situacao_inscricao not null,
  posicao_espera integer,            -- nulo = fora da espera
  origem public.ev_origem_inscricao not null,
  ingresso_token_hash text unique,   -- nulo = antes de confirmar o e-mail
  ingresso_versao integer not null default 1,
  email_token_hash text,             -- só em pendente_email
  pendente_ate timestamptz,          -- só em pendente_email
  segura_vaga boolean,               -- só em pendente_email (11.4)
  confirmada_em timestamptz,
  checkin_em timestamptz,            -- nulo = não entrou
  checkin_por uuid references public.ev_usuarios (id) on delete set null,
  cancelada_em timestamptz,
  cancelada_por public.ev_cancelada_por,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  anonimizada_em timestamptz
);
create unique index ev_inscricoes_ativa on public.ev_inscricoes (evento_id, email)
  where situacao in ('pendente_email', 'confirmada', 'lista_espera');
create index ev_inscricoes_evento on public.ev_inscricoes (evento_id, situacao, posicao_espera);
create index ev_inscricoes_usuario on public.ev_inscricoes (usuario_id);
create index ev_inscricoes_email on public.ev_inscricoes (email);
create index ev_inscricoes_checkin_por on public.ev_inscricoes (checkin_por);
create trigger ev_tg_atualizado_em before update on public.ev_inscricoes
  for each row execute function public.ev_tg_atualizado_em();

create table public.ev_respostas (
  inscricao_id uuid not null references public.ev_inscricoes (id) on delete cascade,
  pergunta_id uuid not null references public.ev_perguntas (id) on delete cascade,
  valor text not null check (pg_catalog.char_length(valor) <= 500),
  primary key (inscricao_id, pergunta_id)
);
create index ev_respostas_pergunta on public.ev_respostas (pergunta_id);

alter table public.ev_notificacoes
  add constraint ev_notificacoes_inscricao_fk foreign key (inscricao_id) references public.ev_inscricoes (id) on delete set null;
create index ev_notificacoes_inscricao on public.ev_notificacoes (inscricao_id);

-- ---------------------------------------------------------------- funções (7.5)
-- Vagas ocupadas (11.4): confirmadas + pendentes que seguram vaga.
create function public.ev_fn_ocupadas(p_evento uuid) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from public.ev_inscricoes
   where evento_id = p_evento
     and (situacao = 'confirmada' or (situacao = 'pendente_email' and segura_vaga))
$$;

-- Contagens por evento da organização (listar_eventos e resumo, 13.3).
create function public.ev_fn_resumo_eventos(p_organizacao uuid)
returns table (evento_id uuid, confirmadas integer, espera integer, pendentes integer, checkins integer, ocupadas integer)
language sql stable set search_path = '' as $$
  select e.id,
         (count(*) filter (where i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'lista_espera'))::integer,
         (count(*) filter (where i.situacao = 'pendente_email'))::integer,
         (count(*) filter (where i.checkin_em is not null and i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'confirmada' or (i.situacao = 'pendente_email' and i.segura_vaga)))::integer
    from public.ev_eventos e left join public.ev_inscricoes i on i.evento_id = e.id
   where e.organizacao_id = p_organizacao
   group by e.id
$$;

-- Confere que o usuário é membro ativo com papel organizador ou administrador da organização ativa.
create function public.ev_fn_exige_organizador(p_usuario uuid, p_organizacao uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (
       select 1 from public.ev_membros m join public.ev_organizacoes o on o.id = m.organizacao_id
        where m.organizacao_id = p_organizacao and m.usuario_id = p_usuario
          and m.papel in ('administrador', 'organizador') and m.removido_em is null and o.excluida_em is null) then
    raise exception 'papel_insuficiente' using errcode = 'P0001';
  end if;
end $$;

-- Cria ou edita um evento com as perguntas (10.2, 11.18, 11.25). Recebe: usuário (organizador),
-- organização, id do evento (nulo = novo), dados (jsonb com as colunas editáveis; datas em ISO
-- com fuso), perguntas (lista jsonb na ordem: {id?, texto, tipo, opcoes?, obrigatoria}) e origem
-- ('formulario' ou 'mcp'). Erros: papel_insuficiente, nao_encontrado (evento de outra
-- organização), evento_fechado (cancelado ou encerrado), slug_evento_em_uso, capacidade_abaixo
-- (DETAIL = vagas ocupadas), perguntas_demais. Devolve: o id do evento.
-- Perguntas: sem resposta, edita ou apaga; com resposta, muda só texto, ordem e obrigatoriedade —
-- mudar tipo ou opções arquiva a antiga e cria outra; tirar da lista arquiva (11.25).
create function public.ev_fn_salva_evento(
  p_usuario uuid, p_organizacao uuid, p_evento uuid, p_dados jsonb, p_perguntas jsonb, p_origem text
) returns uuid
language plpgsql set search_path = '' as $$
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

-- Publica um rascunho (11.2; 12). Confere: título, descrição, início no futuro, capacidade e local
-- (presencial) ou link (online). Erros: papel_insuficiente, nao_encontrado, evento_nao_rascunho,
-- evento_incompleto (DETAIL = itens que faltam, separados por vírgula).
create function public.ev_fn_publica_evento(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_origem text) returns void
language plpgsql set search_path = '' as $$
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

-- Volta um evento publicado a rascunho, só sem inscrições ativas (12). Erros: papel_insuficiente,
-- nao_encontrado, evento_nao_publicado, evento_com_inscricoes.
create function public.ev_fn_despublica_evento(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_origem text) returns void
language plpgsql set search_path = '' as $$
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
