-- Perfis de acesso editáveis pela tela. Execute após 013_reforco_de_acesso.sql.
-- Antes, cada regra citava perfis fixos (recepção, dentista...). Agora cada regra pede uma permissão, e a clínica decide quem tem qual.

create function public.known_permissions() returns text[] language sql immutable set search_path = public as $$
  select array['agenda.ver','agenda.editar','agenda.lancar','pacientes.ver','pacientes.editar','prontuario.ver','prontuario.editar','proteses.ver','proteses.editar','contatos.ver','contatos.espera','orcamentos.ver','orcamentos.editar','orcamentos.aprovar','caixa.ver','caixa.abrir','caixa.receber','caixa.desconto','caixa.retirar','caixa.estornar','convenios.ver','convenios.associados','convenios.mensalidades','convenios.guias','convenios.receber','notas.ver','notas.editar','contas.ver','contas.editar','contas.comissoes','estoque.ver','estoque.usar','estoque.editar','estoque.patrimonio','relatorios.ver','config.precos','config.profissionais','config.comissoes','config.clinica']
$$;

create table public.access_profiles (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  description text check (length(description) <= 200),
  full_access boolean not null default false,
  permissions text[] not null default '{}' check (permissions <@ public.known_permissions()),
  created_at timestamptz not null default clock_timestamp(), -- mantém a ordem dos perfis criados juntos
  unique (clinic_id, id)
);
create unique index access_profiles_name on public.access_profiles (clinic_id, lower(name));
create unique index access_profiles_full on public.access_profiles (clinic_id) where full_access;
create trigger access_profiles_audit after insert or update or delete on public.access_profiles for each row execute function public.audit_row_change();

-- Toda clínica começa com cinco perfis. Só o de acesso total é fixo.
create function public.seed_profiles(p_clinic uuid) returns void language sql security definer set search_path = public as $$
  insert into public.access_profiles (clinic_id, name, description, full_access, permissions) values
    (p_clinic, 'Administração', 'Vê e altera tudo, inclusive perfis e usuários.', true, '{}'),
    (p_clinic, 'Recepção', 'Agenda, pacientes, caixa, convênios e estoque. Não abre o prontuário.', false, array['agenda.ver','agenda.editar','pacientes.ver','pacientes.editar','proteses.ver','proteses.editar','contatos.ver','contatos.espera','orcamentos.ver','orcamentos.editar','orcamentos.aprovar','caixa.ver','caixa.abrir','caixa.receber','caixa.desconto','caixa.retirar','convenios.ver','convenios.associados','convenios.mensalidades','convenios.guias','notas.ver','notas.editar','estoque.ver','estoque.editar']),
    (p_clinic, 'Dentista', 'Agenda, fichas, prontuário e lançamento do atendimento. Não abre o caixa.', false, array['agenda.ver','agenda.editar','agenda.lancar','pacientes.ver','pacientes.editar','prontuario.ver','prontuario.editar','proteses.ver','proteses.editar','orcamentos.ver','orcamentos.editar','estoque.ver','estoque.usar']),
    (p_clinic, 'Financeiro', 'Caixa, contas, notas, convênios e relatórios.', false, array['pacientes.ver','caixa.ver','caixa.abrir','caixa.receber','caixa.desconto','caixa.retirar','caixa.estornar','convenios.ver','convenios.mensalidades','convenios.guias','convenios.receber','notas.ver','notas.editar','contas.ver','contas.editar','contas.comissoes','relatorios.ver']),
    (p_clinic, 'Gestão', 'Consulta agenda, dinheiro e relatórios, sem lançar.', false, array['agenda.ver','pacientes.ver','proteses.ver','contatos.ver','orcamentos.ver','caixa.ver','convenios.ver','notas.ver','contas.ver','estoque.ver','relatorios.ver'])
$$;
create function public.new_clinic_profiles() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_profiles(new.id);
  return new;
end $$;
create trigger clinics_profiles after insert on public.clinics for each row execute function public.new_clinic_profiles();
select public.seed_profiles(id) from public.clinics;

alter table public.clinic_members add column profile_id uuid;
update public.clinic_members m set profile_id = p.id from public.access_profiles p
where p.clinic_id = m.clinic_id and p.name = case m.role when 'admin' then 'Administração' when 'recepcao' then 'Recepção' when 'dentista' then 'Dentista' when 'financeiro' then 'Financeiro' when 'gestor' then 'Gestão' end;
alter table public.clinic_members alter column profile_id set not null, alter column role drop not null,
  add constraint clinic_members_profile foreign key (clinic_id, profile_id) references public.access_profiles (clinic_id, id);
