-- Reuna — LGPD, retenção e faxina (épico 8.10; spec 7.3, 7.4, 11.27, 11.28, 13.3, 13.5, 14.2, 20.2).
-- 1) ev_acoes_pendentes aceita excluir_meus_dados (pedido sem organização).
-- 2) Código de 6 dígitos em ev_inscricoes (quem se inscreveu pela página exporta e exclui pelo /i).
-- 3) ev_fn_anonimiza_inscricoes (interna) e ev_fn_excluir_dados_titular.
-- 4) ev_fn_pede_codigo_dados / ev_fn_confere_codigo_dados.
-- 5) ev_fn_faxina (diária) e ev_fn_tamanho_banco (alerta 11.28).

-- ---------------------------------------------------------------- pedido D sem organização
alter table public.ev_acoes_pendentes alter column organizacao_id drop not null; -- nulo = excluir_meus_dados
alter table public.ev_acoes_pendentes drop constraint ev_acoes_pendentes_acao_check;
alter table public.ev_acoes_pendentes add constraint ev_acoes_pendentes_acao_check
  check (acao in ('cancelar_evento', 'remover_inscrito', 'excluir_organizacao', 'excluir_meus_dados'));
alter table public.ev_acoes_pendentes add constraint ev_acoes_pendentes_organizacao_check
  check ((acao = 'excluir_meus_dados') = (organizacao_id is null));

-- ---------------------------------------------------------------- código de 6 dígitos (20.2)
alter table public.ev_inscricoes
  add column dados_codigo_hash text,              -- nulo = nenhum código em aberto; HMAC do código (o servidor tem o segredo)
  add column dados_codigo_ate timestamptz,        -- nulo = idem; senão, prazo (10 min)
  add column dados_codigo_tentativas smallint not null default 0; -- erros com o código atual (5 invalidam)

-- ---------------------------------------------------------------- anonimizar (11.27)
-- Recebe: ids de inscrições. Nome "Participante", e-mail anon-{id}@invalido, sem usuário e sem
-- nenhum hash de token ou código; respostas apagadas; e-mails da fila dessas inscrições sem corpo e
-- sem endereço. Situação, check-in e datas ficam: as contagens dos eventos não mudam. Quem chama
-- já cancelou o que precisava. Devolve: quantas anonimizou (as já anonimizadas não contam).
create function public.ev_fn_anonimiza_inscricoes(p_ids uuid[])
returns integer
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- excluir os próprios dados
-- Recebe: o usuário (conta Google: as inscrições ligadas a ele e as do e-mail dele) ou só o e-mail
-- (quem provou o e-mail pelo código do /i), e a origem. Inscrição ativa de evento que não terminou
-- é cancelada antes (cancelada_por = participante) e a espera sobe; depois todas são anonimizadas.
-- Devolve: uma linha jsonb {anonimizadas, canceladas, promovidos: [{evento_id, inscricao_id, token}]}.
create function public.ev_fn_excluir_dados_titular(p_usuario uuid, p_email text, p_trilha_origem text)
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

  -- Ativas de eventos que não terminaram: cancela, evento por evento (trava do evento primeiro).
  for v_ev in
    select distinct i.evento_id from public.ev_inscricoes i
      join public.ev_eventos e on e.id = i.evento_id
     where i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera') and e.fim_em > pg_catalog.now()
  loop
    select * into v_e from public.ev_eventos where id = v_ev for update;
    select bool_or(i.situacao = 'confirmada' or (i.situacao = 'pendente_email' and coalesce(i.segura_vaga, false))) into v_ocupava
      from public.ev_inscricoes i where i.evento_id = v_ev and i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera');
    perform pg_catalog.set_config('ev.via_funcao', 'on', true);
    update public.ev_inscricoes i
       set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'participante',
           posicao_espera = null, segura_vaga = null
     where i.evento_id = v_ev and i.id = any (v_ids) and i.situacao in ('pendente_email', 'confirmada', 'lista_espera');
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

-- ---------------------------------------------------------------- código do /i (20.2)
-- Recebe: o hash do ingresso (link /i do e-mail ou do chat) e o HMAC do código novo. Grava o código (10 min, zera as
-- tentativas) e devolve o e-mail da inscrição, para onde o servidor manda o código. Inscrição
-- anonimizada ou token trocado: nao_encontrado.
create function public.ev_fn_pede_codigo_dados(p_token_hash text, p_codigo_hash text)
returns table (inscricao_id uuid, email text)
language plpgsql set search_path = '' as $$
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

-- Recebe: o hash do ingresso e o HMAC do código digitado. Certo e no prazo: apaga o código (uso
-- único) e devolve o e-mail da inscrição. Errado: soma uma tentativa (na 5ª o código deixa de
-- valer) e dá codigo_invalido; sem código ou vencido: codigo_vencido.
create function public.ev_fn_confere_codigo_dados(p_token_hash text, p_codigo_hash text)
returns text
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- faxina diária (11.27)
-- Roda pelo /api/cron/diario. Encerra eventos passados; anonimiza (até 5000 por dia) inscrições de
-- eventos encerrados ou cancelados há 12 meses e de organizações excluídas há 30 dias (dessas também
-- apaga os convites e revoga as conexões); apaga corpo de e-mail com 30 dias, fila com 12 meses,
-- trilha com 24 meses, ev_limites com 2 dias e pedidos D vencidos há 1 dia. As pendentes vencidas
-- são expiradas pelo servidor antes (ev_fn_expirar_pendentes), que avisa os promovidos.
-- Devolve: as contagens.
create function public.ev_fn_faxina()
returns jsonb
language plpgsql set search_path = '' as $$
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

-- Tamanho do banco (11.28): o banco inteiro e só as tabelas ev_* (com índices), em MB.
create function public.ev_fn_tamanho_banco()
returns jsonb
language sql stable set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'total_mb', pg_catalog.round(pg_catalog.pg_database_size(pg_catalog.current_database()) / 1048576.0, 1),
    'ev_mb', pg_catalog.round(coalesce((select sum(pg_catalog.pg_total_relation_size(c.oid)) from pg_catalog.pg_class c
                                          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
                                         where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'ev\_%'), 0) / 1048576.0, 1));
$$;

-- ---------------------------------------------------------------- pedido D: excluir_meus_dados
-- Substitui a do 8.9: a ação excluir_meus_dados não tem organização nem papel (é da própria pessoa).
create or replace function public.ev_fn_cria_acao_pendente(p_usuario uuid, p_organizacao uuid, p_acao text, p_parametros jsonb, p_resumo text, p_token_hash text)
returns uuid
language plpgsql set search_path = '' as $$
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

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_anonimiza_inscricoes(uuid[]) from public, anon, authenticated;
grant execute on function public.ev_fn_anonimiza_inscricoes(uuid[]) to service_role;
revoke execute on function public.ev_fn_excluir_dados_titular(uuid, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_excluir_dados_titular(uuid, text, text) to service_role;
revoke execute on function public.ev_fn_pede_codigo_dados(text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_pede_codigo_dados(text, text) to service_role;
revoke execute on function public.ev_fn_confere_codigo_dados(text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_confere_codigo_dados(text, text) to service_role;
revoke execute on function public.ev_fn_faxina() from public, anon, authenticated;
grant execute on function public.ev_fn_faxina() to service_role;
revoke execute on function public.ev_fn_tamanho_banco() from public, anon, authenticated;
grant execute on function public.ev_fn_tamanho_banco() to service_role;
