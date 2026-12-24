-- Boleto automático pelo banco escolhido em Configurações. Execute após 010_convenios.sql.

alter table public.clinics
  add column boleto_provider text check (boleto_provider in ('inter','bradesco','asaas')),
  -- Multa de até 2% (Código de Defesa do Consumidor, art. 52, § 1º) e juros ao mês.
  add column boleto_fine numeric(5,2) not null default 0 check (boleto_fine between 0 and 2),
  add column boleto_interest numeric(5,2) not null default 0 check (boleto_interest between 0 and 1),
  add column boleto_days smallint not null default 30 check (boleto_days between 0 and 60);

-- Situação de cada banco, sem nenhuma chave. Só o servidor grava.
create table public.bank_connections (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  provider text not null check (provider in ('inter','bradesco','asaas')),
  sandbox boolean not null default true,
  settings jsonb not null default '{}'::jsonb,
  status text not null default 'erro' check (status in ('ok','erro','aguardando')),
  message text,
  webhook_on boolean not null default false,
  cert_expires_on date,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (clinic_id, provider)
);
-- Chaves cifradas pelo servidor. Nenhum usuário lê ou grava esta tabela, nem a administração.
create table public.bank_secrets (
  connection_id uuid primary key references public.bank_connections(id) on delete cascade,
  secret text not null,
  webhook_hash text not null
);

create table public.bank_charges (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  number bigint generated always as identity,
  installment_id uuid not null references public.receivable_installments(id),
  provider text not null,
  sandbox boolean not null default false,
  external_id text,
  amount numeric(12,2) not null check (amount > 0),
  due_date date not null,
  status text not null default 'emitindo' check (status in ('emitindo','aberto','pago','cancelado','erro')),
  line text,
  pix_code text,
  message text,
  received numeric(12,2),
  fee numeric(12,2) not null default 0,
  paid_on date,
  -- Pago no banco quando a parcela já estava quitada ou cancelada: alguém precisa devolver.
  must_refund boolean not null default false,
  checked_at timestamptz,
  created_by_name text,
  created_at timestamptz not null default now()
);
-- Nunca dois boletos vivos para a mesma parcela.
create unique index bank_charges_live_idx on public.bank_charges(installment_id) where status in ('emitindo','aberto');
create index bank_charges_clinic_idx on public.bank_charges(clinic_id, status);

alter table public.bank_connections enable row level security;
alter table public.bank_secrets enable row level security;
alter table public.bank_charges enable row level security;
revoke all on public.bank_connections, public.bank_secrets, public.bank_charges from anon, authenticated;
grant select on public.bank_connections, public.bank_charges to authenticated;
grant all on public.bank_connections, public.bank_secrets, public.bank_charges to service_role;
create policy bank_connections_select on public.bank_connections for select to authenticated using (public.has_clinic_role(clinic_id, array['admin','recepcao','financeiro','gestor']::public.user_role[]));
create policy bank_charges_select on public.bank_charges for select to authenticated using (public.has_clinic_role(clinic_id, array['admin','recepcao','financeiro','gestor']::public.user_role[]));
create trigger bank_connections_audit after insert or update or delete on public.bank_connections for each row execute function public.audit_row_change();
create trigger bank_charges_audit after insert or update or delete on public.bank_charges for each row execute function public.audit_row_change();

