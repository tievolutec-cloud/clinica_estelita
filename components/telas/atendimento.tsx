"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { addDays, atTime, date, isoDay, money, time } from "@/lib/format";
import { addMonths, cents, planPrice, splitInstallments, sum } from "@/lib/regras";
import type { Appointment, Receivable } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Field, MoneyInput, orNull, text } from "../ui";
import { Receive } from "./caixa";

/** Tela do dentista: marca o que fez e escreve a evolução. O preço vem da tabela e a cobrança vai para a recepção. */
export function LaunchForm({ patientId, appointment, onClose }: { patientId: string; appointment?: Appointment; onClose: () => void }) {
  const { store, save } = useApp(), { providers, patient } = useIndex(), procedures = useRows("procedures", { eq: { active: true }, order: ["name", "asc"] }).rows;
  // Aberto pela ficha: aproveita o agendamento de hoje que ainda não terminou.
  const today = useRows("appointments", appointment ? null : { eq: { patient_id: patientId }, gte: { starts_at: atTime(isoDay()).toISOString() }, lt: { starts_at: addDays(atTime(isoDay()), 1).toISOString() } }).rows;
  const visit = appointment ?? today.find((a) => ["em_atendimento", "aguardando", "confirmado", "agendado"].includes(a.status));
  const budgets = useRows("budgets", { eq: { patient_id: patientId } }).rows, open = useRows("budget_items", budgets.length ? { in: { budget_id: budgets.map((b) => b.id) }, eq: { approved: true, done_at: null } } : null).rows;
  const [done, setDone] = useState<string[]>([]), [lines, setLines] = useState<{ procedure_id: string; tooth_number: number | null; quantity: number }[]>([]), [who, setWho] = useState<string | null>(null);
  const proc = (id: string) => procedures.find((p) => p.id === id), clinic = useRows("clinics").rows[0], mine = useRows("patient_plans", clinic?.use_plans ? { eq: { patient_id: patientId } } : null).rows, plans = useRows("health_plans").rows, prices = useRows("plan_prices").rows, [pick, setPick] = useState<string | null>(null),
    usable = mine.filter((m) => !m.blocked), planId = pick ?? usable[0]?.plan_id ?? "", plan = plans.find((x) => x.id === planId), price = (id: string) => { const x = proc(id); return x ? planPrice(x, plan, prices) : { patient: 0, company: 0, listed: false }; },
    total = sum(lines.map((l) => cents(l.quantity * price(l.procedure_id).patient))), company = sum(lines.map((l) => cents(l.quantity * price(l.procedure_id).company))), provider = who ?? visit?.provider_id ?? "", p = patient(patientId);
  const edit = (i: number, patch: Partial<(typeof lines)[number]>) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));
  return <Drawer title="Lançar atendimento" sub={`${p?.full_name ?? "Paciente"}${visit ? `, horário das ${time(visit.starts_at)}` : ""}`} size="large" submit={total ? `Concluir e enviar ${money(total)}` : "Concluir atendimento"} onClose={onClose}
    onSubmit={(f) => save(() => store.rpc("launch_visit", { p_patient: patientId, p_appointment: visit?.id ?? null, p_provider: provider, p_done: done, p_items: lines, p_note: orNull(f, "note"), p_plan: planId || null }), total ? "Enviado para a recepção cobrar" : "Atendimento concluído")}>
    {p?.alert && <p className="alert bad"><strong>Atenção:</strong> {p.alert}</p>}
    {mine.length > 0 && <Field label="Atender por" hint={mine.filter((m) => m.blocked).map((m) => `${m.name}: ${m.blocked}`).join(". ") || undefined}><select value={planId} onChange={(e) => setPick(e.target.value)}>{usable.map((m) => <option key={m.id} value={m.plan_id}>{m.name}</option>)}<option value="">Particular</option></select></Field>}
    {open.length > 0 && <fieldset className="choices"><legend>Do orçamento aprovado (já está nas parcelas)</legend>{open.map((i) => <label key={i.id}><input type="checkbox" checked={done.includes(i.id)} onChange={() => setDone(done.includes(i.id) ? done.filter((x) => x !== i.id) : [...done, i.id])} /><span className="grow"><strong>{i.description}</strong>{i.tooth_number && <small>Dente {i.tooth_number}</small>}</span></label>)}</fieldset>}
    <div className="field"><span>{open.length ? "Feito além do orçamento" : "O que foi feito"}</span>{lines.map((l, i) => { const x = proc(l.procedure_id), v = price(l.procedure_id); return <div className="line" key={i}><div className="line-top"><strong>{x?.name}</strong><button type="button" className="icon" aria-label={`Remover ${x?.name}`} onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 size={16} /></button></div>
      <div className="line-fields"><label>Dente<input inputMode="numeric" value={l.tooth_number ?? ""} placeholder="–" onChange={(e) => edit(i, { tooth_number: Number(e.target.value.replace(/\D/g, "").slice(0, 2)) || null })} /></label><label>Qtd.<input type="number" min={1} max={99} value={l.quantity} onChange={(e) => edit(i, { quantity: Math.max(1, Math.floor(Number(e.target.value))) })} /></label><b className="line-price">{money(l.quantity * v.patient)}</b></div>{v.company > 0 ? <small>A empresa paga {money(l.quantity * v.company)}</small> : plan?.kind === "empresa" && <small>Não coberto: cobrado como particular</small>}</div>; })}
      <select aria-label="Adicionar procedimento" value="" onChange={(e) => e.target.value && setLines([...lines, { procedure_id: e.target.value, tooth_number: null, quantity: 1 }])}><option value="">Adicionar procedimento…</option>{procedures.map((x) => <option key={x.id} value={x.id}>{x.name} ({money(price(x.id).patient)})</option>)}</select></div>
    <Field label="Profissional"><select required value={provider} onChange={(e) => setWho(e.target.value)}><option value="" disabled>Escolha</option>{providers.filter((x) => x.active || x.id === provider).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
    <Field label="Evolução para o prontuário" hint="A recepção não vê este texto, só os procedimentos e o valor."><textarea name="note" rows={5} /></Field>
    {total > 0 && <p className="total">Vai para a recepção cobrar <strong>{money(total)}</strong></p>}{company > 0 && <p className="total small">Vai para a guia do convênio <span>{money(company)}</span></p>}</Drawer>;
}

