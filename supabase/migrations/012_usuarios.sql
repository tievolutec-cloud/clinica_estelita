-- Usuários e acessos pela tela de Configurações. Execute após 011_boleto_automatico.sql.

alter table public.clinic_members add column name text, add column email text;
update public.clinic_members m set name = coalesce(p.full_name, u.email), email = u.email from auth.users u left join public.profiles p on p.id = u.id where u.id = m.user_id;

create function public.fill_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is null then select email into new.email from auth.users where id = new.user_id; end if;
  if new.name is null then new.name := coalesce((select full_name from public.profiles where id = new.user_id), new.email); end if;
  return new;
end $$;
revoke all on function public.fill_member() from public, anon, authenticated;
create trigger clinic_members_fill before insert on public.clinic_members for each row execute function public.fill_member();
create trigger clinic_members_audit after insert or update or delete on public.clinic_members for each row execute function public.audit_row_change();

-- Mudança de acesso só pela função abaixo, que impede a clínica de ficar sem administração.
revoke insert, update, delete, truncate on public.clinic_members from anon, authenticated;

create function public.set_member(p_clinic uuid, p_member uuid, p_name text, p_role public.user_role, p_active boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare v public.clinic_members;
begin
  -- Trava a equipe antes de conferir: dois administradores não se removem ao mesmo tempo.
  perform 1 from public.clinic_members where clinic_id = p_clinic order by id for update;
  perform public.require_role(p_clinic, array['admin']::public.user_role[]);
  if coalesce(trim(p_name), '') = '' or p_role is null or p_active is null then raise exception 'Preencha o nome e o perfil.'; end if;
  select * into v from public.clinic_members where id = p_member and clinic_id = p_clinic;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if v.user_id = auth.uid() and (v.role <> p_role or not p_active) then raise exception 'Você não pode mudar o próprio perfil nem bloquear a si mesmo. Peça a outra pessoa da administração.'; end if;
  update public.clinic_members set name = trim(p_name), role = p_role, active = p_active where id = p_member;
  update public.profiles set full_name = trim(p_name) where id = v.user_id;
  return p_member;
end $$;
revoke all on function public.set_member(uuid,uuid,text,public.user_role,boolean) from public, anon, authenticated;
grant execute on function public.set_member(uuid,uuid,text,public.user_role,boolean) to authenticated;
