"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { digits, phone, plain } from "@/lib/format";
import type { Patient } from "@/lib/types";
import { useIndex } from "./app-context";

export function Page({ title, sub, actions, children }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return <div className="page"><header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>{children}</div>;
}
export function Card({ title, action, children, className = "" }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{title && <div className="card-head"><h2>{title}</h2>{action}</div>}{children}</section>;
}
export function Empty({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{text && <p>{text}</p>}{action}</div>;
}
export const Loading = () => <div className="skeleton" role="status" aria-label="Carregando">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>;
export const Failed = ({ error }: { error: string }) => (error ? <p className="alert bad" role="alert">{error}</p> : null);
export function Tag({ tone = "", children }: { tone?: "" | "ok" | "warn" | "bad" | "info"; children: React.ReactNode }) { return <span className={`tag ${tone}`}>{children}</span>; }
export function Stat({ label, value, note, tone = "" }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: string }) {
  return <div className={`stat ${tone}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Field({ label, children, wide, hint }: { label: string; children: React.ReactNode; wide?: boolean; hint?: string }) {
  return <label className={`field ${wide ? "wide" : ""}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

/** Valor em reais: digite só números, os centavos se ajeitam sozinhos. */
export function MoneyInput({ value, onChange, ...rest }: { value: number; onChange: (v: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return <span className="money-input"><i>R$</i><input {...rest} inputMode="numeric" value={value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
    onFocus={(e) => e.currentTarget.select()} onChange={(e) => onChange(Math.min(Number(digits(e.target.value)) / 100, 9999999))} /></span>;
}

export function Drawer({ title, sub, onClose, onSubmit, submit = "Salvar", danger, disabled, extra, children, size = "" }: {
  title: string; sub?: string; onClose: () => void; onSubmit?: (form: FormData) => Promise<unknown>; submit?: string; danger?: boolean; disabled?: boolean; extra?: React.ReactNode; children: React.ReactNode; size?: "" | "large";
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  // Sai deslizando antes de desmontar. Sem formulário, clicar fora também fecha.
  const close = () => { if (busy) return; ref.current?.classList.add("closing"); setTimeout(onClose, 140); };
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!onSubmit || busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try { await onSubmit(form); ref.current?.classList.add("closing"); setTimeout(onClose, 140); } catch (err) { setError(err instanceof Error ? err.message : "Algo deu errado. Tente de novo."); setBusy(false); }
  }
  return <dialog ref={ref} className={`drawer ${size}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current && !onSubmit) close(); }}>
    <form onSubmit={send}>
      <header><div><h2 id={id}>{title}</h2>{sub && <p>{sub}</p>}</div><button type="button" className="icon" aria-label="Fechar" onClick={close}><X size={20} /></button></header>
      <div className="drawer-body">{children}{error && <p className="alert bad" role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>{error}</p>}</div>
      <footer>{extra}<span className="spacer" /><button type="button" className="btn" onClick={close}>{onSubmit ? "Cancelar" : "Fechar"}</button>
        {onSubmit && <button className={`btn ${danger ? "danger" : "primary"}`} disabled={busy || disabled}>{busy ? "Salvando…" : submit}</button>}</footer>
    </form>
  </dialog>;
}

export function searchPatients(list: Patient[], text: string) {
  const q = plain(text.trim()), n = digits(text);
  if (!q) return list;
  return list.filter((p) => plain(p.full_name).includes(q) || (n.length > 2 && (digits(p.cpf || "").includes(n) || digits(p.phone || "").includes(n) || digits(p.whatsapp || "").includes(n))));
}
export function PatientPicker({ value, onChange, autoFocus }: { value: string | null; onChange: (id: string | null) => void; autoFocus?: boolean }) {
  const { patients, patient } = useIndex(), [text, setText] = useState("");
  const chosen = patient(value);
  const found = useMemo(() => (text.trim().length < 2 ? [] : searchPatients(patients.filter((p) => p.active), text).slice(0, 6)), [patients, text]);
  if (chosen) return <div className="picked"><div><strong>{chosen.full_name}</strong><small>{phone(chosen.whatsapp || chosen.phone)}</small></div><button type="button" className="btn small" onClick={() => { onChange(null); setText(""); }}>Trocar</button></div>;
  return <div className="picker"><div className="search"><Search size={17} /><input autoFocus={autoFocus} aria-label="Buscar paciente" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nome, CPF ou telefone"
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (found[0]) onChange(found[0].id); } }} /></div>
    {found.map((p) => <button type="button" key={p.id} onClick={() => onChange(p.id)}><strong>{p.full_name}</strong><small>{phone(p.whatsapp || p.phone)}</small></button>)}
    {text.trim().length > 1 && !found.length && <p className="muted">Nenhum paciente encontrado.</p>}</div>;
}

export const text = (f: FormData, k: string) => String(f.get(k) || "").trim();
export const orNull = (f: FormData, k: string) => text(f, k) || null;
/** Aba inicial vinda do endereço, como em /financeiro/pagar. Sem ela, abre a primeira. */
export const tabFrom = <T extends string>(wanted: string | undefined, tabs: readonly T[]): T => tabs.find((t) => t === wanted) ?? tabs[0];
