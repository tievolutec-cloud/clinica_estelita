import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_PROFILES, PERMISSIONS } from "@/lib/permissoes";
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

const profile = async (name: string) => (await db.query<{ id: string }>("select id from access_profiles where clinic_id = $1 and name = $2", [clinic, name])).rows[0].id;

beforeAll(async () => {
  db = new PGlite();
  // Imita só o que as migrações usam do Supabase.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid, bucket_id text, name text);
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to authenticated; grant all on storage.objects to authenticated;
    alter default privileges in schema public grant all on tables to authenticated;
    alter default privileges in schema public grant all on sequences to authenticated;
  `);
  for (const f of ["001_initial_schema", "002_security_audit", "003_operacao_completa", "004_atendimento_para_recepcao", "005_insumos_e_patrimonio", "006_proteses", "007_espera_e_imagens", "008_comissoes", "009_cartoes_e_notas", "010_convenios", "011_boleto_automatico", "012_usuarios", "013_reforco_de_acesso", "014_perfis_de_acesso", "015_agendamento_pelo_site"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8").replace("create extension if not exists pgcrypto;", "")).catch((e) => { throw new Error(`${f}: ${e.message} pos ${e.position} ${e.where ?? ""} ${e.internalQuery ?? ""}`); });
  for (const [name, id] of Object.entries(U)) await db.query("insert into auth.users values ($1, $2)", [id, `${name}@teste.local`]);
  clinic = (await db.query<{ id: string }>("insert into clinics (name) values ('Teste') returning id")).rows[0].id;
  for (const [u, p] of [["admin", "Administração"], ["recepcao", "Recepção"], ["dentista", "Dentista"]] as const) await db.query("insert into clinic_members (clinic_id, user_id, profile_id) values ($1, $2, $3)", [clinic, U[u], await profile(p)]);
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

test("imagens são clínicas e ficam na pasta do paciente; espera é da equipe", async () => {
  const add = (who: keyof typeof U, path: string) => as(who, "insert into patient_files (clinic_id, patient_id, kind, taken_at, path, mime) values ($1, $2, 'Foto', '2026-12-01', $3, 'image/png')", [clinic, patient, path]);
  const put = (who: keyof typeof U, name: string) => as(who, "insert into storage.objects (bucket_id, name) values ('clinical-files', $1)", [name]);
  await add("dentista", `${clinic}/${patient}/a.png`);
  await expect(add("dentista", `${clinic}/outro/a.png`)).rejects.toThrow("check constraint");
  await expect(add("recepcao", `${clinic}/${patient}/b.png`)).rejects.toThrow("row-level security");
  await put("dentista", `${clinic}/${patient}/a.png`);
  for (const [who, name] of [["recepcao", clinic], ["outsider", clinic], ["dentista", "outra-clinica"]] as const) await expect(put(who, `${name}/x.png`)).rejects.toThrow("row-level security");
  expect(await as("recepcao", "select 1 from patient_files union all select 1 from storage.objects")).toEqual([]);
  await expect(as("admin", "delete from patient_files")).rejects.toThrow("permission denied");
  await expect(as("admin", "update patient_files set archived_at = now()")).rejects.toThrow("check constraint");
  await as("dentista", "update patient_files set archived_at = now(), archive_reason = 'repetida'");
  const [w] = await as<{ id: string }>("recepcao", "insert into waitlist (clinic_id, patient_id, period) values ($1, $2, 'manha') returning id", [clinic, patient]);
  await as("recepcao", "update waitlist set status = 'desistiu' where id = $1", [w.id]);
  expect(await as("outsider", "select 1 from waitlist")).toEqual([]);
});

test("comissão ajustável: a mais específica vale, o passado não muda e o estorno desconta", async () => {
  const one = async (sql: string, p: unknown[]) => (await as<{ id: string }>("admin", sql, p))[0].id;
  const prof = await one("insert into professionals (clinic_id, name) values ($1, 'Dentista Comissão') returning id", [clinic]);
  const [canal, limpeza] = [await one("insert into procedures (clinic_id, name, price) values ($1, 'Canal C', 200) returning id", [clinic]), await one("insert into procedures (clinic_id, name, price) values ($1, 'Limpeza C', 100) returning id", [clinic])];
  const rule = (proc: string | null, kind: string, rate: number, basis: string, start = "(now() at time zone 'America/Belem')::date", who: keyof typeof U = "admin") => as<{ id: string }>(who, `insert into commission_rules (clinic_id, provider_id, procedure_id, kind, rate, basis, starts_on) values ($1, $2, $3, $4, $5, $6, ${start}) returning id`, [clinic, prof, proc, kind, rate, basis]);
  const launch = async (...procs: string[]) => (await as<{ id: string }>("dentista", "select launch_visit($1, $2, null, $3, '{}', $4, null) as id", [clinic, patient, prof, JSON.stringify(procs.map((p) => ({ procedure_id: p, quantity: 1 })))]))[0].id;
  const lines = () => as<{ d: string; f: number; e: number; p: number }>("admin", "select description d, full_amount::float f, earned::float e, paid::float p from commission_lines where provider_id = $1 order by description, full_amount", [prof]);
  await expect(rule(null, "percentual", 40, "recebido", "'2020-01-01'")).rejects.toThrow("row-level security");
  await expect(rule(null, "percentual", 40, "recebido", undefined, "dentista")).rejects.toThrow("row-level security");
  await launch(canal);
  expect(await lines()).toEqual([]);
  await rule(null, "percentual", 40, "recebido");
  await rule(limpeza, "fixo", 25, "realizado");
  const account = await launch(canal, limpeza);
  expect(await lines()).toEqual([{ d: "Canal C", f: 80, e: 0, p: 0 }, { d: "Limpeza C", f: 25, e: 25, p: 0 }]);
  // Desconto de 30 em 300: o canal passa a valer 180.
  await as("recepcao", "select arrange_charge($1, $2, 30, 2, '2099-01-10')", [clinic, account]);
  const [inst] = await as<{ id: string }>("admin", "select id from receivable_installments where account_receivable_id = $1 order by installment_number", [account]);
  await pay(inst.id, [{ method: "pix", amount: 135 }]);
  expect(await lines()).toEqual([{ d: "Canal C", f: 72, e: 36, p: 0 }, { d: "Limpeza C", f: 25, e: 25, p: 0 }]);
  // Regra nova no mesmo dia vale só para o que for feito depois.
  await rule(null, "percentual", 10, "realizado");
  await launch(canal);
  expect((await lines()).map((l) => l.f)).toEqual([20, 72, 25]);
  const close = (who: keyof typeof U) => as(who, "select close_commission($1, $2, '2099-01-31')", [clinic, prof]);
  await expect(close("recepcao")).rejects.toThrow("não tem permissão");
  await close("admin");
  expect(await as("admin", "select amount::float a from accounts_payable where category = 'Comissões'")).toEqual([{ a: 81 }]);
  await expect(close("admin")).rejects.toThrow("Não há comissão");
  const [pg] = await as<{ id: string }>("admin", "select id from payments where installment_id = $1", [inst.id]);
  await as("admin", "select reverse_payment($1, $2, 'devolvido')", [clinic, pg.id]);
  expect((await lines()).find((l) => l.f === 72)).toEqual({ d: "Canal C", f: 72, e: 0, p: 36 });
  await expect(close("admin")).rejects.toThrow("Não há comissão");
  // Conta cancelada devolve o valor para o próximo fechamento.
  await as("admin", "update accounts_payable set status = 'cancelado' where category = 'Comissões'");
  await close("admin");
  expect((await as<{ a: number }>("admin", "select amount::float a from commission_payouts order by created_at")).map((x) => x.a)).toEqual([81, 45]);
  for (const who of ["dentista", "recepcao", "outsider"] as const) expect(await as(who, "select 1 from commission_lines")).toEqual([]);
  await expect(as("admin", "update commission_rules set rate = 99")).rejects.toThrow("permission denied");
});

const today = "(now() at time zone 'America/Belem')::date";
const openCash = async () => { if (!(await as("recepcao", "select 1 from cash_sessions where closed_at is null")).length) await as("recepcao", "select open_cash($1, 0)", [clinic]); };

test("taxa do cartão: desconta só quando ligada e o passado não muda; nota acompanha o recebimento", async () => {
  await openCash();
  const fee = (who: keyof typeof U, a: number, b: number, p: number, start = today) => as(who, `insert into card_fees (clinic_id, method, from_installments, to_installments, percent, days, monthly, starts_on) values ($1, 'credito', $2, $3, $4, 30, true, ${start})`, [clinic, a, b, p]);
  await expect(fee("recepcao", 1, 1, 3)).rejects.toThrow("row-level security");
  await expect(fee("admin", 1, 1, 3, "'2020-01-01'")).rejects.toThrow("row-level security");
  await fee("admin", 1, 1, 3); await fee("admin", 2, 6, 4);
  const take = async (n: number) => { const [{ id }] = await as<{ id: string }>("recepcao", "select register_payment($1, $2, null, 'Cartão', $3) as id", [clinic, patient, JSON.stringify([{ method: "credito", amount: 100, installments: n }])]); return (await as<{ id: string; f: number; m: boolean; d: number; inv: string }>("recepcao", `select id, fee_amount::float f, settles_monthly m, settles_on - ${today} as d, invoice_id inv from payments where id = $1`, [id]))[0]; };
  const one = await take(1), three = await take(3), ten = await take(10);
  expect([one.f, one.m, one.d]).toEqual([3, false, 30]);
  expect([three.f, three.m]).toEqual([4, true]);
  expect([ten.f, ten.d]).toEqual([0, null]);
  await fee("admin", 1, 1, 5);
  expect((await take(1)).f).toBe(5);
  expect(await as("recepcao", "select fee_amount::float f from payments where id = $1", [one.id])).toEqual([{ f: 3 }]);
  await as("admin", "update clinics set deduct_card_fee = false, invoice_auto = false where id = $1", [clinic]);
  const off = await take(1);
  expect([off.f, off.inv]).toEqual([0, null]);
  await as("recepcao", "select request_invoice($1, $2)", [clinic, off.id]);
  await expect(as("recepcao", "select request_invoice($1, $2)", [clinic, off.id])).rejects.toThrow("já tem nota");
  await as("admin", "update clinics set deduct_card_fee = true, invoice_auto = true where id = $1", [clinic]);

  const act = (id: string, a: string, number: string | null, key: string | null, reason: string | null) => as("recepcao", `select invoice_action($1, $2, $3, $4, $5, ${today}, $6)`, [clinic, id, a, number, key, reason]);
  await expect(act(one.inv, "emitir", "10", "123", null)).rejects.toThrow("50 números");
  await act(one.inv, "emitir", "10", "1".repeat(50), null);
  await expect(act(one.inv, "emitir", "11", null, null)).rejects.toThrow("já mudou de situação");
  for (const p of [one, three]) await as("admin", "select reverse_payment($1, $2, 'devolvido')", [clinic, p.id]);
  const inv = (id: string) => as("recepcao", "select status, must_cancel from invoices where id = $1", [id]);
  expect(await inv(one.inv)).toEqual([{ status: "emitida", must_cancel: true }]);
  expect(await inv(three.inv)).toEqual([{ status: "dispensada", must_cancel: false }]);
  await act(one.inv, "cancelar", null, null, "estorno");
  expect(await inv(one.inv)).toEqual([{ status: "cancelada", must_cancel: false }]);
  expect(await as("dentista", "select 1 from invoices")).toEqual([]);
  await expect(as("admin", "update invoices set amount = 1")).rejects.toThrow("permission denied");
});

test("convênio próprio: mensalidade, bloqueio e preço de associado", async () => {
  await openCash();
  const one = async (sql: string, p: unknown[], who: keyof typeof U = "admin") => (await as<{ id: string }>(who, sql, p))[0].id;
  const person = (n: string) => one("insert into patients (clinic_id, full_name) values ($1, $2) returning id", [clinic, n], "recepcao");
  const [a, b, c] = [await person("Titular"), await person("Dependente"), await person("Terceiro")];
  const plan = await one("insert into health_plans (clinic_id, kind, name, holder_fee, dependent_fee, max_people, discount_percent, block_after_days, needs_first_payment) values ($1, 'proprio', 'Plano T', 40, 5, 2, 20, 15, true) returning id", [clinic]);
  await expect(as("recepcao", "update health_plans set holder_fee = 1 where id = $1 returning id", [plan])).resolves.toEqual([]);
  const [x, y] = [await one("insert into procedures (clinic_id, name, price) values ($1, 'Serviço X', 200) returning id", [clinic]), await one("insert into procedures (clinic_id, name, price) values ($1, 'Serviço Y', 100) returning id", [clinic])];
  await as("admin", "insert into plan_prices (clinic_id, plan_id, procedure_id, patient_amount) values ($1, $2, $3, 30)", [clinic, plan, y]);
  const join = (holder: string, deps: string[], start: string) => one(`select save_membership($1, null, $2, $3, $4, ${start}, 31) as id`, [clinic, plan, holder, deps], "recepcao");
  await expect(join(a, [b, c], today)).rejects.toThrow("até 2 pessoas");
  const m = await join(a, [b], "'2026-01-15'");
  await expect(join(b, [], today)).rejects.toThrow("já está em outro contrato");
  const gen = async (month: string, n: number) => (await as<{ n: number }>("recepcao", "select generate_dues($1, $2, $3, $4) as n", [clinic, m, month, n]))[0].n;
  expect(await gen("2026-01-01", 2)).toBe(2);
  expect(await gen("2026-01-01", 3)).toBe(1);
  const dues = await as<{ id: string; d: string; v: number }>("recepcao", "select i.id, due_date::text d, amount::float v from receivable_installments i join accounts_receivable r on r.id = i.account_receivable_id where r.membership_id = $1 order by due_date", [m]);
  expect(dues.map((d) => [d.d, d.v])).toEqual([["2026-01-31", 45], ["2026-02-28", 45], ["2026-03-31", 45]]);
  const blocked = async () => (await as<{ blocked: string | null }>("dentista", "select blocked from patient_plans where patient_id = $1", [b]))[0].blocked;
  expect(await blocked()).toBe("Falta pagar a primeira mensalidade");
  const payDue = (id: string) => as("recepcao", "select register_payment($1, null, $2, 'Mensalidade', $3)", [clinic, id, JSON.stringify([{ method: "pix", amount: 45 }])]);
  await payDue(dues[0].id);
  expect(await blocked()).toBe("Mensalidade atrasada");
  const prof = await one("insert into professionals (clinic_id, name) values ($1, 'Dentista Convênio') returning id", [clinic]);
  const launch = (p: string, pl: string | null) => one("select launch_visit($1, $2, null, $3, '{}', $4, null, $5) as id", [clinic, p, prof, JSON.stringify([{ procedure_id: x, quantity: 1 }, { procedure_id: y, quantity: 2 }]), pl], "dentista");
  await expect(launch(b, plan)).rejects.toThrow("Mensalidade atrasada");
  await payDue(dues[1].id); await payDue(dues[2].id);
  expect(await blocked()).toBeNull();
  await expect(launch(c, plan)).rejects.toThrow("não está neste convênio");
  // 200 com 20% de desconto + 2 x 30 do preço próprio.
  expect(await as("recepcao", "select total::float t from accounts_receivable where id = $1", [await launch(b, plan)])).toEqual([{ t: 220 }]);
  expect(await as("recepcao", "select total::float t from accounts_receivable where id = $1", [await launch(b, null)])).toEqual([{ t: 400 }]);
  await as("recepcao", "select generate_dues($1, $2, '2099-01-01', 1)", [clinic, m]);
  await as("recepcao", "select cancel_membership($1, $2, 'mudou de cidade')", [clinic, m]);
  expect(await as("recepcao", "select status from accounts_receivable where membership_id = $1 order by competence", [m])).toEqual(["pago", "pago", "pago", "cancelado"].map((status) => ({ status })));
  expect(await as("dentista", "select 1 from patient_plans where patient_id = $1", [b])).toEqual([]);
  expect(await as("outsider", "select 1 from memberships")).toEqual([]);
});

test("convênio de empresa: paciente paga a parte dele, a empresa paga a guia e a glosa baixa a comissão", async () => {
  const one = async (sql: string, p: unknown[], who: keyof typeof U = "admin") => (await as<{ id: string }>(who, sql, p))[0].id;
  const plan = await one("insert into health_plans (clinic_id, kind, name, pay_days) values ($1, 'empresa', 'Empresa T', 30) returning id", [clinic]);
  const [x, y] = [await one("insert into procedures (clinic_id, name, price) values ($1, 'Coberto', 200) returning id", [clinic]), await one("insert into procedures (clinic_id, name, price) values ($1, 'Não coberto', 50) returning id", [clinic])];
  await as("admin", "insert into plan_prices (clinic_id, plan_id, procedure_id, patient_amount, plan_amount) values ($1, $2, $3, 20, 80)", [clinic, plan, x]);
  const p = await one("insert into patients (clinic_id, full_name, plan_id, plan_valid_until) values ($1, 'Conveniado', $2, '2020-01-01') returning id", [clinic, plan], "recepcao");
  const prof = await one("insert into professionals (clinic_id, name) values ($1, 'Dentista Empresa') returning id", [clinic]);
  await as("admin", `insert into commission_rules (clinic_id, provider_id, kind, rate, basis, starts_on) values ($1, $2, 'percentual', 10, 'recebido', ${today})`, [clinic, prof]);
  const launch = (...ids: string[]) => one("select launch_visit($1, $2, null, $3, '{}', $4, null, $5) as id", [clinic, p, prof, JSON.stringify(ids.map((procedure_id) => ({ procedure_id, quantity: 1 }))), plan], "dentista");
  await expect(launch(x)).rejects.toThrow("Carteirinha vencida");
  await as("recepcao", "update patients set plan_valid_until = null where id = $1", [p]);
  const account = await launch(x, y);
  // Desconto mexe só na parte do paciente (20 + 50).
  await expect(as("recepcao", "select arrange_charge($1, $2, 70, 1, '2099-01-10')", [clinic, account])).rejects.toThrow("menor que o total");
  await as("recepcao", "select arrange_charge($1, $2, 10, 1, '2099-01-10')", [clinic, account]);
  expect(await as("recepcao", "select a.total::float a, b.total::float b from accounts_receivable a join budgets b on b.id = a.budget_id where a.id = $1", [account])).toEqual([{ a: 60, b: 140 }]);
  const [claim] = await as<{ id: string; amount: number }>("recepcao", "select id, amount::float from plan_claims where patient_id = $1", [p]);
  expect(claim.amount).toBe(80);
  const act = (who: keyof typeof U, a: string, v: number | null, note: string | null) => as(who, `select claim_action($1, $2, $3, ${today}, $4, 'G1', $5)`, [clinic, claim.id, a, v, note]);
  await expect(act("admin", "receber", 80, null)).rejects.toThrow("já mudou de situação");
  await act("recepcao", "enviar", null, null);
  await expect(act("recepcao", "receber", 80, null)).rejects.toThrow("não tem permissão");
  await expect(act("admin", "receber", 90, null)).rejects.toThrow("Confira o valor");
  await expect(act("admin", "receber", 60, null)).rejects.toThrow("motivo da glosa");
  await act("admin", "receber", 60, "código errado");
  const lines = () => as<{ f: number; e: number }>("admin", "select sum(full_amount)::float f, sum(earned)::float e from commission_lines where provider_id = $1", [prof]);
  // Base: 60 do paciente + 60 da empresa. Só a empresa pagou.
  expect(await lines()).toEqual([{ f: 12, e: 6 }]);
  await act("admin", "receber", 20, null);
  expect(await as("admin", "select status, received::float r, denied::float d from plan_claims where id = $1", [claim.id])).toEqual([{ status: "paga", r: 80, d: 0 }]);
  expect((await as("admin", "select payer_name from invoices where payer_name = 'Empresa T'")).length).toBe(2);
  expect(await as("dentista", "select 1 from plan_claims")).toEqual([]);
});

test("boleto automático: reserva única, baixa fora do caixa, pagamento em dobro e chaves protegidas", async () => {
  const one = async (sql: string, p: unknown[], who: keyof typeof U = "admin") => (await as<{ id: string }>(who, sql, p))[0].id;
  const row = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
  const plan = await one("insert into health_plans (clinic_id, kind, name, holder_fee) values ($1, 'proprio', 'Plano B', 50) returning id", [clinic]);
  const p = await one("insert into patients (clinic_id, full_name) values ($1, 'Titular Boleto') returning id", [clinic], "recepcao");
  const m = await one("select save_membership($1, null, $2, $3, '{}', '2098-01-01', 10) as id", [clinic, plan, p], "recepcao");
  await as("recepcao", "select generate_dues($1, $2, '2098-01-01', 4)", [clinic, m]);
  const [a, b, c, d] = (await as<{ id: string }>("recepcao", "select i.id from receivable_installments i join accounts_receivable r on r.id = i.account_receivable_id where r.membership_id = $1 order by due_date", [m])).map((x) => x.id);
  const start = (i: string, who: keyof typeof U = "recepcao") => one("select start_bank_charge($1, $2) as id", [clinic, i], who);
  await expect(start(a)).rejects.toThrow("Escolha o banco");
  await as("admin", "update clinics set boleto_provider = 'inter' where id = $1", [clinic]);
  const conn = (await row<{ id: string }>("insert into bank_connections (clinic_id, provider, sandbox, status) values ($1, 'inter', false, 'erro') returning id", [clinic])).id;
  await db.query("insert into bank_secrets values ($1, 'cifrado', 'x')", [conn]);
  await expect(start(a)).rejects.toThrow("não está pronta");
  await db.query("update bank_connections set status = 'ok'");
  await expect(start(a, "dentista")).rejects.toThrow("não tem permissão");
  await expect(as("admin", "select * from bank_secrets")).rejects.toThrow("permission denied");
  await expect(as("admin", "update bank_connections set status = 'ok'")).rejects.toThrow("permission denied");
  await expect(as("admin", "select settle_bank_charge($1, 50, 0, '2098-01-10')", [conn])).rejects.toThrow("permission denied");
  expect(await as("dentista", "select 1 from bank_connections")).toEqual([]);

  const ch = await start(a);
  await expect(start(a)).rejects.toThrow("sendo emitido");
  await db.query("update bank_charges set created_at = now() - interval '1 minute' where id = $1", [ch]);
  expect(await start(a)).toBe(ch);
  await db.query("select update_bank_charge($1, 'aberto', 'ext-1', 'LINHA', null, null)", [ch]);
  await expect(start(a)).rejects.toThrow("já tem boleto");
  expect(await row("select boleto from receivable_installments where id = $1", [a])).toEqual({ boleto: "LINHA" });
  // Pago com atraso: 50 da mensalidade e 1,50 de multa e juros. O caixa não muda.
  const cash = await row("select count(*)::int n from cash_movements");
  expect(await row("select settle_bank_charge($1, 51.50, 1, '2098-01-12') ok", [ch])).toEqual({ ok: true });
  expect(await row("select settle_bank_charge($1, 51.50, 1, '2098-01-12') ok", [ch])).toEqual({ ok: false });
  expect((await db.query("select amount::float a, notes like 'Multa%' extra from payments where patient_id = $1 order by amount", [p])).rows).toEqual([{ a: 1.5, extra: true }, { a: 50, extra: false }]);
  expect(await row("select status from receivable_installments where id = $1", [a])).toEqual({ status: "pago" });
  expect(await row("select amount::float a from invoices where patient_id = $1", [p])).toEqual({ a: 51.5 });
  // Estorno funciona sem caixa e não lança nada nele.
  await as("admin", "select reverse_payment($1, (select id from payments where installment_id = $2), 'teste')", [clinic, a]);
  expect(await row("select count(*)::int n from cash_movements")).toEqual(cash);

  // Recebeu no caixa e o boleto também foi pago: não soma duas vezes, avisa para devolver.
  const dup = await start(b);
  await openCash();
  await as("recepcao", "select register_payment($1, null, $2, 'Mensalidade', $3)", [clinic, b, JSON.stringify([{ method: "pix", amount: 50 }])]);
  await db.query("select settle_bank_charge($1, 50, 0, '2098-02-10')", [dup]);
  expect(await row("select paid_amount::float v from receivable_installments where id = $1", [b])).toEqual({ v: 50 });
  expect(await row("select must_refund from bank_charges where id = $1", [dup])).toEqual({ must_refund: true });
  await expect(as("recepcao", "select resolve_refund($1, $2, 'devolvido')", [clinic, dup])).rejects.toThrow("não tem permissão");
  await as("admin", "select resolve_refund($1, $2, 'devolvido')", [clinic, dup]);

  // Boleto de testes nunca baixa mensalidade nem sai no carnê.
  await db.query("update bank_connections set sandbox = true");
  const fake = await start(c);
  await db.query("select update_bank_charge($1, 'aberto', 'ext-2', 'TESTE', null, null)", [fake]);
  await db.query("select settle_bank_charge($1, 50, 0, '2098-03-10')", [fake]);
  expect(await row("select paid_amount::float v, boleto from receivable_installments where id = $1", [c])).toEqual({ v: 0, boleto: null });
  // Recusado: libera a parcela para tentar de novo.
  const bad = await start(d);
  await db.query("select update_bank_charge($1, 'erro', null, null, null, 'Falta CEP')", [bad]);
  expect(await start(d)).not.toBe(bad);
});

test("usuários: só a administração muda acesso, ninguém se rebaixa e o bloqueio vale na hora", async () => {
  const id = async (u: keyof typeof U) => (await db.query<{ id: string }>("select id from clinic_members where user_id = $1", [U[u]])).rows[0].id;
  const set = async (who: keyof typeof U, m: string, name: string, active = true) => as(who, "select set_member($1, $2, 'Nome Novo', $3, $4)", [clinic, m, await profile(name), active]);
  const [adm, rec] = [await id("admin"), await id("recepcao")];
  expect((await db.query("select email from clinic_members where id = $1", [rec])).rows).toEqual([{ email: "recepcao@teste.local" }]);
  await expect(set("recepcao", rec, "Administração")).rejects.toThrow("não tem permissão");
  await expect(as("admin", "update clinic_members set active = true")).rejects.toThrow("permission denied");
  await expect(set("admin", adm, "Recepção")).rejects.toThrow("próprio perfil");
  await expect(set("admin", adm, "Administração", false)).rejects.toThrow("próprio perfil");
  await expect(set("outsider", rec, "Administração")).rejects.toThrow("não tem permissão");
  expect((await as("recepcao", "select 1 from patients limit 1")).length).toBe(1);
  await set("admin", rec, "Recepção", false);
  expect(await as("recepcao", "select 1 from patients limit 1")).toEqual([]);
  await set("admin", rec, "Recepção");
  expect((await db.query("select full_name from profiles where id = $1", [U.recepcao])).rows).toEqual([{ full_name: "Nome Novo" }]);
});

test("perfis: a tela e o banco usam a mesma lista e os mesmos perfis iniciais", async () => {
  expect((await db.query<{ k: string[] }>("select known_permissions() k")).rows[0].k).toEqual(PERMISSIONS);
  expect((await db.query("select name, description, full_access, permissions from access_profiles where clinic_id = $1 order by created_at", [clinic])).rows).toEqual(DEFAULT_PROFILES);
});

test("perfis: só a administração edita, o acesso total é fixo e quem altera também vê", async () => {
  const save = (who: keyof typeof U, id: string | null, name: string, perms: string[]) => as<{ id: string }>(who, "select save_profile($1, $2, $3, null, $4) id", [clinic, id, name, perms]);
  await expect(save("recepcao", await profile("Recepção"), "Recepção", ["contas.ver"])).rejects.toThrow("não tem permissão");
  await expect(as("recepcao", "update access_profiles set full_access = true")).rejects.toThrow("permission denied");
  await expect(save("admin", await profile("Administração"), "Administração", [])).rejects.toThrow("não pode ser alterado");
  await expect(save("admin", null, "recepção", ["agenda.ver"])).rejects.toThrow("Já existe");
  await expect(save("admin", null, "Outro", ["tudo"])).rejects.toThrow("desconhecida");
  const [{ id }] = await save("admin", null, "Auxiliar", ["prontuario.editar", "caixa.receber"]);
  expect((await db.query("select permissions from access_profiles where id = $1", [id])).rows).toEqual([{ permissions: ["pacientes.ver", "prontuario.ver", "prontuario.editar", "caixa.ver", "caixa.receber"] }]);
  await expect(as("admin", "select delete_profile($1, $2)", [clinic, await profile("Dentista")])).rejects.toThrow("Há usuários");
  await expect(as("dentista", "select delete_profile($1, $2)", [clinic, id])).rejects.toThrow("não tem permissão");
  await as("admin", "select delete_profile($1, $2)", [clinic, id]);
});

test("perfis: cada caixinha libera só a sua parte, e a mudança vale na hora", async () => {
  const mine = await profile("Recepção"), original = DEFAULT_PROFILES[1].permissions;
  const only = (...p: string[]) => as("admin", "select save_profile($1, $2, 'Recepção', null, $3)", [clinic, mine, p]);
  const no = "não tem permissão", call = (sql: string, ...more: unknown[]) => as("recepcao", sql, [clinic, ...more]);
  // Toda função que confere permissão entra aqui. Com a permissão certa, o erro passa a ser outro (faltam dados) ou nenhum.
  const zero = "00000000-0000-0000-0000-0000000000ff";
  const guarded: Record<string, string> = {
    save_budget: "orcamentos.editar", approve_budget: "orcamentos.aprovar", launch_visit: "agenda.lancar", complete_item: "agenda.lancar", open_cash: "caixa.abrir", close_cash: "caixa.abrir", cash_movement: "caixa.retirar", register_payment: "caixa.receber", arrange_charge: "caixa.desconto",
    cancel_charge: "caixa.estornar", reverse_payment: "caixa.estornar", resolve_refund: "caixa.estornar", pay_payable: "contas.editar", close_commission: "contas.comissoes", prosthetic_action: "proteses.editar", asset_action: "estoque.patrimonio", stock_move: "estoque.usar", save_membership: "convenios.associados",
    cancel_membership: "convenios.associados", generate_dues: "convenios.mensalidades", set_boleto: "convenios.mensalidades", start_bank_charge: "convenios.mensalidades", claim_action: "convenios.receber", request_invoice: "notas.editar", invoice_action: "notas.editar",
  };
  const fns = (await db.query<{ f: string; sql: string }>("select proname f, 'select ' || proname || '($1' || coalesce((select string_agg(', null::' || format_type(t, null), '' order by n) from unnest(proargtypes::oid[]) with ordinality u(t, n) where n > 1), '') || ')' sql from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%require_permission(p_clinic%'")).rows;
  expect(fns.map((x) => x.f).sort()).toEqual(Object.keys(guarded).sort());
  const outcome = (sql: string) => call(sql).then(() => "ok", (e: Error) => e.message);
  await only(...PERMISSIONS.filter((p) => !Object.values(guarded).includes(p) && p !== "estoque.editar"));
  for (const { f, sql } of fns) expect(await outcome(sql), f).toContain(no);
  for (const { f, sql } of fns) { await only(guarded[f]); expect(await outcome(sql), f).not.toContain(no); }

  // Leitura: sem a caixinha a lista vem vazia; com ela, aparece.
  const tables: [string, string][] = [["patients", "pacientes.ver"], ["appointments", "agenda.ver"], ["medical_records", "prontuario.ver"], ["budgets", "orcamentos.ver"], ["payments", "caixa.ver"], ["cash_sessions", "caixa.ver"], ["stock_items", "estoque.ver"], ["assets", "estoque.ver"], ["prosthetics", "proteses.ver"], ["waitlist", "contatos.ver"], ["accounts_payable", "contas.ver"], ["commissions", "contas.ver"], ["invoices", "notas.ver"], ["plan_claims", "convenios.ver"]];
  const count = async (t: string) => (await as("recepcao", `select 1 from ${t} limit 1`)).length;
  for (const [t, perm] of tables) {
    expect((await db.query(`select 1 from ${t} limit 1`)).rows.length, `${t} sem dados no teste`).toBe(1);
    await only(t.startsWith("stock") || t === "assets" ? "agenda.ver" : "estoque.ver"); expect(await count(t), t).toBe(0);
    await only(perm); expect(await count(t), t).toBe(1);
  }
  // Escrita direta nas tabelas.
  await only("pacientes.ver", "config.precos");
  await expect(call("insert into patients (clinic_id, full_name) values ($1, 'Não pode')")).rejects.toThrow("row-level security");
  await call("insert into procedures (clinic_id, name, category, price, duration_min) values ($1, 'Pelo perfil', 'Teste', 10, 30)");
  await expect(call("insert into professionals (clinic_id, name) values ($1, 'Não pode')")).rejects.toThrow("row-level security");
  await only("pacientes.editar"); await call("insert into patients (clinic_id, full_name) values ($1, 'Agora pode')");

  // Arquivos do prontuário: ver não deixa enviar, e o de outra clínica nunca aparece.
  await db.query("insert into storage.objects values (gen_random_uuid(), 'clinical-files', $1), (gen_random_uuid(), 'clinical-files', $2)", [`${clinic}/a.png`, `${zero}/b.png`]);
  const files = () => as<{ name: string }>("recepcao", "select name from storage.objects where bucket_id = 'clinical-files' and name in ($1, $2)", [`${clinic}/a.png`, `${zero}/b.png`]);
  await only("pacientes.ver"); expect(await files()).toEqual([]);
  await only("prontuario.ver"); expect(await files()).toEqual([{ name: `${clinic}/a.png` }]);
  await expect(as("recepcao", "insert into storage.objects values (gen_random_uuid(), 'clinical-files', $1)", [`${clinic}/c.png`])).rejects.toThrow("row-level security");
  await only("prontuario.editar"); await as("recepcao", "insert into storage.objects values (gen_random_uuid(), 'clinical-files', $1)", [`${clinic}/c.png`]);

  // A equipe só aparece para a administração; cada um enxerga a si mesmo.
  expect((await as("recepcao", "select user_id from clinic_members")).length).toBe(1);
  await only(...original);
});

test("agendamento pelo site: só vaga livre, sem abrir nenhuma tabela", async () => {
  const anon = <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => db.transaction(async (tx) => { await tx.exec("set local role anon"); return (await tx.query<T>(sql, params)).rows; }) as Promise<T[]>;
  const free = async () => (await anon<{ at: string }>("select to_char(starts_at at time zone 'America/Belem', 'YYYY-MM-DD HH24:MI ID') as at from site_available(null, 45)")).map((r) => r.at);
  const book = (at: string, name: string, phone: string, guardian: string | null = null) => anon("select site_book(($1::timestamp) at time zone 'America/Belem', $2, $3, 'Meu dente está doendo', $4)", [at.slice(0, 16), name, phone, guardian]);
  await db.query("delete from schedule_blocks"); const all = await free();
  expect(all.length).toBeGreaterThan(300);
  for (const s of all) { const [, h, d] = s.split(" "); expect(h >= "08:00" && h < (d === "6" ? "12:00" : "18:00") && !(h >= "12:00" && h < "14:00") && d !== "7", s).toBe(true); }

  const [a, b, c, d, e] = all.slice(-5);
  await book(a, " Maria  da Silva ", "+55 (91) 98888-7777");
  const [row] = await as<{ origin: string; status: string; notes: string; full_name: string; whatsapp: string; provider_id: null }>("recepcao", "select a.origin, a.status, a.notes, a.provider_id, p.full_name, p.whatsapp from appointments a join patients p on p.id = a.patient_id where a.origin = 'site'");
  expect(row).toEqual({ origin: "site", status: "agendado", notes: "Agendado pelo site. Motivo: Meu dente está doendo.", provider_id: null, full_name: "Maria da Silva", whatsapp: "(91) 98888-7777" });
  expect(await free()).not.toContain(a);
  await expect(book(a, "Outra Pessoa", "91977776666")).rejects.toThrow("não está mais livre");

  // Mesma pessoa reaproveita a ficha; o filho, no mesmo telefone, ganha a dele.
  await book(b, "maria da silva", "91988887777"); await book(c, "João Silva", "91988887777", "Maria da Silva");
  expect((await db.query("select 1 from patients where whatsapp = '(91) 98888-7777'")).rows.length).toBe(2);
  await expect(book(d, "Maria da Silva", "91988887777")).rejects.toThrow("pelo WhatsApp");
  // Cancelar devolve a vaga; bloqueio da clínica inteira e a chave desligada tiram.
  await db.query("update appointments set status = 'cancelado' where origin = 'site'"); expect(await free()).toContain(a);
  await db.query("insert into schedule_blocks (clinic_id, starts_at, ends_at, reason) values ($1, ($2::timestamp) at time zone 'America/Belem', ($2::timestamp + interval '10 minutes') at time zone 'America/Belem', 'Folga')", [clinic, e.slice(0, 16)]);
  expect(await free()).not.toContain(e);
  await expect(book("2020-01-06 08:00", "Maria da Silva", "91988887777")).rejects.toThrow("não está mais livre");
  await expect(book(d, "M", "91988887777")).rejects.toThrow("nome completo"); await expect(book(d, "Maria da Silva", "988887777")).rejects.toThrow("com DDD");
  await db.query("update clinics set site_booking = false where id = $1", [clinic]); expect(await free()).toEqual([]);
  await expect(book(d, "Maria da Silva", "91988887777")).rejects.toThrow("desligado"); await db.query("update clinics set site_booking = true where id = $1", [clinic]);

  // O visitante do site não lê nada nem chama as funções internas.
  for (const t of ["patients", "appointments", "clinics"]) await expect(anon(`select * from ${t}`)).rejects.toThrow("permission denied");
  await expect(anon("select site_open_slots($1, current_date, current_date)", [clinic])).rejects.toThrow("permission denied");
  const day = async (x: string) => (await db.query<{ h: boolean }>("select is_holiday($1) h", [x])).rows[0].h;
  expect([await day("2027-03-26"), await day("2026-04-03"), await day("2027-01-01"), await day("2027-01-04")]).toEqual([true, true, true, false]);
});
