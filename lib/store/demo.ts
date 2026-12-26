import { addMonths, cardFee, cents, differences, expectedByMethod, open, planPrice, plusDays, splitInstallments, sum } from "../regras";
import { date, isoDay } from "../format";
import { shrink } from "../imagem";
import { toggle } from "../permissoes";
import type { BankAction, BankCharge, BankResult, BudgetItem, CashMovement, CommissionLine, Invoice, Method, PatientPlan, Query, Rpc, Store, TableName, Tables } from "../types";
import { seed, type DB } from "./demo-data";

const KEY = "estelita-demo-v10";
const USER = "Você (demonstração)";
const fail = (m: string): never => { throw new Error(m); };

/** Banco fictício no navegador. As regras repetem as funções da migração 003 para a demonstração se comportar como o sistema real. */
export function demoStore(storage: Pick<Storage, "getItem" | "setItem"> | null = null): Store & { reset(): void } {
  let db: DB;
  try {
    const saved = storage?.getItem(KEY), parsed = saved ? (JSON.parse(saved) as { day: string; db: DB }) : null;
    db = parsed && parsed.day === isoDay() ? parsed.db : seed();
  } catch { db = seed(); }
  const save = () => { try { storage?.setItem(KEY, JSON.stringify({ day: isoDay(), db })); } catch { /* sem espaço: segue só em memória */ } };
  const id = () => `demo-n${++db.seq}`;
  const now = () => new Date().toISOString();
  const session = () => db.cash_sessions.find((s) => !s.closed_at) ?? fail("O caixa está fechado. Abra o caixa para continuar.");
  const expected = () => { const s = session(); return expectedByMethod(s.opening_balance, db.cash_movements.filter((m) => m.cash_session_id === s.id)); };
  const move = (m: Omit<CashMovement, "id" | "cash_session_id" | "created_at" | "created_by_name">) =>
    db.cash_movements.push({ ...m, id: id(), cash_session_id: session().id, created_at: now(), created_by_name: USER });
  const refresh = (accountId: string) => {
    const rows = db.receivable_installments.filter((i) => i.account_receivable_id === accountId), a = db.accounts_receivable.find((x) => x.id === accountId)!;
    a.status = rows.every((i) => open(i) <= 0) ? "pago" : rows.some((i) => i.paid_amount > 0) ? "parcial" : "pendente";
  };

  const commission = (i: BudgetItem) => {
    const d = isoDay(), rank = (r: { procedure_id: string | null; provider_id: string | null }) => (r.procedure_id ? 2 : 0) + (r.provider_id ? 1 : 0);
    const [r] = db.commission_rules.filter((x) => x.starts_on <= d && (!x.ends_on || x.ends_on >= d) && (!x.provider_id || x.provider_id === i.done_by) && (!x.procedure_id || x.procedure_id === i.procedure_id))
      .sort((a, b) => rank(b) - rank(a) || b.starts_on.localeCompare(a.starts_on) || b.created_at.localeCompare(a.created_at));
    if (r && r.rate > 0 && i.done_by) db.commissions.push({ id: id(), budget_item_id: i.id, provider_id: i.done_by, kind: r.kind, rate: r.rate, basis: r.basis, done_on: d });
  };
  const lines = (): CommissionLine[] => db.commissions.map(({ budget_item_id, ...c }) => {
    const i = db.budget_items.find((x) => x.id === budget_item_id)!, b = db.budgets.find((x) => x.id === i.budget_id)!, all = db.accounts_receivable.filter((a) => a.budget_id === b.id), live = all.filter((a) => a.status !== "cancelado"), claims = db.plan_claims.filter((q) => q.budget_id === b.id), liveClaims = claims.filter((q) => q.status !== "cancelada");
    const charged = sum([...live.map((a) => a.total), ...liveClaims.map((q) => q.amount - q.denied)]), received = sum([...db.receivable_installments.filter((x) => live.some((a) => a.id === x.account_receivable_id)).map((x) => x.paid_amount), ...liveClaims.map((q) => q.received)]), gross = sum(db.budget_items.filter((x) => x.budget_id === b.id && x.approved).map((x) => x.total));
    const net = gross ? cents((i.total * charged) / gross) : 0, full_amount = all.length + claims.length && !charged ? 0 : c.kind === "percentual" ? cents((net * c.rate) / 100) : cents(c.rate * i.quantity);
    const paid = sum(db.commission_payout_items.filter((x) => x.commission_id === c.id && db.accounts_payable.find((p) => p.id === db.commission_payouts.find((o) => o.id === x.payout_id)!.payable_id)?.status !== "cancelado").map((x) => x.amount));
    return { ...c, description: i.description, tooth_number: i.tooth_number, patient_id: b.patient_id, net, full_amount, earned: c.basis === "recebido" && charged > 0 ? cents(full_amount * Math.min(received / charged, 1)) : full_amount, paid };
  });
  const plans = (): PatientPlan[] => {
    const today = isoDay();
    return [...db.membership_people.filter((x) => x.active).flatMap((x) => {
      const m = db.memberships.find((y) => y.id === x.membership_id)!, h = db.health_plans.find((y) => y.id === m.plan_id)!;
      if (m.status !== "ativo") return [];
      const dues = db.receivable_installments.filter((i) => i.status !== "cancelado" && db.accounts_receivable.find((a) => a.id === i.account_receivable_id)?.membership_id === m.id), end = plusDays(m.started_on, h.grace_days);
      const blocked = !h.active ? "Este plano está desativado" : m.started_on > today ? `O contrato começa em ${date(m.started_on)}` : end > today ? `Em carência até ${date(end)}`
        : h.needs_first_payment && !dues.some((i) => i.status === "pago") ? "Falta pagar a primeira mensalidade" : h.block_after_days !== null && dues.some((i) => open(i) > 0 && plusDays(i.due_date, h.block_after_days!) < today) ? "Mensalidade atrasada" : null;
      return [{ id: x.id, patient_id: x.patient_id, plan_id: h.id, kind: h.kind, name: h.name, membership_id: m.id, holder: x.holder, blocked }];
    }), ...db.patients.flatMap((p) => { const h = db.health_plans.find((y) => y.id === p.plan_id && y.kind === "empresa"); return h ? [{ id: p.id, patient_id: p.id, plan_id: h.id, kind: h.kind, name: h.name, membership_id: null, holder: true, blocked: !h.active ? "Este convênio está desativado" : p.plan_valid_until && p.plan_valid_until < today ? `Carteirinha vencida em ${date(p.plan_valid_until)}` : null }] : []; })];
  };
  const invoice = (patient_id: string | null, payer_name: string | null, payer_document: string | null, description: string, amount: number) => {
    const row: Invoice = { id: id(), patient_id, payer_name, payer_document, description: description.trim() || "Serviços prestados", amount: cents(amount), status: "pendente", must_cancel: false, number: null, access_key: null, issued_on: null, reason: null, created_by_name: USER, created_at: now() };
    db.invoices.push(row); return row.id;
  };

  const rpcs: { [K in keyof Rpc]: (a: Rpc[K]) => string } = {
    open_cash({ p_opening }) {
      if (db.cash_sessions.some((s) => !s.closed_at)) fail("Já existe um caixa aberto.");
      const row = { id: id(), opened_at: now(), opened_by_name: USER, opening_balance: cents(p_opening), closed_at: null, closed_by_name: null, expected_by_method: null, counted_by_method: null, expected_balance: null, counted_balance: null, difference: null, notes: null };
      db.cash_sessions.push(row);
      return row.id;
    },
    cash_movement({ p_type, p_amount, p_description }) {
      session();
      if (!(p_amount > 0)) fail("Informe um valor maior que zero.");
      if (!p_description.trim()) fail("Descreva o motivo da movimentação.");
      if (p_type !== "suprimento" && p_amount > expected().dinheiro) fail("Não há dinheiro suficiente na gaveta.");
      move({ payment_id: null, movement_type: p_type, category: p_type === "saida" ? "despesa" : p_type, description: p_description.trim(), amount: cents(p_amount), payment_method: "dinheiro" });
      return "";
    },
    close_cash({ p_counted, p_note }) {
      const s = session(), exp = expected(), diff = differences(exp, p_counted);
      if (Object.values(diff).some((d) => d !== 0) && !p_note?.trim()) fail("Há diferença na conferência. Explique o motivo para fechar.");
      const counted = Object.fromEntries(Object.keys(exp).map((k) => [k, cents(p_counted[k as Method] ?? 0)]));
      Object.assign(s, { closed_at: now(), closed_by_name: USER, expected_by_method: exp, counted_by_method: counted, expected_balance: sum(Object.values(exp)), counted_balance: sum(Object.values(counted)), difference: sum(Object.values(diff)), notes: p_note?.trim() || null });
      return s.id;
    },
    register_payment({ p_patient, p_installment, p_description, p_lines }) {
      const s = session(), total = sum(p_lines.map((l) => l.amount));
      if (!p_lines.length || p_lines.some((l) => !(l.amount > 0))) fail("Informe um valor maior que zero.");
      let patient = p_patient;
      if (p_installment) {
        const i = db.receivable_installments.find((x) => x.id === p_installment) ?? fail("Parcela não encontrada.");
        if (total > open(i)) fail("O valor recebido é maior que o saldo da parcela.");
        i.paid_amount = cents(i.paid_amount + total);
        i.status = open(i) <= 0 ? "pago" : "parcial";
        refresh(i.account_receivable_id);
        patient = db.accounts_receivable.find((a) => a.id === i.account_receivable_id)!.patient_id;
      }
      const c = db.clinics[0], today = isoDay(), nf = c.use_invoices && c.invoice_auto ? invoice(patient, null, null, p_description, total) : null;
      return p_lines.map((l) => {
        const times = l.method === "credito" ? l.installments ?? 1 : 1, fee = c.deduct_card_fee ? cardFee(db.card_fees, l.method, times, today) : undefined;
        const pay = { card_installments: times, fee_percent: fee?.percent ?? null, fee_amount: fee ? cents((l.amount * fee.percent) / 100) : 0, settles_on: fee ? plusDays(today, fee.days) : null, settles_monthly: !!fee?.monthly && times > 1, invoice_id: nf, id: id(), number: ++db.seq, patient_id: patient, installment_id: p_installment, cash_session_id: s.id, amount: cents(l.amount), payment_method: l.method, paid_at: now(), notes: p_description, reversed_at: null, reversal_reason: null };
        db.payments.push(pay);
        move({ payment_id: pay.id, movement_type: "entrada", category: "recebimento", description: p_description.trim() || "Recebimento", amount: pay.amount, payment_method: l.method });
        return pay.id;
      }).join(",");
    },
    reverse_payment({ p_payment, p_reason }) {
      if (!p_reason.trim()) fail("Informe o motivo do estorno.");
      const p = db.payments.find((x) => x.id === p_payment) ?? fail("Pagamento não encontrado.");
      if (p.reversed_at) fail("Este pagamento já foi estornado.");
      if (p.cash_session_id) session();
      if (p.payment_method === "dinheiro" && p.amount > expected().dinheiro) fail("Não há dinheiro suficiente na gaveta para devolver.");
      p.reversed_at = now(); p.reversal_reason = p_reason.trim();
      const nf = db.invoices.find((x) => x.id === p.invoice_id);
      if (nf?.status === "emitida") nf.must_cancel = true;
      if (nf?.status === "pendente") { nf.amount = cents(nf.amount - p.amount); if (nf.amount <= 0) { nf.status = "dispensada"; nf.reason = "Recebimento estornado"; } }
      const i = db.receivable_installments.find((x) => x.id === p.installment_id);
      if (i) { i.paid_amount = cents(i.paid_amount - p.amount); i.status = i.paid_amount > 0 ? "parcial" : "pendente"; refresh(i.account_receivable_id); }
      if (p.cash_session_id) move({ payment_id: p.id, movement_type: "saida", category: "estorno", description: `Estorno: ${p_reason.trim()}`, amount: p.amount, payment_method: p.payment_method });
      return p.id;
    },
    pay_payable({ p_payable, p_method, p_from_cash }) {
      const a = db.accounts_payable.find((x) => x.id === p_payable) ?? fail("Conta não encontrada.");
      if (a.paid_at || a.status === "cancelado") fail("Esta conta já foi paga ou cancelada.");
      if (p_from_cash) {
        if (a.amount > expected().dinheiro) fail("Não há dinheiro suficiente na gaveta.");
        move({ payment_id: null, movement_type: "saida", category: "conta", description: a.description, amount: a.amount, payment_method: "dinheiro" });
      }
      Object.assign(a, { paid_amount: a.amount, status: "pago", paid_at: now(), paid_method: p_from_cash ? "dinheiro" : p_method });
      return a.id;
    },
    save_budget(a) {
      const gross = sum(a.p_items.map((i) => cents(i.quantity * i.unit_price)));
      if (!a.p_items.length) fail("Inclua ao menos um procedimento.");
      if (a.p_items.some((i) => !(i.quantity > 0) || i.unit_price < 0)) fail("Confira as quantidades e os valores dos procedimentos.");
      if (a.p_discount < 0 || a.p_discount > gross) fail("O desconto não pode ser maior que o total.");
      const patch = { provider_id: a.p_provider, discount: cents(a.p_discount), total: cents(gross - a.p_discount), valid_until: a.p_valid_until, notes: a.p_notes };
      let bid = a.p_budget;
      if (bid) {
        const b = db.budgets.find((x) => x.id === bid)!;
        if (b.approved_at) fail("Orçamento já aprovado não pode ser editado.");
        Object.assign(b, patch);
        db.budget_items = db.budget_items.filter((i) => i.budget_id !== bid);
      } else {
        bid = id();
        db.budgets.push({ id: bid, patient_id: a.p_patient, number: ++db.seq, status: "rascunho", approved_at: null, origin: "orcamento", plan_id: null, created_at: now(), ...patch });
      }
      a.p_items.forEach((i) => db.budget_items.push({ ...i, id: id(), budget_id: bid!, total: cents(i.quantity * i.unit_price), plan_amount: 0, approved: false, done_at: null, done_by: null, created_at: now() }));
      return bid;
    },
    approve_budget({ p_budget, p_items, p_down, p_installments, p_first_due }) {
      const b = db.budgets.find((x) => x.id === p_budget)!;
      if (b.approved_at) fail("Este orçamento já foi aprovado.");
      const all = db.budget_items.filter((i) => i.budget_id === p_budget), chosen = all.filter((i) => p_items.includes(i.id));
      if (!chosen.length) fail("Escolha ao menos um procedimento.");
      const gross = sum(all.map((i) => i.total)), sel = sum(chosen.map((i) => i.total)), total = cents(sel - cents((b.discount * sel) / gross));
      if (p_down < 0 || p_down > total) fail("A entrada não pode ser maior que o total.");
      chosen.forEach((i) => { i.approved = true; });
      b.approved_at = now(); b.status = sel === gross ? "aprovado" : "parcial";
      if (total === 0) return b.id;
      const ar = id();
      db.accounts_receivable.push({ id: ar, patient_id: b.patient_id, budget_id: b.id, description: `Orçamento nº ${b.number}`, total, status: "pendente", origin: "orcamento", arranged_at: null, membership_id: null, competence: null, created_at: now() });
      const parts = splitInstallments(cents(total - p_down), p_installments).map((amount, i) => ({ amount, due_date: addMonths(p_first_due, i) })).filter((x) => x.amount > 0);
      if (p_down > 0) parts.unshift({ amount: cents(p_down), due_date: isoDay() });
      parts.forEach((x, i) => db.receivable_installments.push({ ...x, id: id(), account_receivable_id: ar, installment_number: i + 1, paid_amount: 0, status: "pendente", boleto: null }));
      return b.id;
    },
    complete_item({ p_item, p_provider, p_note }) {
      const i = db.budget_items.find((x) => x.id === p_item)!, b = db.budgets.find((x) => x.id === i.budget_id)!;
      if (!i.approved) fail("Este procedimento ainda não foi aprovado.");
      if (i.done_at) fail("Este procedimento já foi concluído.");
      i.done_at = now(); i.done_by = p_provider; commission(i);
      db.medical_records.push({ id: id(), patient_id: b.patient_id, provider_id: p_provider, title: "Procedimento realizado", content: p_note?.trim() || "Procedimento concluído.", procedure_name: i.description + (i.tooth_number ? ` (dente ${i.tooth_number})` : ""), created_at: now() });
      if (i.tooth_number) db.odontogram_events.push({ id: id(), patient_id: b.patient_id, tooth_number: i.tooth_number, surface: i.surface, event_type: i.description, status: "realizado", notes: null, created_at: now() });
      return i.id;
    },
    launch_visit({ p_patient, p_appointment, p_provider, p_done, p_items, p_note, p_plan }) {
      const appt = db.appointments.find((a) => a.id === p_appointment);
      if (appt?.status === "finalizado") fail("Este atendimento já foi concluído.");
      if (!p_provider) fail("Escolha o profissional.");
      if (!p_done.length && !p_items.length && !p_note?.trim()) fail("Lance ao menos um procedimento ou escreva a evolução.");
      const mine = p_plan ? plans().find((x) => x.patient_id === p_patient && x.plan_id === p_plan) ?? fail("O paciente não está neste convênio.") : null, plan = db.health_plans.find((x) => x.id === p_plan);
      if (mine?.blocked) fail(`O convênio não pode ser usado: ${mine.blocked}.`);
      const names: string[] = [], tooth = (n: number | null, what: string) => { names.push(what + (n ? ` (dente ${n})` : "")); if (n) db.odontogram_events.push({ id: id(), patient_id: p_patient, tooth_number: n, surface: null, event_type: what, status: "realizado", notes: null, created_at: now() }); };
      const old = p_done.map((d) => db.budget_items.find((i) => i.id === d && i.approved && !i.done_at) ?? fail("Um dos procedimentos do orçamento já foi concluído. Atualize a tela."));
      const fresh = p_items.map((x) => { const p = db.procedures.find((y) => y.id === x.procedure_id && y.active) ?? fail("Procedimento não encontrado na tabela de preços."), v = planPrice(p, plan, db.plan_prices); return { x, p, unit: cents(v.patient + v.company), company: cents(x.quantity * v.company) }; });
      old.forEach((i) => { i.done_at = now(); i.done_by = p_provider; commission(i); tooth(i.tooth_number, i.description); });
      let account = p_patient;
      if (fresh.length) {
        const bid = id(), all = sum(fresh.map(({ x, unit }) => cents(x.quantity * unit))), company = sum(fresh.map((f) => f.company)), total = cents(all - company);
        db.budgets.push({ id: bid, patient_id: p_patient, provider_id: p_provider, number: ++db.seq, status: "aprovado", discount: 0, total: all, valid_until: null, approved_at: now(), notes: null, origin: "atendimento", plan_id: p_plan, created_at: now() });
        fresh.forEach(({ x, p, unit, company: plan_amount }) => { db.budget_items.push({ id: id(), budget_id: bid, procedure_id: p.id, description: p.name, tooth_number: x.tooth_number, surface: null, quantity: x.quantity, unit_price: unit, total: cents(x.quantity * unit), plan_amount, approved: true, done_at: now(), done_by: p_provider, created_at: now() }); commission(db.budget_items.at(-1)!); tooth(x.tooth_number, p.name); });
        if (company > 0) db.plan_claims.push({ id: id(), plan_id: p_plan!, patient_id: p_patient, budget_id: bid, guide: null, amount: company, received: 0, denied: 0, status: "a_enviar", sent_on: null, due_on: null, created_at: now() });
        if (total > 0) {
          account = id();
          db.accounts_receivable.push({ id: account, patient_id: p_patient, budget_id: bid, description: `Atendimento de ${isoDay().split("-").reverse().join("/")}`, total, status: "pendente", origin: "atendimento", arranged_at: null, membership_id: null, competence: null, created_at: now() });
          db.receivable_installments.push({ id: id(), account_receivable_id: account, installment_number: 1, due_date: isoDay(), amount: total, paid_amount: 0, status: "pendente", boleto: null });
        }
      }
      db.medical_records.push({ id: id(), patient_id: p_patient, provider_id: p_provider, title: "Atendimento", content: p_note?.trim() || "Procedimentos realizados.", procedure_name: names.join(", ") || null, created_at: now() });
      if (appt) appt.status = "finalizado";
      return account;
    },
    arrange_charge({ p_account, p_discount, p_installments, p_first_due }) {
      const a = db.accounts_receivable.find((x) => x.id === p_account) ?? fail("Cobrança não encontrada."), b = db.budgets.find((x) => x.id === a.budget_id)!;
      if (a.status !== "pendente") fail("Esta cobrança já tem pagamento ou foi cancelada.");
      const its = db.budget_items.filter((i) => i.budget_id === b.id), company = sum(its.map((i) => i.plan_amount)), gross = cents(sum(its.map((i) => i.total)) - company);
      if (p_discount < 0 || p_discount >= gross) fail("O desconto precisa ser menor que o total.");
      a.total = cents(gross - p_discount); b.total = cents(a.total + company); b.discount = cents(p_discount); a.arranged_at = now();
      db.receivable_installments = db.receivable_installments.filter((i) => i.account_receivable_id !== a.id);
      splitInstallments(a.total, p_installments).forEach((amount, i) => db.receivable_installments.push({ id: id(), account_receivable_id: a.id, installment_number: i + 1, due_date: addMonths(p_first_due, i), amount, paid_amount: 0, status: "pendente", boleto: null }));
      return a.id;
    },
    cancel_charge({ p_account, p_reason }) {
      const a = db.accounts_receivable.find((x) => x.id === p_account) ?? fail("Cobrança não encontrada.");
      if (a.status !== "pendente") fail("Esta cobrança já tem pagamento ou foi cancelada.");
      if (!p_reason.trim()) fail("Informe o motivo do cancelamento.");
      a.status = "cancelado"; a.description += ` (cancelado: ${p_reason.trim()})`;
      db.receivable_installments.filter((i) => i.account_receivable_id === a.id).forEach((i) => { i.status = "cancelado"; });
      return a.id;
    },
    stock_move({ p_item, p_type, p_location, p_to, p_quantity, p_notes }) {
      const s = db.stock_items.find((x) => x.id === p_item) ?? fail("Item não encontrado."), q = cents(p_quantity);
      if (!db.stock_locations.some((l) => l.id === p_location)) fail("Escolha o local.");
      if (!(q >= 0) || (p_type !== "ajuste" && q === 0)) fail("Informe uma quantidade válida.");
      if ((p_type === "perda" || p_type === "ajuste") && !p_notes?.trim()) fail("Informe o motivo.");
      const at = (loc: string) => { let b = db.stock_balances.find((x) => x.stock_item_id === s.id && x.location_id === loc); if (!b) { b = { id: id(), stock_item_id: s.id, location_id: loc, quantity: 0 }; db.stock_balances.push(b); } return b; };
      const from = at(p_location), before = from.quantity;
      if (["transferencia", "uso", "perda"].includes(p_type) && q > before) fail("A quantidade é maior que o saldo deste local.");
      if (p_type === "transferencia" && (!p_to || p_to === p_location)) fail("Escolha outro local de destino.");
      from.quantity = cents(p_type === "entrada" ? before + q : p_type === "ajuste" ? q : before - q);
      const to = p_type === "transferencia" ? at(p_to!) : null;
      if (to) to.quantity = cents(to.quantity + q);
      db.stock_movements.push({ id: id(), stock_item_id: s.id, movement_type: p_type, quantity: q, location_id: p_location, to_location_id: to?.location_id ?? null, balance_before: before, balance_after: from.quantity, to_balance_after: to?.quantity ?? null, notes: p_notes?.trim() || null, created_by_name: USER, created_at: now() });
      s.quantity = sum(db.stock_balances.filter((x) => x.stock_item_id === s.id).map((x) => x.quantity));
      return s.id;
    },
    prosthetic_action({ p_id, p_action, p_date, p_cost, p_payable_due, p_notes }) {
      const p = db.prosthetics.find((x) => x.id === p_id) ?? fail("Prótese não encontrada."), today = isoDay();
      const from = { enviar: ["a_enviar"], receber: ["no_laboratorio"], ajuste: ["recebida"], instalar: ["recebida"], cancelar: ["a_enviar", "no_laboratorio", "recebida"] }[p_action];
      if (!from.includes(p.status)) fail("A situação desta prótese mudou. Atualize a tela.");
      if ((p_action === "ajuste" || p_action === "cancelar") && !p_notes?.trim()) fail("Informe o motivo.");
      if (p_action === "enviar" || p_action === "ajuste") { if (!p_date || p_date < today) fail("Informe a entrega prevista, de hoje em diante."); Object.assign(p, { status: "no_laboratorio", sent_at: today, due_at: p_date, received_at: null }); }
      if (p_action === "receber") {
        if (p_payable_due) {
          if (p.payable_id) fail("O custo desta prótese já está em Contas a pagar.");
          if (!p_cost) fail("Informe o custo para lançar a conta.");
          p.payable_id = id();
          db.accounts_payable.push({ id: p.payable_id, supplier: p.lab, description: `${p.description} de ${db.patients.find((x) => x.id === p.patient_id)!.full_name}`, category: "Laboratório de prótese", amount: cents(p_cost!), due_date: p_payable_due, paid_amount: 0, status: "pendente", paid_at: null, paid_method: null, created_at: now() });
          p.cost = cents(p_cost!);
        } else if (!p.payable_id && p_cost !== null) p.cost = cents(p_cost);
        Object.assign(p, { status: "recebida", received_at: today });
      }
      if (p_action === "instalar") Object.assign(p, { status: "instalada", installed_at: today });
      if (p_action === "cancelar") p.status = "cancelada";
      db.prosthetic_events.push({ id: id(), prosthetic_id: p.id, event_type: p_action, due_at: p_date, notes: p_notes?.trim() || null, created_by_name: USER, created_at: now() });
      return p.id;
    },
    close_commission({ p_provider, p_due }) {
      const name = db.professionals.find((x) => x.id === p_provider)!.name, open = lines().filter((l) => l.provider_id === p_provider && l.earned !== l.paid), total = sum(open.map((l) => l.earned - l.paid));
      if (total <= 0) fail("Não há comissão a fechar para este profissional.");
      const payable_id = id(), payout_id = id();
      db.accounts_payable.push({ id: payable_id, supplier: name, description: `Comissão de ${name}`, category: "Comissões", amount: total, due_date: p_due, paid_amount: 0, status: "pendente", paid_at: null, paid_method: null, created_at: now() });
      db.commission_payouts.push({ id: payout_id, provider_id: p_provider, amount: total, payable_id, created_by_name: USER, created_at: now() });
      open.forEach((l) => db.commission_payout_items.push({ id: id(), payout_id, commission_id: l.id, amount: cents(l.earned - l.paid) }));
      return payout_id;
    },
    request_invoice({ p_payment }) {
      const p = db.payments.find((x) => x.id === p_payment && !x.reversed_at) ?? fail("Recebimento não encontrado ou estornado.");
      if (p.invoice_id) fail("Este recebimento já tem nota.");
      return (p.invoice_id = invoice(p.patient_id, null, null, p.notes ?? "", p.amount));
    },
    invoice_action({ p_invoice, p_action, p_number, p_key, p_date, p_reason }) {
      const n = db.invoices.find((x) => x.id === p_invoice) ?? fail("Nota não encontrada."), key = (p_key ?? "").replace(/\D/g, "");
      if (n.status !== (p_action === "cancelar" ? "emitida" : "pendente")) fail("Esta nota já mudou de situação. Atualize a tela.");
      if (p_action === "emitir") {
        if (!p_number?.trim() || !p_date) fail("Informe o número e a data da nota.");
        if (key && key.length !== 50) fail("A chave de acesso tem 50 números.");
        Object.assign(n, { status: "emitida", number: p_number!.trim(), access_key: key || null, issued_on: p_date });
      } else {
        if (!p_reason?.trim()) fail("Informe o motivo.");
        Object.assign(n, { status: p_action === "cancelar" ? "cancelada" : "dispensada", must_cancel: false, reason: p_reason!.trim() });
        if (p_action === "cancelar") db.payments.filter((p) => p.invoice_id === n.id && !p.reversed_at).forEach((p) => { p.invoice_id = null; });
      }
      return n.id;
    },
    save_membership({ p_membership, p_plan, p_holder, p_dependents, p_start, p_due_day }) {
      const h = db.health_plans.find((x) => x.id === p_plan && x.kind === "proprio") ?? fail("Escolha o plano."), old = p_membership ? db.memberships.find((x) => x.id === p_membership && x.status === "ativo") ?? fail("Contrato não encontrado ou cancelado.") : null;
      if (!(p_due_day >= 1 && p_due_day <= 31)) fail("Escolha o dia do vencimento.");
      if (!old && !h.active) fail("Este plano está desativado.");
      const holder = old?.holder_id ?? p_holder, people = [...new Set([holder, ...p_dependents])];
      if (h.max_people && people.length > h.max_people) fail(`Este plano aceita até ${h.max_people} pessoas.`);
      const busy = db.membership_people.find((x) => x.active && people.includes(x.patient_id) && x.membership_id !== p_membership);
      if (busy) fail(`${db.patients.find((x) => x.id === busy.patient_id)!.full_name} já está em outro contrato.`);
      const monthly_amount = cents(h.holder_fee + h.dependent_fee * (people.length - 1)), mid = old?.id ?? id();
      if (old) Object.assign(old, { plan_id: p_plan, due_day: p_due_day, monthly_amount });
      else db.memberships.push({ id: mid, number: db.memberships.length + 1, plan_id: p_plan, holder_id: holder, started_on: p_start, due_day: p_due_day, monthly_amount, status: "ativo", cancelled_on: null, cancel_reason: null, created_by_name: USER, created_at: now() });
      db.membership_people.filter((x) => x.membership_id === mid && !people.includes(x.patient_id)).forEach((x) => { x.active = false; });
      people.filter((x) => !db.membership_people.some((y) => y.membership_id === mid && y.patient_id === x && y.active)).forEach((patient_id) => db.membership_people.push({ id: id(), membership_id: mid, patient_id, holder: patient_id === holder, active: true }));
      return mid;
    },
    cancel_membership({ p_membership, p_reason }) {
      const m = db.memberships.find((x) => x.id === p_membership && x.status === "ativo") ?? fail("Contrato não encontrado ou cancelado."), today = isoDay();
      if (!p_reason.trim()) fail("Informe o motivo do cancelamento.");
      Object.assign(m, { status: "cancelado", cancelled_on: today, cancel_reason: p_reason.trim() });
      db.membership_people.filter((x) => x.membership_id === m.id).forEach((x) => { x.active = false; });
      db.accounts_receivable.filter((a) => a.membership_id === m.id).forEach((a) => { const i = db.receivable_installments.find((x) => x.account_receivable_id === a.id)!; if (i.due_date >= today && !i.paid_amount) a.status = i.status = "cancelado"; });
      return m.id;
    },
    generate_dues({ p_membership, p_first, p_months }) {
      if (!(p_months >= 1 && p_months <= 12)) fail("Escolha de 1 a 12 meses.");
      let count = 0;
      for (const m of db.memberships.filter((x) => x.status === "ativo" && x.monthly_amount > 0 && (!p_membership || x.id === p_membership))) for (let i = 0; i < p_months; i++) {
        const competence = addMonths(`${p_first.slice(0, 7)}-01`, i), last = Number(plusDays(addMonths(competence, 1), -1).slice(8)), due_date = competence.slice(0, 8) + String(Math.min(m.due_day, last)).padStart(2, "0");
        if (due_date < m.started_on || db.accounts_receivable.some((a) => a.membership_id === m.id && a.competence === competence && a.status !== "cancelado")) continue;
        const ar = id();
        db.accounts_receivable.push({ id: ar, patient_id: m.holder_id, budget_id: null, description: `Mensalidade ${competence.slice(5, 7)}/${competence.slice(0, 4)}, ${db.health_plans.find((h) => h.id === m.plan_id)!.name}`, total: m.monthly_amount, status: "pendente", origin: "mensalidade", arranged_at: now(), membership_id: m.id, competence, created_at: now() });
        db.receivable_installments.push({ id: id(), account_receivable_id: ar, installment_number: 1, due_date, amount: m.monthly_amount, paid_amount: 0, status: "pendente", boleto: null });
        count++;
      }
      return String(count);
    },
    set_member({ p_member, p_name, p_profile, p_active }) {
      const m = db.clinic_members.find((x) => x.id === p_member) ?? fail("Usuário não encontrado.");
      if (!p_name.trim()) fail("Preencha o nome e o perfil.");
      if (m.id === "demo-m0" && (m.profile_id !== p_profile || !p_active)) fail("Você não pode mudar o próprio perfil nem bloquear a si mesmo. Peça a outra pessoa da administração.");
      Object.assign(m, { name: p_name.trim(), profile_id: p_profile, active: p_active });
      return m.id;
    },
    save_profile({ p_profile, p_name, p_description, p_permissions }) {
      const name = p_name.trim(), row = { name, description: p_description, permissions: toggle([], p_permissions, true) };
      if (db.access_profiles.some((p) => p.id !== p_profile && p.name.toLowerCase() === name.toLowerCase())) fail("Já existe um perfil com este nome.");
      if (!p_profile) { const n = id(); db.access_profiles.push({ id: n, ...row, full_access: false, created_at: now() }); return n; }
      Object.assign(db.access_profiles.find((p) => p.id === p_profile && !p.full_access) ?? fail("Este perfil não pode ser alterado."), row);
      return p_profile;
    },
    delete_profile({ p_profile }) {
      if (db.clinic_members.some((m) => m.profile_id === p_profile)) fail("Há usuários neste perfil. Mude o perfil deles antes de excluir.");
      db.access_profiles = db.access_profiles.filter((p) => p.id !== p_profile || p.full_access);
      return p_profile;
    },
    resolve_refund({ p_charge, p_note }) {
      const c = db.bank_charges.find((x) => x.id === p_charge && x.must_refund) ?? fail("Boleto não encontrado.");
      if (!p_note.trim()) fail("Informe como foi resolvido.");
      c.must_refund = false; c.message = p_note.trim();
      return c.id;
    },
    set_boleto({ p_installment, p_boleto }) {
      const i = db.receivable_installments.find((x) => x.id === p_installment) ?? fail("Parcela não encontrada.");
      i.boleto = p_boleto?.trim() || null;
      return i.id;
    },
    claim_action({ p_claim, p_action, p_date, p_amount, p_guide, p_notes }) {
      const q = db.plan_claims.find((x) => x.id === p_claim) ?? fail("Guia não encontrada."), h = db.health_plans.find((x) => x.id === q.plan_id)!, note = p_notes?.trim() || null, c = db.clinics[0];
      const from = { enviar: ["a_enviar"], receber: ["enviada", "glosada"], desfazer: ["paga", "glosada"], cancelar: ["a_enviar", "enviada"] }[p_action];
      if (!from.includes(q.status)) fail("Esta guia já mudou de situação. Atualize a tela.");
      let amount = 0;
      if (p_action === "enviar") Object.assign(q, { status: "enviada", guide: p_guide?.trim() || null, sent_on: p_date, due_on: plusDays(p_date, h.pay_days) });
      if (p_action === "receber") {
        amount = cents(p_amount ?? 0); const total = cents(q.received + amount);
        if (amount < 0 || total > q.amount || (!amount && q.status === "glosada")) fail("Confira o valor recebido.");
        if (total < q.amount && !note) fail("A empresa pagou menos. Informe o motivo da glosa.");
        Object.assign(q, { received: total, denied: cents(q.amount - total), status: total === q.amount ? "paga" : "glosada" });
        if (amount > 0 && c.use_invoices && c.invoice_auto) invoice(null, h.name, h.document, `Atendimentos do convênio ${h.name}${q.guide ? `, guia ${q.guide}` : ""}`, amount);
      }
      if (p_action === "desfazer" || p_action === "cancelar") { if (!note) fail("Informe o motivo."); if (p_action === "desfazer") { amount = -q.received; Object.assign(q, { received: 0, denied: 0, status: "enviada" }); } else q.status = "cancelada"; }
      db.plan_claim_events.push({ id: id(), claim_id: q.id, event_type: p_action, amount, happened_on: p_date, notes: note, created_by_name: USER, created_at: now() });
      return q.id;
    },
    asset_action({ p_asset, p_action, p_quantity, p_location, p_reason }) {
      const a = db.assets.find((x) => x.id === p_asset) ?? fail("Bem não encontrado."), from = a.location_id, q = p_action === "baixa" ? p_quantity ?? 0 : a.quantity;
      if (a.status === "baixado") fail("Este bem já foi baixado.");
      if ((p_action === "baixa" || p_action === "manutencao") && !p_reason?.trim()) fail("Informe o motivo.");
      if (p_action === "mudanca") { if (!p_location || p_location === from) fail("Escolha outro local."); a.location_id = p_location; }
      if (p_action === "manutencao") a.status = "manutencao";
      if (p_action === "retorno") a.status = "em_uso";
      if (p_action === "baixa") { if (!Number.isInteger(q) || q < 1 || q > a.quantity) fail("Confira a quantidade da baixa."); a.quantity -= q; if (!a.quantity) a.status = "baixado"; }
      db.asset_events.push({ id: id(), asset_id: a.id, event_type: p_action, quantity: q, from_location_id: from, to_location_id: p_action === "mudanca" ? p_location : null, reason: p_reason?.trim() || null, created_by_name: USER, created_at: now() });
      return a.id;
    },
  };

  /** Banco de mentira: nada sai do navegador. */
  const bank = (a: BankAction): BankResult => {
    if (a.action === "salvar") {
      const wait = a.provider === "bradesco", row = { provider: a.provider, sandbox: a.sandbox, settings: a.settings, status: wait ? "aguardando" as const : "ok" as const, message: wait ? "Dados guardados. A emissão liga depois que o Bradesco aprovar a integração e enviar o manual." : "Conexão de exemplo, sem banco de verdade.", webhook_on: !wait, cert_expires_on: null, updated_by_name: USER, updated_at: now() };
      const old = db.bank_connections.find((x) => x.provider === a.provider);
      if (old) Object.assign(old, row); else db.bank_connections.push({ id: id(), ...row });
      return { status: row.status, message: row.message };
    }
    const live = db.bank_charges.filter((x) => x.status === "aberto"), inst = (x: string) => db.receivable_installments.find((i) => i.id === x) ?? fail("Parcela não encontrada.");
    const drop = (c: BankCharge) => { c.status = "cancelado"; const i = inst(c.installment_id); if (i.boleto === c.line) i.boleto = null; };
    if (a.action === "conferir") { live.filter((c) => { const i = inst(c.installment_id); return i.status === "cancelado" || open(i) <= 0; }).forEach(drop); return { checked: live.length, paid: 0, failed: 0 }; }
    if (a.action === "emitir") {
      const i = inst(a.id), c = db.clinics[0], conn = db.bank_connections.find((x) => x.provider === c.boleto_provider) ?? fail("Escolha o banco em Configurações, Boletos.");
      if (conn.status !== "ok") fail("A conexão com o banco ainda não está pronta. Confira em Configurações, Boletos.");
      if (open(i) <= 0 || i.status === "cancelado") fail("Esta parcela já está paga ou cancelada.");
      if (live.some((x) => x.installment_id === i.id)) fail("Esta parcela já tem boleto.");
      if (i.due_date < isoDay()) fail("A parcela já venceu. Cobre por PIX ou receba no caixa.");
      const n = ++db.seq, line = `EXEMPLO 00000.00000 00000.000000 00000.000000 0 ${String(n).padStart(14, "0")}`;
      db.bank_charges.push({ id: id(), number: n, installment_id: i.id, provider: conn.provider, sandbox: conn.sandbox, external_id: `exemplo-${n}`, amount: open(i), due_date: i.due_date, status: "aberto", line, pix_code: null, message: null, received: null, fee: 0, paid_on: null, must_refund: false, checked_at: now(), created_at: now() });
      i.boleto = line;
      return {};
    }
    const c = live.find((x) => x.id === a.id) ?? fail("Este boleto já foi pago ou cancelado.");
    if (a.action === "cancelar") { drop(c); return {}; }
    const i = inst(c.installment_id), account = db.accounts_receivable.find((x) => x.id === i.account_receivable_id)!, amount = i.status === "cancelado" ? 0 : Math.min(open(i), c.amount), set = db.clinics[0];
    Object.assign(c, { status: "pago", received: c.amount, paid_on: isoDay(), must_refund: amount < c.amount });
    if (amount > 0) {
      i.paid_amount = cents(i.paid_amount + amount); i.status = open(i) <= 0 ? "pago" : "parcial"; refresh(account.id);
      db.payments.push({ card_installments: 1, fee_percent: null, fee_amount: 0, settles_on: null, settles_monthly: false, invoice_id: set.use_invoices && set.invoice_auto ? invoice(account.patient_id, null, null, account.description, amount) : null, id: id(), number: ++db.seq, patient_id: account.patient_id, installment_id: i.id, cash_session_id: null, amount, payment_method: "boleto", paid_at: now(), notes: account.description, reversed_at: null, reversal_reason: null });
    }
    return { paid: 1 };
  };

  const DEFAULTS: Partial<Record<TableName, object>> = {
    patients: { cpf: null, birth_date: null, phone: null, whatsapp: null, email: null, address: {}, guardian_name: null, notes: null, alert: null, active: true, plan_id: null, plan_card: null, plan_valid_until: null },
    health_plans: { active: true, notes: null, discount_percent: 0, holder_fee: 0, dependent_fee: 0, max_people: null, grace_days: 0, block_after_days: null, needs_first_payment: false, document: null, ans_code: null, pay_days: 30 }, plan_prices: { active: true, patient_amount: 0, plan_amount: 0 },
    professionals: { specialty: null, council: null, active: true }, procedures: { active: true }, appointments: { status: "agendado", origin: "clinica", notes: null },
    accounts_payable: { supplier: null, category: null, paid_amount: 0, status: "pendente", paid_at: null, paid_method: null }, stock_items: { quantity: 0, pack_name: null, pack_size: null, active: true },
    commission_rules: { ends_on: null, notes: null }, waitlist: { status: "esperando", appointment_id: null }, patient_files: { archived_at: null, archive_reason: null },
    prosthetics: { status: "a_enviar", sent_at: null, due_at: null, received_at: null, installed_at: null, cost: null, payable_id: null },
    stock_locations: { active: true }, assets: { quantity: 1, status: "em_uso", code: null, location_id: null, brand: null, serial: null, acquired_at: null, value: null, notes: null },
  };
  return {
    async list<T extends TableName>(table: T, q: Query = {}) {
      let rows = [...(table === "commission_lines" ? lines() : table === "patient_plans" ? plans() : db[table])] as unknown as Tables[T][];
      const get = (r: Tables[T], k: string) => (r as unknown as Record<string, string | number | boolean | null>)[k];
      for (const [k, v] of Object.entries(q.eq || {})) rows = rows.filter((r) => get(r, k) === v);
      for (const [k, v] of Object.entries(q.gte || {})) rows = rows.filter((r) => String(get(r, k) ?? "") >= v);
      for (const [k, v] of Object.entries(q.lt || {})) rows = rows.filter((r) => get(r, k) !== null && String(get(r, k)) < v);
      for (const [k, v] of Object.entries(q.in || {})) rows = rows.filter((r) => v.includes(String(get(r, k))));
      if (q.order) { const [k, dir] = q.order; rows.sort((a, b) => { const x = get(a, k) ?? "", y = get(b, k) ?? ""; return (typeof x === "string" ? x.localeCompare(String(y), "pt-BR") : Number(x) - Number(y)) * (dir === "asc" ? 1 : -1); }); }
      return structuredClone(rows.slice(0, q.limit ?? rows.length));
    },
    async insert<T extends TableName>(table: T, row: Partial<Tables[T]>) {
      const full = { ...DEFAULTS[table], ...row, id: id(), created_at: now() } as unknown as Tables[T];
      (db[table] as Tables[T][]).push(full);
      save();
      return structuredClone(full);
    },
    async update<T extends TableName>(table: T, rowId: string, patch: Partial<Tables[T]>) {
      const row = (db[table] as { id: string }[]).find((r) => r.id === rowId) ?? fail("Registro não encontrado.");
      Object.assign(row, patch);
      save();
    },
    // Sem servidor: o arquivo vira texto no próprio navegador, por isso a imagem grande é reduzida.
    async putFile(_name, file) {
      const small = file.size <= 400_000 ? file : file.type.startsWith("image/") ? await shrink(file, 1000) : fail("Na demonstração, use um PDF de até 400 KB.");
      return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("Não foi possível ler o arquivo.")); r.readAsDataURL(small); });
    },
    async fileUrls(paths) { return Object.fromEntries(paths.map((p) => [p, p])); },
    async rpc<K extends keyof Rpc>(name: K, args: Rpc[K]) { const out = rpcs[name](args); save(); return out; },
    async invite(a) {
      if ("email" in a) {
        const email = a.email.trim().toLowerCase();
        if (db.clinic_members.some((m) => m.email === email)) fail("Este e-mail já tem acesso. Procure na lista, inclusive entre os bloqueados.");
        const n = id(); db.clinic_members.push({ id: n, user_id: n, name: a.name, email, profile_id: a.profile, active: true, created_at: now() }); save();
      }
      return "https://exemplo.test/senha#exemplo";
    },
    async bank(a) { const out = bank(a); save(); return out; },
    bankPdf: () => null,
    reset() { db = seed(); save(); },
  };
}
