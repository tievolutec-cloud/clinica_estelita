-- Clínica Estelita - operação completa: profissionais, procedimentos, bloqueios, documentos,
-- estoque e caixa transacional. Execute após 002_security_audit.sql.

-- 1) Novas tabelas ---------------------------------------------------------------------------
create table public.professionals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null,
  specialty text,
  council text,
  color text not null default '#2563a8',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.procedures (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null,
  category text not null default 'Geral',
  price numeric(12,2) not null default 0 check (price >= 0),
  duration_min integer not null default 30 check (duration_min between 5 and 600),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  provider_id uuid references public.professionals(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete restrict,
  provider_id uuid references public.professionals(id),
  kind text not null,
  title text not null,
  content text not null,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.stock_items (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null,
  category text,
  unit text not null default 'un',
  quantity numeric(12,2) not null default 0 check (quantity >= 0),
  min_quantity numeric(12,2) not null default 0 check (min_quantity >= 0),
  expires_at date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  stock_item_id uuid not null references public.stock_items(id) on delete cascade,
  movement_type text not null check (movement_type in ('entrada','saida','ajuste')),
  quantity numeric(12,2) not null check (quantity >= 0),
  notes text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

-- 2) Colunas novas nas tabelas existentes ----------------------------------------------------
alter table public.patients add column alert text;
alter table public.appointments add column provider_id uuid references public.professionals(id);
update public.appointments set ends_at = starts_at + interval '30 minutes' where ends_at is null;
alter table public.appointments alter column ends_at set not null;
alter table public.appointments add constraint appointments_period_check check (ends_at > starts_at) not valid;
alter table public.medical_records add column provider_id uuid references public.professionals(id);
alter table public.medical_records alter column professional_id set default auth.uid();
alter table public.budgets add column provider_id uuid references public.professionals(id), add column notes text;
alter table public.budget_items
  add column procedure_id uuid references public.procedures(id) on delete set null,
  add column tooth_number smallint,
  add column surface text,
  add column approved boolean not null default false,
  add column done_at timestamptz,
  add column done_by uuid references public.professionals(id);
alter table public.accounts_payable add column paid_at timestamptz, add column paid_method text;
alter table public.payments
  add column number bigint generated always as identity,
  add column reversed_at timestamptz,
  add column reversed_by uuid references auth.users(id),
  add column reversal_reason text;
alter table public.cash_sessions
  add column opened_by_name text, add column closed_by_name text,
  add column expected_by_method jsonb, add column counted_by_method jsonb;
alter table public.cash_movements add column category text, add column created_by_name text;
update public.cash_movements set payment_method = 'dinheiro'
  where payment_method is null or payment_method not in ('dinheiro','pix','debito','credito','transferencia','boleto');
alter table public.cash_movements alter column payment_method set not null;
alter table public.cash_movements add constraint cash_method_check
  check (payment_method in ('dinheiro','pix','debito','credito','transferencia','boleto'));

-- Um único caixa aberto por vez.
create unique index cash_one_open_idx on public.cash_sessions(clinic_id) where closed_at is null;
create index appointments_provider_idx on public.appointments(clinic_id, provider_id, starts_at);
create index budget_items_budget_idx on public.budget_items(budget_id);
create index cash_movements_session_idx on public.cash_movements(cash_session_id, created_at);
create index payments_paid_idx on public.payments(clinic_id, paid_at);
create index stock_movements_item_idx on public.stock_movements(stock_item_id, created_at desc);

-- 3) Permissões ------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['professionals','procedures','schedule_blocks','patient_documents','stock_items','stock_movements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
  end loop;
  foreach t in array array['professionals','procedures','schedule_blocks','stock_items','stock_movements'] loop
    execute format('create policy %I_select on public.%I for select to authenticated using (public.is_clinic_member(clinic_id))', t, t);
  end loop;
  foreach t in array array['professionals','procedures'] loop
    execute format('create policy %I_write on public.%I for all to authenticated using (public.has_clinic_role(clinic_id, array[''admin'']::public.user_role[])) with check (public.has_clinic_role(clinic_id, array[''admin'']::public.user_role[]))', t, t);
  end loop;
end $$;

create policy clinics_admin_update on public.clinics for update to authenticated
  using (public.has_clinic_role(id, array['admin']::public.user_role[])) with check (public.has_clinic_role(id, array['admin']::public.user_role[]));
create policy schedule_blocks_write on public.schedule_blocks for all to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]));

