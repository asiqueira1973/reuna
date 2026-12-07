-- Reuna — inscrição, cancelamento e lista de espera (épico 8.5; spec 7.5, 11.3 a 11.10, 11.18).
-- Tudo que muda a situação de uma inscrição passa por estas funções, que travam a linha do evento
-- (`for update`) antes de contar as vagas: é o que garante que a capacidade nunca estoura (11.4).
-- O token do ingresso nasce aqui (pgcrypto), para que quem é promovido dentro da transação já tenha
-- ingresso; a função devolve o valor em claro só para o servidor mandar o e-mail, e o banco guarda
-- só o SHA-256 (11.10). Convenções iguais às da ev_fundacao.

-- ---------------------------------------------------------------- token do ingresso (11.10)
-- Gera 32 bytes aleatórios em base64url (43 caracteres) e o SHA-256 em hex, igual ao hashToken do
-- servidor. Devolve: o token (vai só no e-mail) e o hash (vai ao banco).
create function public.ev_fn_novo_token(out token text, out hash text)
language plpgsql volatile set search_path = '' as $$
begin
  token := pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  hash := pg_catalog.encode(extensions.digest(token, 'sha256'), 'hex');
end $$;

-- ---------------------------------------------------------------- situação protegida (7.5)
-- Bloqueia mudança de situação fora das funções de inscrição, que ligam `ev.via_funcao` só em
-- volta do próprio update e desligam logo depois. Inserir continua livre.
create function public.ev_tg_situacao_inscricao() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.situacao is distinct from old.situacao
     and coalesce(pg_catalog.current_setting('ev.via_funcao', true), '') <> 'on' then
    raise exception 'situacao_protegida' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger ev_tg_situacao_inscricao before update on public.ev_inscricoes
  for each row execute function public.ev_tg_situacao_inscricao();

-- ---------------------------------------------------------------- promoção da espera (11.5)
-- Com o evento JÁ travado por quem chama, promove a menor posição da espera enquanto houver vaga
-- (ocupadas < capacidade). Cada promovido vira confirmada com ingresso novo e entra na trilha.
-- Recebe: o evento e a origem na trilha. Devolve: os promovidos com o token em claro (para o e-mail).
create function public.ev_fn_promove_espera(p_evento uuid, p_trilha_origem text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_token text;
  v_hash text;
begin
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  select * into v_e from public.ev_eventos where id = p_evento;
  while public.ev_fn_ocupadas(p_evento) < v_e.capacidade loop
    select * into v_i from public.ev_inscricoes
     where evento_id = p_evento and situacao = 'lista_espera'
     order by posicao_espera limit 1 for update;
    exit when v_i.id is null;
    select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
    update public.ev_inscricoes
       set situacao = 'confirmada', posicao_espera = null, confirmada_em = pg_catalog.now(), ingresso_token_hash = v_hash
     where id = v_i.id;
    perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_i.id, 'inscricao_promovida', 'sistema', null, p_trilha_origem, '{}'::jsonb);
    inscricao_id := v_i.id;
    token := v_token;
    return next;
    v_i := null;
  end loop;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
end $$;

-- ---------------------------------------------------------------- expiração (11.6)
-- Pendente de e-mail vencida vira expirada; no evento afetado, promove da espera. Recebe: um
-- evento (nulo = todos, para a faxina). Devolve: os promovidos com o token.
create function public.ev_fn_expirar_pendentes(p_evento uuid)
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
    if exists (select 1 from public.ev_eventos where id = v_ev and situacao = 'publicado') then
      return query select * from public.ev_fn_promove_espera(v_ev, 'cron');
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- inscrever (11.3, 11.4, 11.7)
-- Inscreve uma pessoa. Recebe: evento, usuário (nulo pela página sem Google), nome, e-mail, origem
-- da inscrição (agente, pagina, equipe), respostas ({pergunta_id: valor}), hash do token de
-- confirmação de e-mail (nulo = não exige confirmação) e a origem na trilha (mcp, formulario,
-- pagina). Passos: trava o evento; confere situação e período; inscrição ativa com o mesmo e-mail
-- é devolvida como está (nova = false); confere as respostas; havendo vaga, confirmada (ou
-- pendente que segura a vaga); sem vaga, espera na próxima posição (ou pendente sem segurar) ou
-- `esgotado`. Erros: evento_indisponivel, inscricoes_ainda_fechadas, inscricoes_encerradas,
-- esgotado, resposta_obrigatoria e resposta_invalida (DETAIL = ordem da pergunta), invalid_request.
-- Devolve: id, situação, posição na espera, token do ingresso (só se confirmada agora) e nova.
create function public.ev_fn_inscrever(
  p_evento uuid, p_usuario uuid, p_nome text, p_email text, p_origem text, p_respostas jsonb,
  p_email_token_hash text, p_trilha_origem text
) returns table (inscricao_id uuid, situacao text, posicao integer, token text, nova boolean)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_ex public.ev_inscricoes;
  v_p public.ev_perguntas;
  v_valor text;
  v_vaga boolean;
  v_situacao public.ev_situacao_inscricao;
  v_posicao integer;
  v_token text;
  v_hash text;
  v_id uuid;
  v_ator text;
