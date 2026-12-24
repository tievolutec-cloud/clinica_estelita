import { createClient } from "@/lib/supabase/client";
import type { BankAction, BankResult, Query, Rpc, Store, TableName, Tables } from "../types";

const PAGE = 1000;
const friendly = (message: string) =>
  /row-level security|permission denied/i.test(message) ? "Seu perfil não tem permissão para esta ação."
  : /duplicate key/i.test(message) ? "Já existe um cadastro com esse nome ou código."
  : /Failed to fetch|NetworkError/i.test(message) ? "Sem conexão com o servidor. Confira a internet e tente de novo."
  : message;

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = (await r?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r || !data) throw new Error("Sem conexão com o servidor. Confira a internet e tente de novo.");
  if (!r.ok) throw new Error(data.error || "Não foi possível concluir agora. Tente de novo.");
  return data;
}

export function supabaseStore(clinicId: string): Store {
  const db = createClient();
  const scope = (t: TableName) => (t === "clinics" ? "id" : "clinic_id");
  return {
    async list<T extends TableName>(table: T, q: Query = {}) {
      const rows: Tables[T][] = [], max = q.limit ?? 20000;
      // O Supabase devolve no máximo 1.000 linhas por chamada: busca em páginas.
      while (rows.length < max) {
        let r = db.from(table).select("*").eq(scope(table), clinicId);
        for (const [k, v] of Object.entries(q.eq || {})) r = v === null ? r.is(k, null) : r.eq(k, v);
        for (const [k, v] of Object.entries(q.gte || {})) r = r.gte(k, v);
        for (const [k, v] of Object.entries(q.lt || {})) r = r.lt(k, v);
        for (const [k, v] of Object.entries(q.in || {})) r = r.in(k, v);
        if (q.order) r = r.order(q.order[0], { ascending: q.order[1] === "asc" });
        const size = Math.min(PAGE, max - rows.length);
        const { data, error } = await r.order("id").range(rows.length, rows.length + size - 1);
        if (error) throw new Error(friendly(error.message));
        rows.push(...((data || []) as Tables[T][]));
        if (!data || data.length < size) break;
      }
      return rows;
    },
    async insert<T extends TableName>(table: T, row: Partial<Tables[T]>) {
      const { data, error } = await db.from(table).insert({ ...row, clinic_id: clinicId } as never).select().single();
      if (error) throw new Error(friendly(error.message));
      return data as Tables[T];
    },
    async update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>) {
      const { data, error } = await db.from(table).update(patch as never).eq("id", id).eq(scope(table), clinicId).select("id");
      if (error) throw new Error(friendly(error.message));
      if (!data?.length) throw new Error("Seu perfil não tem permissão para esta ação.");
    },
    async putFile(name, file) {
      const path = `${clinicId}/${name}`, { error } = await db.storage.from("clinical-files").upload(path, file, { contentType: file.type });
      if (error) throw new Error(friendly(error.message));
      return path;
    },
    async fileUrls(paths) {
      const { data, error } = await db.storage.from("clinical-files").createSignedUrls(paths, 3600);
      if (error) throw new Error(friendly(error.message));
      return Object.fromEntries((data || []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])));
    },
    async rpc<K extends keyof Rpc>(name: K, args: Rpc[K]) {
      const { data, error } = await db.rpc(name, { p_clinic: clinicId, ...args });
      if (error) throw new Error(friendly(error.message));
      return String(data ?? "");
    },
    invite: async (a) => (await post<{ link: string }>("/api/usuarios", a)).link,
    bank: (a: BankAction) => post<BankResult>("/api/boletos", a),
    bankPdf: (id) => `/api/boletos?pdf=${id}`,
  };
}
