-- Reuna — inscritos, adicionar pela equipe e mensagens (épico 8.8; spec 5, 7.2, 7.3, 11.16, 13.3).
-- 1) ev_publico_mensagem e ev_mensagens (7.3).
-- 2) ev_fn_inscrever aceita a origem 'equipe': ignora o período de inscrição (quem chega na porta),
--    mantém a regra de vaga, e a trilha registra quem da equipe adicionou (ev.ator).
-- 3) ev_fn_adicionar_inscrito: organizador ou acima, evento da organização; chama ev_fn_inscrever.
-- 4) ev_fn_registra_mensagem: 5 por evento em 24 h (11.16), grava e devolve os destinatários.

create type public.ev_publico_mensagem as enum ('todos', 'confirmados', 'lista_espera', 'presentes', 'ausentes');

create table public.ev_mensagens (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.ev_eventos (id),
  enviada_por uuid not null references public.ev_usuarios (id),
  publico public.ev_publico_mensagem not null,
  assunto text not null check (char_length(assunto) between 1 and 120),
  corpo text not null check (char_length(corpo) between 1 and 5000),
  total_destinatarios integer not null check (total_destinatarios > 0),
  criado_em timestamptz not null default now()
);
create index ev_mensagens_evento on public.ev_mensagens (evento_id, criado_em desc);
create index ev_mensagens_enviada_por on public.ev_mensagens (enviada_por);
alter table public.ev_mensagens enable row level security;
revoke all on public.ev_mensagens from public, anon, authenticated;
grant all on public.ev_mensagens to service_role;

-- ---------------------------------------------------------------- inscrever (11.3 a 11.7)
-- Igual à do 8.5, com a origem 'equipe' (8.8): sem período de inscrição, e o ator da trilha é quem
-- da equipe adicionou (ev.ator, ligado só por ev_fn_adicionar_inscrito).
create or replace function public.ev_fn_inscrever(p_evento uuid, p_usuario uuid, p_nome text, p_email text, p_origem text, p_respostas jsonb, p_email_token_hash text, p_trilha_origem text)
returns table (inscricao_id uuid, situacao text, posicao integer, token text, nova boolean)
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
  v_ator_usuario uuid;
begin
  if p_origem not in ('agente', 'pagina', 'equipe') or p_trilha_origem not in ('mcp', 'formulario', 'pagina') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_origem = 'equipe' and coalesce(pg_catalog.current_setting('ev.ator', true), '') = '' then
    raise exception 'invalid_request' using errcode = 'P0001'; -- só por ev_fn_adicionar_inscrito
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

  -- Período de inscrição (11.3); a equipe adiciona fora dele (quem chega na porta).
  if p_origem <> 'equipe' then
    if pg_catalog.now() < coalesce(v_e.inscricoes_abrem_em, v_e.publicado_em) then
      raise exception 'inscricoes_ainda_fechadas' using errcode = 'P0001';
    end if;
    if pg_catalog.now() >= coalesce(v_e.inscricoes_fecham_em, v_e.inicio_em) then
      raise exception 'inscricoes_encerradas' using errcode = 'P0001';
    end if;
  end if;
  if p_origem = 'equipe' and pg_catalog.now() >= v_e.fim_em then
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
  -- Há vaga só se sobra lugar E ninguém espera: com gente na espera, quem chega entra no fim da
  -- fila (a vaga é da espera, promovida por ev_fn_preenche_vagas ou pela faxina).
  v_vaga := public.ev_fn_ocupadas(p_evento) < v_e.capacidade
            and not exists (select 1 from public.ev_inscricoes where evento_id = p_evento and situacao = 'lista_espera');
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

  if p_origem = 'equipe' then
    v_ator := case p_trilha_origem when 'mcp' then 'agente' else 'usuario' end;
    v_ator_usuario := pg_catalog.current_setting('ev.ator', true)::uuid;
  else
    v_ator := case p_trilha_origem when 'mcp' then 'agente' when 'formulario' then 'usuario' else 'participante_link' end;
    v_ator_usuario := p_usuario;
  end if;
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_id, 'inscricao_criada', v_ator, v_ator_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao', v_situacao, 'origem', p_origem));
  inscricao_id := v_id; situacao := v_situacao::text; posicao := v_posicao; token := v_token; nova := true;
  return next;
end $$;