begin
  if p_origem not in ('agente', 'pagina', 'equipe') or p_trilha_origem not in ('mcp', 'formulario', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos where id = p_evento for update;
  if v_e.id is null or v_e.situacao <> 'publicado'
     or exists (select 1 from public.ev_organizacoes o where o.id = v_e.organizacao_id and o.excluida_em is not null) then
    raise exception 'evento_indisponivel' using errcode = 'P0001';
  end if;

  -- Já inscrito com este e-mail: devolve a existente (11.7).
  select * into v_ex from public.ev_inscricoes
   where evento_id = p_evento and email operator(extensions.=) p_email::extensions.citext
     and situacao in ('pendente_email', 'confirmada', 'lista_espera');
  if v_ex.id is not null then
    inscricao_id := v_ex.id; situacao := v_ex.situacao::text; posicao := v_ex.posicao_espera; token := null; nova := false;
    return next;
    return;
  end if;

  -- Período de inscrição (11.3).
  if pg_catalog.now() < coalesce(v_e.inscricoes_abrem_em, v_e.publicado_em) then
    raise exception 'inscricoes_ainda_fechadas' using errcode = 'P0001';
  end if;
  if pg_catalog.now() >= coalesce(v_e.inscricoes_fecham_em, v_e.inicio_em) then
    raise exception 'inscricoes_encerradas' using errcode = 'P0001';
  end if;

  -- Respostas: obrigatórias presentes, escolha dentro das opções, sim ou não, até 500 caracteres.
  for v_p in select * from public.ev_perguntas where evento_id = p_evento and arquivada_em is null order by ordem loop
    v_valor := nullif(pg_catalog.btrim(coalesce(p_respostas->>(v_p.id::text), '')), '');
    if v_valor is null then
      if v_p.obrigatoria then
        raise exception 'resposta_obrigatoria' using errcode = 'P0001', detail = v_p.ordem::text;
      end if;
      continue;
    end if;
    if pg_catalog.char_length(v_valor) > 500
       or (v_p.tipo = 'escolha_unica' and not (v_valor = any (v_p.opcoes)))
       or (v_p.tipo = 'sim_nao' and v_valor not in ('sim', 'nao')) then
      raise exception 'resposta_invalida' using errcode = 'P0001', detail = v_p.ordem::text;
    end if;
  end loop;

  -- Vaga (11.4): contada com o evento travado.
  v_vaga := public.ev_fn_ocupadas(p_evento) < v_e.capacidade;
  if not v_vaga and not v_e.lista_espera_ativa then
    raise exception 'esgotado' using errcode = 'P0001';
  end if;
  if p_email_token_hash is not null then
    v_situacao := 'pendente_email';
  elsif v_vaga then
    v_situacao := 'confirmada';
    select t.token, t.hash into v_token, v_hash from public.ev_fn_novo_token() t;
  else
    v_situacao := 'lista_espera';
    select coalesce(max(posicao_espera), 0) + 1 into v_posicao from public.ev_inscricoes
     where evento_id = p_evento and situacao = 'lista_espera';
  end if;
  insert into public.ev_inscricoes (evento_id, usuario_id, nome, email, situacao, posicao_espera, origem,
    ingresso_token_hash, email_token_hash, pendente_ate, segura_vaga, confirmada_em)
  values (p_evento, p_usuario, pg_catalog.btrim(p_nome), p_email::extensions.citext, v_situacao, v_posicao,
    p_origem::public.ev_origem_inscricao, v_hash, p_email_token_hash,
    case when p_email_token_hash is not null then pg_catalog.now() + interval '30 minutes' end,
    case when p_email_token_hash is not null then v_vaga end,
    case when v_situacao = 'confirmada' then pg_catalog.now() end)
  returning id into v_id;

  insert into public.ev_respostas (inscricao_id, pergunta_id, valor)
  select v_id, p.id, pg_catalog.btrim(p_respostas->>(p.id::text))
    from public.ev_perguntas p
   where p.evento_id = p_evento and p.arquivada_em is null
     and nullif(pg_catalog.btrim(coalesce(p_respostas->>(p.id::text), '')), '') is not null;

  v_ator := case p_trilha_origem when 'mcp' then 'agente' when 'formulario' then 'usuario' else 'participante_link' end;
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_id, 'inscricao_criada', v_ator, p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao', v_situacao));
  inscricao_id := v_id; situacao := v_situacao::text; posicao := v_posicao; token := v_token; nova := true;
  return next;
end $$;

-- ---------------------------------------------------------------- cancelar (11.5, 11.8)
-- Cancela uma inscrição e, na mesma transação, promove da espera. Recebe: inscrição, quem cancela
-- (participante ou organizacao), o usuário que pede e a origem na trilha. Participante só cancela a
-- própria (senão nao_encontrado, sem dizer que existe) até o fim do evento; depois do início, só sem
-- check-in (11.8). Organização: organizador ou administrador do evento (8.9). Erros: nao_encontrado,
-- inscricao_inativa, cancelamento_encerrado, papel_insuficiente. Devolve: os promovidos com token.
create function public.ev_fn_cancelar_inscricao(p_inscricao uuid, p_por text, p_usuario uuid, p_trilha_origem text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_evento uuid;
  v_e public.ev_eventos;
  v_i public.ev_inscricoes;
  v_ocupava boolean;
begin
  if p_por not in ('participante', 'organizacao') or p_trilha_origem not in ('mcp', 'formulario', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select i.evento_id into v_evento from public.ev_inscricoes i where i.id = p_inscricao;
  if v_evento is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  -- Ordem das travas: evento, depois inscrição (a mesma do inscrever).
  select * into v_e from public.ev_eventos where id = v_evento for update;
  select * into v_i from public.ev_inscricoes where id = p_inscricao for update;
  if p_por = 'participante' then
    if v_i.usuario_id is distinct from p_usuario or p_usuario is null then
      raise exception 'nao_encontrado' using errcode = 'P0001';
    end if;
  else
    perform public.ev_fn_exige_organizador(p_usuario, v_e.organizacao_id);
  end if;
  if v_i.situacao not in ('pendente_email', 'confirmada', 'lista_espera') then
    raise exception 'inscricao_inativa' using errcode = 'P0001';
  end if;
  if p_por = 'participante' and (pg_catalog.now() >= v_e.fim_em or (pg_catalog.now() >= v_e.inicio_em and v_i.checkin_em is not null)) then
    raise exception 'cancelamento_encerrado' using errcode = 'P0001';
  end if;

  v_ocupava := v_i.situacao = 'confirmada' or (v_i.situacao = 'pendente_email' and coalesce(v_i.segura_vaga, false));
  perform pg_catalog.set_config('ev.via_funcao', 'on', true);
  update public.ev_inscricoes
     set situacao = 'cancelada', cancelada_em = pg_catalog.now(), cancelada_por = p_por::public.ev_cancelada_por,
         posicao_espera = null, email_token_hash = null, pendente_ate = null, segura_vaga = null
   where id = p_inscricao;
  perform pg_catalog.set_config('ev.via_funcao', 'off', true);
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, v_evento, p_inscricao, 'inscricao_cancelada',
    case when p_trilha_origem = 'mcp' then 'agente' when p_trilha_origem = 'pagina' then 'participante_link' else 'usuario' end,
    p_usuario, p_trilha_origem, pg_catalog.jsonb_build_object('por', p_por));
  if v_ocupava and v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(v_evento, p_trilha_origem);
  end if;
end $$;

-- ---------------------------------------------------------------- capacidade aumentada (11.18)
-- Depois de salvar um evento com capacidade maior, promove da espera até encher. Recebe: usuário
-- (organizador), organização, evento e origem na trilha. Devolve: os promovidos com token.
create function public.ev_fn_preenche_vagas(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_trilha_origem text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare v_e public.ev_eventos;
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  select * into v_e from public.ev_eventos where id = p_evento and organizacao_id = p_organizacao for update;
  if v_e.id is null then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if v_e.situacao = 'publicado' then
    return query select * from public.ev_fn_promove_espera(p_evento, p_trilha_origem);
  end if;
end $$;

-- ---------------------------------------------------------------- ligação por e-mail (11.9)
-- Liga ao usuário as inscrições sem dono feitas com o mesmo e-mail (verificado pelo Google no login
-- e pela confirmação na página). Recebe: o usuário. Devolve: quantas ligou.
create function public.ev_fn_vincula_inscricoes(p_usuario uuid) returns integer
language plpgsql set search_path = '' as $$
declare v_n integer;
begin
  update public.ev_inscricoes i set usuario_id = p_usuario
    from public.ev_usuarios u
   where u.id = p_usuario and i.usuario_id is null and i.email operator(extensions.=) u.email and i.anonimizada_em is null
     and i.situacao <> 'pendente_email';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------- autorização (6.5)
do $$
declare t record;
begin
  for t in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'ev\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', t.fn);
    execute format('grant execute on function %s to service_role', t.fn);
  end loop;
end $$;