-- Quantidade em estoque só muda por stock_move(); o cadastro do item é livre para a equipe.
create policy stock_items_insert on public.stock_items for insert to authenticated
  with check (quantity = 0 and public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]));
create policy stock_items_update on public.stock_items for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]));
revoke update on public.stock_items from authenticated;
grant update (name, category, unit, min_quantity, expires_at, active) on public.stock_items to authenticated;

-- Conteúdo clínico: leitura só para quem atende e administração.
do $$
declare t text;
begin
  foreach t in array array['anamneses','medical_records','odontogram_events'] loop
    execute format('drop policy if exists %I_member_select on public.%I', t, t);
    execute format('create policy %I_clinical_select on public.%I for select to authenticated using (public.has_clinic_role(clinic_id, array[''admin'',''dentista'']::public.user_role[]))', t, t);
  end loop;
end $$;
create policy patient_documents_select on public.patient_documents for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]));
create policy patient_documents_insert on public.patient_documents for insert to authenticated
  with check (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]));

-- Prontuário assinado não se altera: correção entra como novo registro.
drop policy if exists medical_records_clinical_write on public.medical_records;
create policy medical_records_insert on public.medical_records for insert to authenticated
  with check (professional_id = auth.uid() and public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]));

-- Dinheiro: ninguém grava direto nas tabelas, só pelas funções abaixo.
drop policy if exists cash_write on public.cash_sessions;
drop policy if exists movements_write on public.cash_movements;
drop policy if exists payments_write on public.payments;
drop policy if exists ar_financial_write on public.accounts_receivable;
drop policy if exists installments_financial_write on public.receivable_installments;
drop policy if exists budgets_operational_write on public.budgets;
drop policy if exists budget_items_operational_write on public.budget_items;
create policy budgets_status_update on public.budgets for update to authenticated
  using (approved_at is null and public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]))
  with check (approved_at is null and status in ('rascunho','enviado','recusado','cancelado') and public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]));
revoke update on public.budgets from authenticated;
grant update (status) on public.budgets to authenticated;
drop policy if exists ap_financial_write on public.accounts_payable;
create policy ap_insert on public.accounts_payable for insert to authenticated
  with check (paid_amount = 0 and status = 'pendente' and paid_at is null and public.has_clinic_role(clinic_id, array['admin','financeiro']::public.user_role[]));
create policy ap_update on public.accounts_payable for update to authenticated
  using (paid_at is null and public.has_clinic_role(clinic_id, array['admin','financeiro']::public.user_role[]))
  with check (paid_at is null and public.has_clinic_role(clinic_id, array['admin','financeiro']::public.user_role[]));
revoke update on public.accounts_payable from authenticated;
grant update (supplier, description, due_date, amount, category, status) on public.accounts_payable to authenticated;

drop policy if exists clinical_files_member_read on storage.objects;
create policy clinical_files_clinical_read on storage.objects for select to authenticated
using (bucket_id = 'clinical-files' and exists (
  select 1 from public.clinic_members cm where cm.user_id = auth.uid() and cm.active
    and cm.role in ('admin','dentista') and cm.clinic_id::text = split_part(name, '/', 1)));

-- 4) Funções transacionais -------------------------------------------------------------------
create or replace function public.require_role(p_clinic uuid, p_roles public.user_role[]) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_clinic_role(p_clinic, p_roles) then
    raise exception 'Seu perfil não tem permissão para esta ação.';
  end if;
  return (select coalesce(full_name, 'Usuário') from public.profiles where id = auth.uid());
