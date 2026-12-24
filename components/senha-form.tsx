"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/** O link só é usado quando a pessoa salva a senha: a prévia do WhatsApp não gasta o convite. */
export default function SenhaForm() {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [verified, setVerified] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), password = String(f.get("password")), q = new URLSearchParams(window.location.hash.slice(1)), token_hash = q.get("token"), type = q.get("type"), access_token = q.get("access_token"), refresh_token = q.get("refresh_token"), byEmail = Boolean(access_token && refresh_token);
    if (password !== f.get("again")) return setMessage("As duas senhas estão diferentes.");
    if (!verified && q.get("error_code")) return setMessage("Este link venceu ou já foi usado. Peça outro na tela de entrada.");
    if (!verified && !byEmail && (!token_hash || (type !== "invite" && type !== "recovery"))) return setMessage("Este link está incompleto. Peça um novo à administração.");
    setBusy(true); setMessage("");
    try {
      const auth = createClient().auth;
      if (!verified) {
        const { error } = byEmail ? await auth.setSession({ access_token: access_token!, refresh_token: refresh_token! }) : await auth.verifyOtp({ token_hash: token_hash!, type: type as "invite" | "recovery" });
        if (error) throw new Error(/fetch/i.test(error.message) ? "O servidor não respondeu. Tente de novo em instantes." : "Este link venceu ou já foi usado. Peça um novo à administração.");
        setVerified(true);
      }
      const { error } = await auth.updateUser({ password });
      if (error) throw new Error(/weak|short|least/i.test(`${error.code} ${error.message}`) ? "Escolha uma senha mais forte, com letras e números." : /different|same/i.test(error.message) ? "Escolha uma senha diferente da anterior." : "Não foi possível salvar a senha. Tente de novo.");
      window.location.replace("/");
    } catch (err) { setMessage(err instanceof Error ? err.message : "Não foi possível salvar a senha."); setBusy(false); }
  }
  return <main className="login"><section className="card"><h1>Clínica Estelita</h1><p>Crie a sua senha. Só você vai saber qual é.</p>
    {isSupabaseConfigured() ? <form onSubmit={submit}><label className="field"><span>Senha nova</span><input type="password" name="password" required minLength={10} autoComplete="new-password" /><small>Use 10 caracteres ou mais.</small></label><label className="field"><span>Repita a senha</span><input type="password" name="again" required minLength={10} autoComplete="new-password" /></label>{message && <p className="alert bad" role="alert">{message}</p>}<button className="btn primary" disabled={busy}>{busy ? "Salvando…" : "Salvar e entrar"}</button></form> : <p className="alert warn">O banco de dados ainda não foi conectado.</p>}</section></main>;
}