comment on column public.clinic_members.role is 'Obsoleta desde a migração 014. O acesso vem de profile_id.';

create function public.has_permission(p_clinic uuid, variadic p_any text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clinic_members m join public.access_profiles p on p.id = m.profile_id
    where m.clinic_id = p_clinic and m.user_id = auth.uid() and m.active and (p.full_access or p.permissions && p_any));
$$;
-- Perfis e usuários: só quem tem acesso total, senão alguém poderia dar mais permissão a si mesmo.
create function public.has_full_access(p_clinic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clinic_members m join public.access_profiles p on p.id = m.profile_id
    where m.clinic_id = p_clinic and m.user_id = auth.uid() and m.active and p.full_access);
$$;
create function public.require_permission(p_clinic uuid, variadic p_any text[]) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_permission(p_clinic, variadic p_any) then raise exception 'Seu perfil não tem permissão para esta ação.'; end if;
  return (select coalesce(full_name, 'Usuário') from public.profiles where id = auth.uid());
end $$;
revoke all on function public.known_permissions(), public.seed_profiles(uuid), public.new_clinic_profiles(), public.has_permission(uuid,text[]), public.has_full_access(uuid), public.require_permission(uuid,text[]) from public, anon, authenticated;
grant execute on function public.has_permission(uuid,text[]), public.has_full_access(uuid) to authenticated, service_role;
grant execute on function public.known_permissions() to service_role;

alter table public.access_profiles enable row level security;
revoke all on public.access_profiles from anon, authenticated;
grant select on public.access_profiles to authenticated;
create policy access_profiles_select on public.access_profiles for select to authenticated using (public.is_clinic_member(clinic_id));

