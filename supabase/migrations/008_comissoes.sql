-- Comissão ajustável. Execute após 007_espera_e_imagens.sql.
-- A regra vigente é copiada quando o procedimento é concluído: mudar a regra depois não altera o que já foi feito.

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  provider_id uuid references public.professionals(id),
  procedure_id uuid references public.procedures(id),
  kind text not null check (kind in ('percentual','fixo')),
  rate numeric(12,2) not null check (rate >= 0 and (kind = 'fixo' or rate <= 100)),
  basis text not null check (basis in ('realizado','recebido')),
  starts_on date not null,
  ends_on date,
  notes text,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index commission_rules_idx on public.commission_rules(clinic_id, starts_on);
create table public.commissions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  budget_item_id uuid not null unique references public.budget_items(id),
  provider_id uuid not null references public.professionals(id),
  rule_id uuid not null references public.commission_rules(id),
  kind text not null,
  rate numeric(12,2) not null,
  basis text not null,
  done_on date not null,
  created_at timestamptz not null default now()
);
create index commissions_provider_idx on public.commissions(clinic_id, provider_id);
create table public.commission_payouts (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  provider_id uuid not null references public.professionals(id),
  amount numeric(12,2) not null,
  payable_id uuid not null references public.accounts_payable(id),
  created_by uuid references auth.users(id),
  created_by_name text,
  created_at timestamptz not null default now()
);
create table public.commission_payout_items (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  payout_id uuid not null references public.commission_payouts(id),
  commission_id uuid not null references public.commissions(id),
  amount numeric(12,2) not null
);
create index commission_payout_items_idx on public.commission_payout_items(commission_id);

