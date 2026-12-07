-- Reuna — ingresso no chat e check-in (épico 8.7; spec 7.5, 11.11, 11.12, 11.26, 13.3).
-- 1) ingresso_chat_hash: o código do QR mostrado no chat (ver_ingresso). O banco só tem o hash do
--    ingresso do e-mail, então o servidor não sabe mostrá-lo de novo; trocar o do e-mail a cada
--    "mostra meu ingresso" o derrubaria sem a pessoa saber. O do chat é um segundo código da mesma
--    inscrição; o check-in aceita os dois e continua de uso único (a marca fica na inscrição).
-- 2) ev_fn_checkin / ev_fn_desfazer_checkin: a porta, com o uso único garantido por um update só.
-- 3) ev_fn_novo_ingresso apaga também o código do chat; cancelar pelo link aceita os dois.

alter table public.ev_inscricoes
  add column ingresso_chat_hash text unique; -- nulo = nenhum ingresso mostrado no chat

-- ---------------------------------------------------------------- quem pode fazer check-in (5)
-- Membro ativo (qualquer papel, inclusive recepção) da organização do evento, que não foi
-- excluída. Erros: nao_encontrado (evento inexistente), papel_insuficiente. Devolve: o evento.
create function public.ev_fn_exige_porta(p_usuario uuid, p_evento uuid) returns public.ev_eventos
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- check-in (11.12)
-- Recebe: quem faz (membro), o evento aberto na porta, e o SHA-256 do código lido (do e-mail ou do
-- chat) OU o id da inscrição (busca por nome), e a origem ('checkin_web' ou 'mcp'). O uso único é
-- o próprio update: só marca se checkin_em é nulo e a inscrição está confirmada; dois leitores ao
-- mesmo tempo, só um acha a linha. Devolve uma linha: resultado (ok, ja_entrou, nao_confirmada,
-- outro_evento, nao_encontrado, evento_indisponivel), a inscrição, o nome do titular (conferência
-- visual), a hora do check-in e quem fez.
create function public.ev_fn_checkin(p_usuario uuid, p_evento uuid, p_token_hash text, p_inscricao uuid, p_origem text)
returns table (resultado text, inscricao_id uuid, nome text, situacao text, checkin_em timestamptz, checkin_por text)
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- desfazer (11.26)
-- Recebe: quem desfaz (membro), a inscrição e a origem. Só até 24 h depois do check-in. Erros:
-- nao_encontrado, papel_insuficiente, sem_checkin, desfazer_expirado. Devolve: o nome do titular.
create function public.ev_fn_desfazer_checkin(p_usuario uuid, p_inscricao uuid, p_origem text) returns text
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- código do chat (13.3)
-- Recebe: a inscrição (confirmada ou na espera). Gera um código novo para o QR do chat; o anterior
-- do chat deixa de valer, o do e-mail continua. Devolve: o token em claro, ou nulo.
create function public.ev_fn_ingresso_chat(p_inscricao uuid) returns text
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- ingresso novo (11.10)
-- Igual à do 8.6, e agora também apaga o código do chat: "gerar novo ingresso" derruba os dois.
create or replace function public.ev_fn_novo_ingresso(p_inscricao uuid)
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

-- ---------------------------------------------------------------- cancelar pelo link (11.8)
-- Igual à do 8.6, aceitando o código do e-mail ou o do chat.
create or replace function public.ev_fn_cancelar_por_ingresso(p_token_hash text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_exige_porta(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_exige_porta(uuid, uuid) to service_role;
revoke execute on function public.ev_fn_checkin(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_checkin(uuid, uuid, text, uuid, text) to service_role;
revoke execute on function public.ev_fn_desfazer_checkin(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_desfazer_checkin(uuid, uuid, text) to service_role;
revoke execute on function public.ev_fn_ingresso_chat(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_ingresso_chat(uuid) to service_role;
revoke execute on function public.ev_fn_novo_ingresso(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_novo_ingresso(uuid) to service_role;
revoke execute on function public.ev_fn_cancelar_por_ingresso(text) from public, anon, authenticated;
grant execute on function public.ev_fn_cancelar_por_ingresso(text) to service_role;
