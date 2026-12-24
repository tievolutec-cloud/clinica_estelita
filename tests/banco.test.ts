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
  for (const f of ["001_initial_schema", "002_security_audit", "003_operacao_completa", "004_atendimento_para_recepcao", "005_insumos_e_patrimonio", "006_proteses"])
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

test("insumo de ponta a ponta: entrada, transferência, caixa aberta e uso", async () => {
  const [{ id: store }] = await as<{ id: string }>("admin", "select id from stock_locations where kind = 'almoxarifado'");
  const [{ id: room }] = await as<{ id: string }>("admin", "insert into stock_locations (clinic_id, name) values ($1, 'Consultório 1') returning id", [clinic]);
  const [{ id }] = await as<{ id: string }>("recepcao", "insert into stock_items (clinic_id, name, unit, pack_name, pack_size) values ($1, 'Luva', 'un', 'caixa', 100) returning id", [clinic]);
  const mv = (who: "admin" | "recepcao" | "dentista", type: string, from: string, to: string | null, q: number, note: string | null = null) => as(who, "select stock_move($1, $2, $3, $4, $5, $6, $7)", [clinic, id, type, from, to, q, note]);
  const saldo = async () => Object.fromEntries((await as<{ l: string; q: number }>("dentista", "select location_id l, quantity::float q from stock_balances where stock_item_id = $1", [id])).map((r) => [r.l, r.q]));
  await expect(as("recepcao", "update stock_items set quantity = 9 where id = $1", [id])).rejects.toThrow("permission denied");
  await expect(as("admin", "update stock_balances set quantity = 9")).rejects.toThrow("permission denied");
  await mv("recepcao", "entrada", store, null, 300);
  await expect(mv("recepcao", "transferencia", store, room, 301)).rejects.toThrow("maior que o saldo");
  await expect(mv("recepcao", "transferencia", store, store, 1)).rejects.toThrow("outro local");
  await mv("recepcao", "transferencia", store, room, 100);
  await mv("dentista", "uso", room, null, 12);
  expect(await saldo()).toEqual({ [store]: 200, [room]: 88 });
  await expect(mv("dentista", "uso", room, null, 89)).rejects.toThrow("maior que o saldo");
  await expect(mv("dentista", "uso", store, null, 1)).rejects.toThrow("só o uso");
  for (const t of ["entrada", "perda", "ajuste", "transferencia"]) await expect(mv("dentista", t, room, store, 1, "x")).rejects.toThrow("só o uso");
  await expect(mv("recepcao", "ajuste", room, null, 80)).rejects.toThrow("motivo");
  await expect(mv("outsider" as "admin", "uso", room, null, 1)).rejects.toThrow("não tem permissão");
  expect(await as("dentista", "update stock_items set min_quantity = 2 where id = $1 returning id", [id])).toEqual([]);
  expect(await as("recepcao", "select quantity::float q from stock_items where id = $1", [id])).toEqual([{ q: 288 }]);
  expect(await as("recepcao", "select movement_type t, quantity::float q, balance_before::float a, balance_after::float d, to_balance_after::float p from stock_movements where stock_item_id = $1 order by created_at", [id])).toEqual([
    { t: "entrada", q: 300, a: 0, d: 300, p: null }, { t: "transferencia", q: 100, a: 300, d: 200, p: 100 }, { t: "uso", q: 12, a: 100, d: 88, p: null }]);
});

test("patrimônio: só a administração dá baixa", async () => {
  const [{ id: room }] = await as<{ id: string }>("admin", "select id from stock_locations where name = 'Consultório 1'");
  const [{ id }] = await as<{ id: string }>("admin", "insert into assets (clinic_id, name, category, quantity) values ($1, 'Espelho clínico', 'Instrumentais', 12) returning id", [clinic]);
  const act = (who: "admin" | "recepcao" | "dentista", action: string, q: number | null, loc: string | null, why: string | null) => as(who, "select asset_action($1, $2, $3, $4, $5, $6)", [clinic, id, action, q, loc, why]);
  for (const who of ["dentista", "recepcao"] as const) {
    await expect(act(who, "baixa", 1, null, "quebrou")).rejects.toThrow("não tem permissão");
    await expect(as(who, "insert into assets (clinic_id, name, category) values ($1, 'X', 'Y')", [clinic])).rejects.toThrow("row-level security");
    await expect(as(who, "update assets set quantity = 0")).rejects.toThrow("permission denied");
    expect((await as(who, "select 1 from assets")).length).toBe(1);
  }
  await expect(as("admin", "update assets set status = 'baixado'")).rejects.toThrow("permission denied");
  await expect(act("admin", "baixa", 1, null, " ")).rejects.toThrow("motivo");
  await act("admin", "mudanca", null, room, null);
  await act("admin", "baixa", 2, null, "quebrou");
  expect(await as("admin", "select quantity, status from assets where id = $1", [id])).toEqual([{ quantity: 10, status: "em_uso" }]);
  await expect(act("admin", "baixa", 11, null, "x")).rejects.toThrow("Confira");
  await act("admin", "baixa", 10, null, "descarte");
  await expect(act("admin", "manutencao", null, null, "x")).rejects.toThrow("já foi baixado");
  expect((await as("dentista", "select 1 from asset_events")).length).toBe(3);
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

test("prótese: envio, chegada com custo em contas, ajuste sem duplicar e instalação", async () => {
  const [{ id }] = await as<{ id: string }>("dentista", "insert into prosthetics (clinic_id, patient_id, description, lab) values ($1, $2, 'Coroa', 'Lab') returning id", [clinic, patient]);
  const act = (who: keyof typeof U, action: string, due: string | null = null, cost: number | null = null, bill: string | null = null, note: string | null = null) => as(who, "select prosthetic_action($1, $2, $3, $4, $5, $6, $7)", [clinic, id, action, due, cost, bill, note]);
  await expect(as("dentista", "update prosthetics set status = 'instalada'")).rejects.toThrow("permission denied");
  await expect(act("outsider", "enviar", "2099-01-10")).rejects.toThrow("não tem permissão");
  await expect(act("recepcao", "receber")).rejects.toThrow("situação desta prótese mudou");
  await expect(act("recepcao", "enviar", "2020-01-01")).rejects.toThrow("entrega prevista");
  await act("recepcao", "enviar", "2099-01-10");
  await expect(act("recepcao", "receber", null, null, "2099-02-01")).rejects.toThrow("Informe o custo");
  await act("recepcao", "receber", null, 150, "2099-02-01");
  await expect(act("dentista", "ajuste", "2099-01-20")).rejects.toThrow("motivo");
  await act("dentista", "ajuste", "2099-01-20", null, null, "cor errada");
  await expect(act("recepcao", "receber", null, 150, "2099-02-01")).rejects.toThrow("já está em Contas");
  await act("recepcao", "receber", null, 999);
  await act("dentista", "instalar");
  await expect(act("admin", "cancelar", null, null, null, "x")).rejects.toThrow("mudou");
  expect(await as("dentista", "select status, cost::float c from prosthetics where id = $1", [id])).toEqual([{ status: "instalada", c: 150 }]);
  expect(await as("admin", "select description d, amount::float a from accounts_payable where category = 'Laboratório de prótese'")).toEqual([{ d: "Coroa de Paciente Teste", a: 150 }]);
  expect((await as("recepcao", "select 1 from prosthetic_events")).length).toBe(5);
});
