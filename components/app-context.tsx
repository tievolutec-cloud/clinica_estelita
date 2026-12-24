"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { allows, type Permission } from "@/lib/permissoes";
import type { AccessProfile, Patient, Professional, Query, Store, TableName, Tables } from "@/lib/types";
import { canSee, type Screen } from "@/lib/regras";

type Toast = { id: number; text: string; bad?: boolean };
export type Profile = Pick<AccessProfile, "id" | "name" | "full_access" | "permissions">;
type Ctx = {
  store: Store; profile: Profile; userName: string; demo: boolean; base: string; path: string[];
  /** O perfil tem alguma destas permissões. */
  can: (...any: Permission[]) => boolean; sees: (s: Screen) => boolean; full: boolean;
  go: (to: string) => void; version: number; cache: Map<string, unknown[]>;
  /** Executa uma gravação, atualiza as telas e avisa. Lança o erro para quem chamou tratar. */
  save: <T>(action: () => Promise<T>, done?: string) => Promise<T>;
  /** Igual a save, mas mostra o erro na tela em vez de lançar. */
  attempt: <T>(action: () => Promise<T>, done?: string) => Promise<T | undefined>;
  notify: (text: string, bad?: boolean) => void; toasts: Toast[];
};
const AppContext = createContext<Ctx | null>(null);
export const useApp = () => { const c = useContext(AppContext); if (!c) throw new Error("Fora do sistema"); return c; };

export function AppProvider(props: { store: Store; profile: Profile; userName: string; demo: boolean; base: string; children: React.ReactNode }) {
  const { store, profile, userName, demo, base, children } = props;
  const pathname = usePathname();
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const cache = useRef(new Map<string, unknown[]>()).current;
  const next = useRef(0);

  const path = useMemo(() => pathname.slice(base.length).split("/").filter(Boolean), [pathname, base]);
  // pushState troca de tela na hora, sem ida ao servidor.
  const go = useCallback((to: string) => { window.history.pushState(null, "", `${base}/${to}`.replace(/\/$/, "") || "/"); window.scrollTo(0, 0); }, [base]);
  const notify = useCallback((text: string, bad = false) => {
    const id = ++next.current;
    setToasts((t) => [...t.slice(-2), { id, text, bad }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), bad ? 7000 : 3500);
  }, []);
  const save = useCallback(async <T,>(action: () => Promise<T>, done?: string) => {
    const out = await action();
    setVersion((v) => v + 1);
    if (done) notify(done);
    return out;
  }, [notify]);
  const attempt = useCallback(async <T,>(action: () => Promise<T>, done?: string) => {
    try { return await save(action, done); } catch (e) { notify(e instanceof Error ? e.message : "Algo deu errado. Tente de novo.", true); return undefined; }
  }, [save, notify]);

  const value = useMemo(() => ({ store, profile, can: (...any: Permission[]) => allows(profile, ...any), sees: (s: Screen) => canSee(profile, s), full: profile.full_access, userName, demo, base, path, go, version, cache, save, attempt, notify, toasts }), [store, profile, userName, demo, base, path, go, version, cache, save, attempt, notify, toasts]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** Lê uma tabela. Mostra o que já está em memória e atualiza por trás. Passe null para não consultar. */
export function useRows<T extends TableName>(table: T, query: Query | null = {}, every = 0) {
  const { store, cache, version } = useApp();
  const key = query && `${table}:${JSON.stringify(query)}`;
  const [state, setState] = useState<{ key: string | null; rows: Tables[T][]; error: string }>({ key: null, rows: [], error: "" });
  const [tick, setTick] = useState(0);
  // Listas "ao vivo": consultam de novo a cada poucos segundos, só com a aba visível.
  useEffect(() => {
    if (!every) return;
    const again = () => { if (document.visibilityState === "visible") setTick((t) => t + 1); };
    const timer = setInterval(again, every);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [every]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    store.list(table, JSON.parse(key.slice(table.length + 1)) as Query).then(
      (rows) => { cache.set(key, rows); if (live) setState({ key, rows, error: "" }); },
      (e: Error) => { if (live) setState({ key, rows: (cache.get(key) as Tables[T][]) || [], error: e.message }); });
    return () => { live = false; };
  }, [key, store, version, cache, table, tick]);
  const cached = key ? (cache.get(key) as Tables[T][] | undefined) : undefined;
  const rows = state.key === key ? state.rows : cached ?? EMPTY;
  return { rows: rows as Tables[T][], loading: !!key && state.key !== key && !cached, error: state.key === key ? state.error : "" };
}
const EMPTY: never[] = [];

export function useIndex() {
  const patients = useRows("patients", { order: ["full_name", "asc"] }), providers = useRows("professionals", { order: ["name", "asc"] });
  const byId = useMemo(() => new Map(patients.rows.map((p) => [p.id, p])), [patients.rows]);
  const provById = useMemo(() => new Map(providers.rows.map((p) => [p.id, p])), [providers.rows]);
  return {
    patients: patients.rows, providers: providers.rows, loading: patients.loading || providers.loading,
    patient: (id: string | null): Patient | undefined => (id ? byId.get(id) : undefined),
    provider: (id: string | null): Professional | undefined => (id ? provById.get(id) : undefined),
    patientName: (id: string | null) => (id ? byId.get(id)?.full_name ?? "Paciente" : "Sem paciente"),
  };
}
export type { Screen };
