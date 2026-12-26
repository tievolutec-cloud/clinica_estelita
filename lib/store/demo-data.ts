import { addDays, atTime, isoDay } from "../format";
import { DEFAULT_PROFILES } from "../permissoes";
import { addMonths, cardFee, cents, plusDays, splitInstallments, sum } from "../regras";
import type { AppointmentStatus, Method, TableName, Tables } from "../types";

export type DB = { [T in TableName]: Tables[T][] } & { seq: number };

/** Dados 100% fictícios. Telefones usam o prefixo 0000 para nunca coincidir com número real. */
export function seed(): DB {
  let n = 0;
  const id = () => `demo-${String(++n).padStart(5, "0")}`;
  const today = new Date(), day = (o: number) => isoDay(addDays(today, o));
  const at = (o: number, t: string) => atTime(day(o), t).toISOString();
  const db: DB = {
    seq: 1000, clinics: [{ id: "demo", name: "Clínica Estelita", legal_name: null, document: null, phone: null, email: null, address: { cidade: "Terra Alta", uf: "PA" }, site_booking: true, site_slots: 1, deduct_card_fee: true, use_plans: true, use_invoices: true, invoice_auto: true, fiscal: {}, pix_key: "exemplo@clinica.test", pix_name: "Clinica Exemplo", pix_city: "Terra Alta", boleto_provider: "inter", boleto_fine: 2, boleto_interest: 1, boleto_days: 30 }],
    bank_connections: [], bank_charges: [], access_profiles: DEFAULT_PROFILES.map((p, i) => ({ ...p, id: `demo-p${i}`, created_at: `2026-01-01T00:00:0${i}.000Z` })), clinic_members: ([["Administração Exemplo", "admin"], ["Recepção Exemplo", "recepcao"], ["Dentista Exemplo", "dentista"]] as const).map(([name, login], i) => ({ id: `demo-m${i}`, user_id: `demo-u${i}`, name, email: `${login}@exemplo.test`, profile_id: `demo-p${i}`, active: true, created_at: new Date().toISOString() })), patients: [], professionals: [], procedures: [], appointments: [], schedule_blocks: [], anamneses: [], medical_records: [], odontogram_events: [],
    budgets: [], budget_items: [], accounts_receivable: [], receivable_installments: [], accounts_payable: [], cash_sessions: [], cash_movements: [],
    payments: [], patient_documents: [], stock_items: [], stock_movements: [],
    stock_locations: [], stock_balances: [], assets: [], asset_events: [], prosthetics: [], prosthetic_events: [], waitlist: [], commission_rules: [], commissions: [], commission_payouts: [], commission_payout_items: [], commission_lines: [], patient_files: [],
    card_fees: [], invoices: [], health_plans: [], plan_prices: [], memberships: [], membership_people: [], patient_plans: [], plan_claims: [], plan_claim_events: [],
  };
  db.professionals = ([["Profissional A (exemplo)", "Clínica geral", "#2563a8"], ["Profissional B (exemplo)", "Ortodontia", "#0f8a7e"], ["Profissional C (exemplo)", "Outra especialidade", "#a8562a"]] as const)
    .map(([name, specialty, color]) => ({ id: id(), name, specialty, council: null, color, active: true }));
  const [pa, pb, pc] = db.professionals;
  const proc = ([["Avaliação", "Consulta", 80, 30], ["Limpeza", "Prevenção", 150, 40], ["Restauração em resina", "Dentística", 180, 60], ["Clareamento", "Estética", 600, 60], ["Tratamento de canal", "Endodontia", 700, 90], ["Extração simples", "Cirurgia", 200, 45], ["Extração de siso", "Cirurgia", 450, 60], ["Faceta em resina", "Estética", 350, 60], ["Placa para bruxismo", "Prótese", 500, 30], ["Manutenção ortodôntica", "Ortodontia", 120, 20], ["Consulta clínica", "Outras especialidades", 200, 30]] as const)
    .map(([name, category, price, duration_min]) => ({ id: id(), name, category, price, duration_min, active: true }));
  db.procedures = proc;
  const p = (name: string) => proc.find((x) => x.name === name)!;

  const names = ["Ana Exemplo Moreira", "Bruno Fictício Lima", "Carla Exemplo Nunes", "Davi Fictício Rocha", "Elisa Exemplo Prado", "Fábia Fictícia Reis", "Gustavo Exemplo Pires", "Helena Fictícia Dias", "Igor Exemplo Matos", "Joana Fictícia Alves", "Kaio Exemplo Borges", "Lívia Fictícia Castro", "Marcos Exemplo Teles", "Nina Fictícia Barros"];
  db.patients = names.map((full_name, i) => {
    const birth = i === 3 ? day(0) : i === 7 ? day(2) : day(-i * 23);
    const year = i === 3 ? 2016 : 1962 + ((i * 11) % 45);
    const ph = `910000${String(1000 + i * 37)}`;
    return {
      id: id(), full_name, cpf: null, birth_date: `${year}${birth.slice(4).replace("-02-29", "-02-28")}`, phone: ph, whatsapp: ph, email: null, address: { cidade: "Terra Alta", uf: "PA" },
      guardian_name: i === 3 ? "Responsável Exemplo" : null, notes: null, alert: i === 0 ? "Alergia a dipirona" : i === 6 ? "Hipertenso, conferir pressão antes de anestesia" : null,
      active: true, plan_id: null, plan_card: null, plan_valid_until: null, created_at: at(-200 + i * 13, "09:00"),
    };
  });
  const P = db.patients;

  const appt = (pi: number, prov: string, d: number, t: string, procedure: string, status: AppointmentStatus) => {
    const starts_at = at(d, t);
    db.appointments.push({ id: id(), patient_id: P[pi].id, provider_id: prov, starts_at, ends_at: new Date(+new Date(starts_at) + p(procedure).duration_min * 60000).toISOString(), procedure_name: procedure, status, origin: "clinica", notes: null, created_at: at(d - 5, "10:00") });
  };
  appt(0, pa.id, 0, "08:00", "Restauração em resina", "finalizado");
  appt(1, pb.id, 0, "08:00", "Manutenção ortodôntica", "finalizado");
  appt(2, pa.id, 0, "09:00", "Limpeza", "em_atendimento");
  appt(4, pb.id, 0, "09:00", "Manutenção ortodôntica", "aguardando");
  appt(3, pa.id, 0, "10:00", "Avaliação", "confirmado");
  appt(5, pb.id, 0, "10:30", "Manutenção ortodôntica", "agendado");
  appt(6, pa.id, 0, "14:00", "Tratamento de canal", "confirmado");
  appt(7, pc.id, 0, "14:00", "Consulta clínica", "agendado");
  appt(8, pa.id, 0, "16:00", "Extração simples", "agendado");
  [9, 10, 11, 12].forEach((pi, i) => appt(pi, i % 2 ? pb.id : pa.id, 1, `${9 + i}:00`.padStart(5, "0"), i % 2 ? "Manutenção ortodôntica" : "Limpeza", i ? "agendado" : "confirmado"));
  appt(0, pa.id, 3, "09:00", "Faceta em resina", "agendado"); appt(13, pb.id, 4, "15:00", "Avaliação", "agendado");
  Object.assign(db.appointments[db.appointments.length - 1], { provider_id: null, origin: "site", notes: "Agendado pelo site. Motivo: Minha gengiva sangra." });
  Object.assign(db.appointments[7], { origin: "site", notes: "Agendado pelo site. Motivo: Só quero uma revisão." });
  for (let d = -45; d < 0; d++) {
    if (addDays(today, d).getDay() === 0) continue;
    for (let k = 0; k < 3; k++) appt(Math.abs(d * 3 + k * 5) % 9, k === 1 ? pb.id : pa.id, d, ["08:30", "10:00", "14:30"][k], k === 1 ? "Manutenção ortodôntica" : k ? "Restauração em resina" : "Limpeza", (Math.abs(d) + k) % 9 === 0 ? "faltou" : (Math.abs(d) + k) % 13 === 0 ? "cancelado" : "finalizado");
  }
  appt(10, pa.id, -210, "09:00", "Limpeza", "finalizado"); appt(12, pa.id, -240, "10:00", "Limpeza", "finalizado");
  db.schedule_blocks.push({ id: id(), provider_id: pa.id, starts_at: at(0, "12:00"), ends_at: at(0, "13:30"), reason: "Almoço" });

  // Taxas de exemplo: os números reais vêm do contrato da maquininha.
  db.card_fees = ([["debito", 1, 1, 1.5, 1], ["credito", 1, 1, 3, 30], ["credito", 2, 6, 4, 30], ["credito", 7, 12, 5, 30]] as const).map(([method, a, b, percent, days]) => ({ id: id(), method, from_installments: a, to_installments: b, percent, days, monthly: false, starts_on: day(-90), created_at: at(-90, "08:00") }));

  // Caixas anteriores, com recebimentos.
  const session = (d: number, opening: number, moves: [string, number, Method, number | null][], miss = 0) => {
    const sid = id(), open = d === 0;
    db.cash_sessions.push({ id: sid, opened_at: at(d, "07:30"), opened_by_name: "Recepção (exemplo)", opening_balance: opening, closed_at: open ? null : at(d, "18:05"), closed_by_name: open ? null : "Recepção (exemplo)", expected_by_method: null, counted_by_method: null, expected_balance: null, counted_balance: null, difference: null, notes: null });
    const exp: Record<Method, number> = { dinheiro: opening, pix: 0, debito: 0, credito: 0, transferencia: 0, boleto: 0 };
    moves.forEach(([description, amount, method, pi], i) => {
      const when = at(d, `${8 + i}:${i % 2 ? "40" : "15"}`.padStart(5, "0"));
      const pay = pi === null ? null : id();
      const fee = cardFee(db.card_fees, method, 1, day(d)), nf = id();
      if (pay) db.invoices.push({ id: nf, patient_id: P[pi!].id, payer_name: null, payer_document: null, description, amount, status: open ? "pendente" : "emitida", must_cancel: false, number: open ? null : String(++db.seq), access_key: null, issued_on: open ? null : day(d), reason: null, created_by_name: "Recepção (exemplo)", created_at: when });
      if (pay) db.payments.push({ card_installments: 1, fee_percent: fee?.percent ?? null, fee_amount: fee ? cents((amount * fee.percent) / 100) : 0, settles_on: fee ? plusDays(day(d), fee.days) : null, settles_monthly: false, invoice_id: nf, id: pay, number: ++db.seq, patient_id: P[pi!].id, installment_id: null, cash_session_id: sid, amount, payment_method: method, paid_at: when, notes: description, reversed_at: null, reversal_reason: null });
      db.cash_movements.push({ id: id(), cash_session_id: sid, payment_id: pay, movement_type: pay ? "entrada" : "sangria", category: pay ? "recebimento" : "sangria", description, amount, payment_method: method, created_at: when, created_by_name: "Recepção (exemplo)" });
      exp[method] = cents(exp[method] + (pay ? amount : -amount));
    });
    if (!open) {
      const s = db.cash_sessions[db.cash_sessions.length - 1], counted = { ...exp, dinheiro: cents(exp.dinheiro - miss) };
      Object.assign(s, { expected_by_method: exp, counted_by_method: counted, expected_balance: sum(Object.values(exp)), counted_balance: sum(Object.values(counted)), difference: -miss, notes: miss ? "Troco dado a mais, conferido com a recepção." : null });
    }
  };
  for (let d = -40; d < 0; d++) {
    if (addDays(today, d).getDay() === 0) continue;
    session(d, 100, [["Limpeza", 150, "pix", Math.abs(d) % 9], ["Manutenção ortodôntica", 120, "dinheiro", Math.abs(d * 2) % 9], ["Restauração em resina", 180, d % 3 ? "credito" : "debito", Math.abs(d * 3) % 9], ["Depósito no banco", 100, "dinheiro", null]], d === -2 ? 5 : 0);
  }
  session(0, 100, [["Limpeza", 150, "pix", 2], ["Manutenção ortodôntica", 120, "dinheiro", 1]]);

  const budget = (pi: number, prov: string, d: number, status: "rascunho" | "enviado" | "aprovado" | "recusado", items: [string, number | null, boolean][], parts = 0, paid = 0) => {
    const bid = id(), gross = sum(items.map(([x]) => p(x).price)), number = ++db.seq;
    db.budgets.push({ id: bid, patient_id: P[pi].id, provider_id: prov, number, status, discount: 0, total: gross, valid_until: day(d + 30), approved_at: status === "aprovado" ? at(d, "11:00") : null, notes: null, origin: "orcamento", plan_id: null, created_at: at(d, "10:00") });
    items.forEach(([x, tooth, done]) => db.budget_items.push({ id: id(), budget_id: bid, procedure_id: p(x).id, description: x, tooth_number: tooth, surface: null, quantity: 1, unit_price: p(x).price, total: p(x).price, plan_amount: 0, approved: status === "aprovado", done_at: done ? at(d + 7, "09:00") : null, done_by: done ? prov : null, created_at: at(d, "10:00") }));
    if (parts) {
      const ar = id();
      db.accounts_receivable.push({ id: ar, patient_id: P[pi].id, budget_id: bid, description: `Orçamento nº ${number}`, total: gross, status: paid ? "parcial" : "pendente", origin: "orcamento", arranged_at: null, membership_id: null, competence: null, created_at: at(d, "11:00") });
      splitInstallments(gross, parts).forEach((amount, i) => db.receivable_installments.push({ id: id(), account_receivable_id: ar, installment_number: i + 1, due_date: addMonths(day(d), i), amount, paid_amount: i < paid ? amount : 0, status: i < paid ? "pago" : "pendente", boleto: null }));
    }
  };
  budget(0, pa.id, -40, "aprovado", [["Restauração em resina", 16, true], ["Faceta em resina", 11, false], ["Limpeza", null, true]], 4, 1);
  budget(6, pa.id, -20, "aprovado", [["Tratamento de canal", 36, false]], 3, 1);
  budget(8, pa.id, -3, "enviado", [["Extração de siso", 48, false], ["Limpeza", null, false]]);
  budget(4, pb.id, -1, "enviado", [["Clareamento", null, false]]);
  budget(9, pa.id, 0, "rascunho", [["Placa para bruxismo", null, false]]);
  budget(5, pa.id, -25, "recusado", [["Clareamento", null, false]]);

  // Atendimento já lançado pelo dentista, esperando a recepção cobrar.
  const vb = id(), va = id(), fee = p("Restauração em resina").price;
  db.budgets.push({ id: vb, patient_id: P[0].id, provider_id: pa.id, number: ++db.seq, status: "aprovado", discount: 0, total: fee, valid_until: null, approved_at: at(0, "09:00"), notes: null, origin: "atendimento", plan_id: null, created_at: at(0, "09:00") });
  db.budget_items.push({ id: id(), budget_id: vb, procedure_id: p("Restauração em resina").id, description: "Restauração em resina", tooth_number: 26, surface: null, quantity: 1, unit_price: fee, total: fee, plan_amount: 0, approved: true, done_at: at(0, "09:00"), done_by: pa.id, created_at: at(0, "09:00") });
  db.accounts_receivable.push({ id: va, patient_id: P[0].id, budget_id: vb, description: `Atendimento de ${day(0).split("-").reverse().join("/")}`, total: fee, status: "pendente", origin: "atendimento", arranged_at: null, membership_id: null, competence: null, created_at: at(0, "09:00") });
  db.receivable_installments.push({ id: id(), account_receivable_id: va, installment_number: 1, due_date: day(0), amount: fee, paid_amount: 0, status: "pendente", boleto: null });

  // Convênio próprio: um contrato em dia, um atrasado e um novo que ainda não pagou a primeira mensalidade.
  const own = { kind: "proprio" as const, active: true, notes: null, dependent_fee: 0, grace_days: 0, block_after_days: 15, needs_first_payment: true, document: null, ans_code: null, pay_days: 30, created_at: at(-120, "08:00") };
  const [basic, full] = [{ ...own, id: id(), name: "Plano Básico (exemplo)", discount_percent: 20, holder_fee: 40, max_people: 5 }, { ...own, id: id(), name: "Plano Completo (exemplo)", discount_percent: 35, holder_fee: 70, max_people: 10 }];
  const firm = { ...own, id: id(), kind: "empresa" as const, name: "Empresa Exemplo Dental", discount_percent: 0, holder_fee: 0, max_people: null, block_after_days: null, needs_first_payment: false };
  db.health_plans.push(basic, full, firm);
  db.plan_prices.push({ id: id(), plan_id: full.id, procedure_id: p("Limpeza").id, patient_amount: 60, plan_amount: 0, active: true });
  ([["Limpeza", 0, 90], ["Restauração em resina", 20, 110], ["Manutenção ortodôntica", 30, 70]] as const).forEach(([x, patient_amount, plan_amount]) => db.plan_prices.push({ id: id(), plan_id: firm.id, procedure_id: p(x).id, patient_amount, plan_amount, active: true }));
  Object.assign(P[4], { plan_id: firm.id, plan_card: "000123", plan_valid_until: day(200) });
  const month = (o: number) => addMonths(`${day(0).slice(0, 8)}01`, o);
  ([[2, [3], full, 10, -2, [-2, -1, 0], [1, 2]], [9, [], basic, 5, -3, [-3], [-2, -1, 0]], [10, [11, 12], basic, 28, 0, [], [0, 1]]] as [number, number[], typeof basic, number, number, number[], number[]][]).forEach(([h, deps, plan, due_day, start, paid, due], k) => {
    const mid = id();
    db.memberships.push({ id: mid, number: k + 1, plan_id: plan.id, holder_id: P[h].id, started_on: start ? month(start) : day(0), due_day, monthly_amount: plan.holder_fee, status: "ativo", cancelled_on: null, cancel_reason: null, created_by_name: "Recepção (exemplo)", created_at: at(start * 30, "09:00") });
    [h, ...deps].forEach((x) => db.membership_people.push({ id: id(), membership_id: mid, patient_id: P[x].id, holder: x === h, active: true }));
    [...paid, ...due].forEach((o) => {
      const ar = id(), competence = month(o), status = paid.includes(o) ? "pago" as const : "pendente" as const;
      db.accounts_receivable.push({ id: ar, patient_id: P[h].id, budget_id: null, description: `Mensalidade ${competence.slice(5, 7)}/${competence.slice(0, 4)}, ${plan.name}`, total: plan.holder_fee, status, origin: "mensalidade", arranged_at: at(-1, "09:00"), membership_id: mid, competence, created_at: at(-60, "09:00") });
      db.receivable_installments.push({ id: id(), account_receivable_id: ar, installment_number: 1, due_date: competence.slice(0, 8) + String(due_day).padStart(2, "0"), amount: plan.holder_fee, paid_amount: status === "pago" ? plan.holder_fee : 0, status, boleto: null });
    });
  });
  db.bank_connections.push({ id: id(), provider: "inter", sandbox: false, settings: {}, status: "ok", message: "Conexão de exemplo, sem banco de verdade.", webhook_on: true, cert_expires_on: day(300), updated_by_name: "Administração (exemplo)", updated_at: at(-20, "09:00") });
  // Atendimentos pagos pela empresa do convênio: um enviado e vencido, um a enviar.
  ([[-38, "enviada"], [-1, "a_enviar"]] as const).forEach(([d, status]) => {
    const bid = id(), x = p("Limpeza"), when = at(d, "09:00");
    db.budgets.push({ id: bid, patient_id: P[4].id, provider_id: pa.id, number: ++db.seq, status: "aprovado", discount: 0, total: 90, valid_until: null, approved_at: when, notes: null, origin: "atendimento", plan_id: firm.id, created_at: when });
    db.budget_items.push({ id: id(), budget_id: bid, procedure_id: x.id, description: x.name, tooth_number: null, surface: null, quantity: 1, unit_price: 90, total: 90, plan_amount: 90, approved: true, done_at: when, done_by: pa.id, created_at: when });
    db.plan_claims.push({ id: id(), plan_id: firm.id, patient_id: P[4].id, budget_id: bid, guide: status === "enviada" ? "G-0001" : null, amount: 90, received: 0, denied: 0, status, sent_on: status === "enviada" ? day(d + 2) : null, due_on: status === "enviada" ? day(d + 32) : null, created_at: when });
  });

  const odo = (pi: number, tooth_number: number, event_type: string, status: string, surface: string | null = null) =>
    db.odontogram_events.push({ id: id(), patient_id: P[pi].id, tooth_number, surface, event_type, status, notes: null, created_at: at(-33, "09:30") });
  odo(0, 16, "Restauração em resina", "realizado", "O"); odo(0, 11, "Faceta em resina", "planejado"); odo(0, 38, "Ausente", "realizado"); odo(6, 36, "Tratamento de canal", "em_tratamento"); odo(0, 26, "Cárie", "planejado", "M");
  db.anamneses.push({ id: id(), patient_id: P[0].id, answers: { alergias: "Dipirona", medicamentos: "Nenhum", condicoes: "Sem condições relatadas", gestante: "Não" }, alerts: "Alergia a dipirona", created_at: at(-40, "09:50") });
  db.medical_records.push({ id: id(), patient_id: P[0].id, provider_id: pa.id, title: "Procedimento realizado", content: "Texto de exemplo para mostrar como a evolução aparece na linha do tempo.", procedure_name: "Restauração em resina (dente 16)", created_at: at(-33, "09:40") });

  ([["Energia elétrica", "Contas da clínica", 420, 5], ["Material odontológico", "Materiais", 890, -2], ["Internet", "Contas da clínica", 120, 0], ["Aluguel", "Estrutura", 1500, 12]] as const)
    .forEach(([description, category, amount, d]) => db.accounts_payable.push({ id: id(), supplier: "Fornecedor exemplo", description, category, amount, due_date: day(d), paid_amount: 0, status: "pendente", paid_at: null, paid_method: null, created_at: at(-10, "09:00") }));
  db.accounts_payable.push({ id: id(), supplier: "Fornecedor exemplo", description: "Manutenção do compressor", category: "Estrutura", amount: 260, due_date: day(-12), paid_amount: 260, status: "pago", paid_at: at(-12, "15:00"), paid_method: "pix", created_at: at(-20, "09:00") });

  const [store, room1, room2] = db.stock_locations = ([["Almoxarifado", "almoxarifado"], ["Consultório 1", "consultorio"], ["Consultório 2", "consultorio"]] as const).map(([name, kind]) => ({ id: id(), name, kind, active: true }));
  // nome, categoria, unidade de uso, embalagem, unidades por embalagem, mínimo, validade em dias, saldo em cada local
  ([["Luvas de procedimento M", "Descartáveis", "un", "caixa", 100, 500, null, [300, 60, 0]], ["Máscara tripla", "Descartáveis", "un", "caixa", 50, 100, null, [250, 30, 20]], ["Resina composta A2", "Dentística", "seringa", null, null, 3, 40, [4, 1, 1]], ["Anestésico", "Cirurgia", "tubete", "caixa", 50, 100, 20, [50, 12, 8]], ["Sugador descartável", "Descartáveis", "un", "pacote", 40, 80, null, [320, 40, 25]]] as const)
    .forEach(([name, category, unit, pack_name, pack_size, min_quantity, exp, by]) => {
      const item = id();
      db.stock_items.push({ id: item, name, category, unit, pack_name, pack_size, quantity: by[0] + by[1] + by[2], min_quantity, expires_at: exp === null ? null : day(exp), active: true });
      [store, room1, room2].forEach((l, i) => by[i] && db.stock_balances.push({ id: id(), stock_item_id: item, location_id: l.id, quantity: by[i] }));
    });
  ([["Cadeira odontológica", "Equipamentos", "PAT-001", room1.id, 1, "em_uso"], ["Autoclave", "Equipamentos", "PAT-002", store.id, 1, "em_uso"], ["Fotopolimerizador", "Equipamentos", "PAT-003", room2.id, 1, "manutencao"], ["Espelho clínico", "Instrumentais", null, room1.id, 12, "em_uso"], ["Pinça clínica", "Instrumentais", null, room1.id, 10, "em_uso"], ["Fórceps 150", "Instrumentais", null, room2.id, 2, "em_uso"], ["Mocho", "Móveis", "PAT-004", room1.id, 1, "em_uso"], ["Armário de materiais", "Móveis", "PAT-005", store.id, 1, "em_uso"]] as const)
    .forEach(([name, category, code, location_id, quantity, status]) => db.assets.push({ id: id(), name, category, code, location_id, quantity, status, brand: null, serial: null, acquired_at: null, value: null, notes: null, created_at: at(-60, "09:00") }));
  ([[8, "Coroa de porcelana", "36", "A2", "no_laboratorio", -12, -2, null], [10, "Placa para bruxismo", null, null, "no_laboratorio", -3, 5, null], [6, "Coroa provisória", "36", "A3", "recebida", -9, -1, 150], [12, "Prótese total", "superior", "A1", "a_enviar", null, null, null], [2, "Placa para bruxismo", null, null, "instalada", -40, -30, 120]] as const)
    .forEach(([pi, description, teeth, shade, status, sent, due, cost]) => {
      const item = id(), got = status === "recebida" || status === "instalada";
      db.prosthetics.push({ id: item, patient_id: P[pi].id, provider_id: pa.id, description, teeth, shade, lab: "Laboratório exemplo", notes: null, status, sent_at: sent === null ? null : day(sent), due_at: due === null ? null : day(due), received_at: got ? day(due!) : null, installed_at: status === "instalada" ? day(-28) : null, cost, payable_id: null, created_at: at((sent ?? 0) - 1, "10:00") });
      if (sent !== null) db.prosthetic_events.push({ id: id(), prosthetic_id: item, event_type: "enviar", due_at: day(due!), notes: null, created_by_name: "Recepção (exemplo)", created_at: at(sent, "15:00") });
      if (got) db.prosthetic_events.push({ id: id(), prosthetic_id: item, event_type: "receber", due_at: null, notes: null, created_by_name: "Recepção (exemplo)", created_at: at(due!, "11:00") });
    });
  ([[11, "Limpeza", "manha", -6, "Pode vir com uma hora de aviso"], [13, null, "tarde", -2, null]] as const).forEach(([pi, procedure_name, period, d, notes]) => db.waitlist.push({ id: id(), patient_id: P[pi].id, provider_id: null, procedure_name, period, notes, status: "esperando", appointment_id: null, created_at: at(d, "14:00") }));
  ([["Panorâmica", null, -40, 640, 320], ["Periapical", 26, -5, 320, 420]] as const).forEach(([kind, tooth_number, d, w, h]) => {
    const pic = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#1b2c42"/><text x="50%" y="50%" fill="#b9c8d9" font-family="sans-serif" font-size="26" text-anchor="middle">Imagem de exemplo</text></svg>`)}`;
    db.patient_files.push({ id: id(), patient_id: P[0].id, kind, tooth_number, notes: null, taken_at: day(d), path: pic, thumb_path: pic, mime: "image/svg+xml", archived_at: null, archive_reason: null, created_at: at(d, "10:00") });
  });
  const general = { id: id(), provider_id: null, procedure_id: null, kind: "percentual" as const, rate: 30, basis: "recebido" as const, starts_on: day(-90), ends_on: null, notes: "Exemplo", created_at: at(-90, "08:00") };
  db.commission_rules.push(general, { ...general, id: id(), procedure_id: p("Placa para bruxismo").id, kind: "fixo", rate: 80, basis: "realizado" });
  db.budget_items.filter((i) => i.done_at && i.done_by).forEach((i) => db.commissions.push({ id: id(), budget_item_id: i.id, provider_id: i.done_by!, kind: general.kind, rate: general.rate, basis: general.basis, done_on: isoDay(new Date(i.done_at!)) }));
  db.seq += n;
  return db;
}