-- Troca, em cada regra de linha, a lista de perfis fixos pela permissão. Para se alguma regra não for a esperada.
do $$
declare r record; p record; v_from text := '(public\.)?(has_clinic_role\((\w+), ARRAY\[[^\]]*\]\)|is_clinic_member\((\w+)\))'; v_to text; v_sql text;
begin
  perform set_config('search_path', 'public', true);
  for r in select * from (values
    ('patients', 'patients_member_select', '''agenda.ver'',''pacientes.ver'',''proteses.ver'',''contatos.ver'',''orcamentos.ver'',''caixa.ver'',''convenios.ver'',''notas.ver'',''contas.ver'',''relatorios.ver'''),
    ('patients', 'patients_operational_write', '''pacientes.editar'',''prontuario.editar'''),
    ('appointments', 'appointments_member_select', '''agenda.ver'',''pacientes.ver'',''proteses.ver'',''contatos.ver'',''caixa.ver'',''relatorios.ver'''),
    ('appointments', 'appointments_operational_write', '''agenda.editar'''),
    ('schedule_blocks', 'schedule_blocks_select', '''agenda.ver'''),
    ('schedule_blocks', 'schedule_blocks_write', '''agenda.editar'''),
    ('waitlist', 'waitlist_select', '''agenda.ver'',''contatos.ver'''),
    ('waitlist', 'waitlist_insert', '''contatos.espera'''),
    ('waitlist', 'waitlist_update', '''contatos.espera'''),
    ('anamneses', 'anamneses_clinical_select', '''prontuario.ver'''),
    ('anamneses', 'anamneses_clinical_write', '''prontuario.editar'''),
    ('odontogram_events', 'odontogram_events_clinical_select', '''prontuario.ver'''),
    ('odontogram_events', 'odontogram_clinical_write', '''prontuario.editar'''),
    ('medical_records', 'medical_records_clinical_select', '''prontuario.ver'''),
    ('medical_records', 'medical_records_insert', '''prontuario.editar'''),
    ('patient_documents', 'patient_documents_select', '''prontuario.ver'''),
    ('patient_documents', 'patient_documents_insert', '''prontuario.editar'''),
    ('treatment_plans', 'treatment_plans_member_select', '''prontuario.ver'''),
    ('treatment_plans', 'treatment_plans_clinical_write', '''prontuario.editar'''),
    ('treatment_plan_items', 'treatment_plan_items_member_select', '''prontuario.ver'''),
    ('treatment_plan_items', 'treatment_plan_items_clinical_write', '''prontuario.editar'''),
    ('patient_files', 'patient_files_select', '''prontuario.ver'''),
    ('patient_files', 'patient_files_insert', '''prontuario.editar'''),
    ('patient_files', 'patient_files_update', '''prontuario.editar'''),
    ('prosthetics', 'prosthetics_select', '''proteses.ver'''),
    ('prosthetics', 'prosthetics_insert', '''proteses.editar'''),
    ('prosthetics', 'prosthetics_update', '''proteses.editar'''),
    ('prosthetic_events', 'prosthetic_events_select', '''proteses.ver'''),
    ('budgets', 'budgets_member_select', '''orcamentos.ver'',''agenda.lancar'',''pacientes.ver'',''caixa.ver'',''convenios.ver'',''contas.ver'',''relatorios.ver'''),
    ('budgets', 'budgets_status_update', '''orcamentos.editar'''),
    ('budget_items', 'budget_items_member_select', '''orcamentos.ver'',''agenda.lancar'',''pacientes.ver'',''caixa.ver'',''convenios.ver'',''contas.ver'',''relatorios.ver'''),
    ('accounts_receivable', 'ar_member_select', '''orcamentos.ver'',''agenda.lancar'',''pacientes.ver'',''caixa.ver'',''convenios.ver'',''contas.ver'',''relatorios.ver'''),
    ('receivable_installments', 'installments_member_select', '''orcamentos.ver'',''agenda.lancar'',''pacientes.ver'',''caixa.ver'',''convenios.ver'',''contas.ver'',''relatorios.ver'''),
    ('cash_sessions', 'cash_select', '''caixa.ver'',''contas.ver'',''relatorios.ver'''),
    ('cash_movements', 'movements_select', '''caixa.ver'',''contas.ver'',''relatorios.ver'''),
    ('payments', 'payments_select', '''caixa.ver'',''convenios.ver'',''notas.ver'',''contas.ver'',''relatorios.ver'''),
    ('invoices', 'invoices_select', '''notas.ver'''),
    ('card_fees', 'card_fees_select', '''caixa.ver'',''contas.ver'',''config.clinica'''),
    ('card_fees', 'card_fees_insert', '''config.clinica'''),
    ('accounts_payable', 'ap_financial_select', '''contas.ver'',''relatorios.ver'''),
    ('accounts_payable', 'ap_insert', '''contas.editar'''),
    ('accounts_payable', 'ap_update', '''contas.editar'''),
    ('commission_payout_items', 'commission_payout_items_select', '''contas.ver'''),
    ('commission_payouts', 'commission_payouts_select', '''contas.ver'''),
    ('commissions', 'commissions_select', '''contas.ver'''),
    ('commission_rules', 'commission_rules_select', '''contas.ver'',''config.comissoes'''),
    ('commission_rules', 'commission_rules_insert', '''config.comissoes'''),
    ('commission_rules', 'commission_rules_update', '''config.comissoes'''),
    ('memberships', 'memberships_select', '''convenios.ver'',''pacientes.ver'',''agenda.ver'',''orcamentos.ver'',''caixa.ver'''),
    ('membership_people', 'membership_people_select', '''convenios.ver'',''pacientes.ver'',''agenda.ver'',''orcamentos.ver'',''caixa.ver'''),
    ('health_plans', 'health_plans_insert', '''config.clinica'''),
    ('health_plans', 'health_plans_update', '''config.clinica'''),
    ('plan_prices', 'plan_prices_insert', '''config.clinica'''),
    ('plan_prices', 'plan_prices_update', '''config.clinica'''),
    ('plan_claims', 'plan_claims_select', '''convenios.ver'',''relatorios.ver'''),
    ('plan_claim_events', 'plan_claim_events_select', '''convenios.ver'',''relatorios.ver'''),
    ('bank_connections', 'bank_connections_select', '''convenios.ver'',''config.clinica'''),
    ('bank_charges', 'bank_charges_select', '''convenios.ver'''),
    ('stock_items', 'stock_items_select', '''estoque.ver'''),
    ('stock_balances', 'stock_balances_select', '''estoque.ver'''),
    ('stock_locations', 'stock_locations_select', '''estoque.ver'''),
    ('stock_movements', 'stock_movements_select', '''estoque.ver'''),
    ('assets', 'assets_select', '''estoque.ver'''),
    ('asset_events', 'asset_events_select', '''estoque.ver'''),
    ('stock_items', 'stock_items_insert', '''estoque.editar'''),
    ('stock_items', 'stock_items_update', '''estoque.editar'''),
    ('stock_locations', 'stock_locations_insert', '''estoque.patrimonio'''),
    ('stock_locations', 'stock_locations_update', '''estoque.patrimonio'''),
    ('assets', 'assets_insert', '''estoque.patrimonio'''),
    ('assets', 'assets_update', '''estoque.patrimonio'''),
    ('procedures', 'procedures_write', '''config.precos'''),
    ('professionals', 'professionals_write', '''config.profissionais'''),
    ('clinics', 'clinics_admin_update', '''config.clinica''')
  ) as v(tab, pol, perms) loop
    select qual, with_check into p from pg_policies where schemaname = 'public' and tablename = r.tab and policyname = r.pol;
    if not found or coalesce(p.qual, p.with_check) !~ v_from then raise exception 'Regra inesperada: % em %', r.pol, r.tab; end if;
    v_to := 'public.has_permission(\3\4, ' || r.perms || ')';
    v_sql := format('alter policy %I on public.%I', r.pol, r.tab);
    if p.qual is not null then v_sql := v_sql || ' using (' || regexp_replace(p.qual, v_from, v_to, 'g') || ')'; end if;
    if p.with_check is not null then v_sql := v_sql || ' with check (' || regexp_replace(p.with_check, v_from, v_to, 'g') || ')'; end if;
    execute v_sql;
  end loop;
