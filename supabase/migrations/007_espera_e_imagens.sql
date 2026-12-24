-- Lista de espera e imagens clínicas (radiografias, fotos, laudos). Execute após 006_proteses.sql.

create table public.waitlist (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id),
  provider_id uuid references public.professionals(id),
  procedure_name text,
  period text not null default 'qualquer' check (period in ('manha','tarde','qualquer')),
  notes text,
  status text not null default 'esperando' check (status in ('esperando','agendado','desistiu')),
  appointment_id uuid references public.appointments(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create index waitlist_open_idx on public.waitlist(clinic_id, created_at) where status = 'esperando';

create table public.patient_files (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id),
  kind text not null check (trim(kind) <> ''),
  tooth_number smallint,
  notes text,
  taken_at date not null,
  path text not null unique,
  thumb_path text,
  mime text not null,
  archived_at timestamptz,
  archive_reason text,
  created_by uuid default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  -- O arquivo precisa estar na pasta da própria clínica e do próprio paciente.
  check (path like clinic_id::text || '/' || patient_id::text || '/%'),
  check (thumb_path is null or thumb_path like clinic_id::text || '/' || patient_id::text || '/%'),
  check ((archived_at is null) = (archive_reason is null))
);
create index patient_files_patient_idx on public.patient_files(patient_id, taken_at desc);

do $$
declare t text;
begin
  foreach t in array array['waitlist','patient_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;

create policy waitlist_select on public.waitlist for select to authenticated using (public.is_clinic_member(clinic_id));
create policy waitlist_insert on public.waitlist for insert to authenticated
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[])
    and exists (select 1 from public.patients p where p.id = patient_id and p.clinic_id = waitlist.clinic_id));
create policy waitlist_update on public.waitlist for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','recepcao','dentista']::public.user_role[])
    and (appointment_id is null or exists (select 1 from public.appointments a where a.id = appointment_id and a.clinic_id = waitlist.clinic_id)));
grant insert (clinic_id, patient_id, provider_id, procedure_name, period, notes) on public.waitlist to authenticated;
grant update (provider_id, procedure_name, period, notes, status, appointment_id) on public.waitlist to authenticated;

-- Imagem clínica: só administração e dentista, como o prontuário. Não se apaga: arquiva com motivo.
create policy patient_files_select on public.patient_files for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]));
create policy patient_files_insert on public.patient_files for insert to authenticated
  with check (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[])
    and exists (select 1 from public.patients p where p.id = patient_id and p.clinic_id = patient_files.clinic_id));
create policy patient_files_update on public.patient_files for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin','dentista']::public.user_role[]));
grant insert (clinic_id, patient_id, kind, tooth_number, notes, taken_at, path, thumb_path, mime) on public.patient_files to authenticated;
grant update (archived_at, archive_reason) on public.patient_files to authenticated;

drop policy if exists clinical_files_member_insert on storage.objects;
create policy clinical_files_clinical_insert on storage.objects for insert to authenticated
with check (bucket_id = 'clinical-files' and exists (
  select 1 from public.clinic_members cm where cm.user_id = auth.uid() and cm.active
    and cm.role in ('admin','dentista') and cm.clinic_id::text = split_part(name, '/', 1)));
update storage.buckets set public = false, file_size_limit = 20971520,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf'] where id = 'clinical-files';
