"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

/** Lê o código do link do e-mail, mesmo quando o aplicativo de e-mail embrulha o endereço. */
function tokenFromLink(link: string) {
  let text = link.trim();
  for (let i = 0; i < 2; i++) try { text = decodeURIComponent(text); } catch { break; }
  const pick = (name: string) => text.match(new RegExp(`[?&#]${name}=([\\w.-]+)`))?.[1] ?? null;
  return { access: pick("access_token"), refresh: pick("refresh_token"), token: text.match(/[?&#]token(?:_hash)?=([\w-]{20,})/)?.[1] ?? null, type: text.match(/[?&#]type=(invite|recovery)\b/)?.[1] ?? null };
}

/** O link só é usado quando a pessoa salva a senha: a prévia do WhatsApp não gasta o convite. */
export default function SenhaForm() {
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [verified, setVerified] = useState(false), [paste, setPaste] = useState(false);
  useEffect(() => { setPaste(!/token=/.test(window.location.hash)); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), password = String(f.get("password")), q = new URLSearchParams(window.location.hash.slice(1)), link = f.get("link") ? tokenFromLink(String(f.get("link"))) : null, token_hash = link ? link.token : q.get("token"), type = link ? link.type : q.get("type"), access_token = link ? link.access : q.get("access_token"), refresh_token = link ? link.refresh : q.get("refresh_token"), byEmail = Boolean(access_token && refresh_token);
    if (password !== f.get("again")) return setMessage("As duas senhas estão diferentes.");
    if (!verified && !link && q.get("error_code")) return setMessage("Este link venceu ou já foi usado. Peça outro na tela de entrada.");
    if (!verified && !byEmail && (!token_hash || (type !== "invite" && type !== "recovery"))) return setMessage(link ? /error_code=/.test(String(f.get("link"))) ? "Este link já foi usado. Peça outro na tela de entrada." : "Não reconheci o endereço. Copie ele inteiro, desde o http, e cole aqui." : "Este link está incompleto. Peça um novo à administração.");
    setBusy(true); setMessage("");
    try {
      const auth = createClient().auth;
      if (!verified) {
        const { error } = byEmail ? await auth.setSession({ access_token: access_token!, refresh_token: refresh_token! }) : await auth.verifyOtp({ token_hash: token_hash!, type: type as "invite" | "recovery" });
        if (error) throw new Error(/fetch/i.test(error.message) ? "O servidor não respondeu. Tente de novo em instantes." : "Este link venceu ou já foi usado. Peça outro na tela de entrada.");
        setVerified(true);
      }
      const { error } = await auth.updateUser({ password });
      if (error) throw new Error(/weak|short|least/i.test(`${error.code} ${error.message}`) ? "Escolha uma senha mais forte, com letras e números." : /different|same/i.test(error.message) ? "Escolha uma senha diferente da anterior." : "Não foi possível salvar a senha. Tente de novo.");
      window.location.replace("/");
    } catch (err) { setMessage(err instanceof Error ? err.message : "Não foi possível salvar a senha."); setBusy(false); }
  }
  return <main className="login"><section className="card"><h1>Clínica Estelita</h1><p>Crie a sua senha. Só você vai saber qual é.</p>
    {isSupabaseConfigured() ? <form onSubmit={submit}>{paste && !verified && <label className="field"><span>Endereço da página que não abriu</span><input name="link" required autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="Cole aqui" /><small>Abra o link do e-mail. Se a página não carregar, copie o endereço dela e cole aqui.</small></label>}<label className="field"><span>Senha nova</span><input type="password" name="password" required minLength={10} autoComplete="new-password" /><small>Use 10 caracteres ou mais.</small></label><label className="field"><span>Repita a senha</span><input type="password" name="again" required minLength={10} autoComplete="new-password" /></label>{message && <p className="alert bad" role="alert">{message}</p>}<button className="btn primary" disabled={busy}>{busy ? "Salvando…" : "Salvar e entrar"}</button></form> : <p className="alert warn">O banco de dados ainda não foi conectado.</p>}</section></main>;
}
