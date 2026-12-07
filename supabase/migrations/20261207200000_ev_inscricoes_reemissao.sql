-- Reuna — "Perdi meu ingresso" com confirmação (épico 8.6, achados do verificador; spec 6.2, 11.10).
-- Antes, pedir os links trocava o ingresso na hora: quem soubesse o e-mail e o slug derrubava o QR de
-- outra pessoa. Agora o pedido só grava um link de reemissão (30 min, só o hash); o ingresso troca
-- quando a própria pessoa abre esse link e confirma. Até lá, o antigo continua valendo.
-- Também: ev_fn_resumo_eventos deixa de contar pendente vencida nas ocupadas (igual a ev_fn_ocupadas).

alter table public.ev_inscricoes
  add column reemissao_token_hash text unique, -- nulo = nenhum pedido de ingresso novo em aberto
  add column reemissao_ate timestamptz;        -- nulo = idem; senão, prazo do link de reemissão

-- ---------------------------------------------------------------- pedir reemissão (6.2)
-- Recebe: a inscrição e o SHA-256 do token do link de reemissão (gerado no servidor). Só confirmada
-- ou na espera; o pedido novo substitui o anterior. Devolve: true se gravou.
create function public.ev_fn_pede_reemissao(p_inscricao uuid, p_token_hash text) returns boolean
language plpgsql set search_path = '' as $$
declare v_n integer;
begin
  update public.ev_inscricoes
     set reemissao_token_hash = p_token_hash, reemissao_ate = pg_catalog.now() + interval '30 minutes'
   where id = p_inscricao and situacao in ('confirmada', 'lista_espera');
  get diagnostics v_n = row_count;
  return v_n = 1;
end $$;

-- ---------------------------------------------------------------- reemitir (11.10)
-- Recebe: o SHA-256 do token do link de reemissão. Link válido e no prazo, de inscrição confirmada
-- ou na espera: troca o ingresso (ev_fn_novo_ingresso, versão + 1) e apaga o pedido. Devolve: a
-- inscrição e o token novo do ingresso, ou nenhuma linha (link usado, vencido ou inexistente).
create function public.ev_fn_reemite_ingresso(p_token_hash text)
returns table (inscricao_id uuid, token text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare
  v_i public.ev_inscricoes;
  v_token text;
begin
  select * into v_i from public.ev_inscricoes where reemissao_token_hash = p_token_hash for update;
  if v_i.id is null or v_i.reemissao_ate <= pg_catalog.now() or v_i.situacao not in ('confirmada', 'lista_espera') then
    return;
  end if;
  update public.ev_inscricoes set reemissao_token_hash = null, reemissao_ate = null where id = v_i.id;
  select n.token into v_token from public.ev_fn_novo_ingresso(v_i.id) n;
  inscricao_id := v_i.id;
  token := v_token;
  return next;
end $$;

-- ---------------------------------------------------------------- contagens (11.4, 11.6)
create or replace function public.ev_fn_resumo_eventos(p_organizacao uuid)
returns table (evento_id uuid, confirmadas integer, espera integer, pendentes integer, checkins integer, ocupadas integer)
language sql stable set search_path = '' as $$
  select e.id,
         (count(*) filter (where i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'lista_espera'))::integer,
         (count(*) filter (where i.situacao = 'pendente_email' and i.pendente_ate > pg_catalog.now()))::integer,
         (count(*) filter (where i.checkin_em is not null and i.situacao = 'confirmada'))::integer,
         (count(*) filter (where i.situacao = 'confirmada'
                           or (i.situacao = 'pendente_email' and i.segura_vaga and i.pendente_ate > pg_catalog.now())))::integer
    from public.ev_eventos e left join public.ev_inscricoes i on i.evento_id = e.id
   where e.organizacao_id = p_organizacao
   group by e.id
$$;

-- ---------------------------------------------------------------- autorização (6.5)
revoke execute on function public.ev_fn_pede_reemissao(uuid, text) from public, anon, authenticated;
grant execute on function public.ev_fn_pede_reemissao(uuid, text) to service_role;
revoke execute on function public.ev_fn_reemite_ingresso(text) from public, anon, authenticated;
grant execute on function public.ev_fn_reemite_ingresso(text) to service_role;
revoke execute on function public.ev_fn_resumo_eventos(uuid) from public, anon, authenticated;
grant execute on function public.ev_fn_resumo_eventos(uuid) to service_role;
