-- Dentista lança o que fez; a recepção recebe a cobrança pronta. Execute após 003_operacao_completa.sql.

alter table public.budgets add column origin text not null default 'orcamento' check (origin in ('orcamento','atendimento'));
alter table public.accounts_receivable
  add column origin text not null default 'orcamento' check (origin in ('orcamento','atendimento')),
  add column arranged_at timestamptz;
create index accounts_receivable_queue_idx on public.accounts_receivable(clinic_id, created_at) where origin = 'atendimento' and arranged_at is null;

-- p_done: itens de orçamento já aprovado (já cobrados nas parcelas). p_items: procedimentos novos, que geram cobrança.
create or replace function public.launch_visit(p_clinic uuid, p_patient uuid, p_appointment uuid, p_provider uuid, p_done uuid[], p_items jsonb, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_item record; v_id uuid; v_budget uuid; v_ar uuid; v_total numeric := 0; v_names text := ''; v_today date := (now() at time zone 'America/Belem')::date;
begin
  perform public.require_role(p_clinic, array['admin','dentista']::public.user_role[]);
  if not exists (select 1 from public.patients where id = p_patient and clinic_id = p_clinic) then raise exception 'Paciente não encontrado.'; end if;
  if not exists (select 1 from public.professionals where id = p_provider and clinic_id = p_clinic) then raise exception 'Escolha o profissional.'; end if;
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
    insert into public.budgets (clinic_id, patient_id, provider_id, origin, status, approved_at, created_by)
    values (p_clinic, p_patient, p_provider, 'atendimento', 'aprovado', now(), auth.uid()) returning id into v_budget;
    -- O preço vem sempre da tabela da clínica, nunca da tela.
    for v_item in select x.quantity, x.tooth_number, p.id as procedure_id, p.name, p.price
      from jsonb_to_recordset(p_items) x(procedure_id uuid, tooth_number smallint, quantity numeric)
      left join public.procedures p on p.id = x.procedure_id and p.clinic_id = p_clinic and p.active loop
      if v_item.procedure_id is null then raise exception 'Procedimento não encontrado na tabela de preços.'; end if;
      if coalesce(v_item.quantity, 0) <= 0 then raise exception 'Confira as quantidades.'; end if;
      insert into public.budget_items (clinic_id, budget_id, procedure_id, description, tooth_number, quantity, unit_price, total, approved, done_at, done_by)
      values (p_clinic, v_budget, v_item.procedure_id, v_item.name, v_item.tooth_number, v_item.quantity, v_item.price, round(v_item.quantity * v_item.price, 2), true, now(), p_provider);
      v_total := v_total + round(v_item.quantity * v_item.price, 2);
      v_names := v_names || ', ' || v_item.name || coalesce(' (dente ' || v_item.tooth_number || ')', '');
      if v_item.tooth_number is not null then
        insert into public.odontogram_events (clinic_id, patient_id, tooth_number, event_type, status, professional_id)
        values (p_clinic, p_patient, v_item.tooth_number, v_item.name, 'realizado', auth.uid());
      end if;
    end loop;
    update public.budgets set total = v_total where id = v_budget;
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

-- Recepção combina desconto e parcelas antes de receber qualquer valor.
create or replace function public.arrange_charge(p_clinic uuid, p_account uuid, p_discount numeric, p_installments integer, p_first_due date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v record; v_gross numeric; v_discount numeric := round(coalesce(p_discount, 0), 2); v_cents bigint; i integer;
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
  select sum(total) into v_gross from public.budget_items where budget_id = v.budget_id;
  if v_discount < 0 or v_discount >= v_gross then raise exception 'O desconto precisa ser menor que o total.'; end if;
  v_cents := round((v_gross - v_discount) * 100)::bigint;
  if v_cents < p_installments then raise exception 'O valor é pequeno demais para tantas parcelas.'; end if;
  update public.budgets set discount = v_discount, total = v_gross - v_discount where id = v.budget_id;
  update public.accounts_receivable set total = v_gross - v_discount, arranged_at = now() where id = p_account;
  delete from public.receivable_installments where account_receivable_id = p_account;
  for i in 0..p_installments - 1 loop
    insert into public.receivable_installments (clinic_id, account_receivable_id, installment_number, due_date, amount)
    values (p_clinic, p_account, i + 1, (p_first_due + make_interval(months => i))::date, (v_cents / p_installments + (i < v_cents % p_installments)::int) / 100.0);
  end loop;
  return p_account;
end $$;

create or replace function public.cancel_charge(p_clinic uuid, p_account uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  update public.accounts_receivable set status = 'cancelado', description = description || ' (cancelado: ' || trim(p_reason) || ')'
    where id = p_account and clinic_id = p_clinic and origin = 'atendimento' and status = 'pendente';
  if not found then raise exception 'Esta cobrança já tem pagamento ou foi cancelada.'; end if;
  update public.receivable_installments set status = 'cancelado' where account_receivable_id = p_account;
  return p_account;
end $$;

revoke all on function public.launch_visit(uuid,uuid,uuid,uuid,uuid[],jsonb,text), public.arrange_charge(uuid,uuid,numeric,integer,date), public.cancel_charge(uuid,uuid,text) from public, anon;
grant execute on function public.launch_visit(uuid,uuid,uuid,uuid,uuid[],jsonb,text), public.arrange_charge(uuid,uuid,numeric,integer,date), public.cancel_charge(uuid,uuid,text) to authenticated;
