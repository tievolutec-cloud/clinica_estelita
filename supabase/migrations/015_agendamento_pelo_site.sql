-- Agendamento feito pelo paciente no site. Execute após 014_perfis_de_acesso.sql.
-- O site só enxerga duas funções: ver horários livres e marcar. Ele não lê nem altera nenhuma tabela.

alter table public.appointments add column origin text not null default 'clinica' check (origin in ('clinica', 'site'));
create index appointments_site_idx on public.appointments(clinic_id, created_at) where origin = 'site';

-- site_slots: quantos pacientes podem ficar no mesmo horário, somando o que a recepção marcou.
alter table public.clinics
  add column site_booking boolean not null default true,
  add column site_slots smallint not null default 1 check (site_slots between 1 and 10);

-- Feriados nacionais, o do Pará (15 de agosto) e a Sexta-feira Santa. Os outros a recepção bloqueia na agenda.
create function public.is_holiday(p_day date) returns boolean
language plpgsql immutable set search_path = '' as $$
declare y integer := extract(year from p_day); a integer; b integer; c integer; h integer; l integer; m integer; v_easter date;
begin
  if to_char(p_day, 'MM-DD') in ('01-01','04-21','05-01','08-15','09-07','10-12','11-02','11-15','11-20','12-25') then return true; end if;
  a := y % 19; b := y / 100; c := y % 100;
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  v_easter := make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
  return p_day = v_easter - 2;
end $$;

-- Horários de 30 em 30 minutos, com 2 horas de antecedência e até 45 dias à frente.
create function public.site_open_slots(p_clinic uuid, p_from date, p_to date) returns setof timestamptz
language sql stable security definer set search_path = '' as $$
  select s.at
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d(day)
  cross join (values (8, 12, false), (14, 18, true)) t(opens, closes, weekdays_only)
  cross join lateral (
    select g at time zone 'America/Belem' as at
    from generate_series(d.day + make_interval(hours => t.opens), d.day + make_interval(hours => t.closes, mins => -30), interval '30 minutes') g
  ) s
  where extract(isodow from d.day) <= case when t.weekdays_only then 5 else 6 end
    and not public.is_holiday(d.day::date)
    and s.at >= now() + interval '2 hours'
    and s.at < now() + interval '45 days'
    and not exists (select 1 from public.schedule_blocks b where b.clinic_id = p_clinic and b.provider_id is null
      and b.starts_at < s.at + interval '30 minutes' and b.ends_at > s.at)
    and (select count(*) from public.appointments a where a.clinic_id = p_clinic and a.status not in ('cancelado', 'faltou')
      and a.starts_at < s.at + interval '30 minutes' and a.ends_at > s.at)
      < (select c.site_slots from public.clinics c where c.id = p_clinic)
  order by s.at
$$;

create function public.site_clinic() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.clinics where active and site_booking order by created_at limit 1
$$;

create function public.site_available(p_from date default null, p_days integer default 14) returns table (starts_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.at from (select greatest(coalesce(p_from, '-infinity'::date), (now() at time zone 'America/Belem')::date) as f) x
  cross join lateral public.site_open_slots(public.site_clinic(), x.f, x.f + least(greatest(p_days, 1), 45) - 1) o(at)
$$;

create function public.site_book(p_starts_at timestamptz, p_name text, p_phone text, p_reason text default null, p_guardian text default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid := public.site_clinic(); v_patient uuid;
  v_name text := trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_guardian text := nullif(trim(regexp_replace(coalesce(p_guardian, ''), '\s+', ' ', 'g')), '');
  v_reason text := nullif(left(trim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')), 120), '');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_day date := (p_starts_at at time zone 'America/Belem')::date;
begin
  if v_clinic is null then raise exception 'O agendamento pelo site está desligado. Fale com a clínica pelo WhatsApp.'; end if;
  if length(v_name) not between 3 and 80 or v_name !~ '[[:alpha:]]{2}' or length(v_guardian) > 80 then raise exception 'Informe o nome completo.'; end if;
  if length(v_phone) in (12, 13) and left(v_phone, 2) = '55' then v_phone := substr(v_phone, 3); end if;
  if v_phone !~ '^[1-9][1-9][0-9]{8,9}$' then raise exception 'Informe o WhatsApp com DDD.'; end if;

  -- Uma marcação por vez: duas pessoas não ficam com a mesma vaga.
  perform pg_advisory_xact_lock(hashtextextended('site_book' || v_clinic::text, 0));
  if p_starts_at is null or not exists (select 1 from public.site_open_slots(v_clinic, v_day, v_day) o(at) where o.at = p_starts_at) then
    raise exception 'Esse horário não está mais livre. Escolha outro.'; end if;
  -- Limites contra marcação em massa.
  if (select count(*) from public.appointments where clinic_id = v_clinic and origin = 'site' and created_at > now() - interval '1 hour') >= 20
    or (select count(*) from public.appointments a join public.patients p on p.id = a.patient_id where a.clinic_id = v_clinic and a.origin = 'site'
      and a.starts_at > now() and a.status in ('agendado', 'confirmado') and regexp_replace(coalesce(p.whatsapp, p.phone, ''), '\D', '', 'g') in (v_phone, '55' || v_phone)) >= 3 then
    raise exception 'Não foi possível marcar pelo site agora. Fale com a clínica pelo WhatsApp.'; end if;

  -- Só reaproveita a ficha quando nome e telefone são os mesmos: famílias dividem o número.
  select id into v_patient from public.patients where clinic_id = v_clinic and active and lower(trim(full_name)) = lower(v_name)
    and (regexp_replace(coalesce(whatsapp, ''), '\D', '', 'g') in (v_phone, '55' || v_phone) or regexp_replace(coalesce(phone, ''), '\D', '', 'g') in (v_phone, '55' || v_phone))
    order by created_at limit 1;
  if v_patient is null then
    v_phone := '(' || left(v_phone, 2) || ') ' || substr(v_phone, 3, length(v_phone) - 6) || '-' || right(v_phone, 4);
    insert into public.patients (clinic_id, full_name, phone, whatsapp, guardian_name, notes)
    values (v_clinic, v_name, v_phone, v_phone, v_guardian, 'Cadastro feito pelo site.') returning id into v_patient;
  end if;

  insert into public.appointments (clinic_id, patient_id, starts_at, ends_at, procedure_name, origin, notes)
  values (v_clinic, v_patient, p_starts_at, p_starts_at + interval '30 minutes', 'Avaliação', 'site',
    'Agendado pelo site.' || coalesce(' Motivo: ' || v_reason || '.', '') || coalesce(' Responsável: ' || v_guardian || '.', ''));
  return p_starts_at;
end $$;

revoke all on function public.is_holiday(date), public.site_open_slots(uuid, date, date), public.site_clinic() from public, anon, authenticated;
revoke all on function public.site_available(date, integer), public.site_book(timestamptz, text, text, text, text) from public, authenticated;
grant execute on function public.site_available(date, integer), public.site_book(timestamptz, text, text, text, text) to anon, service_role;
