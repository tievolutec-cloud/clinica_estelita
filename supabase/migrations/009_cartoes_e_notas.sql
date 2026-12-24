-- Taxa de cartão e nota fiscal, tudo ajustável em Configurações. Execute após 008_comissoes.sql.

alter table public.clinics
  add column deduct_card_fee boolean not null default true,
  add column use_plans boolean not null default true,
  add column use_invoices boolean not null default true,
  add column invoice_auto boolean not null default true,
  add column fiscal jsonb not null default '{}'::jsonb,
  add column pix_key text,
  add column pix_name text,
  add column pix_city text;

-- Taxas: não se editam. Uma nova, com data de início, substitui a anterior.
create table public.card_fees (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  method text not null check (method in ('debito','credito')),
  from_installments smallint not null default 1 check (from_installments between 1 and 24),
  to_installments smallint not null default 1 check (to_installments between 1 and 24),
  percent numeric(5,2) not null check (percent >= 0 and percent < 100),
  days smallint not null check (days between 0 and 60),
  monthly boolean not null default false,
  starts_on date not null,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (from_installments <= to_installments and (method = 'credito' or to_installments = 1))
);
create index card_fees_idx on public.card_fees(clinic_id, method, starts_on);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid references public.patients(id),
  payer_name text,
  payer_document text,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),
  status text not null default 'pendente' check (status in ('pendente','emitida','cancelada','dispensada')),
  must_cancel boolean not null default false,
  number text,
  access_key text,
  issued_on date,
  reason text,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index invoices_idx on public.invoices(clinic_id, status, created_at);

alter table public.payments
  add column card_installments smallint not null default 1,
  add column fee_percent numeric(5,2),
  add column fee_amount numeric(12,2) not null default 0,
  add column settles_on date,
  add column settles_monthly boolean not null default false,
  add column invoice_id uuid references public.invoices(id);

