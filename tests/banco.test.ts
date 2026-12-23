import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, expect, test } from "vitest";

let db: PGlite, clinic: string, patient: string;
const U = { admin: "00000000-0000-0000-0000-000000000001", recepcao: "00000000-0000-0000-0000-000000000002", dentista: "00000000-0000-0000-0000-000000000003", outsider: "00000000-0000-0000-0000-000000000009" };

async function as<T = Record<string, unknown>>(user: keyof typeof U, sql: string, params: unknown[] = []): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('test.uid', $1, true)`, [U[user]]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  }) as Promise<T[]>;
}

beforeAll(async () => {
  db = new PGlite();
  // Imita só o que as migrações usam do Supabase.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id uuid, bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to authenticated;
    alter default privileges in schema public grant all on tables to authenticated;
    alter default privileges in schema public grant all on sequences to authenticated;
  `);
  for (const f of ["001_initial_schema", "002_security_audit", "003_operacao_completa", "004_atendimento_para_recepcao"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8").replace("create extension if not exists pgcrypto;", "")).catch((e) => { throw new Error(`${f}: ${e.message} pos ${e.position} ${e.where ?? ""} ${e.internalQuery ?? ""}`); });
  for (const [name, id] of Object.entries(U)) await db.query("insert into auth.users values ($1, $2)", [id, `${name}@teste.local`]);
  clinic = (await db.query<{ id: string }>("insert into clinics (name) values ('Teste') returning id")).rows[0].id;
  for (const r of ["admin", "recepcao", "dentista"] as const) await db.query("insert into clinic_members (clinic_id, user_id, role) values ($1, $2, $3)", [clinic, U[r], r]);
  patient = (await as<{ id: string }>("recepcao", "insert into patients (clinic_id, full_name) values ($1, 'Paciente Teste') returning id", [clinic]))[0].id;
}, 60000);

const items = JSON.stringify([{ description: "Restauração", tooth_number: 16, quantity: 1, unit_price: 100 }, { description: "Limpeza", quantity: 1, unit_price: 100.01 }]);
const pay = (inst: string | null, lines: object[]) => as("recepcao", "select register_payment($1, $2, $3, 'Teste', $4)", [clinic, patient, inst, JSON.stringify(lines)]);

test("fluxo completo: orçamento, parcelas, caixa, estorno e fechamento", async () => {
  const [{ id: budget }] = await as<{ id: string }>("dentista", "select save_budget($1, null, $2, null, 0, null, null, $3) as id", [clinic, patient, items]);
  const rows = await as<{ id: string; description: string }>("recepcao", "select id, description from budget_items where budget_id = $1", [budget]);
  await as("recepcao", "select approve_budget($1, $2, $3, 50, 3, '2027-01-31')", [clinic, budget, rows.map((r) => r.id)]);
  const inst = await as<{ id: string; amount: string; d: string }>("recepcao", "select id, amount, due_date::text d from receivable_installments order by installment_number");
  expect(inst.map((i) => Number(i.amount))).toEqual([50, 50.01, 50, 50]);
  expect(inst.map((i) => i.d).slice(1)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);

  await expect(pay(inst[0].id, [{ method: "pix", amount: 50 }])).rejects.toThrow("caixa está fechado");
  await as("recepcao", "select open_cash($1, 100)", [clinic]);
  await expect(as("recepcao", "select open_cash($1, 100)", [clinic])).rejects.toThrow("Já existe um caixa aberto");
  await expect(pay(inst[0].id, [{ method: "pix", amount: 50.01 }])).rejects.toThrow("maior que o saldo");
  await pay(inst[0].id, [{ method: "dinheiro", amount: 20 }, { method: "pix", amount: 30 }]);
  expect(await as("recepcao", "select status from receivable_installments where id = $1", [inst[0].id])).toEqual([{ status: "pago" }]);

  const [p] = await as<{ id: string }>("admin", "select id from payments where payment_method = 'pix'");
  await expect(as("recepcao", "select reverse_payment($1, $2, 'erro')", [clinic, p.id])).rejects.toThrow("não tem permissão");
  await as("admin", "select reverse_payment($1, $2, 'lançado errado')", [clinic, p.id]);
  await expect(as("admin", "select reverse_payment($1, $2, 'de novo')", [clinic, p.id])).rejects.toThrow("já foi estornado");
  await as("recepcao", "select cash_movement($1, 'sangria', 70, 'Depósito')", [clinic]);
  await expect(as("recepcao", "select cash_movement($1, 'sangria', 70, 'Depósito')", [clinic])).rejects.toThrow("dinheiro suficiente");

  // Gaveta: 100 + 20 - 70 = 50; PIX: 30 - 30 = 0.
  await expect(as("recepcao", "select close_cash($1, $2, null)", [clinic, JSON.stringify({ dinheiro: 48 })])).rejects.toThrow("Há diferença");
  await as("recepcao", "select close_cash($1, $2, 'Troco')", [clinic, JSON.stringify({ dinheiro: 48 })]);
  const [s] = await as<{ expected_by_method: Record<string, number>; difference: string }>("recepcao", "select expected_by_method, difference from cash_sessions");
  expect(s.expected_by_method).toMatchObject({ dinheiro: 50, pix: 0 });
  expect(Number(s.difference)).toBe(-2);
});