do $$
declare t text;
begin
  foreach t in array array['commission_rules','commissions','commission_payouts','commission_payout_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.has_clinic_role(clinic_id, array[''admin'',''financeiro'',''gestor'']::public.user_role[]))', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;
-- Regra não se edita: cria-se outra, com data de início de hoje em diante. Assim o histórico fica inteiro.
create policy commission_rules_insert on public.commission_rules for insert to authenticated
  with check (starts_on >= (now() at time zone 'America/Belem')::date and public.has_clinic_role(clinic_id, array['admin']::public.user_role[])
    and (provider_id is null or exists (select 1 from public.professionals p where p.id = provider_id and p.clinic_id = commission_rules.clinic_id))
    and (procedure_id is null or exists (select 1 from public.procedures p where p.id = procedure_id and p.clinic_id = commission_rules.clinic_id)));
create policy commission_rules_update on public.commission_rules for update to authenticated
  using (ends_on is null and public.has_clinic_role(clinic_id, array['admin']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin']::public.user_role[]));
grant insert (clinic_id, provider_id, procedure_id, kind, rate, basis, starts_on, notes) on public.commission_rules to authenticated;
grant update (ends_on) on public.commission_rules to authenticated;

-- Vale a regra mais específica: serviço e profissional, depois serviço, depois profissional, depois geral. Empate: a mais nova.
create function public.snapshot_commission() returns trigger
language plpgsql security definer set search_path = public as $$
declare v public.commission_rules; v_day date := (new.done_at at time zone 'America/Belem')::date;
begin
  if new.done_at is null or new.done_by is null or (tg_op = 'UPDATE' and old.done_at is not null) then return new; end if;
  select * into v from public.commission_rules r where r.clinic_id = new.clinic_id and r.starts_on <= v_day and (r.ends_on is null or r.ends_on >= v_day)
      and (r.provider_id is null or r.provider_id = new.done_by) and (r.procedure_id is null or r.procedure_id = new.procedure_id)
    order by (r.procedure_id is not null) desc, (r.provider_id is not null) desc, r.starts_on desc, r.created_at desc limit 1;
  if found and v.rate > 0 then
    insert into public.commissions (clinic_id, budget_item_id, provider_id, rule_id, kind, rate, basis, done_on)
    values (new.clinic_id, new.id, new.done_by, v.id, v.kind, v.rate, v.basis, v_day) on conflict (budget_item_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.snapshot_commission() from public, anon, authenticated;
create trigger budget_items_commission after insert or update of done_at on public.budget_items for each row execute function public.snapshot_commission();

-- full_amount: comissão inteira. earned: o que já é devido. paid: o que já entrou em fechamento.
-- O percentual é sobre o valor com desconto. Cobrança cancelada zera a comissão.
create view public.commission_lines with (security_invoker = true) as
select c.id, c.clinic_id, c.provider_id, c.kind, c.rate, c.basis, c.done_on, i.description, i.tooth_number, b.patient_id, n.net, f.full_amount,
  case when c.basis = 'recebido' and a.charged > 0 then round(f.full_amount * least(a.received / a.charged, 1), 2) else f.full_amount end as earned,
  coalesce((select sum(p.amount) from public.commission_payout_items p join public.commission_payouts o on o.id = p.payout_id
    left join public.accounts_payable ap on ap.id = o.payable_id where p.commission_id = c.id and ap.status is distinct from 'cancelado'), 0) as paid
from public.commissions c
join public.budget_items i on i.id = c.budget_item_id
join public.budgets b on b.id = i.budget_id
cross join lateral (
  select count(*) as n, coalesce(sum(r.total) filter (where r.status <> 'cancelado'), 0) as charged,
    coalesce((select sum(x.paid_amount) from public.receivable_installments x join public.accounts_receivable y on y.id = x.account_receivable_id where y.budget_id = b.id and y.status <> 'cancelado'), 0) as received
  from public.accounts_receivable r where r.budget_id = b.id) a
cross join lateral (select coalesce(round(i.total * a.charged / nullif((select sum(g.total) from public.budget_items g where g.budget_id = b.id and g.approved), 0), 2), 0) as net) n
cross join lateral (select case when a.n > 0 and a.charged = 0 then 0 when c.kind = 'percentual' then round(n.net * c.rate / 100, 2) else round(c.rate * i.quantity, 2) end as full_amount) f;
revoke all on public.commission_lines from public, anon, authenticated;
grant select on public.commission_lines to authenticated;

-- Fecha tudo o que é devido e ainda não foi fechado, e lança uma conta a pagar. Estorno do paciente desconta no fechamento seguinte.
create function public.close_commission(p_clinic uuid, p_provider uuid, p_due date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_user text; v_name text; v_total numeric; v_payable uuid; v_payout uuid;
begin
  v_user := public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  select name into v_name from public.professionals where id = p_provider and clinic_id = p_clinic for update;
  if not found then raise exception 'Profissional não encontrado.'; end if;
  if p_due is null then raise exception 'Informe o vencimento.'; end if;
  select coalesce(sum(earned - paid), 0) into v_total from public.commission_lines where clinic_id = p_clinic and provider_id = p_provider;
  if v_total <= 0 then raise exception 'Não há comissão a fechar para este profissional.'; end if;
  insert into public.accounts_payable (clinic_id, supplier, description, due_date, amount, category, created_by)
  values (p_clinic, v_name, 'Comissão de ' || v_name, p_due, v_total, 'Comissões', auth.uid()) returning id into v_payable;
  insert into public.commission_payouts (clinic_id, provider_id, amount, payable_id, created_by, created_by_name)
  values (p_clinic, p_provider, v_total, v_payable, auth.uid(), v_user) returning id into v_payout;
  insert into public.commission_payout_items (clinic_id, payout_id, commission_id, amount)
  select p_clinic, v_payout, id, earned - paid from public.commission_lines where clinic_id = p_clinic and provider_id = p_provider and earned <> paid;
  return v_payout;
end $$;
revoke all on function public.close_commission(uuid,uuid,date) from public, anon;
grant execute on function public.close_commission(uuid,uuid,date) to authenticated;
