import { redirect } from "next/navigation";
import Sistema from "@/components/sistema";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!isSupabaseConfigured()) redirect("/demo");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: member }, { data: profile }] = await Promise.all([
    supabase.from("clinic_members").select("clinic_id,role").eq("user_id", user.id).eq("active", true).limit(1).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);
  if (!member) return <main className="login"><section className="card"><h1>Acesso ainda não liberado</h1><p>Seu login funciona, mas falta a administração vincular você à clínica.</p></section></main>;
  return <Sistema clinicId={member.clinic_id} role={member.role as Role} userName={profile?.full_name || user.email || "Usuário"} />;
}