test("diferenças que se compensam entre formas também exigem explicação", async () => {
  await as("recepcao", "select open_cash($1, 10)", [clinic]);
  await expect(as("recepcao", "select close_cash($1, $2, null)", [clinic, JSON.stringify({ dinheiro: 5, pix: 5 })])).rejects.toThrow("Há diferença");
  await as("recepcao", "select close_cash($1, $2, null)", [clinic, JSON.stringify({ dinheiro: 10 })]);
});

test("aprovação parcial aplica o desconto proporcional", async () => {
  const [{ id }] = await as<{ id: string }>("dentista", "select save_budget($1, null, $2, null, 20, null, null, $3) as id", [clinic, patient, JSON.stringify([{ description: "A", quantity: 1, unit_price: 150 }, { description: "B", quantity: 1, unit_price: 50 }])]);
  const [a] = await as<{ id: string }>("dentista", "select id from budget_items where budget_id = $1 and description = 'A'", [id]);
  await as("recepcao", "select approve_budget($1, $2, $3, 0, 1, '2027-01-10')", [clinic, id, [a.id]]);
  expect(await as("recepcao", "select total::float t from accounts_receivable where budget_id = $1", [id])).toEqual([{ t: 135 }]);
  expect(await as("recepcao", "select status from budgets where id = $1", [id])).toEqual([{ status: "parcial" }]);
  await expect(as("dentista", "select save_budget($1, $2, $3, null, 0, null, null, $4)", [clinic, id, patient, items])).rejects.toThrow("não pode ser editado");
  await as("dentista", "select complete_item($1, $2, null, 'ok')", [clinic, a.id]);
  expect((await as("dentista", "select 1 from medical_records")).length).toBe(1);
});

test("dinheiro não pode ser gravado direto e o prontuário é protegido", async () => {
  await expect(as("recepcao", "insert into cash_sessions (clinic_id, opened_by) values ($1, $2)", [clinic, U.recepcao])).rejects.toThrow("row-level security");
  expect(await as("recepcao", "update cash_sessions set difference = 0 returning id")).toEqual([]);
  expect(await as("admin", "update payments set amount = 1 returning id")).toEqual([]);
  expect(await as("recepcao", "select 1 from medical_records")).toEqual([]);
  expect(await as("dentista", "update medical_records set content = 'x' returning id")).toEqual([]);
  expect(await as("outsider", "select 1 from patients")).toEqual([]);
  await expect(as("outsider", "select open_cash($1, 1)", [clinic])).rejects.toThrow("não tem permissão");
  await expect(as("recepcao", "select cash_expected($1)", [clinic])).rejects.toThrow("permission denied");
});

