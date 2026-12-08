-- Ajustes do 8.10 depois do verificador (ainda antes de ir ao Producao 01).
-- 1) Expirar pendentes não promove a espera de evento que já terminou (o cron rodava antes de
--    encerrar os eventos e mandava "abriu uma vaga" para um evento passado).
-- 2) Excluir os próprios dados não cancela inscrição com check-in feito (durante o evento a
--    contagem de check-ins cairia e alguém da espera subiria no meio do evento): ela só é anonimizada.
-- 3) ev_fn_expirar_pendentes_todas(): a versão do cron devolve uma linha jsonb com o evento de cada
--    promovido (a API corta listas em 1000 linhas).

-- ---------------------------------------------------------------- expiração (11.6)
-- Igual à do 8.5, mas só promove em evento publicado que não terminou.
create or replace function public.ev_fn_expirar_pendentes(p_evento uuid)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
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

-- Para o cron: expira as pendentes vencidas de todos os eventos, evento por evento (em ordem de id,
-- para travar sempre na mesma ordem). Devolve: uma linha jsonb {promovidos: [{evento_id, inscricao_id, token}]}.
create function public.ev_fn_expirar_pendentes_todas()
returns jsonb
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- excluir os próprios dados
-- Igual à do ev_lgpd, mas inscrição com check-in não é cancelada (a pessoa já entrou: a contagem
-- fica e a vaga não volta); todas são anonimizadas.
create or replace function public.ev_fn_excluir_dados_titular(p_usuario uuid, p_email text, p_trilha_origem text)
returns jsonb
language plpgsql set search_path = '' as $$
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

revoke execute on function public.ev_fn_expirar_pendentes_todas() from public, anon, authenticated;
grant execute on function public.ev_fn_expirar_pendentes_todas() to service_role;
