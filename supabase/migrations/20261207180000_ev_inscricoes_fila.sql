-- Reuna — fila da espera e ligação por e-mail (épico 8.5, achados do verificador).
-- 1) ev_fn_inscrever: com gente na lista de espera, nova inscrição nunca confirma direto, mesmo se
--    sobrar vaga (ex.: entre aumentar a capacidade e promover). Assim ninguém passa na frente da fila (11.5).
-- 2) ev_fn_vincula_inscricoes: liga só inscrições cujo e-mail foi confirmado (11.9): fora
--    pendente_email, expirada e cancelada que nunca teve ingresso nem posição na espera.

create or replace function public.ev_fn_inscrever(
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

  v_ator := case p_trilha_origem when 'mcp' then 'agente' when 'formulario' then 'usuario' else 'participante_link' end;
  perform public.ev_fn_registra_trilha(v_e.organizacao_id, p_evento, v_id, 'inscricao_criada', v_ator, p_usuario, p_trilha_origem,
    pg_catalog.jsonb_build_object('situacao', v_situacao));
  inscricao_id := v_id; situacao := v_situacao::text; posicao := v_posicao; token := v_token; nova := true;
  return next;
end $$;


create or replace function public.ev_fn_vincula_inscricoes(p_usuario uuid) returns integer
language plpgsql set search_path = '' as $$
declare v_n integer;
begin
  update public.ev_inscricoes i set usuario_id = p_usuario
    from public.ev_usuarios u
   where u.id = p_usuario and i.usuario_id is null and i.email operator(extensions.=) u.email and i.anonimizada_em is null
     and i.situacao in ('confirmada', 'lista_espera', 'cancelada')
     and (i.situacao <> 'cancelada' or i.confirmada_em is not null or i.ingresso_token_hash is not null);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function public.ev_fn_inscrever(uuid, uuid, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_inscrever(uuid, uuid, text, text, text, jsonb, text, text) to service_role;
revoke execute on function public.ev_fn_vincula_inscricoes(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_vincula_inscricoes(uuid) to service_role;
