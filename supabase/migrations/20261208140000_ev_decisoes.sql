-- Reuna — decisões (épico 8.9; spec 0 princípio 2, 5 classe D, 7.3, 7.4, 7.5, 11.19, 11.20, 12, 13.5).
-- 1) ev_acoes_pendentes: pedido de decisão D feito por um cliente sem formulário; a pessoa confirma
--    pelo link /confirmar-acao/{token} (15 min, uso único) que chega no próprio e-mail.
-- 2) ev_fn_cancelar_evento: publicado → cancelado; todas as inscrições ativas canceladas.
-- 3) ev_fn_remover_inscrito: a organização cancela uma inscrição e a espera sobe.
-- 4) ev_fn_excluir_organizacao: soft delete (excluida_em); recusa com evento publicado em andamento.
-- 5) ev_fn_cria_acao_pendente / ev_fn_consome_acao_pendente.
-- Nenhuma destas funções é chamada por ferramenta visível ao modelo (hook guard-decisoes.sh).

create table public.ev_acoes_pendentes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.ev_usuarios (id),
  organizacao_id uuid not null references public.ev_organizacoes (id),
  acao text not null check (acao in ('cancelar_evento', 'remover_inscrito', 'excluir_organizacao')),
  parametros jsonb not null default '{}',
  resumo text not null check (char_length(resumo) between 1 and 300),
  token_hash text not null unique,
  expira_em timestamptz not null,
  confirmada_em timestamptz,
  criado_em timestamptz not null default now()
);
create index ev_acoes_pendentes_usuario on public.ev_acoes_pendentes (usuario_id);
create index ev_acoes_pendentes_organizacao on public.ev_acoes_pendentes (organizacao_id);
alter table public.ev_acoes_pendentes enable row level security;
revoke all on public.ev_acoes_pendentes from public, anon, authenticated;
grant all on public.ev_acoes_pendentes to service_role;

