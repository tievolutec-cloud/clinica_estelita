import { addMonths, cents, differences, expectedByMethod, open, splitInstallments, sum } from "../regras";
import { isoDay } from "../format";
import { shrink } from "../imagem";
import type { BudgetItem, CashMovement, CommissionLine, Method, Query, Rpc, Store, TableName, Tables } from "../types";
import { seed, type DB } from "./demo-data";

const KEY = "estelita-demo-v6";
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
    const i = db.budget_items.find((x) => x.id === budget_item_id)!, b = db.budgets.find((x) => x.id === i.budget_id)!, all = db.accounts_receivable.filter((a) => a.budget_id === b.id), live = all.filter((a) => a.status !== "cancelado");
    const charged = sum(live.map((a) => a.total)), received = sum(db.receivable_installments.filter((x) => live.some((a) => a.id === x.account_receivable_id)).map((x) => x.paid_amount)), gross = sum(db.budget_items.filter((x) => x.budget_id === b.id && x.approved).map((x) => x.total));
    const net = gross ? cents((i.total * charged) / gross) : 0, full_amount = all.length && !charged ? 0 : c.kind === "percentual" ? cents((net * c.rate) / 100) : cents(c.rate * i.quantity);
    const paid = sum(db.commission_payout_items.filter((x) => x.commission_id === c.id && db.accounts_payable.find((p) => p.id === db.commission_payouts.find((o) => o.id === x.payout_id)!.payable_id)?.status !== "cancelado").map((x) => x.amount));
    return { ...c, description: i.description, tooth_number: i.tooth_number, patient_id: b.patient_id, net, full_amount, earned: c.basis === "recebido" && charged > 0 ? cents(full_amount * Math.min(received / charged, 1)) : full_amount, paid };
  });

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
      return p_lines.map((l) => {
        const pay = { id: id(), number: ++db.seq, patient_id: patient, installment_id: p_installment, cash_session_id: s.id, amount: cents(l.amount), payment_method: l.method, paid_at: now(), notes: p_description, reversed_at: null, reversal_reason: null };
        db.payments.push(pay);
        move({ payment_id: pay.id, movement_type: "entrada", category: "recebimento", description: p_description.trim() || "Recebimento", amount: pay.amount, payment_method: l.method });
        return pay.id;
      }).join(",");
    },
    reverse_payment({ p_payment, p_reason }) {
      session();
      if (!p_reason.trim()) fail("Informe o motivo do estorno.");
      const p = db.payments.find((x) => x.id === p_payment) ?? fail("Pagamento não encontrado.");
      if (p.reversed_at) fail("Este pagamento já foi estornado.");
      if (p.payment_method === "dinheiro" && p.amount > expected().dinheiro) fail("Não há dinheiro suficiente na gaveta para devolver.");
      p.reversed_at = now(); p.reversal_reason = p_reason.trim();
      const i = db.receivable_installments.find((x) => x.id === p.installment_id);
      if (i) { i.paid_amount = cents(i.paid_amount - p.amount); i.status = i.paid_amount > 0 ? "parcial" : "pendente"; refresh(i.account_receivable_id); }
      move({ payment_id: p.id, movement_type: "saida", category: "estorno", description: `Estorno: ${p_reason.trim()}`, amount: p.amount, payment_method: p.payment_method });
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
        db.budgets.push({ id: bid, patient_id: a.p_patient, number: ++db.seq, status: "rascunho", approved_at: null, origin: "orcamento", created_at: now(), ...patch });
      }
      a.p_items.forEach((i) => db.budget_items.push({ ...i, id: id(), budget_id: bid!, total: cents(i.quantity * i.unit_price), approved: false, done_at: null, done_by: null, created_at: now() }));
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
      db.accounts_receivable.push({ id: ar, patient_id: b.patient_id, budget_id: b.id, description: `Orçamento nº ${b.number}`, total, status: "pendente", origin: "orcamento", arranged_at: null, created_at: now() });
      const parts = splitInstallments(cents(total - p_down), p_installments).map((amount, i) => ({ amount, due_date: addMonths(p_first_due, i) })).filter((x) => x.amount > 0);
      if (p_down > 0) parts.unshift({ amount: cents(p_down), due_date: isoDay() });
      parts.forEach((x, i) => db.receivable_installments.push({ ...x, id: id(), account_receivable_id: ar, installment_number: i + 1, paid_amount: 0, status: "pendente" }));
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
    launch_visit({ p_patient, p_appointment, p_provider, p_done, p_items, p_note }) {
      const appt = db.appointments.find((a) => a.id === p_appointment);
      if (appt?.status === "finalizado") fail("Este atendimento já foi concluído.");
      if (!p_provider) fail("Escolha o profissional.");
      if (!p_done.length && !p_items.length && !p_note?.trim()) fail("Lance ao menos um procedimento ou escreva a evolução.");
      const names: string[] = [], tooth = (n: number | null, what: string) => { names.push(what + (n ? ` (dente ${n})` : "")); if (n) db.odontogram_events.push({ id: id(), patient_id: p_patient, tooth_number: n, surface: null, event_type: what, status: "realizado", notes: null, created_at: now() }); };
      const old = p_done.map((d) => db.budget_items.find((i) => i.id === d && i.approved && !i.done_at) ?? fail("Um dos procedimentos do orçamento já foi concluído. Atualize a tela."));
      const fresh = p_items.map((x) => ({ x, p: db.procedures.find((p) => p.id === x.procedure_id && p.active) ?? fail("Procedimento não encontrado na tabela de preços.") }));
      old.forEach((i) => { i.done_at = now(); i.done_by = p_provider; commission(i); tooth(i.tooth_number, i.description); });
      let account = p_patient;
      if (fresh.length) {
        const bid = id(), total = sum(fresh.map(({ x, p }) => cents(x.quantity * p.price)));
        db.budgets.push({ id: bid, patient_id: p_patient, provider_id: p_provider, number: ++db.seq, status: "aprovado", discount: 0, total, valid_until: null, approved_at: now(), notes: null, origin: "atendimento", created_at: now() });
        fresh.forEach(({ x, p }) => { db.budget_items.push({ id: id(), budget_id: bid, procedure_id: p.id, description: p.name, tooth_number: x.tooth_number, surface: null, quantity: x.quantity, unit_price: p.price, total: cents(x.quantity * p.price), approved: true, done_at: now(), done_by: p_provider, created_at: now() }); commission(db.budget_items.at(-1)!); tooth(x.tooth_number, p.name); });
        if (total > 0) {
          account = id();
          db.accounts_receivable.push({ id: account, patient_id: p_patient, budget_id: bid, description: `Atendimento de ${isoDay().split("-").reverse().join("/")}`, total, status: "pendente", origin: "atendimento", arranged_at: null, created_at: now() });
          db.receivable_installments.push({ id: id(), account_receivable_id: account, installment_number: 1, due_date: isoDay(), amount: total, paid_amount: 0, status: "pendente" });
        }
      }
      db.medical_records.push({ id: id(), patient_id: p_patient, provider_id: p_provider, title: "Atendimento", content: p_note?.trim() || "Procedimentos realizados.", procedure_name: names.join(", ") || null, created_at: now() });
      if (appt) appt.status = "finalizado";
      return account;
    },
    arrange_charge({ p_account, p_discount, p_installments, p_first_due }) {
      const a = db.accounts_receivable.find((x) => x.id === p_account) ?? fail("Cobrança não encontrada."), b = db.budgets.find((x) => x.id === a.budget_id)!;
      if (a.status !== "pendente") fail("Esta cobrança já tem pagamento ou foi cancelada.");
      const gross = sum(db.budget_items.filter((i) => i.budget_id === b.id).map((i) => i.total));
      if (p_discount < 0 || p_discount >= gross) fail("O desconto precisa ser menor que o total.");
      a.total = b.total = cents(gross - p_discount); b.discount = cents(p_discount); a.arranged_at = now();
      db.receivable_installments = db.receivable_installments.filter((i) => i.account_receivable_id !== a.id);
      splitInstallments(a.total, p_installments).forEach((amount, i) => db.receivable_installments.push({ id: id(), account_receivable_id: a.id, installment_number: i + 1, due_date: addMonths(p_first_due, i), amount, paid_amount: 0, status: "pendente" }));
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

  const DEFAULTS: Partial<Record<TableName, object>> = {
    patients: { cpf: null, birth_date: null, phone: null, whatsapp: null, email: null, address: {}, guardian_name: null, notes: null, alert: null, active: true },
    professionals: { specialty: null, council: null, active: true }, procedures: { active: true }, appointments: { status: "agendado", notes: null },
    accounts_payable: { supplier: null, category: null, paid_amount: 0, status: "pendente", paid_at: null, paid_method: null }, stock_items: { quantity: 0, pack_name: null, pack_size: null, active: true },
    commission_rules: { ends_on: null, notes: null }, waitlist: { status: "esperando", appointment_id: null }, patient_files: { archived_at: null, archive_reason: null },
    prosthetics: { status: "a_enviar", sent_at: null, due_at: null, received_at: null, installed_at: null, cost: null, payable_id: null },
    stock_locations: { active: true }, assets: { quantity: 1, status: "em_uso", code: null, location_id: null, brand: null, serial: null, acquired_at: null, value: null, notes: null },
  };
  return {
    async list<T extends TableName>(table: T, q: Query = {}) {
      let rows = [...(table === "commission_lines" ? lines() : db[table])] as Tables[T][];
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
    reset() { db = seed(); save(); },
  };
}
