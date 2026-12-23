-- Insumos (consumo, com saldo por local) separados do patrimônio (móveis, instrumentais, equipamentos).
-- Execute após 004_atendimento_para_recepcao.sql.

-- 1) Locais e saldos --------------------------------------------------------------------------
create table public.stock_locations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null check (trim(name) <> ''),
  kind text not null default 'consultorio' check (kind in ('almoxarifado','consultorio')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (clinic_id, name)
);
create table public.stock_balances (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  stock_item_id uuid not null references public.stock_items(id) on delete cascade,
  location_id uuid not null references public.stock_locations(id),
  quantity numeric(12,2) not null default 0 check (quantity >= 0),
  unique (stock_item_id, location_id)
);

-- O saldo é sempre na unidade de uso (luva, seringa). A embalagem só facilita dar entrada e transferir.
alter table public.stock_items
  add column pack_name text,
  add column pack_size numeric(12,2) check (pack_size > 1),
  add constraint stock_items_pack_check check ((pack_name is null) = (pack_size is null));
alter table public.stock_movements drop constraint stock_movements_movement_type_check;
alter table public.stock_movements
  add constraint stock_movements_movement_type_check check (movement_type in ('entrada','saida','ajuste','transferencia','uso','perda')),
  add column location_id uuid references public.stock_locations(id),
  add column to_location_id uuid references public.stock_locations(id),
  add column balance_before numeric(12,2),
  add column balance_after numeric(12,2),
  add column to_balance_after numeric(12,2),
  add column created_by_name text;

insert into public.stock_locations (clinic_id, name, kind) select id, 'Almoxarifado', 'almoxarifado' from public.clinics;
insert into public.stock_balances (clinic_id, stock_item_id, location_id, quantity)
  select i.clinic_id, i.id, l.id, i.quantity from public.stock_items i join public.stock_locations l on l.clinic_id = i.clinic_id where i.quantity > 0;
create or replace function public.new_clinic_location() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.stock_locations (clinic_id, name, kind) values (new.id, 'Almoxarifado', 'almoxarifado');
  return new;
end $$;
revoke all on function public.new_clinic_location() from public, anon, authenticated;
create trigger clinics_first_location after insert on public.clinics for each row execute function public.new_clinic_location();

-- 2) Patrimônio -------------------------------------------------------------------------------
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null check (trim(name) <> ''),
  category text not null check (trim(category) <> ''),
  code text,
  location_id uuid references public.stock_locations(id),
  quantity integer not null default 1 check (quantity >= 0),
  status text not null default 'em_uso' check (status in ('em_uso','manutencao','baixado')),
  brand text,
  serial text,
  acquired_at date,
  value numeric(12,2) check (value >= 0),
  notes text,
  created_at timestamptz not null default now()
);
create unique index assets_code_idx on public.assets(clinic_id, code) where code is not null;
create table public.asset_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  asset_id uuid not null references public.assets(id) on delete cascade,
  event_type text not null check (event_type in ('mudanca','manutencao','retorno','baixa')),
  quantity integer not null,
  from_location_id uuid references public.stock_locations(id),
  to_location_id uuid references public.stock_locations(id),
  reason text,
  created_by uuid references auth.users(id),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index asset_events_asset_idx on public.asset_events(asset_id, created_at desc);

-- 3) Permissões -------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['stock_locations','stock_balances','assets','asset_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_clinic_member(clinic_id))', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['stock_locations','assets'] loop
    execute format('create policy %I_insert on public.%I for insert to authenticated with check (public.has_clinic_role(clinic_id, array[''admin'']::public.user_role[]))', t, t);
    execute format('create policy %I_update on public.%I for update to authenticated using (public.has_clinic_role(clinic_id, array[''admin'']::public.user_role[])) with check (public.has_clinic_role(clinic_id, array[''admin'']::public.user_role[]))', t, t);
  end loop;
end $$;
grant insert (clinic_id, name, kind) on public.stock_locations to authenticated;
grant update (name) on public.stock_locations to authenticated;
-- Local, quantidade e situação do bem só mudam por asset_action(), que guarda o histórico.
grant insert (clinic_id, name, category, code, location_id, quantity, brand, serial, acquired_at, value, notes) on public.assets to authenticated;
grant update (name, category, code, brand, serial, acquired_at, value, notes) on public.assets to authenticated;

-- Cadastro de insumo: administração e recepção. Dentista só registra o uso.
drop policy stock_items_insert on public.stock_items;
drop policy stock_items_update on public.stock_items;
create policy stock_items_insert on public.stock_items for insert to authenticated
  with check (quantity = 0 and public.has_clinic_role(clinic_id, array['admin','recepcao']::public.user_role[]));
create policy stock_items_update on public.stock_items for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','recepcao']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao']::public.user_role[]));
grant update (pack_name, pack_size) on public.stock_items to authenticated;

