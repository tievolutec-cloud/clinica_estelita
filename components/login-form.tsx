"use client";

import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function LoginForm() {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMessage("");
    try {
      const { error } = await createClient().auth.signInWithPassword({ email: String(f.get("email")), password: String(f.get("password")) });
      if (error) throw new Error(/invalid/i.test(error.message) ? "E-mail ou senha incorretos." : /fetch/i.test(error.message) ? "O servidor não respondeu. Tente de novo em instantes." : error.message);
      window.location.href = "/";
    } catch (err) { setMessage(err instanceof Error ? err.message : "Não foi possível entrar."); setBusy(false); }
  }
  return <main className="login"><section className="card"><h1>Clínica Estelita</h1><p>Entre para acessar a agenda e as fichas.</p>
    {isSupabaseConfigured() ? <form onSubmit={submit}><label className="field"><span>E-mail</span><input type="email" name="email" required autoComplete="username" /></label><label className="field"><span>Senha</span><input type="password" name="password" required autoComplete="current-password" /></label>{message && <p className="alert bad" role="alert">{message}</p>}<button className="btn primary" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button></form> : <p className="alert warn">O banco de dados ainda não foi conectado.</p>}
    <p>Esqueceu a senha ou é o primeiro acesso? Peça um link à administração.</p>
    <a className="link" href="/demo">Ver a demonstração com dados fictícios</a></section></main>;
}
