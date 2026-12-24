import Entrada from "@/components/entrada";
import { redirect } from "next/navigation";
import Sistema from "@/components/sistema";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/components/app-context";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!isSupabaseConfigured()) redirect("/demo");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: member }, { data: profile }] = await Promise.all([
    supabase.from("clinic_members").select("clinic_id,profile:access_profiles(id,name,full_access,permissions)").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!member?.profile) return <Entrada title="Acesso ainda não liberado" text="Seu login funciona, mas falta a administração vincular você à clínica." />;
  return <Sistema clinicId={member.clinic_id} profile={member.profile as unknown as Profile} userName={profile?.full_name || user.email || "Usuário"} />;
}