do $$
declare t text;
begin
  foreach t in array array['card_fees','invoices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('create policy %I_select on public.%I for select to authenticated using (public.has_clinic_role(clinic_id, array[''admin'',''recepcao'',''financeiro'',''gestor'']::public.user_role[]))', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;
create policy card_fees_insert on public.card_fees for insert to authenticated
  with check (starts_on >= (now() at time zone 'America/Belem')::date and public.has_clinic_role(clinic_id, array['admin']::public.user_role[]));
grant insert (clinic_id, method, from_installments, to_installments, percent, days, monthly, starts_on) on public.card_fees to authenticated;

-- A nota nasce uma por recebimento, mesmo que o paciente divida em várias formas.
create function public.new_invoice(p_clinic uuid, p_patient uuid, p_payer text, p_document text, p_description text, p_amount numeric, p_user text) returns uuid
language sql security definer set search_path = public as $$
  insert into public.invoices (clinic_id, patient_id, payer_name, payer_document, description, amount, created_by_name)
  values (p_clinic, p_patient, p_payer, p_document, coalesce(nullif(trim(p_description), ''), 'Serviços prestados'), p_amount, p_user) returning id;
$$;
revoke all on function public.new_invoice(uuid,uuid,text,text,text,numeric,text) from public, anon, authenticated;

create or replace function public.register_payment(p_clinic uuid, p_patient uuid, p_installment uuid, p_description text, p_lines jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_total numeric := 0; v_line jsonb; v_amount numeric; v_pay uuid; v_ids text := ''; v_inst record; v_patient uuid := p_patient;
  v_clinic public.clinics; v_parts integer; v_fee public.card_fees; v_invoice uuid; v_today date := (now() at time zone 'America/Belem')::date;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  v_session := public.require_open_cash(p_clinic);
  select * into v_clinic from public.clinics where id = p_clinic;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    perform public.require_method(v_line->>'method');
    v_amount := round((v_line->>'amount')::numeric, 2);
    if coalesce(v_amount, 0) <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
    if coalesce((v_line->>'installments')::integer, 1) not between 1 and 24 then raise exception 'Escolha de 1 a 24 vezes no cartão.'; end if;
    v_total := v_total + v_amount;
  end loop;
  if v_total <= 0 then raise exception 'Informe ao menos uma forma de pagamento.'; end if;
  if p_installment is not null then
    select i.*, a.patient_id into v_inst from public.receivable_installments i join public.accounts_receivable a on a.id = i.account_receivable_id
      where i.id = p_installment and i.clinic_id = p_clinic for update of i;
    if not found then raise exception 'Parcela não encontrada.'; end if;
    if v_inst.status = 'cancelado' then raise exception 'Esta parcela foi cancelada.'; end if;
    if v_total > v_inst.amount - v_inst.paid_amount then raise exception 'O valor recebido é maior que o saldo da parcela.'; end if;
    v_patient := v_inst.patient_id;
    update public.receivable_installments set paid_amount = paid_amount + v_total,
      status = case when paid_amount + v_total >= amount then 'pago' else 'parcial' end::public.financial_status where id = p_installment;
    perform public.refresh_receivable(v_inst.account_receivable_id);
  elsif v_patient is not null and not exists (select 1 from public.patients where id = v_patient and clinic_id = p_clinic) then
    raise exception 'Paciente não encontrado.';
  end if;
  if v_clinic.use_invoices and v_clinic.invoice_auto then
    v_invoice := public.new_invoice(p_clinic, v_patient, null, null, p_description, v_total, v_name);
  end if;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := round((v_line->>'amount')::numeric, 2);
    v_parts := case when v_line->>'method' = 'credito' then coalesce((v_line->>'installments')::integer, 1) else 1 end;
    v_fee := null;
    -- A taxa é copiada na hora do recebimento: mudar a tabela depois não altera o que já entrou.
    if v_clinic.deduct_card_fee then
      select * into v_fee from public.card_fees f where f.clinic_id = p_clinic and f.method = v_line->>'method' and v_parts between f.from_installments and f.to_installments and f.starts_on <= v_today
        order by f.starts_on desc, f.created_at desc limit 1;
    end if;
    insert into public.payments (clinic_id, patient_id, installment_id, cash_session_id, amount, payment_method, notes, created_by, card_installments, fee_percent, fee_amount, settles_on, settles_monthly, invoice_id)
    values (p_clinic, v_patient, p_installment, v_session, v_amount, v_line->>'method', p_description, auth.uid(), v_parts, v_fee.percent, coalesce(round(v_amount * v_fee.percent / 100, 2), 0),
      v_today + v_fee.days, coalesce(v_fee.monthly and v_parts > 1, false), v_invoice) returning id into v_pay;
    insert into public.cash_movements (clinic_id, cash_session_id, payment_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
    values (p_clinic, v_session, v_pay, 'entrada', 'recebimento', coalesce(nullif(trim(p_description), ''), 'Recebimento'), v_amount, v_line->>'method', auth.uid(), v_name);
    v_ids := v_ids || case when v_ids = '' then '' else ',' end || v_pay;
  end loop;
  return v_ids;
end $$;

-- Estorno: nota ainda não emitida perde o valor; nota emitida fica marcada para cancelar.
create function public.invoice_on_reversal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.reversed_at is not null and old.reversed_at is null and new.invoice_id is not null then
    update public.invoices set must_cancel = (status = 'emitida') or must_cancel,
      amount = case when status = 'pendente' then amount - new.amount else amount end,
      reason = case when status = 'pendente' and amount - new.amount <= 0 then 'Recebimento estornado' else reason end,
      status = case when status = 'pendente' and amount - new.amount <= 0 then 'dispensada' else status end
      where id = new.invoice_id;
  end if;
  return new;
end $$;
revoke all on function public.invoice_on_reversal() from public, anon, authenticated;
create trigger payments_invoice_reversal after update of reversed_at on public.payments for each row execute function public.invoice_on_reversal();

create function public.request_invoice(p_clinic uuid, p_payment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v record; v_id uuid;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  select * into v from public.payments where id = p_payment and clinic_id = p_clinic for update;
  if not found or v.reversed_at is not null then raise exception 'Recebimento não encontrado ou estornado.'; end if;
  if v.invoice_id is not null then raise exception 'Este recebimento já tem nota.'; end if;
  v_id := public.new_invoice(p_clinic, v.patient_id, null, null, v.notes, v.amount, v_name);
  update public.payments set invoice_id = v_id where id = p_payment;
  return v_id;
end $$;

create function public.invoice_action(p_clinic uuid, p_invoice uuid, p_action text, p_number text, p_key text, p_date date, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_key text := nullif(regexp_replace(coalesce(p_key, ''), '\D', '', 'g'), '');
begin
  perform public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  select * into v from public.invoices where id = p_invoice and clinic_id = p_clinic for update;
  if not found then raise exception 'Nota não encontrada.'; end if;
  if p_action = 'emitir' and v.status = 'pendente' then
    if coalesce(trim(p_number), '') = '' or p_date is null then raise exception 'Informe o número e a data da nota.'; end if;
    if v_key is not null and length(v_key) <> 50 then raise exception 'A chave de acesso tem 50 números.'; end if;
    update public.invoices set status = 'emitida', number = trim(p_number), access_key = v_key, issued_on = p_date where id = p_invoice;
  elsif p_action in ('cancelar','dispensar') then
    if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo.'; end if;
    if p_action = 'cancelar' and v.status = 'emitida' then
      update public.invoices set status = 'cancelada', must_cancel = false, reason = trim(p_reason) where id = p_invoice;
    elsif p_action = 'dispensar' and v.status = 'pendente' then
      update public.invoices set status = 'dispensada', reason = trim(p_reason) where id = p_invoice;
    else raise exception 'Esta nota já mudou de situação. Atualize a tela.'; end if;
    -- Libera os recebimentos que continuam valendo para uma nota nova.
    if p_action = 'cancelar' then update public.payments set invoice_id = null where invoice_id = p_invoice and reversed_at is null; end if;
  else raise exception 'Esta nota já mudou de situação. Atualize a tela.'; end if;
  return p_invoice;
end $$;
revoke all on function public.request_invoice(uuid,uuid), public.invoice_action(uuid,uuid,text,text,text,date,text) from public, anon;
grant execute on function public.request_invoice(uuid,uuid), public.invoice_action(uuid,uuid,text,text,text,date,text) to authenticated;
