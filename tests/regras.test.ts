import { expect, test } from "vitest";
import { addMonths, differences, expectedByMethod, splitInstallments, stockText, sum } from "@/lib/regras";
import { demoStore } from "@/lib/store/demo";
import { validCpf } from "@/lib/format";

test("só dinheiro entra na gaveta", () => {
  const e = expectedByMethod(100, [
    { movement_type: "entrada", payment_method: "pix", amount: 80 }, { movement_type: "entrada", payment_method: "dinheiro", amount: 50 },
    { movement_type: "sangria", payment_method: "dinheiro", amount: 30 }, { movement_type: "suprimento", payment_method: "dinheiro", amount: 5 }]);
  expect(e.dinheiro).toBe(125);
  expect(e.pix).toBe(80);
  expect(differences(e, { dinheiro: 125, pix: 79.9 }).pix).toBe(-0.1);
});
test("parcelas fecham com o total e respeitam fim de mês", () => {
  expect(splitInstallments(100, 3)).toEqual([33.34, 33.33, 33.33]);
  expect(sum(splitInstallments(1234.57, 7))).toBe(1234.57);
  expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
  expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
});
test("CPF", () => { expect(validCpf("529.982.247-25")).toBe(true); expect(validCpf("111.111.111-11")).toBe(false); });
test("demonstração: aprovar, receber, estornar e fechar", async () => {
  const s = demoStore();
  const [p] = await s.list("patients");
  const b = await s.rpc("save_budget", { p_budget: null, p_patient: p.id, p_provider: null, p_discount: 0, p_valid_until: null, p_notes: null, p_items: [{ procedure_id: null, description: "X", tooth_number: 11, surface: null, quantity: 1, unit_price: 100 }] });
  const items = await s.list("budget_items", { eq: { budget_id: b } });
  await s.rpc("approve_budget", { p_budget: b, p_items: items.map((i) => i.id), p_down: 40, p_installments: 2, p_first_due: "2027-01-31" });
  const [ar] = await s.list("accounts_receivable", { eq: { budget_id: b } });
  const inst = await s.list("receivable_installments", { eq: { account_receivable_id: ar.id } });
  expect(inst.map((i) => i.amount)).toEqual([40, 30, 30]);
  const pay = await s.rpc("register_payment", { p_patient: null, p_installment: inst[0].id, p_description: "Entrada", p_lines: [{ method: "pix", amount: 40 }] });
  await s.rpc("reverse_payment", { p_payment: pay, p_reason: "teste" });
  expect((await s.list("receivable_installments", { eq: { id: inst[0].id } }))[0].paid_amount).toBe(0);
  await expect(s.rpc("close_cash", { p_counted: {}, p_note: null })).rejects.toThrow("Há diferença");
  await s.rpc("close_cash", { p_counted: { dinheiro: 220, pix: 150 }, p_note: null });
});
test("saldo mostra embalagem fechada e o que ficou aberto", () => {
  const luva = { unit: "un", pack_name: "caixa", pack_size: 100 };
  expect([260, 100, 88, 0].map((q) => stockText(q, luva))).toEqual(["2 caixas e 60 un", "1 caixa", "88 un", "0 un"]);
  expect(stockText(4, { unit: "seringa", pack_name: null, pack_size: null })).toBe("4 seringas");
});
