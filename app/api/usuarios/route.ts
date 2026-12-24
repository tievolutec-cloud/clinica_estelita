import { NextResponse, type NextRequest } from "next/server";
import { service } from "@/lib/banco/servidor";
import { BankError } from "@/lib/banco/tipos";
import { person } from "@/lib/sessao";
import { siteUrl } from "@/lib/site";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Cria o acesso ou um novo link de senha. A administração entrega o link; a senha só a própria pessoa conhece. */
export async function POST(req: NextRequest) {
  try {
    if (!req.headers.get("content-type")?.includes("application/json")) return fail("Pedido inválido.");
    const me = await person();
    if (!me) return fail("Só a administração cuida dos acessos.", 403);
    const b = (await req.json()) as { member?: unknown; name?: unknown; email?: unknown; profile?: unknown }, db = service();
    const link = (token: string, type: string) => NextResponse.json({ link: `${siteUrl(req.nextUrl.origin)}/senha#${new URLSearchParams({ token, type })}` });

    if (typeof b.member === "string") {
      const { data: m } = await db.from("clinic_members").select("email").eq("id", b.member).eq("clinic_id", me.clinic).eq("active", true).maybeSingle();
      if (!m?.email) return fail("Usuário não encontrado ou bloqueado.");
      const { data, error } = await db.auth.admin.generateLink({ type: "recovery", email: m.email as string });
      return error ? fail("Não foi possível gerar o link. Tente de novo.", 500) : link(data.properties.hashed_token, "recovery");
    }

    const name = String(b.name ?? "").trim().slice(0, 120), email = String(b.email ?? "").trim().toLowerCase(), profile = String(b.profile ?? "");
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) return fail("Preencha nome e e-mail.");
    const { data: chosen } = await db.from("access_profiles").select("id").eq("id", profile).eq("clinic_id", me.clinic).maybeSingle();
    if (!chosen) return fail("Escolha um perfil.");
    let type: "invite" | "recovery" = "invite", made = await db.auth.admin.generateLink({ type, email, options: { data: { full_name: name } } });
    // O login pode existir sem acesso, se uma tentativa parou no meio.
    if (made.error?.code === "email_exists") made = await db.auth.admin.generateLink({ type: (type = "recovery"), email });
    if (made.error || !made.data.user) return fail("Não foi possível criar o acesso. Confira o e-mail e tente de novo.", 500);
    const user = made.data.user.id, { data: used, error: readError } = await db.from("clinic_members").select("id").eq("user_id", user).limit(1);
    if (readError) throw new Error(readError.message);
    if (used.length) return fail("Este e-mail já tem acesso. Procure na lista, inclusive entre os bloqueados.");
    const { error } = await db.from("clinic_members").insert({ clinic_id: me.clinic, user_id: user, profile_id: profile, name, email });
    if (error) throw new Error(error.message);
    await db.from("profiles").update({ full_name: name }).eq("id", user);
    return link(made.data.properties.hashed_token, type);
  } catch (e) {
    if (e instanceof BankError) return fail(e.message);
    console.error("usuarios", e instanceof Error ? e.message : "erro");
    return fail("Não foi possível criar o acesso agora. Tente de novo.", 500);
  }
}