test("estoque só muda por movimentação", async () => {
  const [{ id }] = await as<{ id: string }>("recepcao", "insert into stock_items (clinic_id, name) values ($1, 'Luva') returning id", [clinic]);
  await expect(as("recepcao", "update stock_items set quantity = 9 where id = $1", [id])).rejects.toThrow("permission denied");
  await as("recepcao", "select stock_move($1, $2, 'entrada', 5, null)", [clinic, id]);
  await expect(as("recepcao", "select stock_move($1, $2, 'saida', 6, null)", [clinic, id])).rejects.toThrow("maior que a quantidade");
  await as("recepcao", "update stock_items set min_quantity = 2 where id = $1", [id]);
});

test("conta a pagar só é baixada pela função", async () => {
  const [{ id }] = await as<{ id: string }>("admin", "insert into accounts_payable (clinic_id, description, due_date, amount) values ($1, 'Luz', '2027-01-05', 80) returning id", [clinic]);
  await expect(as("admin", "update accounts_payable set paid_at = now() where id = $1", [id])).rejects.toThrow("permission denied");
  await as("admin", "select pay_payable($1, $2, 'pix', false)", [clinic, id]);
  expect(await as("admin", "select status, paid_method from accounts_payable")).toEqual([{ status: "pago", paid_method: "pix" }]);
});

test("dentista lança, recepção cobra pelo preço da tabela", async () => {
  const [{ id: prov }] = await as<{ id: string }>("admin", "insert into professionals (clinic_id, name) values ($1, 'Prof') returning id", [clinic]);
  const [{ id: proc }] = await as<{ id: string }>("admin", "insert into procedures (clinic_id, name, price) values ($1, 'Canal', 100) returning id", [clinic]);
  const [{ id: appt }] = await as<{ id: string }>("recepcao", "insert into appointments (clinic_id, patient_id, starts_at, ends_at) values ($1, $2, now(), now() + interval '30 min') returning id", [clinic, patient]);
  const launch = (who: "dentista" | "recepcao", a: string | null) => as<{ id: string }>(who, "select launch_visit($1, $2, $3, $4, '{}', $5, 'Texto clínico') as id", [clinic, patient, a, prov, JSON.stringify([{ procedure_id: proc, tooth_number: 36, quantity: 1, unit_price: 1 }])]);
  await expect(launch("recepcao", appt)).rejects.toThrow("não tem permissão");
  const [{ id: account }] = await launch("dentista", appt);
  await expect(launch("dentista", appt)).rejects.toThrow("já foi concluído");
  expect(await as("recepcao", "select status from appointments where id = $1", [appt])).toEqual([{ status: "finalizado" }]);
  expect(await as("recepcao", "select total::float t, status from accounts_receivable where id = $1", [account])).toEqual([{ t: 100, status: "pendente" }]);
  expect(await as("recepcao", "select 1 from medical_records")).toEqual([]);
  await as("recepcao", "select arrange_charge($1, $2, 10, 4, '2027-01-31')", [clinic, account]);
  const inst = await as<{ id: string; a: number }>("recepcao", "select id, amount::float a from receivable_installments where account_receivable_id = $1 order by installment_number", [account]);
  expect(inst.map((i) => i.a)).toEqual([22.5, 22.5, 22.5, 22.5]);
  await as("recepcao", "select open_cash($1, 0)", [clinic]);
  await pay(inst[0].id, [{ method: "pix", amount: 22.5 }]);
  await expect(as("recepcao", "select arrange_charge($1, $2, 0, 1, '2027-01-31')", [clinic, account])).rejects.toThrow("já tem pagamento");
  await expect(as("admin", "select cancel_charge($1, $2, 'x')", [clinic, account])).rejects.toThrow("já tem pagamento");
  const [{ id: other }] = await launch("dentista", null);
  await as("admin", "select cancel_charge($1, $2, 'engano')", [clinic, other]);
  await expect(pay((await as<{ id: string }>("admin", "select id from receivable_installments where account_receivable_id = $1", [other]))[0].id, [{ method: "pix", amount: 1 }])).rejects.toThrow("cancelada");
});
