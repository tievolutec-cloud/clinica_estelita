-- Convênio próprio (associados, dependentes e mensalidades) e convênios de outras empresas. Execute após 009_cartoes_e_notas.sql.

create table public.health_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  kind text not null check (kind in ('proprio','empresa')),
  name text not null,
  active boolean not null default true,
  notes text,
  -- Convênio próprio
  discount_percent numeric(5,2) not null default 0 check (discount_percent between 0 and 100),
  holder_fee numeric(12,2) not null default 0 check (holder_fee >= 0),
  dependent_fee numeric(12,2) not null default 0 check (dependent_fee >= 0),
  max_people smallint check (max_people between 1 and 50),
  grace_days smallint not null default 0 check (grace_days between 0 and 730),
  block_after_days smallint check (block_after_days between 0 and 365),
  needs_first_payment boolean not null default false,
  -- Outra empresa
  document text,
  ans_code text,
  pay_days smallint not null default 30 check (pay_days between 0 and 365),
  created_at timestamptz not null default now(),
  unique (clinic_id, name)
);
-- patient_amount: o que o paciente paga. plan_amount: o que a empresa paga (só em convênio de empresa).
create table public.plan_prices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  plan_id uuid not null references public.health_plans(id) on delete cascade,
  procedure_id uuid not null references public.procedures(id) on delete cascade,
  patient_amount numeric(12,2) not null default 0 check (patient_amount >= 0),
  plan_amount numeric(12,2) not null default 0 check (plan_amount >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (plan_id, procedure_id)
);
alter table public.patients
  add column plan_id uuid references public.health_plans(id),
  add column plan_card text,
  add column plan_valid_until date;

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  number bigint generated always as identity,
  plan_id uuid not null references public.health_plans(id),
  holder_id uuid not null references public.patients(id),
  started_on date not null,
  due_day smallint not null check (due_day between 1 and 31),
  monthly_amount numeric(12,2) not null check (monthly_amount >= 0),
  status text not null default 'ativo' check (status in ('ativo','cancelado')),
  cancelled_on date,
  cancel_reason text,
  created_by_name text,
  created_at timestamptz not null default now()
);
create table public.membership_people (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  membership_id uuid not null references public.memberships(id) on delete cascade,
  patient_id uuid not null references public.patients(id),
  holder boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index membership_people_one_idx on public.membership_people(patient_id) where active;
create index membership_people_idx on public.membership_people(membership_id);

-- A mensalidade é uma conta a receber comum: entra no caixa, em Contas e na nota fiscal como as outras.
alter table public.accounts_receivable drop constraint accounts_receivable_origin_check;
alter table public.accounts_receivable
  add constraint accounts_receivable_origin_check check (origin in ('orcamento','atendimento','mensalidade')),
  add column membership_id uuid references public.memberships(id),
  add column competence date;
create unique index receivable_competence_idx on public.accounts_receivable(membership_id, competence) where membership_id is not null and status <> 'cancelado';
-- Boleto emitido no banco: linha digitável ou link, para reenviar ao associado.
alter table public.receivable_installments add column boleto text;

alter table public.budgets add column plan_id uuid references public.health_plans(id);
alter table public.budget_items add column plan_amount numeric(12,2) not null default 0;

create table public.plan_claims (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  plan_id uuid not null references public.health_plans(id),
  patient_id uuid not null references public.patients(id),
  budget_id uuid not null references public.budgets(id),
  guide text,
  amount numeric(12,2) not null check (amount > 0),
  received numeric(12,2) not null default 0,
  denied numeric(12,2) not null default 0,
  status text not null default 'a_enviar' check (status in ('a_enviar','enviada','paga','glosada','cancelada')),
  sent_on date,
  due_on date,
  created_at timestamptz not null default now()
);
create index plan_claims_idx on public.plan_claims(clinic_id, status);
create index plan_claims_budget_idx on public.plan_claims(budget_id);
create table public.plan_claim_events (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  claim_id uuid not null references public.plan_claims(id) on delete cascade,
  event_type text not null check (event_type in ('enviar','receber','desfazer','cancelar')),
  amount numeric(12,2) not null default 0,
  happened_on date not null,
  notes text,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index plan_claim_events_idx on public.plan_claim_events(claim_id);

do $$
declare t text;
begin
  foreach t in array array['health_plans','plan_prices','memberships','membership_people','plan_claims','plan_claim_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
  -- O dentista precisa saber se o paciente é associado e quanto cobrar.
  foreach t in array array['health_plans','plan_prices','memberships','membership_people'] loop
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_clinic_member(clinic_id))', t, t);
  end loop;
  foreach t in array array['plan_claims','plan_claim_events'] loop
    execute format('create policy %I_select on public.%I for select to authenticated using (public.has_clinic_role(clinic_id, array[''admin'',''recepcao'',''financeiro'',''gestor'']::public.user_role[]))', t, t);
  end loop;
end $$;
create policy health_plans_insert on public.health_plans for insert to authenticated with check (public.has_clinic_role(clinic_id, array['admin']::public.user_role[]));
create policy health_plans_update on public.health_plans for update to authenticated using (public.has_clinic_role(clinic_id, array['admin']::public.user_role[])) with check (public.has_clinic_role(clinic_id, array['admin']::public.user_role[]));
create policy plan_prices_insert on public.plan_prices for insert to authenticated with check (public.has_clinic_role(clinic_id, array['admin']::public.user_role[])
  and exists (select 1 from public.health_plans h where h.id = plan_id and h.clinic_id = plan_prices.clinic_id) and exists (select 1 from public.procedures p where p.id = procedure_id and p.clinic_id = plan_prices.clinic_id));
create policy plan_prices_update on public.plan_prices for update to authenticated using (public.has_clinic_role(clinic_id, array['admin']::public.user_role[])) with check (public.has_clinic_role(clinic_id, array['admin']::public.user_role[]));
grant insert on public.health_plans, public.plan_prices to authenticated;
grant update (name, active, notes, discount_percent, holder_fee, dependent_fee, max_people, grace_days, block_after_days, needs_first_payment, document, ans_code, pay_days) on public.health_plans to authenticated;
grant update (patient_amount, plan_amount, active) on public.plan_prices to authenticated;

-- Convênio de cada paciente hoje. blocked diz por que o preço do convênio não vale agora.
create view public.patient_plans with (security_invoker = true) as
select mp.id, m.clinic_id, mp.patient_id, h.id as plan_id, h.kind, h.name, m.id as membership_id, mp.holder,
  case
    when not h.active then 'Este plano está desativado'
    when m.started_on > d.today then 'O contrato começa em ' || to_char(m.started_on, 'DD/MM/YYYY')
    when m.started_on + h.grace_days > d.today then 'Em carência até ' || to_char(m.started_on + h.grace_days, 'DD/MM/YYYY')
    when h.needs_first_payment and not exists (select 1 from public.receivable_installments i join public.accounts_receivable a on a.id = i.account_receivable_id where a.membership_id = m.id and i.status = 'pago') then 'Falta pagar a primeira mensalidade'
    when h.block_after_days is not null and exists (select 1 from public.receivable_installments i join public.accounts_receivable a on a.id = i.account_receivable_id
      where a.membership_id = m.id and i.status <> 'cancelado' and i.paid_amount < i.amount and i.due_date + h.block_after_days < d.today) then 'Mensalidade atrasada'
  end as blocked
from public.membership_people mp
join public.memberships m on m.id = mp.membership_id and m.status = 'ativo'
join public.health_plans h on h.id = m.plan_id
cross join lateral (select (now() at time zone 'America/Belem')::date as today) d
where mp.active
union all
select p.id, p.clinic_id, p.id, h.id, h.kind, h.name, null, true,
  case when not h.active then 'Este convênio está desativado' when p.plan_valid_until < (now() at time zone 'America/Belem')::date then 'Carteirinha vencida em ' || to_char(p.plan_valid_until, 'DD/MM/YYYY') end
from public.patients p join public.health_plans h on h.id = p.plan_id and h.clinic_id = p.clinic_id and h.kind = 'empresa';
revoke all on public.patient_plans from public, anon, authenticated;
grant select on public.patient_plans to authenticated;

-- Cria as mensalidades que ainda não existem. Sem contrato informado, faz para todos os ativos.
create function public.generate_dues(p_clinic uuid, p_membership uuid, p_first date, p_months integer) returns integer
language plpgsql security definer set search_path = public as $$
declare v record; v_month date; v_ar uuid; v_due date; v_count integer := 0; i integer;
begin
  perform public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  if p_first is null or p_months is null or p_months not between 1 and 12 then raise exception 'Escolha de 1 a 12 meses.'; end if;
  for v in select m.*, h.name as plan_name from public.memberships m join public.health_plans h on h.id = m.plan_id
      where m.clinic_id = p_clinic and m.status = 'ativo' and m.monthly_amount > 0 and (p_membership is null or m.id = p_membership) order by m.number for update of m loop
    for i in 0..p_months - 1 loop
      v_month := (date_trunc('month', p_first) + make_interval(months => i))::date;
      v_due := v_month + least(v.due_day, extract(day from v_month + interval '1 month - 1 day')::integer) - 1;
      continue when v_due < v.started_on or exists (select 1 from public.accounts_receivable where membership_id = v.id and competence = v_month and status <> 'cancelado');
      insert into public.accounts_receivable (clinic_id, patient_id, origin, description, total, created_by, membership_id, competence, arranged_at)
      values (p_clinic, v.holder_id, 'mensalidade', 'Mensalidade ' || to_char(v_month, 'MM/YYYY') || ', ' || v.plan_name, v.monthly_amount, auth.uid(), v.id, v_month, now()) returning id into v_ar;
      insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount) values (p_clinic, v_ar, 1, v_due, v.monthly_amount);
      v_count := v_count + 1;
    end loop;
  end loop;
  return v_count;
end $$;

-- Cria ou altera o contrato. O valor vem do plano, nunca da tela. Mensalidades já criadas não mudam.
create function public.save_membership(p_clinic uuid, p_membership uuid, p_plan uuid, p_holder uuid, p_dependents uuid[], p_start date, p_due_day integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_plan public.health_plans; v_id uuid := p_membership; v_people uuid[]; v_busy text; v_amount numeric;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao']::public.user_role[]);
  select * into v_plan from public.health_plans where id = p_plan and clinic_id = p_clinic and kind = 'proprio';
  if not found then raise exception 'Escolha o plano.'; end if;
  if p_due_day is null or p_due_day not between 1 and 31 then raise exception 'Escolha o dia do vencimento.'; end if;
  if v_id is not null then
    select holder_id into p_holder from public.memberships where id = v_id and clinic_id = p_clinic and status = 'ativo' for update;
    if not found then raise exception 'Contrato não encontrado ou cancelado.'; end if;
  elsif not v_plan.active then raise exception 'Este plano está desativado.';
  elsif p_start is null then raise exception 'Informe o início do contrato.'; end if;
  select array_agg(distinct x) into v_people from unnest(coalesce(p_dependents, '{}') || p_holder) x where x is not null;
  if p_holder is null or (select count(*) from public.patients where id = any(v_people) and clinic_id = p_clinic) <> cardinality(v_people) then raise exception 'Paciente não encontrado.'; end if;
  if v_plan.max_people is not null and cardinality(v_people) > v_plan.max_people then raise exception 'Este plano aceita até % pessoas.', v_plan.max_people; end if;
  select p.full_name into v_busy from public.membership_people mp join public.patients p on p.id = mp.patient_id where mp.active and mp.patient_id = any(v_people) and mp.membership_id is distinct from v_id limit 1;
  if found then raise exception '% já está em outro contrato.', v_busy; end if;
  v_amount := v_plan.holder_fee + v_plan.dependent_fee * (cardinality(v_people) - 1);
  if v_id is null then
    insert into public.memberships (clinic_id, plan_id, holder_id, started_on, due_day, monthly_amount, created_by_name) values (p_clinic, p_plan, p_holder, p_start, p_due_day, v_amount, v_name) returning id into v_id;
  else
    update public.memberships set plan_id = p_plan, due_day = p_due_day, monthly_amount = v_amount where id = v_id;
    update public.membership_people set active = false where membership_id = v_id and active and patient_id <> all(v_people);
  end if;
  insert into public.membership_people (clinic_id, membership_id, patient_id, holder)
  select p_clinic, v_id, x, x = p_holder from unnest(v_people) x where not exists (select 1 from public.membership_people where membership_id = v_id and patient_id = x and active);
  return v_id;
end $$;

-- Cancela o contrato e as mensalidades que ainda vão vencer. As vencidas continuam em aberto.
create function public.cancel_membership(p_clinic uuid, p_membership uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'America/Belem')::date; v_ids uuid[];
begin
  perform public.require_role(p_clinic, array['admin','recepcao']::public.user_role[]);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  update public.memberships set status = 'cancelado', cancelled_on = v_today, cancel_reason = trim(p_reason) where id = p_membership and clinic_id = p_clinic and status = 'ativo';
  if not found then raise exception 'Contrato não encontrado ou cancelado.'; end if;
  update public.membership_people set active = false where membership_id = p_membership;
  select array_agg(a.id) into v_ids from public.accounts_receivable a join public.receivable_installments i on i.account_receivable_id = a.id where a.membership_id = p_membership and i.due_date >= v_today and i.paid_amount = 0 and i.status <> 'cancelado';
  update public.receivable_installments set status = 'cancelado' where account_receivable_id = any(v_ids);
  update public.accounts_receivable set status = 'cancelado' where id = any(v_ids);
  return p_membership;
end $$;

create function public.set_boleto(p_clinic uuid, p_installment uuid, p_boleto text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  update public.receivable_installments set boleto = nullif(trim(p_boleto), '') where id = p_installment and clinic_id = p_clinic;
  if not found then raise exception 'Parcela não encontrada.'; end if;
  return p_installment;
end $$;

create function public.claim_action(p_clinic uuid, p_claim uuid, p_action text, p_date date, p_amount numeric, p_guide text, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v public.plan_claims; v_plan public.health_plans; v_clinic public.clinics; v_amount numeric := round(coalesce(p_amount, 0), 2); v_note text := nullif(trim(p_notes), '');
begin
  v_name := public.require_role(p_clinic, case when p_action = 'enviar' then array['admin','recepcao','financeiro'] else array['admin','financeiro'] end::public.user_role[]);
  if p_date is null then raise exception 'Informe a data.'; end if;
  select * into v from public.plan_claims where id = p_claim and clinic_id = p_clinic for update;
  if not found then raise exception 'Guia não encontrada.'; end if;
  select * into v_plan from public.health_plans where id = v.plan_id;
  if p_action = 'enviar' and v.status = 'a_enviar' then
    update public.plan_claims set status = 'enviada', guide = nullif(trim(p_guide), ''), sent_on = p_date, due_on = p_date + v_plan.pay_days where id = p_claim;
    v_amount := 0;
  elsif p_action = 'receber' and v.status in ('enviada','glosada') then
    if v_amount < 0 or v.received + v_amount > v.amount or (v_amount = 0 and v.status = 'glosada') then raise exception 'Confira o valor recebido.'; end if;
    if v.received + v_amount < v.amount and v_note is null then raise exception 'A empresa pagou menos. Informe o motivo da glosa.'; end if;
    update public.plan_claims set received = received + v_amount, denied = amount - received - v_amount, status = case when received + v_amount = amount then 'paga' else 'glosada' end where id = p_claim;
    select * into v_clinic from public.clinics where id = p_clinic;
    if v_amount > 0 and v_clinic.use_invoices and v_clinic.invoice_auto then
      perform public.new_invoice(p_clinic, null, v_plan.name, v_plan.document, 'Atendimentos do convênio ' || v_plan.name || coalesce(', guia ' || v.guide, ''), v_amount, v_name);
    end if;
  elsif p_action = 'desfazer' and v.status in ('paga','glosada') then
    if v_note is null then raise exception 'Informe o motivo.'; end if;
    v_amount := -v.received;
    update public.plan_claims set received = 0, denied = 0, status = 'enviada' where id = p_claim;
  elsif p_action = 'cancelar' and v.status in ('a_enviar','enviada') then
    if v_note is null then raise exception 'Informe o motivo.'; end if;
    update public.plan_claims set status = 'cancelada' where id = p_claim;
    v_amount := 0;
  else raise exception 'Esta guia já mudou de situação. Atualize a tela.'; end if;
  insert into public.plan_claim_events (clinic_id, claim_id, event_type, amount, happened_on, notes, created_by_name) values (p_clinic, p_claim, p_action, v_amount, p_date, v_note, v_name);
  return p_claim;
end $$;

-- O lançamento do dentista passa a aceitar o convênio do paciente.
drop function public.launch_visit(uuid,uuid,uuid,uuid,uuid[],jsonb,text);
create function public.launch_visit(p_clinic uuid, p_patient uuid, p_appointment uuid, p_provider uuid, p_done uuid[], p_items jsonb, p_note text, p_plan uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_item record; v_id uuid; v_budget uuid; v_ar uuid; v_total numeric := 0; v_plan_total numeric := 0; v_mine numeric; v_theirs numeric; v_names text := ''; v_blocked text; v_discount numeric := 0; v_today date := (now() at time zone 'America/Belem')::date;
begin
  perform public.require_role(p_clinic, array['admin','dentista']::public.user_role[]);
  if not exists (select 1 from public.patients where id = p_patient and clinic_id = p_clinic) then raise exception 'Paciente não encontrado.'; end if;
  if not exists (select 1 from public.professionals where id = p_provider and clinic_id = p_clinic) then raise exception 'Escolha o profissional.'; end if;
  if p_plan is not null then
    select pp.blocked, h.discount_percent into v_blocked, v_discount from public.patient_plans pp join public.health_plans h on h.id = pp.plan_id where pp.patient_id = p_patient and pp.plan_id = p_plan and pp.clinic_id = p_clinic;
    if not found then raise exception 'O paciente não está neste convênio.'; end if;
    if v_blocked is not null then raise exception 'O convênio não pode ser usado: %.', v_blocked; end if;
  end if;
  if p_appointment is not null then
    perform 1 from public.appointments where id = p_appointment and clinic_id = p_clinic and patient_id = p_patient and status <> 'finalizado' for update;
    if not found then raise exception 'Este atendimento já foi concluído.'; end if;
  end if;
  if coalesce(cardinality(p_done), 0) = 0 and jsonb_array_length(coalesce(p_items, '[]')) = 0 and coalesce(trim(p_note), '') = '' then
    raise exception 'Lance ao menos um procedimento ou escreva a evolução.';
  end if;

  foreach v_id in array coalesce(p_done, '{}') loop
    select i.* into v_item from public.budget_items i join public.budgets b on b.id = i.budget_id
      where i.id = v_id and i.clinic_id = p_clinic and b.patient_id = p_patient and i.approved and i.done_at is null for update of i;
    if not found then raise exception 'Um dos procedimentos do orçamento já foi concluído. Atualize a tela.'; end if;
    update public.budget_items set done_at = now(), done_by = p_provider where id = v_id;
    v_names := v_names || ', ' || v_item.description || coalesce(' (dente ' || v_item.tooth_number || ')', '');
    if v_item.tooth_number is not null then
      insert into public.odontogram_events (clinic_id, patient_id, tooth_number, surface, event_type, status, professional_id)
      values (p_clinic, p_patient, v_item.tooth_number, v_item.surface, v_item.description, 'realizado', auth.uid());
    end if;
  end loop;

  if jsonb_array_length(coalesce(p_items, '[]')) > 0 then
    insert into public.budgets (clinic_id, patient_id, provider_id, origin, status, approved_at, created_by, plan_id)
    values (p_clinic, p_patient, p_provider, 'atendimento', 'aprovado', now(), auth.uid(), p_plan) returning id into v_budget;
    -- O preço vem sempre da tabela da clínica ou do convênio, nunca da tela.
    for v_item in select x.quantity, x.tooth_number, p.id as procedure_id, p.name, p.price, pr.id as price_id, pr.patient_amount, pr.plan_amount, h.kind
      from jsonb_to_recordset(p_items) x(procedure_id uuid, tooth_number smallint, quantity numeric)
      left join public.procedures p on p.id = x.procedure_id and p.clinic_id = p_clinic and p.active
      left join public.plan_prices pr on pr.plan_id = p_plan and pr.procedure_id = p.id and pr.active
      left join public.health_plans h on h.id = p_plan loop
      if v_item.procedure_id is null then raise exception 'Procedimento não encontrado na tabela de preços.'; end if;
      if coalesce(v_item.quantity, 0) <= 0 then raise exception 'Confira as quantidades.'; end if;
      -- Convênio próprio: preço combinado ou desconto geral. Empresa: só o que está na tabela dela; o resto é particular.
      v_mine := case when v_item.price_id is not null then v_item.patient_amount when v_item.kind = 'proprio' then round(v_item.price * (1 - v_discount / 100), 2) else v_item.price end;
      v_theirs := case when v_item.kind = 'empresa' then coalesce(v_item.plan_amount, 0) else 0 end;
      insert into public.budget_items (clinic_id, budget_id, procedure_id, description, tooth_number, quantity, unit_price, total, plan_amount, approved, done_at, done_by)
      values (p_clinic, v_budget, v_item.procedure_id, v_item.name, v_item.tooth_number, v_item.quantity, v_mine + v_theirs, round(v_item.quantity * (v_mine + v_theirs), 2), round(v_item.quantity * v_theirs, 2), true, now(), p_provider);
      v_total := v_total + round(v_item.quantity * (v_mine + v_theirs), 2) - round(v_item.quantity * v_theirs, 2);
      v_plan_total := v_plan_total + round(v_item.quantity * v_theirs, 2);
      v_names := v_names || ', ' || v_item.name || coalesce(' (dente ' || v_item.tooth_number || ')', '');
      if v_item.tooth_number is not null then
        insert into public.odontogram_events (clinic_id, patient_id, tooth_number, event_type, status, professional_id)
        values (p_clinic, p_patient, v_item.tooth_number, v_item.name, 'realizado', auth.uid());
      end if;
    end loop;
    update public.budgets set total = v_total + v_plan_total where id = v_budget;
    if v_plan_total > 0 then
      insert into public.plan_claims (clinic_id, plan_id, patient_id, budget_id, amount) values (p_clinic, p_plan, p_patient, v_budget, v_plan_total);
    end if;
    if v_total > 0 then
      insert into public.accounts_receivable (clinic_id, patient_id, budget_id, origin, description, total, created_by)
      values (p_clinic, p_patient, v_budget, 'atendimento', 'Atendimento de ' || to_char(v_today, 'DD/MM/YYYY'), v_total, auth.uid()) returning id into v_ar;
      insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount)
      values (p_clinic, v_ar, 1, v_today, v_total);
    end if;
  end if;

  insert into public.medical_records (clinic_id, patient_id, professional_id, provider_id, appointment_id, title, content, procedure_name)
  values (p_clinic, p_patient, auth.uid(), p_provider, p_appointment, 'Atendimento',
    coalesce(nullif(trim(p_note), ''), 'Procedimentos realizados.'), nullif(substr(v_names, 3), ''));
  if p_appointment is not null then update public.appointments set status = 'finalizado' where id = p_appointment; end if;
  return coalesce(v_ar, p_patient);
end $$;

create or replace function public.arrange_charge(p_clinic uuid, p_account uuid, p_discount numeric, p_installments integer, p_first_due date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v record; v_gross numeric; v_discount numeric := round(coalesce(p_discount, 0), 2); v_cents bigint; v_plan numeric; i integer;
begin
  perform public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  select * into v from public.accounts_receivable where id = p_account and clinic_id = p_clinic and origin = 'atendimento' for update;
  if not found then raise exception 'Cobrança não encontrada.'; end if;
  if v.status <> 'pendente' or exists (select 1 from public.payments where clinic_id = p_clinic and reversed_at is null
      and installment_id in (select id from public.receivable_installments where account_receivable_id = p_account)) then
    raise exception 'Esta cobrança já tem pagamento ou foi cancelada.';
  end if;
  if p_installments is null or p_installments not between 1 and 48 then raise exception 'Escolha de 1 a 48 parcelas.'; end if;
  if p_first_due is null then raise exception 'Informe o primeiro vencimento.'; end if;
  -- Só a parte do paciente: a da empresa do convênio não muda aqui.
  select sum(total - plan_amount), sum(plan_amount) into v_gross, v_plan from public.budget_items where budget_id = v.budget_id;
  if v_discount < 0 or v_discount >= v_gross then raise exception 'O desconto precisa ser menor que o total.'; end if;
  v_cents := round((v_gross - v_discount) * 100)::bigint;
  if v_cents < p_installments then raise exception 'O valor é pequeno demais para tantas parcelas.'; end if;
  update public.budgets set discount = v_discount, total = v_gross - v_discount + v_plan where id = v.budget_id;
  update public.accounts_receivable set total = v_gross - v_discount, arranged_at = now() where id = p_account;
  delete from public.receivable_installments where account_receivable_id = p_account;
  for i in 0..p_installments - 1 loop
    insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount)
    values (p_clinic, p_account, i + 1, (p_first_due + make_interval(months => i))::date, (v_cents / p_installments + (i < v_cents % p_installments)::int) / 100.0);
  end loop;
  return p_account;
end $$;

-- A comissão passa a considerar também o que a empresa do convênio paga. Glosa reduz a base.
create or replace view public.commission_lines with (security_invoker = true) as
select c.id, c.clinic_id, c.provider_id, c.kind, c.rate, c.basis, c.done_on, i.description, i.tooth_number, b.patient_id, n.net, f.full_amount,
  case when c.basis = 'recebido' and a.charged > 0 then round(f.full_amount * least(a.received / a.charged, 1), 2) else f.full_amount end as earned,
  coalesce((select sum(p.amount) from public.commission_payout_items p join public.commission_payouts o on o.id = p.payout_id
    left join public.accounts_payable ap on ap.id = o.payable_id where p.commission_id = c.id and ap.status is distinct from 'cancelado'), 0) as paid
from public.commissions c
join public.budget_items i on i.id = c.budget_item_id
join public.budgets b on b.id = i.budget_id
cross join lateral (
  select r.n + g.n as n, r.charged + g.charged as charged, r.received + g.received as received from
    (select count(*) as n, coalesce(sum(y.total) filter (where y.status <> 'cancelado'), 0) as charged,
      coalesce((select sum(x.paid_amount) from public.receivable_installments x join public.accounts_receivable z on z.id = x.account_receivable_id where z.budget_id = b.id and z.status <> 'cancelado'), 0) as received
      from public.accounts_receivable y where y.budget_id = b.id) r,
    (select count(*) as n, coalesce(sum(q.amount - q.denied) filter (where q.status <> 'cancelada'), 0) as charged, coalesce(sum(q.received), 0) as received from public.plan_claims q where q.budget_id = b.id) g) a
cross join lateral (select coalesce(round(i.total * a.charged / nullif((select sum(g.total) from public.budget_items g where g.budget_id = b.id and g.approved), 0), 2), 0) as net) n
cross join lateral (select case when a.n > 0 and a.charged = 0 then 0 when c.kind = 'percentual' then round(n.net * c.rate / 100, 2) else round(c.rate * i.quantity, 2) end as full_amount) f;

revoke all on function public.generate_dues(uuid,uuid,date,integer), public.save_membership(uuid,uuid,uuid,uuid,uuid[],date,integer), public.cancel_membership(uuid,uuid,text), public.set_boleto(uuid,uuid,text),
  public.claim_action(uuid,uuid,text,date,numeric,text,text), public.launch_visit(uuid,uuid,uuid,uuid,uuid[],jsonb,text,uuid) from public, anon;
grant execute on function public.generate_dues(uuid,uuid,date,integer), public.save_membership(uuid,uuid,uuid,uuid,uuid[],date,integer), public.cancel_membership(uuid,uuid,text), public.set_boleto(uuid,uuid,text),
  public.claim_action(uuid,uuid,text,date,numeric,text,text), public.launch_visit(uuid,uuid,uuid,uuid,uuid[],jsonb,text,uuid) to authenticated;