-- Reserva o boleto antes de falar com o banco. Se a resposta se perder, a mesma reserva é usada de novo e nada sai em dobro.
create function public.start_bank_charge(p_clinic uuid, p_installment uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_inst record; v_conn public.bank_connections; v_id uuid; v_status text; v_seen timestamptz;
begin
  v_name := public.require_role(p_clinic, array['admin','recepcao','financeiro']::public.user_role[]);
  select * into v_inst from public.receivable_installments where id = p_installment and clinic_id = p_clinic for update;
  if not found or v_inst.status = 'cancelado' then raise exception 'Parcela não encontrada ou cancelada.'; end if;
  if v_inst.paid_amount >= v_inst.amount then raise exception 'Esta parcela já está paga.'; end if;
  select id, status, coalesce(checked_at, created_at) into v_id, v_status, v_seen from public.bank_charges where installment_id = p_installment and status in ('emitindo','aberto');
  if v_status = 'aberto' then raise exception 'Esta parcela já tem boleto.'; end if;
  if v_id is not null then
    -- Dois cliques seguidos não viram dois pedidos ao banco.
    if v_seen > now() - interval '30 seconds' then raise exception 'O boleto está sendo emitido. Aguarde alguns segundos.'; end if;
    update public.bank_charges set checked_at = now() where id = v_id;
    return v_id;
  end if;
  if v_inst.due_date < (now() at time zone 'America/Belem')::date then raise exception 'A parcela já venceu. Cobre por PIX ou receba no caixa.'; end if;
  select b.* into v_conn from public.bank_connections b join public.clinics c on c.id = b.clinic_id and c.boleto_provider = b.provider where b.clinic_id = p_clinic;
  if not found then raise exception 'Escolha o banco em Configurações, Boletos.'; end if;
  if v_conn.status <> 'ok' then raise exception 'A conexão com o banco ainda não está pronta. Confira em Configurações, Boletos.'; end if;
  insert into public.bank_charges (clinic_id, installment_id, provider, sandbox, amount, due_date, created_by_name)
  values (p_clinic, p_installment, v_conn.provider, v_conn.sandbox, v_inst.amount - v_inst.paid_amount, v_inst.due_date, v_name) returning id into v_id;
  return v_id;
end $$;

-- Daqui para baixo só o servidor chama, sempre depois de consultar o banco.
create function public.update_bank_charge(p_charge uuid, p_status text, p_external text, p_line text, p_pix text, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare v public.bank_charges;
begin
  select * into v from public.bank_charges where id = p_charge for update;
  if not found or v.status not in ('emitindo','aberto') then return; end if;
  update public.bank_charges set status = p_status, external_id = coalesce(p_external, external_id), line = coalesce(p_line, line), pix_code = coalesce(p_pix, pix_code), message = p_message, checked_at = now() where id = p_charge;
  if p_status = 'aberto' and p_line is not null and not v.sandbox then update public.receivable_installments set boleto = p_line where id = v.installment_id; end if;
  if p_status in ('cancelado','erro') then update public.receivable_installments set boleto = null where id = v.installment_id and boleto = v.line; end if;
end $$;

-- Baixa do boleto pago. Não passa pelo caixa da recepção, porque o dinheiro caiu no banco.
create function public.settle_bank_charge(p_charge uuid, p_received numeric, p_fee numeric, p_paid_on date) returns boolean
language plpgsql security definer set search_path = public as $$
declare v public.bank_charges; v_inst record; v_open numeric; v_apply numeric; v_extra numeric; v_clinic public.clinics; v_invoice uuid; v_at timestamptz;
begin
  if coalesce(p_received, 0) <= 0 or p_paid_on is null then raise exception 'Pagamento sem valor ou data.'; end if;
  select * into v from public.bank_charges where id = p_charge for update;
  if not found or v.status = 'pago' then return false; end if;
  select i.*, a.patient_id, a.description into v_inst from public.receivable_installments i join public.accounts_receivable a on a.id = i.account_receivable_id where i.id = v.installment_id for update of i;
  v_open := case when v_inst.status = 'cancelado' then 0 else v_inst.amount - v_inst.paid_amount end;
  v_apply := least(v_open, p_received);
  -- O que passou do valor do boleto é multa e juros. Se a parcela já estava quitada, é para devolver.
  v_extra := case when v_open >= v.amount then p_received - v_apply else 0 end;
  update public.bank_charges set status = 'pago', received = p_received, fee = coalesce(p_fee, 0), paid_on = p_paid_on, must_refund = v_open < v.amount, message = null, checked_at = now() where id = p_charge;
  -- Boleto de ambiente de testes nunca baixa mensalidade de verdade.
  if v.sandbox or v_apply <= 0 then return true; end if;
  update public.receivable_installments set paid_amount = paid_amount + v_apply, status = case when paid_amount + v_apply >= amount then 'pago' else 'parcial' end::public.financial_status where id = v.installment_id;
  perform public.refresh_receivable(v_inst.account_receivable_id);
  select * into v_clinic from public.clinics where id = v.clinic_id;
  if v_clinic.use_invoices and v_clinic.invoice_auto then
    v_invoice := public.new_invoice(v.clinic_id, v_inst.patient_id, null, null, v_inst.description, v_apply + v_extra, 'Baixa automática');
  end if;
  v_at := (p_paid_on + time '12:00') at time zone 'America/Belem';
  insert into public.payments (clinic_id, patient_id, installment_id, amount, payment_method, notes, paid_at, fee_amount, invoice_id)
  values (v.clinic_id, v_inst.patient_id, v.installment_id, v_apply, 'boleto', v_inst.description, v_at, coalesce(p_fee, 0), v_invoice);
  if v_extra > 0 then
    insert into public.payments (clinic_id, patient_id, amount, payment_method, notes, paid_at, invoice_id)
    values (v.clinic_id, v_inst.patient_id, v_extra, 'boleto', 'Multa e juros, ' || v_inst.description, v_at, v_invoice);
  end if;
  return true;
end $$;

-- A devolução é feita fora do sistema; aqui só se registra que foi resolvida.
create function public.resolve_refund(p_clinic uuid, p_charge uuid, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  if coalesce(trim(p_note), '') = '' then raise exception 'Informe como foi resolvido.'; end if;
  update public.bank_charges set must_refund = false, message = trim(p_note) where id = p_charge and clinic_id = p_clinic and must_refund;
  if not found then raise exception 'Boleto não encontrado.'; end if;
  return p_charge;
end $$;

-- Estorno de boleto não mexe no caixa: o dinheiro nunca passou por ele.
create or replace function public.reverse_payment(p_clinic uuid, p_payment uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text; v_session uuid; v_pay record; v_account uuid;
begin
  v_name := public.require_role(p_clinic, array['admin','financeiro']::public.user_role[]);
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do estorno.'; end if;
  select * into v_pay from public.payments where id = p_payment and clinic_id = p_clinic;
  if not found then raise exception 'Pagamento não encontrado.'; end if;
  if v_pay.cash_session_id is not null then v_session := public.require_open_cash(p_clinic); end if;
  select * into v_pay from public.payments where id = p_payment for update;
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
  if v_session is not null then
    insert into public.cash_movements (clinic_id, cash_session_id, payment_id, movement_type, category, description, amount, payment_method, created_by, created_by_name)
    values (p_clinic, v_session, p_payment, 'saida', 'estorno', 'Estorno: ' || trim(p_reason), v_pay.amount, v_pay.payment_method, auth.uid(), v_name);
  end if;
  return p_payment;
end $$;

revoke all on function public.start_bank_charge(uuid,uuid), public.resolve_refund(uuid,uuid,text), public.update_bank_charge(uuid,text,text,text,text,text), public.settle_bank_charge(uuid,numeric,numeric,date) from public, anon, authenticated;
grant execute on function public.start_bank_charge(uuid,uuid), public.resolve_refund(uuid,uuid,text) to authenticated;
grant execute on function public.update_bank_charge(uuid,text,text,text,text,text), public.settle_bank_charge(uuid,numeric,numeric,date) to service_role;
