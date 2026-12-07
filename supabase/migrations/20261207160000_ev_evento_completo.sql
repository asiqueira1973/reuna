-- 8.4 (correção do verificador): evento publicado não pode ser editado até ficar incompleto (11.2).
-- Recria ev_fn_salva_evento com a conferência do checklist no ramo de edição: publicado que ficaria
-- sem descrição, sem local (presencial) ou sem link (online) é recusado com evento_incompleto
-- (DETAIL = o que falta). O início no passado não entra: um evento em andamento ainda pode ser corrigido.
--
-- Cria ou edita um evento com as perguntas (10.2, 11.18, 11.25). Recebe: usuário (organizador),
-- organização, id do evento (nulo = novo), dados (jsonb com as colunas editáveis; datas em ISO
-- com fuso), perguntas (lista jsonb na ordem: {id?, texto, tipo, opcoes?, obrigatoria}) e origem
-- ('formulario' ou 'mcp'). Erros: papel_insuficiente, nao_encontrado, evento_fechado,
-- slug_evento_em_uso, capacidade_abaixo (DETAIL = vagas ocupadas), perguntas_demais,
-- evento_incompleto. Devolve: o id do evento.
create or replace function public.ev_fn_salva_evento(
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
  v_falta text[];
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
    -- Publicado continua completo (11.2): descrição e local (presencial) ou link (online). O início
    -- no passado não entra aqui: um evento em andamento ainda pode ser corrigido.
    if v_e.situacao = 'publicado' then
      select * into v_e from public.ev_eventos where id = p_evento;
      v_falta := '{}';
      if pg_catalog.btrim(v_e.descricao) = '' then v_falta := pg_catalog.array_append(v_falta, 'descricao'); end if;
      if v_e.formato = 'presencial' and (coalesce(pg_catalog.btrim(v_e.local_nome), '') = '' or coalesce(pg_catalog.btrim(v_e.cidade), '') = '' or v_e.uf is null) then
        v_falta := pg_catalog.array_append(v_falta, 'local');
      end if;
      if v_e.formato = 'online' and v_e.link_online is null then v_falta := pg_catalog.array_append(v_falta, 'link_online'); end if;
      if pg_catalog.cardinality(v_falta) > 0 then
        raise exception 'evento_incompleto' using errcode = 'P0001', detail = pg_catalog.array_to_string(v_falta, ',');
      end if;
    end if;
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

revoke all on function public.ev_fn_salva_evento(uuid, uuid, uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.ev_fn_salva_evento(uuid, uuid, uuid, jsonb, jsonb, text) to service_role;
