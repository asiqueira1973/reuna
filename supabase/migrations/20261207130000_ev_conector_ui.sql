-- 8.2 (seção 13.4): o que o cliente desta conexão disse no `initialize` sobre mostrar formulários
-- (MCP Apps). O /mcp é stateless; clientes do protocolo de 2025 só dizem as capacidades no
-- `initialize`. Guardado por conexão, vale para os pedidos seguintes que não disserem nada.
-- Nulo: o cliente nunca disse; o /mcp trata como "sem formulário" (salvar_* nunca aparece a quem
-- não confirmou que mostra formulário: princípio 2 e regra 11.19).

alter table public.ev_credenciais
  add column ui_cliente text,
  add constraint ev_credenciais_ui_cliente check (ui_cliente is null or ui_cliente in ('sim', 'nao'));

-- Grava o que o cliente disse. Recebe: a credencial e 'sim' ou 'nao'. Só muda quando é diferente
-- (evita escrita a cada initialize igual).
create or replace function public.ev_fn_registra_ui_cliente(p_credencial uuid, p_ui text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_ui is null or p_ui not in ('sim', 'nao') then
    raise exception 'invalid_request' using errcode = 'P0001';
  end if;
  update public.ev_credenciais
     set ui_cliente = p_ui
   where id = p_credencial
     and revogada_em is null
     and ui_cliente is distinct from p_ui;
end;
$$;

do $$
begin
  execute format('revoke all on function %I.%I(uuid, text) from public, anon, authenticated', 'public', 'ev_fn_registra_ui_cliente');
  execute format('grant execute on function %I.%I(uuid, text) to service_role', 'public', 'ev_fn_registra_ui_cliente');
end;
$$;