-- ---------------------------------------------------------------- adicionar pela equipe (5, 10.2)
-- Recebe: quem adiciona (organizador ou acima), a organização da conexão, o evento, nome, e-mail,
-- respostas ({pergunta_id: valor}) e a origem da trilha ('formulario' ou 'mcp'). Evento de outra
-- organização: nao_encontrado. Devolve: o mesmo que ev_fn_inscrever (confirmada com token, ou
-- espera com posição; mesmo e-mail ativo devolve a existente).
create function public.ev_fn_adicionar_inscrito(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_nome text, p_email text, p_respostas jsonb, p_trilha_origem text)
returns table (inscricao_id uuid, situacao text, posicao integer, token text, nova boolean)
language plpgsql set search_path = '' as $$
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if not exists (select 1 from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao) then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('ev.ator', p_usuario::text, true);
  return query select * from public.ev_fn_inscrever(p_evento, null, p_nome, p_email, 'equipe', p_respostas, null, p_trilha_origem);
  perform pg_catalog.set_config('ev.ator', '', true);
end $$;

-- ---------------------------------------------------------------- mensagem aos inscritos (11.16)
-- Recebe: quem envia (organizador ou acima), a organização, o evento, o público, assunto, corpo e
-- a origem da trilha. Trava o evento; a 6ª mensagem em 24 h é recusada (limite_mensagens). Evento
-- rascunho, cancelado ou de outra organização: nao_encontrado. Sem destinatário: sem_destinatarios.
-- Devolve: a mensagem e cada destinatário (inscrição, e-mail).
create function public.ev_fn_registra_mensagem(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_publico text, p_assunto text, p_corpo text, p_trilha_origem text)
returns table (mensagem_id uuid, inscricao_id uuid, email text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_e public.ev_eventos;
  v_id uuid;
  v_total integer;
  v_ids uuid[];
  v_emails text[];
begin
  perform public.ev_fn_exige_organizador(p_usuario, p_organizacao);
  if p_publico not in ('todos', 'confirmados', 'lista_espera', 'presentes', 'ausentes') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  if p_trilha_origem not in ('mcp', 'formulario') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  select * into v_e from public.ev_eventos e where e.id = p_evento and e.organizacao_id = p_organizacao for update;
  if v_e.id is null or v_e.situacao not in ('publicado', 'encerrado') then
    raise exception 'nao_encontrado' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ev_mensagens m where m.evento_id = p_evento and m.criado_em > pg_catalog.now() - interval '24 hours') >= 5 then
    raise exception 'limite_mensagens' using errcode = 'P0001';
  end if;

  select pg_catalog.array_agg(i.id order by i.criado_em), pg_catalog.array_agg(i.email::text order by i.criado_em)
    into v_ids, v_emails
    from public.ev_inscricoes i
   where i.evento_id = p_evento and i.anonimizada_em is null
     and case p_publico
           when 'todos' then i.situacao in ('confirmada', 'lista_espera')
           when 'confirmados' then i.situacao = 'confirmada'
           when 'lista_espera' then i.situacao = 'lista_espera'
           when 'presentes' then i.situacao = 'confirmada' and i.checkin_em is not null
           when 'ausentes' then i.situacao = 'confirmada' and i.checkin_em is null
         end;
  v_total := coalesce(pg_catalog.array_length(v_ids, 1), 0);
  if v_total = 0 then
    raise exception 'sem_destinatarios' using errcode = 'P0001';
  end if;

  insert into public.ev_mensagens (evento_id, enviada_por, publico, assunto, corpo, total_destinatarios)
  values (p_evento, p_usuario, p_publico::public.ev_publico_mensagem, pg_catalog.btrim(p_assunto), pg_catalog.btrim(p_corpo), v_total)
  returning id into v_id;
  perform public.ev_fn_registra_trilha(p_organizacao, p_evento, null, 'mensagem_enviada',
    case p_trilha_origem when 'mcp' then 'agente' else 'usuario' end, p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('mensagem_id', v_id, 'publico', p_publico, 'total', v_total));
  return query select v_id, x.i, x.e from unnest(v_ids, v_emails) as x(i, e);
end $$;

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_inscrever(uuid, uuid, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_inscrever(uuid, uuid, text, text, text, jsonb, text, text) to service_role;
revoke execute on function public.ev_fn_adicionar_inscrito(uuid, uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.ev_fn_adicionar_inscrito(uuid, uuid, uuid, text, text, jsonb, text) to service_role;
revoke execute on function public.ev_fn_registra_mensagem(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_registra_mensagem(uuid, uuid, uuid, text, text, text, text) to service_role;