end $$;

alter policy audit_admin_select on public.audit_logs using (public.has_full_access(clinic_id));
drop policy clinic_members_admin_write on public.clinic_members;
alter policy clinic_members_member_select on public.clinic_members using (user_id = auth.uid() or public.has_full_access(clinic_id));
alter policy clinical_files_clinical_read on storage.objects using (bucket_id = 'clinical-files' and exists (
  select 1 from public.clinic_members cm where cm.user_id = auth.uid() and cm.clinic_id::text = split_part(objects.name, '/', 1) and public.has_permission(cm.clinic_id, 'prontuario.ver')));
alter policy clinical_files_clinical_insert on storage.objects with check (bucket_id = 'clinical-files' and exists (
  select 1 from public.clinic_members cm where cm.user_id = auth.uid() and cm.clinic_id::text = split_part(objects.name, '/', 1) and public.has_permission(cm.clinic_id, 'prontuario.editar')));

-- O mesmo dentro das funções: só a linha que confere o acesso muda.
do $$
declare r record; v_old text; v_new text;
begin
  for r in select * from (values
    ('save_budget', '''orcamentos.editar'''),
    ('approve_budget', '''orcamentos.aprovar'''),
    ('complete_item', '''agenda.lancar'''),
    ('launch_visit', '''agenda.lancar'''),
    ('open_cash', '''caixa.abrir'''),
    ('close_cash', '''caixa.abrir'''),
    ('cash_movement', '''caixa.retirar'''),
    ('register_payment', '''caixa.receber'''),
    ('arrange_charge', '''caixa.desconto'''),
    ('cancel_charge', '''caixa.estornar'''),
    ('reverse_payment', '''caixa.estornar'''),
    ('resolve_refund', '''caixa.estornar'''),
    ('pay_payable', '''contas.editar'''),
    ('close_commission', '''contas.comissoes'''),
    ('prosthetic_action', '''proteses.editar'''),
    ('asset_action', '''estoque.patrimonio'''),
    ('save_membership', '''convenios.associados'''),
    ('cancel_membership', '''convenios.associados'''),
    ('set_boleto', '''convenios.mensalidades'''),
    ('start_bank_charge', '''convenios.mensalidades'''),
    ('generate_dues', '''convenios.mensalidades'''),
    ('request_invoice', '''notas.editar'''),
    ('invoice_action', '''notas.editar'''),
    ('stock_move', '''estoque.editar'',''estoque.usar'''),
    ('claim_action', 'case when p_action = ''enviar'' then ''convenios.guias'' else ''convenios.receber'' end')
  ) as v(fn, perms) loop
    select pg_get_functiondef(oid) into strict v_old from pg_proc where pronamespace = 'public'::regnamespace and proname = r.fn;
    v_new := regexp_replace(v_old, 'public\.require_role\(p_clinic, [^\n]*::public\.user_role\[\]\);', 'public.require_permission(p_clinic, ' || r.perms || ');');
    if r.fn = 'stock_move' then v_new := regexp_replace(v_new, 'public\.has_clinic_role\(p_clinic, array\[[^\]]*\]::public\.user_role\[\]\)', 'public.has_permission(p_clinic, ''estoque.editar'')');
      v_new := replace(v_new, 'O dentista registra só', 'Seu perfil registra só'); end if;
    if v_new = v_old then raise exception 'Função inesperada: %', r.fn; end if;
    execute v_new;
  end loop;