-- 4) Movimentações ----------------------------------------------------------------------------
drop function public.stock_move(uuid, uuid, text, numeric, text);
create function public.stock_move(p_clinic uuid, p_item uuid, p_type text, p_location uuid, p_to uuid, p_quantity numeric, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_kind text; v_before numeric; v_after numeric; v_to numeric; v_q numeric := round(p_quantity, 2);
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','dentista']::public.user_role[]);
  -- Trava o item: duas movimentações ao mesmo tempo não usam o mesmo saldo.
  perform 1 from public.stock_items where id = p_item and clinic_id = p_clinic for update;
  if not found then raise exception 'Item não encontrado.'; end if;
  select kind into v_kind from public.stock_locations where id = p_location and clinic_id = p_clinic;
  if not found then raise exception 'Escolha o local.'; end if;
  if p_type is null or p_type not in ('entrada','transferencia','uso','perda','ajuste') then raise exception 'Movimentação inválida.'; end if;
  if not public.has_clinic_role(p_clinic, array['admin','recepcao']::public.user_role[]) and (p_type <> 'uso' or v_kind <> 'consultorio') then
    raise exception 'O dentista registra só o uso de insumos no consultório.';
  end if;
  if v_q is null or v_q < 0 or (p_type <> 'ajuste' and v_q = 0) then raise exception 'Informe uma quantidade válida.'; end if;
  if p_type in ('perda','ajuste') and coalesce(trim(p_notes), '') = '' then raise exception 'Informe o motivo.'; end if;

  select coalesce((select quantity from public.stock_balances where stock_item_id = p_item and location_id = p_location), 0) into v_before;
  if p_type in ('transferencia','uso','perda') and v_q > v_before then raise exception 'A quantidade é maior que o saldo deste local.'; end if;
  v_after := case p_type when 'entrada' then v_before + v_q when 'ajuste' then v_q else v_before - v_q end;
  insert into public.stock_balances (clinic_id, stock_item_id, location_id, quantity) values (p_clinic, p_item, p_location, v_after)
    on conflict (stock_item_id, location_id) do update set quantity = excluded.quantity;
  if p_type = 'transferencia' then
    if p_to is null or p_to = p_location or not exists (select 1 from public.stock_locations where id = p_to and clinic_id = p_clinic) then raise exception 'Escolha outro local de destino.'; end if;
    insert into public.stock_balances as b (clinic_id, stock_item_id, location_id, quantity) values (p_clinic, p_item, p_to, v_q)
      on conflict (stock_item_id, location_id) do update set quantity = b.quantity + excluded.quantity returning b.quantity into v_to;
  end if;
  insert into public.stock_movements (clinic_id, stock_item_id, movement_type, quantity, location_id, to_location_id, balance_before, balance_after, to_balance_after, notes, created_by, created_by_name)
  values (p_clinic, p_item, p_type, v_q, p_location, case when p_type = 'transferencia' then p_to end, v_before, v_after, v_to, nullif(trim(p_notes), ''), auth.uid(), v_name);
  update public.stock_items set quantity = (select sum(quantity) from public.stock_balances where stock_item_id = p_item) where id = p_item;
  return p_item;
end $$;

create function public.asset_action(p_clinic uuid, p_asset uuid, p_action text, p_quantity integer, p_location uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.assets; v_name text; v_q integer;
begin
  v_name := public.require_role(p_clinic, array['admin']::public.user_role[]);
  select * into v from public.assets where id = p_asset and clinic_id = p_clinic for update;
  if not found then raise exception 'Bem não encontrado.'; end if;
  if v.status = 'baixado' then raise exception 'Este bem já foi baixado.'; end if;
  v_q := v.quantity;
  if p_action = 'mudanca' then
    if p_location is null or p_location is not distinct from v.location_id or not exists (select 1 from public.stock_locations where id = p_location and clinic_id = p_clinic) then raise exception 'Escolha outro local.'; end if;
    update public.assets set location_id = p_location where id = p_asset;
  elsif p_action = 'manutencao' then
    if v.status = 'manutencao' then raise exception 'Este bem já está em manutenção.'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo.'; end if;
    update public.assets set status = 'manutencao' where id = p_asset;
  elsif p_action = 'retorno' then
    if v.status <> 'manutencao' then raise exception 'Este bem não está em manutenção.'; end if;
    update public.assets set status = 'em_uso' where id = p_asset;
  elsif p_action = 'baixa' then
    v_q := p_quantity;
    if v_q is null or v_q < 1 or v_q > v.quantity then raise exception 'Confira a quantidade da baixa.'; end if;
    if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo.'; end if;
    update public.assets set quantity = quantity - v_q, status = case when quantity = v_q then 'baixado' else status end where id = p_asset;
  else raise exception 'Ação inválida.';
  end if;
  insert into public.asset_events (clinic_id, asset_id, event_type, quantity, from_location_id, to_location_id, reason, created_by, created_by_name)
  values (p_clinic, p_asset, p_action, v_q, v.location_id, case when p_action = 'mudanca' then p_location end, nullif(trim(p_reason), ''), auth.uid(), v_name);
  return p_asset;
end $$;

revoke all on function public.stock_move(uuid,uuid,text,uuid,uuid,numeric,text), public.asset_action(uuid,uuid,text,integer,uuid,text) from public, anon;
grant execute on function public.stock_move(uuid,uuid,text,uuid,uuid,numeric,text), public.asset_action(uuid,uuid,text,integer,uuid,text) to authenticated;
