"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { getSupabaseEnv, isSupabaseConfigured } from "@/lib/supabase/config";

export default function LoginForm() {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false), email = useRef<HTMLInputElement>(null);
  // O link do e-mail pode cair aqui em vez de /senha, conforme a configuração do Supabase.
  useEffect(() => { if (/type=(recovery|invite)/.test(window.location.hash)) window.location.replace(`/senha${window.location.hash}`); }, []);
  async function recover() {
    if (!email.current?.reportValidity()) return;
    setBusy(true); setMessage(""); setSent(false);
    try {
      const { url, key } = getSupabaseEnv();
      // Fluxo implícito: o link precisa abrir em qualquer aparelho, não só neste navegador.
      const auth = createPlainClient(url!, key!, { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
      const { error } = await auth.resetPasswordForEmail(email.current.value.trim(), { redirectTo: `${window.location.origin}/senha` });
      if (error) throw new Error(/rate|seconds|limit/i.test(`${error.code} ${error.message}`) ? "Muitos pedidos seguidos. Espere alguns minutos e tente de novo." : "Não foi possível enviar o e-mail. Peça um link à administração.");
      setSent(true);
    } catch (err) { setMessage(err instanceof Error ? err.message : "Não foi possível enviar o e-mail."); } finally { setBusy(false); }
  }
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
    {isSupabaseConfigured() ? <form onSubmit={submit}><label className="field"><span>E-mail</span><input ref={email} type="email" name="email" required autoComplete="username" /></label><label className="field"><span>Senha</span><input type="password" name="password" required autoComplete="current-password" /></label>{message && <p className="alert bad" role="alert">{message}</p>}<button className="btn primary" disabled={busy}>{busy ? "Aguarde…" : "Entrar"}</button>{sent && <p className="alert info" role="status">Se este e-mail tiver acesso, o link para criar a senha chega em alguns minutos. Olhe também o spam. Se a página do link não carregar, <a className="link" href="/senha">cole o endereço dela aqui</a>.</p>}<button type="button" className="link" onClick={recover} disabled={busy}>Esqueci minha senha</button></form> : <p className="alert warn">O banco de dados ainda não foi conectado.</p>}
    <p>É o primeiro acesso? Peça um link à administração.</p>
    <a className="link" href="/demo">Ver a demonstração com dados fictícios</a></section></main>;
}
