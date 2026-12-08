-- Épico 8.8 (correção do verificador): ev_fn_registra_mensagem passa a devolver uma única linha
-- jsonb com todos os destinatários. A versão anterior devolvia uma linha por pessoa, e a API do
-- banco (PostgREST, max_rows = 1000) cortava em 1000: num evento maior, só 1000 e-mails iam para a
-- fila. Mesma regra, mesma assinatura de entrada; só muda o retorno.

drop function public.ev_fn_registra_mensagem(uuid, uuid, uuid, text, text, text, text);

-- ---------------------------------------------------------------- mensagem aos inscritos (11.16)
-- Recebe: quem envia (organizador ou acima), a organização, o evento, o público, assunto, corpo e
-- a origem da trilha. Trava o evento; a 6ª mensagem em 24 h é recusada (limite_mensagens). Evento
-- rascunho, cancelado ou de outra organização: nao_encontrado. Sem destinatário: sem_destinatarios.
-- Devolve: uma linha jsonb {mensagem_id, destinatarios: [{inscricao_id, email}]} — uma só linha
-- porque a API corta respostas com mais de 1000 linhas (max_rows), e um evento vai até 10.000.
create function public.ev_fn_registra_mensagem(p_usuario uuid, p_organizacao uuid, p_evento uuid, p_publico text, p_assunto text, p_corpo text, p_trilha_origem text)
returns jsonb
language plpgsql set search_path = '' as $$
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
  return pg_catalog.jsonb_build_object('mensagem_id', v_id, 'destinatarios',
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('inscricao_id', x.i, 'email', x.e) order by x.n)
       from unnest(v_ids, v_emails) with ordinality as x(i, e, n)));
end $$;

revoke execute on function public.ev_fn_registra_mensagem(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ev_fn_registra_mensagem(uuid, uuid, uuid, text, text, text, text) to service_role;
