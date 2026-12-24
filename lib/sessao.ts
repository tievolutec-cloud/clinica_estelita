import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { allows, type Access, type Permission } from "./permissoes";

/** Quem é a pessoa e o que ela pode, sempre lido da sessão, nunca do que veio na chamada. Sem permissão pedida, exige acesso total. */
export async function person(...any: Permission[]) {
  if (!isSupabaseConfigured()) return null;
  const db = await createClient(), { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data: m } = await db.from("clinic_members").select("clinic_id,name,profile:access_profiles(full_access,permissions)").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle();
  const profile = m?.profile as unknown as Access | undefined;
  return m && profile && allows(profile, ...any) ? { db, clinic: m.clinic_id as string, full: profile.full_access, name: (m.name as string) || "Usuário" } : null;
}
