-- Reuna — inscrição pela página e ingresso (épico 8.6; spec 6.2, 7.5, 11.4, 11.6, 11.8, 11.10).
-- 1) ev_fn_ocupadas: pendente vencida deixa de segurar a vaga, mesmo antes de virar expirada (11.6).
-- 2) ev_fn_confirmar_email: o clique no link do e-mail confirma a inscrição feita pela página.
-- 3) ev_fn_novo_ingresso: "Perdi meu ingresso" troca o token (o banco guarda só o hash, 11.10).
-- 4) ev_fn_cancelar_por_ingresso: cancelar pelo link /i/{token}, que é a credencial da inscrição.
-- Convenções iguais às da ev_inscricoes_fn: trava o evento antes da inscrição, situação só muda
-- com `ev.via_funcao` ligada em volta do update, trilha por ev_fn_registra_trilha.

-- ---------------------------------------------------------------- ocupadas (11.4, 11.6)
-- Confirmadas + pendentes de e-mail que seguram vaga e ainda estão no prazo de 30 min.
create or replace function public.ev_fn_ocupadas(p_evento uuid) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from public.ev_inscricoes
   where evento_id = p_evento
     and (situacao = 'confirmada'
          or (situacao = 'pendente_email' and segura_vaga and pendente_ate > pg_catalog.now()))
$$;

-- ---------------------------------------------------------------- confirmar o e-mail (6.2, 12)
-- Recebe: o SHA-256 do token do link /confirmar. A pendente que segura a vaga vira confirmada; a
-- que não segura vira confirmada se há vaga e ninguém na espera, senão entra no fim da espera; se a
-- espera foi desligada nesse meio-tempo, vira expirada (`esgotado`). Toda confirmação ganha o token
-- do ingresso (também quem vai para a espera: o /i mostra a posição e permite cancelar).
-- Devolve uma linha com o resultado (confirmada, lista_espera, invalido, expirado, esgotado,
-- evento_indisponivel), a inscrição, o evento, a posição e o token do ingresso em claro.
create function public.ev_fn_confirmar_email(p_token_hash text)
returns table (resultado text, inscricao_id uuid, evento_id uuid, posicao integer, token text)
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- "Perdi meu ingresso" (6.2, 11.10)
-- Recebe: a inscrição. Confirmada ou na espera: ingresso novo (versão + 1); o antigo deixa de valer.
-- Pendente no prazo: link de confirmação novo, sem estender o prazo. Outras situações: nada.
-- Devolve: o tipo ('ingresso' ou 'confirmacao') e o token em claro, ou nenhuma linha.
create function public.ev_fn_novo_ingresso(p_inscricao uuid)
returns table (tipo text, token text)
language plpgsql set search_path = '' as $$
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
    update public.ev_inscricoes set ingresso_token_hash = v_hash, ingresso_versao = ingresso_versao + 1 where id = p_inscricao;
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

-- ---------------------------------------------------------------- cancelar pelo link (6.2, 11.8)
-- Recebe: o SHA-256 do token do ingresso, que é a credencial da inscrição. Mesma regra do
-- participante em ev_fn_cancelar_inscricao: até o fim do evento; depois do início, só sem check-in.
-- Na mesma transação promove da espera (11.5). Erros: nao_encontrado, inscricao_inativa,
-- cancelamento_encerrado. Devolve: os promovidos com o token (para o e-mail).
create function public.ev_fn_cancelar_por_ingresso(p_token_hash text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_id uuid;
  v_ev uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
begin
  select i.id, i.evento_id into v_id, v_ev from public.ev_inscricoes i where i.ingresso_token_hash = p_token_hash;
  if v_id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos where id = v_ev for update;
  select * into v_i from public.ev_inscricoes where id = v_id for update;
  if v_i.ingresso_token_hash is distinct from p_token_hash then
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

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_ocupadas(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_ocupadas(uuid) to service_role;
revoke execute on function public.ev_fn_confirmar_email(text) from public, anon, authenticated;
grant execute on function public.ev_fn_confirmar_email(text) to service_role;
revoke execute on function public.ev_fn_novo_ingresso(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_novo_ingresso(uuid) to service_role;
revoke execute on function public.ev_fn_cancelar_por_ingresso(text) from public, anon, authenticated;
grant execute on function public.ev_fn_cancelar_por_ingresso(text) to service_role;