end $$;

-- Trava o caixa aberto para que nada entre enquanto ele está sendo fechado.
create or replace function public.require_open_cash(p_clinic uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from public.cash_sessions where clinic_id = p_clinic and closed_at is null for update;
  if v_id is null then raise exception 'O caixa está fechado. Abra o caixa para continuar.'; end if;
  return v_id;
end $$;

create or replace function public.require_method(p_method text) returns void language plpgsql immutable set search_path = public as $$
begin
  if p_method is null or p_method not in ('dinheiro','pix','debito','credito','transferencia','boleto') then
    raise exception 'Forma de pagamento inválida.';
  end if;
end $$;

create or replace function public.cash_expected(p_session uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_object_agg(m.method, coalesce(t.total, 0) + case when m.method = 'dinheiro' then s.opening_balance else 0 end)
  from public.cash_sessions s
  cross join unnest(array['dinheiro','pix','debito','credito','transferencia','boleto']) as m(method)
  left join (
    select payment_method, sum(case when movement_type in ('entrada','suprimento') then amount else -amount end) as total
    from public.cash_movements where cash_session_id = p_session group by payment_method
  ) t on t.payment_method = m.method
  where s.id = p_session;
$$;

create or replace function public.open_cash(p_clinic uuid, p_opening numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_id uuid;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  if p_opening is null or p_opening < 0 then raise exception 'Informe um valor inicial válido.'; end if;
  if exists (select 1 from public.cash_sessions where clinic_id = p_clinic and closed_at is null) then
    raise exception 'Já existe um caixa aberto.';
  end if;
  insert into public.cash_sessions (clinic_id, opened_by, opened_by_name, opening_balance)
  values (p_clinic, auth.uid(), v_name, round(p_opening, 2)) returning id into v_id;
  return v_id;
end $$;

create or replace function public.cash_movement(p_clinic uuid, p_type text, p_amount numeric, p_description text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_id uuid;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  v_session := public.require_open_cash(p_clinic);
  if p_type is null or p_type not in ('sangria','suprimento','saida') then raise exception 'Tipo de movimentação inválido.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'Descreva o motivo da movimentação.'; end if;
  if p_type <> 'suprimento' and p_amount > (public.cash_expected(v_session)->>'dinheiro')::numeric then
    raise exception 'Não há dinheiro suficiente na gaveta.';
  end if;
  insert into public.cash_movements (clinic_id, cash_session_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
  values (p_clinic, v_session, p_type::public.cash_movement_type, case when p_type = 'saida' then 'despesa' else p_type end, trim(p_description), round(p_amount, 2), 'dinheiro', auth.uid(), v_name)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.close_cash(p_clinic uuid, p_counted jsonb, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_expected jsonb; v_counted jsonb; v_exp numeric; v_cnt numeric; v_diff boolean;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  v_session := public.require_open_cash(p_clinic);
  v_expected := public.cash_expected(v_session);
  select jsonb_object_agg(key, round(coalesce((p_counted->>key)::numeric, 0), 2)), sum(value::numeric), sum(round(coalesce((p_counted->>key)::numeric, 0), 2)),
         bool_or(value::numeric <> round(coalesce((p_counted->>key)::numeric, 0), 2))
    into v_counted, v_exp, v_cnt, v_diff from jsonb_each_text(v_expected);
  if v_diff and coalesce(trim(p_note), '') = '' then raise exception 'Há diferença na conferência. Explique o motivo para fechar.'; end if;
  update public.cash_sessions set closed_by = auth.uid(), closed_by_name = v_name, closed_at = now(), expected_by_method = v_expected,
    counted_by_method = v_counted, expected_balance = v_exp, counted_balance = v_cnt, difference = v_cnt - v_exp, notes = nullif(trim(p_note), '')
  where id = v_session;
  return v_session;
end $$;

create or replace function public.refresh_receivable(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.accounts_receivable a set status = case
    when not exists (select 1 from public.receivable_installments i where i.account_receivable_id = a.id and i.paid_amount < i.amount) then 'pago'
    when exists (select 1 from public.receivable_installments i where i.account_receivable_id = a.id and i.paid_amount > 0) then 'parcial'
    else 'pendente' end::public.financial_status
  where a.id = p_id;
$$;

create or replace function public.register_payment(p_clinic uuid, p_patient uuid, p_installment uuid, p_description text, p_lines jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_total numeric := 0; v_line jsonb; v_amount numeric; v_pay uuid; v_ids text := ''; v_inst record; v_patient uuid := p_patient;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  v_session := public.require_open_cash(p_clinic);
  for v_line in select * from jsonb_array_elements(p_lines) loop
    perform public.require_method(v_line->>'method');
    v_amount := round((v_line->>'amount')::numeric, 2);
    if coalesce(v_amount, 0) <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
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
  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := round((v_line->>'amount')::numeric, 2);
    insert into public.payments (clinic_id, patient_id, installment_id, cash_session_id, amount, payment_method, notes, created_by)
    values (p_clinic, v_patient, p_installment, v_session, v_amount, v_line->>'method', p_description, auth.uid()) returning id into v_pay;
    insert into public.cash_movements (clinic_id, cash_session_id, payment_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
    values (p_clinic, v_session, v_pay, 'entrada', 'recebimento', coalesce(nullif(trim(p_description), ''), 'Recebimento'), v_amount, v_line->>'method', auth.uid(), v_name);
    v_ids := v_ids || case when v_ids = '' then '' else ',' end || v_pay;
  end loop;
  return v_ids;
end $$;

create or replace function public.reverse_payment(p_clinic uuid, p_payment uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_pay record; v_account uuid;
begin
  v_name := public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  v_session := public.require_open_cash(p_clinic);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do estorno.'; end if;
  select * into v_pay from public.payments where id = p_payment and clinic_id = p_clinic for update;
  if not found then raise exception 'Pagamento não encontrado.'; end if;
  if v_pay.reversed_at is not null then raise exception 'Este pagamento já foi estornado.'; end if;
  if v_pay.payment_method = 'dinheiro' and v_pay.amount > (public.cash_expected(v_session)->>'dinheiro')::numeric then
    raise exception 'Não há dinheiro suficiente na gaveta para devolver.';
  end if;
  update public.payments set reversed_at = now(), reversed_by = auth.uid(), reversal_reason = trim(p_reason) where id = p_payment;
  if v_pay.installment_id is not null then
    update public.receivable_installments set paid_amount = paid_amount - v_pay.amount,
      status = case when paid_amount - v_pay.amount > 0 then 'parcial' else 'pendente' end::public.financial_status
      where id = v_pay.installment_id returning account_receivable_id into v_account;
    perform public.refresh_receivable(v_account);
  end if;
  insert into public.cash_movements (clinic_id, cash_session_id, payment_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
  values (p_clinic, v_session, p_payment, 'saida', 'estorno', 'Estorno: ' || trim(p_reason), v_pay.amount, v_pay.payment_method, auth.uid(), v_name);
  return p_payment;
end $$;

create or replace function public.pay_payable(p_clinic uuid, p_payable uuid, p_method text, p_from_cash boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_row record;
begin
  v_name := public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  perform public.require_method(p_method);
  if p_from_cash then v_session := public.require_open_cash(p_clinic); end if;
  select * into v_row from public.accounts_payable where id = p_payable and clinic_id = p_clinic for update;
  if not found then raise exception 'Conta não encontrada.'; end if;
  if v_row.paid_at is not null or v_row.status = 'cancelado' then raise exception 'Esta conta já foi paga ou cancelada.'; end if;
  update public.accounts_payable set paid_amount = amount, status = 'pago', paid_at = now(), paid_method = case when p_from_cash then 'dinheiro' else p_method end where id = p_payable;
  if p_from_cash then
    if v_row.amount > (public.cash_expected(v_session)->>'dinheiro')::numeric then raise exception 'Não há dinheiro suficiente na gaveta.'; end if;
    insert into public.cash_movements (clinic_id, cash_session_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
    values (p_clinic, v_session, 'saida', 'conta', v_row.description, v_row.amount, 'dinheiro', auth.uid(), v_name);
  end if;
  return p_payable;
end $$;

create or replace function public.save_budget(p_clinic uuid, p_budget uuid, p_patient uuid, p_provider uuid, p_discount numeric, p_valid_until date, p_notes text, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_budget; v_gross numeric; v_discount numeric := round(coalesce(p_discount, 0), 2);
begin
  perform public.require_role(p_clinic, array['admin','recepcao','dentista']::public.user_role[]);
  if not exists (select 1 from public.patients where id = p_patient and clinic_id = p_clinic) then raise exception 'Paciente não encontrado.'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) x(quantity numeric, unit_price numeric) where coalesce(quantity, 0) <= 0 or coalesce(unit_price, -1) < 0) then
    raise exception 'Confira as quantidades e os valores dos procedimentos.';
  end if;
  select sum(round(quantity * unit_price, 2)) into v_gross from jsonb_to_recordset(p_items) x(quantity numeric, unit_price numeric);
  if v_gross is null then raise exception 'Inclua ao menos um procedimento.'; end if;
  if v_discount < 0 or v_discount > v_gross then raise exception 'O desconto não pode ser maior que o total.'; end if;
  if v_id is null then
    insert into public.budgets (clinic_id, patient_id, provider_id, discount, total, valid_until, notes, created_by)
    values (p_clinic, p_patient, p_provider, v_discount, v_gross - v_discount, p_valid_until, p_notes, auth.uid()) returning id into v_id;
  else
    update public.budgets set provider_id = p_provider, discount = v_discount, total = v_gross - v_discount, valid_until = p_valid_until, notes = p_notes
      where id = v_id and clinic_id = p_clinic and approved_at is null;
    if not found then raise exception 'Orçamento já aprovado não pode ser editado.'; end if;
    delete from public.budget_items where budget_id = v_id;
  end if;
  insert into public.budget_items (clinic_id, budget_id, procedure_id, description, tooth_number, surface, quantity, unit_price, total)
  select p_clinic, v_id, x.procedure_id, x.description, x.tooth_number, x.surface, x.quantity, x.unit_price, round(x.quantity * x.unit_price, 2)
  from jsonb_to_recordset(p_items) x(procedure_id uuid, description text, tooth_number smallint, surface text, quantity numeric, unit_price numeric);
  return v_id;
end $$;

create or replace function public.approve_budget(p_clinic uuid, p_budget uuid, p_items uuid[], p_down numeric, p_installments integer, p_first_due date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_b record; v_gross numeric; v_sel numeric; v_total numeric; v_down numeric := round(coalesce(p_down, 0), 2); v_ar uuid; v_rest bigint; v_base bigint; v_left integer; v_n integer := 1; i integer;
begin
  perform public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  select * into v_b from public.budgets where id = p_budget and clinic_id = p_clinic for update;
  if not found then raise exception 'Orçamento não encontrado.'; end if;
  if v_b.approved_at is not null then raise exception 'Este orçamento já foi aprovado.'; end if;
  if p_installments is null or p_installments not between 1 and 48 then raise exception 'Escolha de 1 a 48 parcelas.'; end if;
  if p_first_due is null then raise exception 'Informe o primeiro vencimento.'; end if;
  select sum(total), sum(total) filter (where id = any(p_items)) into v_gross, v_sel from public.budget_items where budget_id = p_budget;
  if coalesce(v_sel, 0) <= 0 then raise exception 'Escolha ao menos um procedimento.'; end if;
  -- Desconto proporcional ao que foi aprovado.
  v_total := v_sel - round(v_b.discount * v_sel / v_gross, 2);
  if v_down < 0 or v_down > v_total then raise exception 'A entrada não pode ser maior que o total.'; end if;
  update public.budget_items set approved = true where budget_id = p_budget and id = any(p_items);
  update public.budgets set approved_at = now(), status = case when v_sel = v_gross then 'aprovado' else 'parcial' end::public.budget_status where id = p_budget;
  if v_total = 0 then return p_budget; end if;
  insert into public.accounts_receivable (clinic_id, patient_id, budget_id, description, total, created_by)
  values (p_clinic, v_b.patient_id, p_budget, 'Orçamento nº ' || v_b.number, v_total, auth.uid()) returning id into v_ar;
  if v_down > 0 then
    insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount)
    values (p_clinic, v_ar, 1, (now() at time zone 'America/Belem')::date, v_down);
    v_n := 2;
  end if;
  v_rest := round((v_total - v_down) * 100)::bigint;
  v_base := v_rest / p_installments; v_left := (v_rest % p_installments)::integer;
  if v_rest > 0 then
    for i in 0..p_installments - 1 loop
      if v_base + (i < v_left)::int > 0 then
        insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount)
        values (p_clinic, v_ar, v_n + i, (p_first_due + make_interval(months => i))::date, (v_base + (i < v_left)::int) / 100.0);
      end if;
    end loop;
  end if;
  return p_budget;
end $$;

create or replace function public.complete_item(p_clinic uuid, p_item uuid, p_provider uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v record;
begin
  perform public.require_role(p_clinic, array['admin','dentista']::public.user_role[]);
  select i.*, b.patient_id into v from public.budget_items i join public.budgets b on b.id = i.budget_id
    where i.id = p_item and i.clinic_id = p_clinic for update of i;
  if not found then raise exception 'Procedimento não encontrado.'; end if;
  if not v.approved then raise exception 'Este procedimento ainda não foi aprovado.'; end if;
  if v.done_at is not null then raise exception 'Este procedimento já foi concluído.'; end if;
  update public.budget_items set done_at = now(), done_by = p_provider where id = p_item;
  insert into public.medical_records (clinic_id, patient_id, professional_id, provider_id, title, content, procedure_name)
  values (p_clinic, v.patient_id, auth.uid(), p_provider, 'Procedimento realizado',
    coalesce(nullif(trim(p_note), ''), 'Procedimento concluído.'), v.description || coalesce(' (dente ' || v.tooth_number || ')', ''));
  if v.tooth_number is not null then
    insert into public.odontogram_events (clinic_id, patient_id, tooth_number, surface, event_type, status, professional_id)
    values (p_clinic, v.patient_id, v.tooth_number, v.surface, v.description, 'realizado', auth.uid());
  end if;
  return p_item;
end $$;

create or replace function public.stock_move(p_clinic uuid, p_item uuid, p_type text, p_quantity numeric, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_qty numeric;
begin
  perform public.require_role(p_clinic, array['admin','recepcao','dentista']::public.user_role[]);
  select quantity into v_qty from public.stock_items where id = p_item and clinic_id = p_clinic for update;
  if not found then raise exception 'Item não encontrado.'; end if;
  if p_quantity is null or p_quantity < 0 or (p_type <> 'ajuste' and p_quantity = 0) then raise exception 'Informe uma quantidade válida.'; end if;
  if p_type = 'saida' and p_quantity > v_qty then raise exception 'A saída é maior que a quantidade em estoque.'; end if;
  insert into public.stock_movements (clinic_id, stock_item_id, movement_type, quantity, notes, created_by) values (p_clinic, p_item, p_type, p_quantity, p_notes, auth.uid());
  update public.stock_items set quantity = case p_type when 'entrada' then v_qty + p_quantity when 'saida' then v_qty - p_quantity else p_quantity end where id = p_item;
  return p_item;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('require_role','require_open_cash','require_method','cash_expected','refresh_receivable',
      'open_cash','cash_movement','close_cash','register_payment','reverse_payment','pay_payable','save_budget','approve_budget','complete_item','stock_move')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('require_role','require_open_cash','require_method','cash_expected','refresh_receivable') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
