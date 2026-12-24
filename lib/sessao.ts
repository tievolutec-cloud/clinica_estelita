import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import type { Role } from "./types";

/** Quem é a pessoa e o que ela pode, sempre lido da sessão, nunca do que veio na chamada. */
export async function person(roles: Role[]) {
  if (!isSupabaseConfigured()) return null;
  const db = await createClient(), { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data: m } = await db.from("clinic_members").select("clinic_id,role,name").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle();
  return m && roles.includes(m.role as Role) ? { db, clinic: m.clinic_id as string, role: m.role as Role, name: (m.name as string) || "Usuário" } : null;
}
