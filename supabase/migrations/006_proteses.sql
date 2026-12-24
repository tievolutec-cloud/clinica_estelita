-- Controle de próteses: do pedido ao laboratório até a instalação. Execute após 005_insumos_e_patrimonio.sql.

create table public.prosthetics (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id),
  provider_id uuid references public.professionals(id),
  description text not null check (trim(description) <> ''),
  teeth text,
  shade text,
  lab text not null check (trim(lab) <> ''),
  notes text,
  status text not null default 'a_enviar' check (status in ('a_enviar','no_laboratorio','recebida','instalada','cancelada')),
  sent_at date,
  due_at date,
  received_at date,
  installed_at date,
  cost numeric(12,2) check (cost >= 0),
  payable_id uuid references public.accounts_payable(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index prosthetics_status_idx on public.prosthetics(clinic_id, status, due_at);
create index prosthetics_patient_idx on public.prosthetics(patient_id);
create table public.prosthetic_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  prosthetic_id uuid not null references public.prosthetics(id) on delete cascade,
  event_type text not null check (event_type in ('enviar','receber','ajuste','instalar','cancelar')),
  due_at date,
  notes text,
  created_by uuid references auth.users(id),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index prosthetic_events_idx on public.prosthetic_events(prosthetic_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['prosthetics','prosthetic_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_clinic_member(clinic_id))', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;
create policy prosthetics_insert on public.prosthetics for insert to authenticated
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[])
    and exists (select 1 from public.patients p where p.id = patient_id and p.clinic_id = prosthetics.clinic_id)
    and (provider_id is null or exists (select 1 from public.professionals p where p.id = provider_id and p.clinic_id = prosthetics.clinic_id)));
create policy prosthetics_update on public.prosthetics for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[])
    and (provider_id is null or exists (select 1 from public.professionals p where p.id = provider_id and p.clinic_id = prosthetics.clinic_id)));
-- Situação, datas e custo só mudam por prosthetic_action(), que guarda o histórico.
grant insert (clinic_id, patient_id, provider_id, description, teeth, shade, lab, notes) on public.prosthetics to authenticated;
grant update (provider_id, description, teeth, shade, lab, notes) on public.prosthetics to authenticated;

-- p_date: entrega prevista (enviar, ajuste). p_payable_due: vencimento da conta do laboratório, se for para lançar (receber).
create function public.prosthetic_action(p_clinic uuid, p_id uuid, p_action text, p_date date, p_cost numeric, p_payable_due date, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.prosthetics; v_name text; v_payable uuid; v_today date := (now() at time zone 'America/Belem')::date; v_cost numeric := round(p_cost, 2);
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','dentista']::public.user_role[]);
  select * into v from public.prosthetics where id = p_id and clinic_id = p_clinic for update;
  if not found then raise exception 'Prótese não encontrada.'; end if;
  if not coalesce(case p_action when 'enviar' then v.status = 'a_enviar' when 'receber' then v.status = 'no_laboratorio'
      when 'ajuste' then v.status = 'recebida' when 'instalar' then v.status = 'recebida'
      when 'cancelar' then v.status in ('a_enviar','no_laboratorio','recebida') end, false) then
    raise exception 'A situação desta prótese mudou. Atualize a tela.';
  end if;
  if p_action in ('ajuste','cancelar') and coalesce(trim(p_notes), '') = '' then raise exception 'Informe o motivo.'; end if;
  if p_action in ('enviar','ajuste') then
    if p_date is null or p_date < v_today then raise exception 'Informe a entrega prevista, de hoje em diante.'; end if;
    update public.prosthetics set status = 'no_laboratorio', sent_at = v_today, due_at = p_date, received_at = null where id = p_id;
  elsif p_action = 'receber' then
    if v_cost < 0 then raise exception 'Confira o custo.'; end if;
    if p_payable_due is not null then
      if v.payable_id is not null then raise exception 'O custo desta prótese já está em Contas a pagar.'; end if;
      if coalesce(v_cost, 0) = 0 then raise exception 'Informe o custo para lançar a conta.'; end if;
      insert into public.accounts_payable (clinic_id, supplier, description, due_date, amount, category, created_by)
      values (p_clinic, v.lab, v.description || ' de ' || (select full_name from public.patients where id = v.patient_id), p_payable_due, v_cost, 'Laboratório de prótese', auth.uid()) returning id into v_payable;
    end if;
    update public.prosthetics set status = 'recebida', received_at = v_today, payable_id = coalesce(v_payable, payable_id),
      cost = case when v.payable_id is null then coalesce(v_cost, cost) else cost end where id = p_id;
  elsif p_action = 'instalar' then
    update public.prosthetics set status = 'instalada', installed_at = v_today where id = p_id;
  else
    update public.prosthetics set status = 'cancelada' where id = p_id;
  end if;
  insert into public.prosthetic_events (clinic_id, prosthetic_id, event_type, due_at, notes, created_by, created_by_name)
  values (p_clinic, p_id, p_action, case when p_action in ('enviar','ajuste') then p_date end, nullif(trim(p_notes), ''), auth.uid(), v_name);
  return p_id;
end $$;
revoke all on function public.prosthetic_action(uuid,uuid,text,date,numeric,date,text) from public, anon;
grant execute on function public.prosthetic_action(uuid,uuid,text,date,numeric,date,text) to authenticated;