/** Fila da recepção: aparece sozinha poucos segundos depois que o dentista conclui. */
export function ToCharge() {
  const { can } = useApp(), { patientName, provider } = useIndex();
  const accounts = useRows("accounts_receivable", { eq: { origin: "atendimento", arranged_at: null }, in: { status: ["pendente", "parcial"] }, order: ["created_at", "asc"] }, 10000).rows, ids = accounts.map((a) => a.id), budgetIds = accounts.map((a) => a.budget_id!);
  const items = useRows("budget_items", ids.length ? { in: { budget_id: budgetIds } } : null).rows, budgets = useRows("budgets", ids.length ? { in: { id: budgetIds } } : null).rows, inst = useRows("receivable_installments", ids.length ? { in: { account_receivable_id: ids } } : null).rows;
  const [pay, setPay] = useState<{ p: string | null; i: string } | null>(null), [arrange, setArrange] = useState<Receivable | null>(null), [cancel, setCancel] = useState<Receivable | null>(null);
  return <Card title={`Para cobrar agora${accounts.length ? ` (${accounts.length})` : ""}`} className={accounts.length ? "queue" : ""}>{accounts.length ? <ul className="rows">{accounts.map((a) => { const i = inst.find((x) => x.account_receivable_id === a.id), b = budgets.find((x) => x.id === a.budget_id), left = i ? cents(i.amount - i.paid_amount) : a.total, untouched = a.status === "pendente"; return <li key={a.id} className="charge"><div className="grow"><strong>{patientName(a.patient_id)}</strong>
      {items.filter((x) => x.budget_id === a.budget_id).map((x) => <small key={x.id}>{x.quantity > 1 ? `${x.quantity}x ` : ""}{x.description}{x.tooth_number ? `, dente ${x.tooth_number}` : ""}: {money(cents(x.total - x.plan_amount))}</small>)}
      <small>{provider(b?.provider_id ?? null)?.name}, {a.created_at.length && isoDay(new Date(a.created_at)) === isoDay() ? `às ${time(a.created_at)}` : `em ${date(a.created_at)}`}</small></div><b className="amount">{money(left)}</b>
      <div className="charge-actions"><button className="btn small primary" disabled={!i} onClick={() => i && setPay({ p: a.patient_id, i: i.id })}>Receber</button>{untouched && can("caixa.desconto") && <button className="btn small" onClick={() => setArrange(a)}>Parcelar ou dar desconto</button>}{untouched && can("caixa.estornar") && <button className="link" onClick={() => setCancel(a)}>Cancelar</button>}</div></li>; })}</ul> : <Empty title="Ninguém para cobrar" text="Quando o dentista concluir um atendimento, ele aparece aqui sozinho." />}
    {pay && <Receive patientId={pay.p} installmentId={pay.i} onClose={() => setPay(null)} />}{arrange && <Arrange account={arrange} name={patientName(arrange.patient_id)} onClose={() => setArrange(null)} />}
    {cancel && <Cancel account={cancel} name={patientName(cancel.patient_id)} onClose={() => setCancel(null)} />}</Card>;
}
function Arrange({ account: a, name, onClose }: { account: Receivable; name: string; onClose: () => void }) {
  const { store, save } = useApp(), [discount, setDiscount] = useState(0), [count, setCount] = useState(1), [first, setFirst] = useState(isoDay()), total = cents(a.total - discount), parts = splitInstallments(Math.max(0, total), count);
  return <Drawer title="Combinar pagamento" sub={`${name}, ${money(a.total)}`} submit="Confirmar" disabled={total <= 0} onClose={onClose} onSubmit={() => save(() => store.rpc("arrange_charge", { p_account: a.id, p_discount: discount, p_installments: count, p_first_due: first }), "Pagamento combinado. As parcelas estão na ficha e em Contas.")}>
    <div className="form"><Field label="Desconto"><MoneyInput value={discount} onChange={setDiscount} /></Field><Field label="Parcelas"><select value={count} onChange={(e) => setCount(Number(e.target.value))}>{Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{i + 1}x</option>)}</select></Field><Field label="Primeiro vencimento"><input type="date" required value={first} onChange={(e) => e.target.value && setFirst(e.target.value)} /></Field></div>
    <p className="total">Total <strong>{money(total)}</strong></p>{total > 0 && <p className="muted">{count === 1 ? `Uma parcela em ${date(first)}.` : `${count} parcelas de ${money(parts[count - 1])}${parts[0] !== parts[count - 1] ? ` (as primeiras de ${money(parts[0])})` : ""}, de ${date(first)} a ${date(addMonths(first, count - 1))}.`}</p>}</Drawer>;
}
function Cancel({ account: a, name, onClose }: { account: Receivable; name: string; onClose: () => void }) {
  const { store, save } = useApp();
  return <Drawer title="Cancelar cobrança" sub={`${name}, ${money(a.total)}`} submit="Cancelar cobrança" danger onClose={onClose} onSubmit={(f) => save(() => store.rpc("cancel_charge", { p_account: a.id, p_reason: text(f, "reason") }), "Cobrança cancelada")}><p>Só a cobrança é cancelada. O registro no prontuário continua.</p><Field label="Motivo"><textarea name="reason" required rows={3} autoFocus /></Field></Drawer>;
}
