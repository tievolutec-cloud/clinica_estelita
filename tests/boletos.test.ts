import { beforeEach, expect, test, vi } from "vitest";
import { asaas } from "../lib/banco/asaas";
import { lock, unlock } from "../lib/banco/cofre";
import { inter } from "../lib/banco/inter";
import { cancel, issue, syncCharge } from "../lib/banco/servidor";
import { BankError, payerProblem, type Bank, type NewCharge } from "../lib/banco/tipos";
import type { SupabaseClient } from "@supabase/supabase-js";

type Req = { url: string; method: string; body: string };
const calls: Req[] = [];
let reply: (r: Req) => { status?: number; body: unknown };
vi.mock("../lib/banco/http", async (real) => ({ ...(await real<object>()), call: async (url: string, o: { method?: string; body?: string } = {}) => { const r = { url, method: o.method ?? "GET", body: o.body ?? "" }; calls.push(r); if (url.includes("/oauth/")) return { status: 200, body: Buffer.from('{"access_token":"t"}') }; const out = reply(r); return { status: out.status ?? 200, body: Buffer.from(JSON.stringify(out.body)) }; } }));
beforeEach(() => { calls.length = 0; process.env.BOLETO_SECRET = "x".repeat(40); });

const payer = { name: "Pessoa Exemplo", document: "529.982.247-25", email: null, street: "Rua A", number: "1", district: "Centro", city: "Terra Alta", uf: "pa", zip: "68773-000" };
const charge: NewCharge = { id: "c1", number: 7, amount: 40, due: "2098-01-10", description: "Mensalidade 01/2098", fine: 2, interest: 1, days: 30, payer };
const conn = { sandbox: true, settings: {}, secret: { apiKey: "k" } };

test("cofre: cifra, abre e recusa conteúdo alterado", () => {
  const v = lock({ apiKey: "segredo" });
  expect(v).not.toContain("segredo");
  expect(unlock(v)).toEqual({ apiKey: "segredo" });
  expect(() => unlock(v.slice(0, -4) + "AAAA")).toThrow("Não foi possível abrir");
});
test("cadastro do titular precisa estar completo", () => {
  expect(payerProblem(payer, "inter")).toBeNull();
  expect(payerProblem({ ...payer, street: "", zip: "1" }, "inter")).toBe("Falta no cadastro do titular: rua, CEP.");
  expect(payerProblem({ ...payer, document: "" }, "asaas")).toContain("CPF");
});
test("Inter: monta o pedido e traduz as situações", async () => {
  const bank = inter({ provider: "inter", ...conn }, "https://banco.test");
  reply = () => ({ body: { codigoSolicitacao: "abc" } });
  expect(await bank.create(charge)).toBe("abc");
  expect(JSON.parse(calls.at(-1)!.body)).toMatchObject({ seuNumero: "EST7", valorNominal: 40, dataVencimento: "2098-01-10", numDiasAgenda: 30, pagador: { cpfCnpj: "52998224725", tipoPessoa: "FISICA", uf: "PA", cep: "68773000" }, multa: { codigo: "PERCENTUAL", taxa: 2 }, mora: { codigo: "TAXAMENSAL", taxa: 1 } });
  const as = async (situacao: string, linhaDigitavel?: string) => { reply = () => ({ body: { cobranca: { seuNumero: "EST7", situacao, dataSituacao: "2098-01-11", valorTotalRecebido: "40.80" }, boleto: { linhaDigitavel } } }); return bank.get("abc"); };
  expect(await as("RECEBIDO", "1")).toMatchObject({ status: "pago", received: 40.8, paidOn: "2098-01-11" });
  expect((await as("A_RECEBER", "1")).status).toBe("aberto");
  expect((await as("ATRASADO", "1")).status).toBe("aberto");
  expect((await as("EM_PROCESSAMENTO")).status).toBe("emitindo");
  expect((await as("EXPIRADO", "1")).status).toBe("cancelado");
  reply = () => ({ status: 400, body: { detail: "Dados inválidos", violacoes: [{ razao: "CEP inexistente" }] } });
  await expect(bank.create(charge)).rejects.toMatchObject({ message: "Inter: CEP inexistente", certain: true });
  reply = () => ({ status: 503, body: {} });
  await expect(bank.create(charge)).rejects.toMatchObject({ certain: false });
});
test("Asaas: reaproveita o cliente, não avisa o paciente e calcula a tarifa", async () => {
  const bank = asaas({ provider: "asaas", ...conn }, "https://asaas.test");
  reply = (r) => ({ body: r.url.includes("/customers?") ? { data: [] } : r.url.endsWith("/customers") ? { id: "cus" } : { id: "pay" } });
  expect(await bank.create(charge)).toBe("pay");
  expect(JSON.parse(calls.find((c) => c.url.endsWith("/customers"))!.body)).toMatchObject({ notificationDisabled: true });
  expect(JSON.parse(calls.at(-1)!.body)).toMatchObject({ customer: "cus", billingType: "BOLETO", value: 40, externalReference: "c1", fine: { value: 2 }, interest: { value: 1 } });
  reply = () => ({ body: { id: "pay", status: "RECEIVED", value: 40, netValue: 38.01, clientPaymentDate: "2098-01-10" } });
  expect(await bank.get("pay")).toMatchObject({ status: "pago", received: 40, fee: 1.99, paidOn: "2098-01-10" });
});