-- ---------------------------------------------------------------- cancelar evento (12; D)
-- Recebe: quem cancela (organizador ou acima), a organização, o evento, o motivo (vai no e-mail e
-- na página do evento) e a origem ('formulario' ou 'web'; nunca 'mcp': o modelo não decide).
-- Evento de outra organização: nao_encontrado. Só publicado que não terminou:
-- evento_nao_cancelavel. Devolve: uma linha jsonb {evento_id, afetados: [{inscricao_id, email}]},
-- só as que tinham ingresso ou posição (confirmada e espera); pendente também é cancelada, sem
-- e-mail (nunca confirmou o endereço). Uma linha só: a API corta respostas acima de 1000 linhas.
create function public.ev_fn_cancelar_evento(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_motivo text, p_trilha_origem text)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_e public.ev_eventos;
  v_afetados jsonb;
  v_total integer;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if pg_catalog.char_length(pg_catalog.btrim(coalesce(p_motivo, ''))) not between 1 and 500 then
    raise exception 'motivo_invalido' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao <> 'publicado' or v_e.fim_em <= pg_catalog.now() then
    raise exception 'evento_nao_cancelavel' using errcode = 'P0001';
  end if;

  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('inscricao_id', i.id, 'email', i.email::text) order by i.criado_em)
    into v_afetados
    from public.ev_inscricoes i
   where i.evento_id = p_evento and i.situacao in ('confirmada', 'lista_espera');
  select count(*) into v_total from public.ev_inscricoes i
   where i.evento_id = p_evento and i.situacao in ('pendente_email', 'confirmada', 'lista_espera');

  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'evento_cancelado',
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where evento_id = p_evento and situacao in ('pendente_email', 'confirmada', 'lista_espera');
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  update public.ev_eventos
     set situacao = 'cancelado', cancelado_em = pg_catalog.now(), motivo_cancelamento = pg_catalog.btrim(p_motivo)
   where id = p_evento;
  -- Sem o motivo na trilha: é texto livre de quem cancelou (fica no evento).
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'evento_cancelado', 'usuario', p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('inscricoes_canceladas', v_total));
  return pg_catalog.jsonb_build_object('evento_id', p_evento, 'afetados', coalesce(v_afetados, '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- remover inscrito (5; D)
-- Recebe: quem remove (organizador ou acima), a organização, a inscrição e a origem ('formulario'
-- ou 'web'). Inscrição de evento de outra organização: nao_encontrado; já cancelada ou expirada:
-- inscricao_inativa. Cancela (cancelada_por = organizacao), mesmo depois do check-in, e, se ocupava
-- vaga num evento publicado, promove a espera na mesma transação. Devolve: os promovidos (id e
-- token, para o e-mail do ingresso).
create function public.ev_fn_remover_inscrito(p_usuario uuid, p_organizacao uuid, p_inscricao uuid, p_trilha_origem text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_evento uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_ocupava boolean;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select i.evento_id into v_evento from public.ev_inscricoes i
    join public.ev_eventos e on e.id = i.evento_id
   where i.id = p_inscricao and e.organizacao_id = p_organizacao;
  if v_evento is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  -- Ordem das travas: evento, depois inscrição (a mesma do inscrever).
  select * into v_e from public.ev_eventos where id = v_evento for update;
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if v_i.situacao not in ('pendente_email', 'confirmada', 'lista_espera') then
    raise exception 'inscricao_inativa' using errcode = 'P0001';
  end if;
  v_ocupava := v_i.situacao = 'confirmada' or (v_i.situacao = 'pendente_email' and coalesce(v_i.segura_vaga, false));
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = 'organizacao',
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where id = p_inscricao;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(p_organizacao, v_evento, p_inscricao, 'inscricao_removida', 'usuario', p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao_antes', v_i.situacao));
  if v_ocupava and v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(v_evento, p_trilha_origem);
  end if;
end $$;

-- ---------------------------------------------------------------- excluir organização (7.4; D)
-- Recebe: quem exclui (administrador), a organização e a origem ('formulario' ou 'web'). Com
-- evento publicado que ainda não terminou: organizacao_com_eventos (cancele antes, com o motivo,
-- para os inscritos serem avisados). Grava excluida_em: a organização some do conector, das páginas
-- e dos convites na hora; a faxina (8.10) apaga os dados 30 dias depois.
create function public.ev_fn_excluir_organizacao(p_usuario uuid, p_organizacao uuid, p_trilha_origem text)
returns void
language plpgsql set search_path = '' as $$
begin
  perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  if p_trilha_origem not in ('formulario', 'web') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  perform 1 from public.ev_organizacoes o where o.id = p_organizacao for update;
  if exists (select 1 from public.ev_eventos e
              where e.organizacao_id = p_organizacao and e.situacao = 'publicado' and e.fim_em > pg_catalog.now()) then
    raise exception 'organizacao_com_eventos' using errcode = 'P0001';
  end if;
  update public.ev_organizacoes set excluida_em = pg_catalog.now() where id = p_organizacao and excluida_em is null;
  perform public.ev_fn_registra_trilha(p_organizacao, null, null, 'organizacao_excluida', 'usuario', p_usuario, p_trilha_origem, '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------- pedido por e-mail (13.4, 13.5)
-- Recebe: quem pede, a organização da conexão, a ação, os parâmetros, o resumo que a página mostra
-- e o hash do token (o token só vai no e-mail). Confere o papel exigido pela ação (administrador
-- para excluir a organização; organizador para as outras). Devolve: o id do pedido (vale 15 min).
create function public.ev_fn_cria_acao_pendente(p_usuario uuid, p_organizacao uuid, p_acao text, p_parametros jsonb, p_resumo text, p_token_hash text)
returns uuid
language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if p_acao = 'excluir_organizacao' then
    perform public.ev_fn_exige_administrador(p_usuario, p_organizacao);
  elsif p_acao in ('cancelar_evento', 'remover_inscrito') then
    perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  else
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  insert into public.ev_acoes_pendentes (usuario_id, organizacao_id, acao, parametros, resumo, token_hash, expira_em)
  values (p_usuario, p_organizacao, p_acao, coalesce(p_parametros, '{}'), pg_catalog.btrim(p_resumo), p_token_hash, pg_catalog.now() + interval '15 minutes')
  returning id into v_id;
  return v_id;
end $$;

-- Recebe: quem clicou (sessão web) e o hash do token. Uso único: marca confirmada_em numa só
-- atualização condicional (dois cliques ao mesmo tempo: só um passa). Motivos: nao_encontrado,
-- outro_usuario (o link é de quem pediu), acao_usada, acao_vencida. Devolve: a ação, a organização
-- e os parâmetros, para o servidor executar com o papel conferido de novo pela função da decisão.
create function public.ev_fn_consome_acao_pendente(p_usuario uuid, p_token_hash text)
returns table (acao text, organizacao_id uuid, parametros jsonb)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare v_a public.ev_acoes_pendentes;
begin
  update public.ev_acoes_pendentes a set confirmada_em = pg_catalog.now()
   where a.token_hash = p_token_hash and a.usuario_id = p_usuario and a.confirmada_em is null and a.expira_em > pg_catalog.now()
  returning a.* into v_a;
  if v_a.id is not null then
    acao := v_a.acao; organizacao_id := v_a.organizacao_id; parametros := v_a.parametros;
    return next;
    return;
  end if;
  select * into v_a from public.ev_acoes_pendentes a where a.token_hash = p_token_hash;
  if v_a.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  elsif v_a.usuario_id <> p_usuario then
    raise exception 'outro_usuario' using errcode = 'P0001';
  elsif v_a.confirmada_em is not null then
    raise exception 'acao_usada' using errcode = 'P0001';
  else
    raise exception 'acao_vencida' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_cancelar_evento(uuid, uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_cancelar_evento(uuid, uuid, uuid, text, text) to service_role;
revoke execute on function public.ev_fn_remover_inscrito(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_remover_inscrito(uuid, uuid, uuid, text) to service_role;
revoke execute on function public.ev_fn_excluir_organizacao(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_excluir_organizacao(uuid, uuid, text) to service_role;
revoke execute on function public.ev_fn_cria_acao_pendente(uuid, uuid, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_cria_acao_pendente(uuid, uuid, text, jsonb, text, text) to service_role;
revoke execute on function public.ev_fn_consome_acao_pendente(uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_consome_acao_pendente(uuid, text) to service_role;
