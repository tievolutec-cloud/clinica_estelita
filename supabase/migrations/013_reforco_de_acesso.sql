-- Fecha o acesso direto às funções internas da base. Execute após 012_usuarios.sql.

-- Funções de gatilho: rodam sozinhas, ninguém precisa chamar pela API.
revoke all on function public.audit_row_change(), public.handle_new_user(), public.prevent_medical_record_delete(), public.touch_updated_at() from public, anon, authenticated;
alter function public.touch_updated_at() set search_path = public;

-- As regras de acesso usam estas duas, mas só para quem entrou no sistema.
revoke all on function public.is_clinic_member(uuid), public.has_clinic_role(uuid, public.user_role[]) from public, anon;
grant execute on function public.is_clinic_member(uuid), public.has_clinic_role(uuid, public.user_role[]) to authenticated, service_role;