/** Supabase de mentira: devolve as linhas dadas e anota as funções chamadas. */
function fakeDb(tables: Record<string, unknown>) {
  const rpc: [string, Record<string, unknown>][] = [];
  const from = (t: string) => { const q: Record<string, unknown> = {}; for (const k of ["select", "eq", "in", "order", "limit"]) q[k] = () => q; q.single = q.maybeSingle = async () => ({ data: tables[t], error: null }); return q; };
  return { db: { from, rpc: async (n: string, a: Record<string, unknown>) => { rpc.push([n, a]); return { data: null, error: null }; } } as unknown as SupabaseClient, rpc };
}
const row = (over: object = {}) => ({ id: "c1", number: 7, clinic_id: "cl", installment_id: "i", provider: "inter" as const, sandbox: true, external_id: null, amount: 40, due_date: "2098-01-10", status: "emitindo" as const, line: null, pix_code: null, message: null, received: null, fee: 0, paid_on: null, must_refund: false, checked_at: null, created_at: new Date().toISOString(), ...over });
const tables = (c: object) => ({ bank_charges: c, bank_connections: { provider: "inter", sandbox: true, settings: {}, bank_secrets: { secret: lock({ clientId: "a" }) } }, clinics: { boleto_fine: 0, boleto_interest: 0, boleto_days: 30 }, receivable_installments: { accounts_receivable: { description: "Mensalidade", patients: { full_name: "Pessoa", cpf: payer.document, email: null, address: { rua: "Rua A", cidade: "Terra Alta", uf: "PA", cep: payer.zip } } } } });

test("resposta perdida: a nova tentativa acha o boleto em vez de criar outro", async () => {
  const { db, rpc } = fakeDb(tables(row({ created_at: "2026-01-01T00:00:00Z" })));
  reply = (r) => ({ body: r.url.includes("?") ? { cobrancas: [{ cobranca: { codigoSolicitacao: "achado", seuNumero: "EST7" } }] } : { cobranca: { seuNumero: "EST7", situacao: "A_RECEBER" }, boleto: { linhaDigitavel: "L" } } });
  await issue(db, "cl", "c1");
  expect(calls.filter((c) => c.method === "POST" && !c.url.includes("oauth"))).toEqual([]);
  expect(rpc.at(-1)![1]).toMatchObject({ p_status: "aberto", p_external: "achado", p_line: "L" });
});
test("queda no meio da emissão não marca como recusado", async () => {
  const { db, rpc } = fakeDb(tables(row()));
  reply = () => ({ status: 502, body: {} });
  await expect(issue(db, "cl", "c1")).rejects.toBeInstanceOf(BankError);
  expect(rpc.at(-1)![1]).toMatchObject({ p_status: "emitindo" });
});
test("cancelar um boleto já pago dá baixa em vez de cancelar", async () => {
  const { db, rpc } = fakeDb(tables(row({ status: "aberto", external_id: "abc" })));
  reply = () => ({ body: { cobranca: { seuNumero: "EST7", situacao: "RECEBIDO", dataSituacao: "2098-01-10", valorTotalRecebido: 40 } } });
  await expect(cancel(db, "cl", "c1")).rejects.toThrow("já foi pago");
  expect(rpc.map((r) => r[0])).toEqual(["settle_bank_charge"]);
  expect(calls.some((c) => c.url.includes("/cancelar"))).toBe(false);
});
test("pagamento sem valor ou data não vira baixa", async () => {
  const { db, rpc } = fakeDb({});
  await expect(syncCharge(db, row({ external_id: "x" }), { get: async () => ({ external: "x", status: "pago" }) } as unknown as Bank)).rejects.toThrow("sem valor ou data");
  expect(rpc).toEqual([]);
});
