import { createClient as createService, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "../supabase/config";
import { isServiceKey } from "../site";
import type { BankCharge, BankConnection, BankProvider, BankSettings, Patient, Settings } from "../types";
import { asaas } from "./asaas";
import { checkCert, hash, lock, newToken, unlock } from "./cofre";
import { inter } from "./inter";
import { BankError, payerProblem, type Bank, type Conn, type Payer, type Secret } from "./tipos";

/** Acesso do servidor. A chave de serviço nunca vai para o navegador. */
export function service(): SupabaseClient {
  const { url } = getSupabaseEnv(), key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new BankError("Falta configurar a chave de serviço do Supabase no servidor.");
  if (!isServiceKey(key)) throw new BankError("A SUPABASE_SECRET_KEY do servidor não é a chave secreta. Copie a que começa com sb_secret_.");
  return createService(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
const must = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data; };

export function open(c: Conn): Bank {
  if (c.provider === "inter") return inter(c);
  if (c.provider === "asaas") return asaas(c);
  throw new BankError("O Bradesco só entrega o manual e o acesso depois de aprovar a integração.");
}
type Row = BankConnection & { clinic_id: string; bank_secrets: { secret: string } | null };
const toConn = (r: Row): Conn => ({ provider: r.provider, sandbox: r.sandbox, settings: r.settings, secret: r.bank_secrets ? unlock(r.bank_secrets.secret) : {} });
async function connection(db: SupabaseClient, clinic: string, provider: string) {
  const row = must(await db.from("bank_connections").select("*, bank_secrets(secret)").eq("clinic_id", clinic).eq("provider", provider).maybeSingle()) as Row | null;
  if (!row) throw new BankError("Este banco não está mais configurado.");
  return row;
}

export type SaveInput = { provider: BankProvider; sandbox: boolean; settings: BankSettings; secret: Secret; email: string };
export async function saveConnection(db: SupabaseClient, clinic: string, by: string, origin: string, input: SaveInput) {
  const { provider } = input, old = must(await db.from("bank_connections").select("*, bank_secrets(secret)").eq("clinic_id", clinic).eq("provider", provider).maybeSingle()) as Row | null;
  // Campo vazio mantém a chave já guardada, mas nunca mistura testes com produção.
  const kept = old?.bank_secrets && old.sandbox === input.sandbox ? unlock(old.bank_secrets.secret) : {};
  const secret: Secret = { ...kept, ...Object.fromEntries(Object.entries(input.secret).filter(([, v]) => v)) };
  const need: (keyof Secret)[] = provider === "asaas" ? ["apiKey"] : ["clientId", "clientSecret", "cert", "key"];
  if (provider !== "bradesco" && need.some((k) => !secret[k])) throw new BankError("Preencha todas as chaves do banco.");
  const until = secret.cert && secret.key ? checkCert(secret.cert, secret.key) : null;
  const conn: Conn = { provider, sandbox: input.sandbox, settings: input.settings, secret };
  let status: BankConnection["status"] = "ok", message: string | null = null, hook = false;
  const token = newToken();
  if (provider === "bradesco") { status = "aguardando"; message = "Dados guardados. A emissão liga depois que o Bradesco aprovar a integração e enviar o manual."; }
  else try { await open(conn).test(); } catch (e) { status = "erro"; message = e instanceof Error ? e.message : "Falha na conexão."; }
  const saved = must(await db.from("bank_connections").upsert({ clinic_id: clinic, provider, sandbox: input.sandbox, settings: input.settings, status, message, webhook_on: false, cert_expires_on: until, updated_by_name: by, updated_at: new Date().toISOString() }, { onConflict: "clinic_id,provider" }).select("id").single()) as { id: string };
  must(await db.from("bank_secrets").upsert({ connection_id: saved.id, secret: lock(secret), webhook_hash: hash(token) }));
  if (status === "ok") {
    try { await open(conn).webhook(`${origin}/api/boletos/aviso/${saved.id}/${token}`, input.email); hook = true; }
    catch (e) { message = `Conectado, mas o aviso automático não ligou: ${e instanceof Error ? e.message : "erro"}. Use Conferir no banco.`; }
    must(await db.from("bank_connections").update({ webhook_on: hook, message }).eq("id", saved.id));
  }
  return { status, message };
}

type Charge = BankCharge & { clinic_id: string };
const load = async (db: SupabaseClient, clinic: string, id: string) => {
  const c = must(await db.from("bank_charges").select("*").eq("clinic_id", clinic).eq("id", id).maybeSingle()) as Charge | null;
  if (!c) throw new BankError("Boleto não encontrado.");
  return c;
};
// Boleto de testes e de produção vivem em servidores diferentes: a chave precisa ser do mesmo ambiente.
async function bankOf(db: SupabaseClient, c: Charge) {
  const row = await connection(db, c.clinic_id, c.provider);
  if (row.sandbox !== c.sandbox) throw new BankError(`Este boleto foi emitido no ambiente de ${c.sandbox ? "testes" : "produção"}, e a conexão agora é outra.`);
  return open(toConn(row));
}
const mark = async (db: SupabaseClient, id: string, status: string, external: string | null, line: string | null, pix: string | null, message: string | null) =>
  void must(await db.rpc("update_bank_charge", { p_charge: id, p_status: status, p_external: external, p_line: line, p_pix: pix, p_message: message }));

/** Lê a situação no banco e grava. É o único caminho para dar baixa: o aviso recebido nunca é aceito sozinho. */
export async function syncCharge(db: SupabaseClient, c: Charge, bank: Bank) {
  const external = c.external_id ?? (await bank.find({ id: c.id, number: c.number, createdAt: c.created_at, due: c.due_date }));
  if (!external) return "emitindo";
  const s = await bank.get(external);
  if (s.status === "pago") {
    if (!s.received || !s.paidOn) throw new BankError("O banco confirmou o pagamento sem valor ou data. Tente conferir de novo.");
    if (!c.external_id) await mark(db, c.id, "aberto", external, s.line ?? null, s.pix ?? null, null);
    must(await db.rpc("settle_bank_charge", { p_charge: c.id, p_received: s.received, p_fee: s.fee ?? 0, p_paid_on: s.paidOn }));
  } else await mark(db, c.id, s.status, external, s.line ?? null, s.pix ?? null, s.message ?? null);
  return s.status;
}

export async function issue(db: SupabaseClient, clinic: string, id: string) {
  const c = await load(db, clinic, id), bank = await bankOf(db, c);
  const i = must(await db.from("receivable_installments").select("accounts_receivable(description, patients(full_name,cpf,email,address))").eq("id", c.installment_id).single()) as unknown as { accounts_receivable: { description: string; patients: Pick<Patient, "full_name" | "cpf" | "email" | "address"> | null } };
  const p = i.accounts_receivable.patients, a = p?.address ?? {}, set = must(await db.from("clinics").select("boleto_fine,boleto_interest,boleto_days").eq("id", clinic).single()) as Pick<Settings, "boleto_fine" | "boleto_interest" | "boleto_days">;
  const payer: Payer = { name: p?.full_name ?? "", document: p?.cpf ?? "", email: p?.email ?? null, street: a.rua ?? "", number: a.numero ?? "", district: a.bairro ?? "", city: a.cidade ?? "", uf: a.uf ?? "", zip: a.cep ?? "" };
  let external = c.external_id;
  try {
    // A reserva pode ser de uma tentativa que perdeu a resposta: procura antes de criar outro.
    external ??= Date.now() - Date.parse(c.created_at) > 15000 ? await bank.find({ id: c.id, number: c.number, createdAt: c.created_at, due: c.due_date }) : null;
    if (!external) {
      const problem = payerProblem(payer, c.provider);
      if (problem) throw new BankError(problem);
      external = await bank.create({ id: c.id, number: c.number, amount: Number(c.amount), due: c.due_date, description: i.accounts_receivable.description, fine: Number(set.boleto_fine), interest: Number(set.boleto_interest), days: set.boleto_days, payer });
    }
  } catch (e) {
    const sure = e instanceof BankError && e.certain;
    await mark(db, id, sure ? "erro" : "emitindo", null, null, null, e instanceof Error ? e.message : "Falha ao emitir.");
    throw e;
  }
  await mark(db, id, "emitindo", external, null, null, null);
  // O Inter leva alguns instantes para gerar a linha digitável.
  for (const wait of [0, 1500, 2500]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if ((await syncCharge(db, { ...c, external_id: external }, bank).catch(() => "emitindo")) !== "emitindo") break;
  }
}

export async function cancel(db: SupabaseClient, clinic: string, id: string) {
  const c = await load(db, clinic, id), bank = await bankOf(db, c);
  if (!["aberto", "emitindo"].includes(c.status)) throw new BankError("Este boleto já foi pago ou cancelado.");
  // Confere antes: se já foi pago, dá baixa em vez de cancelar.
  const now = await syncCharge(db, c, bank);
  if (now === "pago") throw new BankError("O boleto já foi pago. A baixa foi feita agora.");
  if (now === "cancelado" || now === "erro") return;
  const { external_id } = await load(db, clinic, id);
  if (!external_id) {
    if (Date.now() - Date.parse(c.created_at) < 120000) throw new BankError("O banco ainda está processando. Tente de novo em dois minutos.");
    return mark(db, id, "cancelado", null, null, null, "O banco não registrou este boleto.");
  }
  await bank.cancel(external_id);
  await mark(db, id, "cancelado", external_id, null, null, null);
}

/** Confere os boletos vivos, dos que estão há mais tempo sem conferir, e cancela os de parcelas já resolvidas. */
export async function checkAll(db: SupabaseClient, clinic: string) {
  const rows = must(await db.from("bank_charges").select("*, receivable_installments(amount,paid_amount,status)").eq("clinic_id", clinic).in("status", ["emitindo", "aberto"]).order("checked_at", { ascending: true, nullsFirst: true }).limit(40)) as unknown as (Charge & { receivable_installments: { amount: number; paid_amount: number; status: string } })[];
  const banks = new Map<string, Promise<Bank>>(), out = { checked: 0, paid: 0, failed: 0 }, until = Date.now() + 40000;
  for (const c of rows) {
    if (Date.now() > until) break;
    try {
      const k = `${c.provider}:${c.sandbox}`, bank = await (banks.get(k) ?? banks.set(k, bankOf(db, c)).get(k)!), i = c.receivable_installments;
      const s = await syncCharge(db, c, bank);
      out.checked++; if (s === "pago") out.paid++;
      if (s === "aberto" && (i.status === "cancelado" || Number(i.paid_amount) >= Number(i.amount))) await cancel(db, clinic, c.id);
    } catch { out.failed++; }
  }
  return out;
}

export async function pdf(db: SupabaseClient, clinic: string, id: string) {
  const c = await load(db, clinic, id);
  if (!c.external_id) throw new BankError("O boleto ainda não foi emitido.");
  return (await bankOf(db, c)).pdf(c.external_id);
}

/** Aviso do banco. O endereço secreto só diz qual boleto conferir. */
export async function notified(connectionId: string, token: string, ids: string[]) {
  const db = service(), row = must(await db.from("bank_connections").select("*, bank_secrets(secret,webhook_hash)").eq("id", connectionId).maybeSingle()) as (Row & { bank_secrets: { secret: string; webhook_hash: string } | null }) | null;
  if (!row?.bank_secrets || row.bank_secrets.webhook_hash !== hash(token)) return false;
  if (!ids.length) return true;
  const bank = open(toConn(row)), charges = must(await db.from("bank_charges").select("*").eq("clinic_id", row.clinic_id).eq("provider", row.provider).eq("sandbox", row.sandbox).in("external_id", ids.slice(0, 50))) as Charge[];
  for (const c of charges) if (c.status !== "pago") await syncCharge(db, c, bank);
  return true;
}