end $$;

drop function public.set_member(uuid,uuid,text,public.user_role,boolean);
create function public.set_member(p_clinic uuid, p_member uuid, p_name text, p_profile uuid, p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.clinic_members;
begin
  -- Trava a equipe antes de conferir: dois administradores não se removem ao mesmo tempo.
  perform 1 from public.clinic_members where clinic_id = p_clinic order by id for update;
  if not public.has_full_access(p_clinic) then raise exception 'Seu perfil não tem permissão para esta ação.'; end if;
  if coalesce(trim(p_name), '') = '' or p_active is null then raise exception 'Preencha o nome e o perfil.'; end if;
  if not exists (select 1 from public.access_profiles where id = p_profile and clinic_id = p_clinic) then raise exception 'Escolha um perfil.'; end if;
  select * into v from public.clinic_members where id = p_member and clinic_id = p_clinic;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if v.user_id = auth.uid() and (v.profile_id <> p_profile or not p_active) then raise exception 'Você não pode mudar o próprio perfil nem bloquear a si mesmo. Peça a outra pessoa da administração.'; end if;
  update public.clinic_members set name = trim(p_name), profile_id = p_profile, active = p_active where id = p_member;
  update public.profiles set full_name = trim(p_name) where id = v.user_id;
  return p_member;
end $$;

create function public.save_profile(p_clinic uuid, p_profile uuid, p_name text, p_description text, p_permissions text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_list text[];
begin
  if not public.has_full_access(p_clinic) then raise exception 'Seu perfil não tem permissão para esta ação.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Dê um nome ao perfil.'; end if;
  if p_permissions is null or not p_permissions <@ public.known_permissions() then raise exception 'Permissão desconhecida. Atualize a página e tente de novo.'; end if;
  if exists (select 1 from public.access_profiles where clinic_id = p_clinic and lower(name) = lower(trim(p_name)) and id is distinct from p_profile) then raise exception 'Já existe um perfil com este nome.'; end if;
  -- Quem altera precisa ver, e o prontuário fica dentro da ficha.
  v_list := p_permissions || array(select split_part(x, '.', 1) || '.ver' from unnest(p_permissions) x);
  if v_list && array['prontuario.ver'] then v_list := v_list || 'pacientes.ver'::text; end if;
  v_list := array(select k from unnest(public.known_permissions()) with ordinality u(k, n) where k = any(v_list) order by n);
  if p_profile is null then
    insert into public.access_profiles (clinic_id, name, description, permissions) values (p_clinic, trim(p_name), nullif(trim(p_description), ''), v_list) returning id into v_id;
  else
    update public.access_profiles set name = trim(p_name), description = nullif(trim(p_description), ''), permissions = v_list
      where id = p_profile and clinic_id = p_clinic and not full_access returning id into v_id;
    if v_id is null then raise exception 'Este perfil não pode ser alterado.'; end if;
  end if;
  return v_id;
end $$;

create function public.delete_profile(p_clinic uuid, p_profile uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.has_full_access(p_clinic) then raise exception 'Seu perfil não tem permissão para esta ação.'; end if;
  if exists (select 1 from public.clinic_members where clinic_id = p_clinic and profile_id = p_profile) then raise exception 'Há usuários neste perfil. Mude o perfil deles antes de excluir.'; end if;
  delete from public.access_profiles where id = p_profile and clinic_id = p_clinic and not full_access returning id into v_id;
  if v_id is null then raise exception 'Este perfil não pode ser excluído.'; end if;
  return v_id;
end $$;
revoke all on function public.set_member(uuid,uuid,text,uuid,boolean), public.save_profile(uuid,uuid,text,text,text[]), public.delete_profile(uuid,uuid) from public, anon, authenticated;
grant execute on function public.set_member(uuid,uuid,text,uuid,boolean), public.save_profile(uuid,uuid,text,text,text[]), public.delete_profile(uuid,uuid) to authenticated;

-- Só passa daqui se nada mais usar os perfis fixos: o banco recusa apagar função ainda citada em regra.
do $$
declare v text;
begin
  select string_agg(proname, ', ') into v from pg_proc where pronamespace = 'public'::regnamespace and proname not in ('require_role', 'has_clinic_role') and prosrc ~ 'require_role|has_clinic_role';
  if v is not null then raise exception 'Funções ainda com perfil fixo: %', v; end if;
end $$;
drop function public.require_role(uuid,public.user_role[]);
drop function public.has_clinic_role(uuid,public.user_role[]);
