"use client";

import { useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Lock, Plus, Printer } from "lucide-react";
import { cardFee, cents, differences, expectedByMethod, METHODS, methodLabel, open, sum } from "@/lib/regras";
import { date, dateTime, isoDay, money, time } from "@/lib/format";
import { esc, printSheet } from "@/lib/imprimir";
import type { ByMethod, CashMovement, CashSession, Method } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { ToCharge } from "./atendimento";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Page, PatientPicker, Segmented, Tag, text } from "../ui";

export function useCash() {
  const { rows, loading, error } = useRows("cash_sessions", { eq: { closed_at: null }, limit: 1 });
  const session = rows[0] as CashSession | undefined;
  const moves = useRows("cash_movements", session ? { eq: { cash_session_id: session.id }, order: ["created_at", "desc"] } : null);
  const expected = useMemo(() => (session ? expectedByMethod(session.opening_balance, moves.rows) : null), [session, moves.rows]);
  return { session, moves: moves.rows, expected, loading: loading || moves.loading, error: error || moves.error };
}

export default function Caixa() {
  const { can } = useApp(), cash = useCash();
  const [view, setView] = useState<"hoje" | "anteriores">("hoje");
  const [panel, setPanel] = useState<"" | "abrir" | "receber" | "mover" | "fechar">("");
  return <Page title="Caixa" sub={cash.session ? `Aberto ${isoDay(new Date(cash.session.opened_at)) === isoDay() ? "hoje" : `em ${date(cash.session.opened_at)}`} às ${time(cash.session.opened_at)} por ${cash.session.opened_by_name || "usuário"}` : "Fechado"}
    actions={cash.session && view === "hoje" && <>{can("caixa.abrir") && <button className="btn" onClick={() => setPanel("fechar")}><Lock size={16} />Fechar caixa</button>}{can("caixa.retirar") && <button className="btn" onClick={() => setPanel("mover")}>Retirar ou reforçar</button>}{can("caixa.receber") && <button className="btn primary" onClick={() => setPanel("receber")}><Plus size={16} />Receber</button>}</>}>
    <Segmented label="Período" value={view} onChange={setView} options={[["hoje", "Caixa atual"], ["anteriores", "Fechamentos"]]} />
    <Failed error={cash.error} />
    {view === "anteriores" ? <History /> : cash.loading ? <Loading /> : !cash.session ? <Card><Empty title="O caixa está fechado" text="Abra com o dinheiro que já está na gaveta para começar a receber." action={can("caixa.abrir") && <button className="btn primary" onClick={() => setPanel("abrir")}>Abrir caixa</button>} /></Card> : <Current cash={cash} />}
    {panel === "abrir" && <OpenCash onClose={() => setPanel("")} />}
    {panel === "receber" && <Receive onClose={() => setPanel("")} />}
    {panel === "mover" && <Move available={cash.expected?.dinheiro ?? 0} onClose={() => setPanel("")} />}
    {panel === "fechar" && cash.expected && cash.session && <CloseCash expected={cash.expected} onClose={() => setPanel("")} />}
  </Page>;
}

function Current({ cash }: { cash: ReturnType<typeof useCash> }) {
  const { can } = useApp(), [reverse, setReverse] = useState<CashMovement | null>(null);
  const { session, moves, expected } = cash;
  if (!session || !expected) return null;
  const stale = isoDay(new Date(session.opened_at)) !== isoDay();
  const total = (t: CashMovement["movement_type"][]) => sum(moves.filter((m) => t.includes(m.movement_type) && m.payment_method === "dinheiro").map((m) => m.amount));
  const net = sum(moves.filter((m) => m.category === "recebimento").map((m) => m.amount)) - sum(moves.filter((m) => m.category === "estorno").map((m) => m.amount));
  const reversed = new Set(moves.filter((m) => m.category === "estorno").map((m) => m.payment_id));
  return <>
    {can("caixa.receber") && <ToCharge />}
    {stale && <p className="alert warn">Este caixa ficou aberto desde {date(session.opened_at)}. Faça a conferência e feche antes de começar o dia.</p>}
    <div className="cash-top">
      <section className="card till"><h2>Dinheiro na gaveta</h2><strong>{money(expected.dinheiro)}</strong>
        <dl><div><dt>Abertura</dt><dd>{money(session.opening_balance)}</dd></div><div><dt>Recebido em dinheiro</dt><dd>+ {money(total(["entrada"]))}</dd></div><div><dt>Reforços</dt><dd>+ {money(total(["suprimento"]))}</dd></div><div><dt>Retiradas, despesas e estornos</dt><dd>− {money(total(["sangria", "saida"]))}</dd></div></dl></section>
      <section className="card till"><h2>Recebido neste caixa</h2><strong>{money(net)}</strong>
        <dl>{METHODS.map(({ id, label }) => { const v = id === "dinheiro" ? cents(sum(moves.filter((m) => m.payment_method === id && m.category === "recebimento").map((m) => m.amount)) - sum(moves.filter((m) => m.payment_method === id && m.category === "estorno").map((m) => m.amount))) : expected[id]; return <div key={id} className={v ? "" : "zero"}><dt>{label}</dt><dd>{money(v)}</dd></div>; })}</dl></section>
    </div>
    <Card title="Movimentações">{moves.length ? <ul className="rows">{moves.map((m) => { const plus = m.movement_type === "entrada" || m.movement_type === "suprimento"; return <li key={m.id}>
      <span className={`dir ${plus ? "in" : "out"}`}>{plus ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}</span>
      <div className="grow"><strong>{m.description}</strong><small>{time(m.created_at)} · {methodLabel(m.payment_method)} · {({ sangria: "Retirada", suprimento: "Reforço", saida: "Saída", entrada: "Recebimento" })[m.movement_type]}{m.created_by_name ? ` · ${m.created_by_name}` : ""}</small></div>
      {m.category === "recebimento" && m.payment_id && (reversed.has(m.payment_id) ? <Tag>Estornado</Tag> : can("caixa.estornar") && <button className="btn small" onClick={() => setReverse(m)}>Estornar</button>)}
      <b className="amount">{plus ? "" : "− "}{money(m.amount)}</b></li>; })}</ul> : <Empty title="Nenhuma movimentação ainda" text="Os recebimentos aparecem aqui na hora." />}</Card>
    {reverse && <Reverse paymentId={reverse.payment_id!} label={`${reverse.description}, ${money(reverse.amount)} em ${methodLabel(reverse.payment_method).toLowerCase()}`} onClose={() => setReverse(null)} />}
  </>;
}

export function Reverse({ paymentId, label, onClose }: { paymentId: string; label: string; onClose: () => void }) {
  const { store, save } = useApp();
  return <Drawer title="Estornar recebimento" sub={label} submit="Estornar" danger onClose={onClose} onSubmit={(f) => save(() => store.rpc("reverse_payment", { p_payment: paymentId, p_reason: text(f, "reason") }), "Recebimento estornado")}>
    <p>O recebimento continua no histórico, marcado como estornado. O valor sai do caixa aberto, menos no boleto pago pelo banco, e a parcela volta a ficar em aberto.</p>
    <Field label="Motivo"><textarea name="reason" required rows={3} autoFocus /></Field></Drawer>;
}

export function OpenCash({ onClose }: { onClose: () => void }) {
  const { store, save } = useApp(), [value, setValue] = useState(0);
  return <Drawer title="Abrir caixa" submit="Abrir caixa" onClose={onClose} onSubmit={() => save(() => store.rpc("open_cash", { p_opening: value }), "Caixa aberto")}>
    <Field label="Dinheiro na gaveta agora" hint="Conte as notas e moedas. Esse valor é troco, não entra como recebimento."><MoneyInput value={value} onChange={setValue} autoFocus /></Field></Drawer>;
}

function Move({ available, onClose }: { available: number; onClose: () => void }) {
  const { store, save } = useApp();
  const [type, setType] = useState<"sangria" | "saida" | "suprimento">("sangria"), [value, setValue] = useState(0);
  return <Drawer title="Retirar ou reforçar" sub={`Há ${money(available)} na gaveta`} submit="Registrar" disabled={!value} onClose={onClose}
    onSubmit={(f) => save(() => store.rpc("cash_movement", { p_type: type, p_amount: value, p_description: text(f, "description") }), "Movimentação registrada")}>
    <Segmented label="Tipo" value={type} onChange={setType} options={[["sangria", "Retirada"], ["saida", "Despesa"], ["suprimento", "Reforço"]]} />
    <p className="muted">{({ sangria: "Dinheiro que sai da gaveta para o banco ou o cofre. Não é gasto.", saida: "Pagamento pequeno feito com o dinheiro da gaveta.", suprimento: "Troco colocado na gaveta. Não é recebimento." })[type]}</p>
    <Field label="Valor"><MoneyInput value={value} onChange={setValue} autoFocus /></Field>
    <Field label="Motivo"><input name="description" required placeholder={type === "saida" ? "Ex.: água para a recepção" : type === "sangria" ? "Ex.: depósito no banco" : "Ex.: troco"} /></Field></Drawer>;
}

const NOTES = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.25, 0.1, 0.05];
function CloseCash({ expected, onClose }: { expected: Record<Method, number>; onClose: () => void }) {
  const { store, save } = useApp();
  const used = METHODS.filter(({ id }) => id === "dinheiro" || expected[id] !== 0);
  const [counted, setCounted] = useState<ByMethod>({}), [notes, setNotes] = useState<Record<number, number>>({}), [helper, setHelper] = useState(false);
  const diff = differences(expected, counted), wrong = used.filter(({ id }) => diff[id] !== 0), touched = used.every(({ id }) => counted[id] !== undefined);
  const count = (n: number, q: number) => { const next = { ...notes, [n]: q }; setNotes(next); setCounted({ ...counted, dinheiro: sum(NOTES.map((x) => x * (next[x] || 0))) }); };
  return <Drawer title="Fechar caixa" sub="Confira cada forma de pagamento separadamente" size="large" submit="Fechar caixa" disabled={!touched} onClose={onClose}
    onSubmit={(f) => save(() => store.rpc("close_cash", { p_counted: counted, p_note: text(f, "note") || null }), "Caixa fechado")}>
    <div className="conference"><div className="conf-head"><span>Forma</span><span>No sistema</span><span>Conferido</span><span>Diferença</span></div>
      {used.map(({ id, label }) => <div key={id} className="conf-row"><strong>{id === "dinheiro" ? "Dinheiro na gaveta" : label}</strong><span data-label="No sistema">{money(expected[id])}</span>
        <span><MoneyInput aria-label={`Conferido em ${label}`} value={counted[id] ?? 0} onChange={(v) => setCounted({ ...counted, [id]: v })} />{counted[id] !== expected[id] && id !== "dinheiro" && <button type="button" className="link" onClick={() => setCounted({ ...counted, [id]: expected[id] })}>Bateu com o extrato</button>}</span>
        <b data-label="Diferença" className={counted[id] === undefined ? "muted" : diff[id] ? "red" : "green"}>{counted[id] === undefined ? "Falta conferir" : diff[id] ? `${diff[id] > 0 ? "Sobra " : "Falta "}${money(Math.abs(diff[id]))}` : "Certo"}</b></div>)}</div>
    <button type="button" className="btn small" aria-expanded={helper} onClick={() => setHelper(!helper)}>{helper ? "Esconder contador" : "Contar notas e moedas"}</button>
    {helper && <div className="notes">{NOTES.map((n) => <label key={n}><span>{money(n)}</span><input type="number" min={0} inputMode="numeric" value={notes[n] || ""} placeholder="0" onChange={(e) => count(n, Math.max(0, Math.floor(Number(e.target.value))))} /></label>)}</div>}
    <Field label={touched && wrong.length ? "Explique a diferença" : "Observação (opcional)"}><textarea name="note" rows={2} required={touched && wrong.length > 0} /></Field>
    <p className="muted">Depois de fechado, o caixa não pode ser alterado. Uma correção entra como estorno ou lançamento no próximo caixa.</p></Drawer>;
}

function History() {
  const { rows, loading, error } = useRows("cash_sessions", { gte: { closed_at: "2000" }, order: ["closed_at", "desc"], limit: 90 });
  const [chosen, setChosen] = useState<CashSession | null>(null);
  if (loading) return <Loading />;
  return <Card><Failed error={error} />{rows.length ? <ul className="rows">{rows.map((s) => <li key={s.id}><button className="row-btn" onClick={() => setChosen(s)}><div className="grow"><strong>{date(s.opened_at)}</strong><small>Fechado às {time(s.closed_at!)} por {s.closed_by_name || "usuário"}</small></div>
    {s.difference ? <Tag tone="warn">{s.difference > 0 ? "Sobra" : "Falta"} {money(Math.abs(s.difference))}</Tag> : <Tag tone="ok">Conferido</Tag>}<b className="amount">{money((s.expected_balance ?? 0) - s.opening_balance)}</b></button></li>)}</ul> : <Empty title="Nenhum fechamento ainda" />}
    {chosen && <SessionDetail session={chosen} onClose={() => setChosen(null)} />}</Card>;
}
function SessionDetail({ session: s, onClose }: { session: CashSession; onClose: () => void }) {
  const moves = useRows("cash_movements", { eq: { cash_session_id: s.id }, order: ["created_at", "asc"] }).rows, clinic = useRows("clinics").rows[0];
  const list = METHODS.filter(({ id }) => s.expected_by_method?.[id] || s.counted_by_method?.[id]);
  const print = () => clinic && printSheet(clinic, `Fechamento de caixa de ${date(s.opened_at)}`, `<p>Aberto em ${dateTime(s.opened_at)} por ${esc(s.opened_by_name)}.\nFechado em ${dateTime(s.closed_at!)} por ${esc(s.closed_by_name)}.\nAbertura: ${money(s.opening_balance)}</p><table><tr><th>Forma<th class=r>Sistema<th class=r>Conferido</tr>${list.map(({ id, label }) => `<tr><td>${label}<td class=r>${money(s.expected_by_method?.[id])}<td class=r>${money(s.counted_by_method?.[id])}</tr>`).join("")}</table><p></p><p>Diferença: ${money(s.difference)}${s.notes ? `\n${esc(s.notes)}` : ""}</p><table>${moves.map((m) => `<tr><td>${time(m.created_at)}<td>${esc(m.description)}<td>${methodLabel(m.payment_method)}<td class=r>${["entrada", "suprimento"].includes(m.movement_type) ? "" : "− "}${money(m.amount)}</tr>`).join("")}</table><div class=sign>Responsável</div>`);
  return <Drawer title={`Caixa de ${date(s.opened_at)}`} sub={`Abertura com ${money(s.opening_balance)}`} size="large" onClose={onClose} extra={<button type="button" className="btn" onClick={print}><Printer size={16} />Imprimir</button>}>
    <div className="conference"><div className="conf-head"><span>Forma</span><span>No sistema</span><span>Conferido</span><span>Diferença</span></div>{list.map(({ id, label }) => { const d = cents((s.counted_by_method?.[id] ?? 0) - (s.expected_by_method?.[id] ?? 0)); return <div key={id} className="conf-row"><strong>{label}</strong><span data-label="No sistema">{money(s.expected_by_method?.[id])}</span><span data-label="Conferido">{money(s.counted_by_method?.[id])}</span><b data-label="Diferença" className={d ? "red" : "green"}>{d ? money(d) : "Certo"}</b></div>; })}</div>
    {s.notes && <p className="alert warn">{s.notes}</p>}
    <ul className="rows">{moves.map((m) => <li key={m.id}><div className="grow"><strong>{m.description}</strong><small>{time(m.created_at)} · {methodLabel(m.payment_method)}</small></div><b className="amount">{["entrada", "suprimento"].includes(m.movement_type) ? "" : "− "}{money(m.amount)}</b></li>)}</ul></Drawer>;
}

/** Recebimento único para o sistema inteiro: escolhe o paciente, a parcela e uma ou mais formas de pagamento. */
export function Receive({ patientId = null, installmentId = null, onClose }: { patientId?: string | null; installmentId?: string | null; onClose: () => void }) {
  const { store, save, notify } = useApp(), { patientName } = useIndex(), cash = useCash(), clinic = useRows("clinics").rows[0];
  const [patient, setPatient] = useState(patientId), [chosen, setChosen] = useState(installmentId || "avulso");
  const accounts = useRows("accounts_receivable", patient ? { eq: { patient_id: patient } } : null).rows;
  const installments = useRows("receivable_installments", accounts.length ? { in: { account_receivable_id: accounts.map((a) => a.id) }, order: ["due_date", "asc"] } : null).rows.filter((i) => open(i) > 0 && i.status !== "cancelado");
  const current = installments.find((i) => i.id === chosen), name = (id: string) => accounts.find((a) => a.id === id)?.description ?? "Conta";
  const [lines, setLines] = useState<{ method: Method; amount: number; installments?: number }[]>([{ method: "pix", amount: 0 }]), [touched, setTouched] = useState(false), [received, setReceived] = useState(0);
  const target = current ? open(current) : 0;
  const shown = !touched && current ? [{ ...lines[0], amount: target }] : lines;
  const total = sum(shown.map((l) => l.amount)), cashPart = sum(shown.filter((l) => l.method === "dinheiro").map((l) => l.amount));
  const edit = (i: number, patch: Partial<{ method: Method; amount: number; installments: number }>) => { if (patch.amount !== undefined) setTouched(true); setLines(shown.map((l, x) => (x === i ? { ...l, ...patch } : l))); };
  const fees = useRows("card_fees").rows, today = isoDay(), card = (l: { method: Method; installments?: number }) => (clinic?.deduct_card_fee && (l.method === "debito" || l.method === "credito") ? cardFee(fees, l.method, l.method === "credito" ? l.installments ?? 1 : 1, today) ?? null : undefined);
  if (!cash.loading && !cash.session) return <OpenCash onClose={onClose} />;
  return <Drawer title="Receber" submit={total ? `Receber ${money(total)}` : "Receber"} disabled={!total || (!!current && total > target)} onClose={onClose} onSubmit={async (f) => {
    const description = current ? `${name(current.account_receivable_id)}, parcela ${current.installment_number}` : text(f, "description");
    await save(() => store.rpc("register_payment", { p_patient: patient, p_installment: current?.id ?? null, p_description: description, p_lines: shown }), `${money(total)} recebido`);
    if (f.get("receipt") && clinic) printSheet(clinic, "Recibo", `<p>Recebemos de ${esc(patient ? patientName(patient) : "cliente")} a quantia de <b>${money(total)}</b>, referente a ${esc(description)}.</p><table>${shown.map((l) => `<tr><td>${methodLabel(l.method)}${(l.installments ?? 1) > 1 && l.method === "credito" ? ` em ${l.installments}x` : ""}<td class=r>${money(l.amount)}</tr>`).join("")}</table><p></p><p>${date(isoDay())}</p><div class=sign>${esc(clinic.name)}</div>`);
    else if (f.get("receipt")) notify("O recibo não pôde ser gerado.", true);
  }}>
    <div className="field"><span>Paciente</span><PatientPicker value={patient} onChange={(v) => { setPatient(v); setChosen("avulso"); setTouched(false); }} autoFocus={!patient} /></div>
    {installments.length > 0 && <fieldset className="choices"><legend>O que está sendo pago</legend>{installments.slice(0, 12).map((i) => <label key={i.id}><input type="radio" name="inst" checked={chosen === i.id} onChange={() => { setChosen(i.id); setTouched(false); }} /><span className="grow"><strong>{name(i.account_receivable_id)}, parcela {i.installment_number}</strong><small className={i.due_date < isoDay() ? "red" : ""}>{i.due_date < isoDay() ? "Venceu" : "Vence"} em {date(i.due_date)}</small></span><b>{money(open(i))}</b></label>)}
      <label><input type="radio" name="inst" checked={chosen === "avulso"} onChange={() => setChosen("avulso")} /><span className="grow"><strong>Outro recebimento</strong></span></label></fieldset>}
    {!current && <Field label="Referente a"><input name="description" required placeholder="Ex.: limpeza" /></Field>}
    <div className="field"><span>Como foi pago</span>{shown.map((l, i) => <div className="pay-line" key={i}><select aria-label="Forma de pagamento" value={l.method} onChange={(e) => edit(i, { method: e.target.value as Method })}>{METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select><MoneyInput aria-label="Valor" value={l.amount} onChange={(amount) => edit(i, { amount })} />
      {l.method === "credito" && <select aria-label="Vezes no cartão" className="wide" value={l.installments ?? 1} onChange={(e) => edit(i, { installments: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, n) => <option key={n} value={n + 1}>{n ? `${n + 1}x no cartão` : "À vista no cartão"}</option>)}</select>}
      {card(l) === null ? <small className="wide">Sem taxa cadastrada para esta opção.</small> : card(l) && l.amount > 0 ? <small className="wide">Taxa de {card(l)!.percent.toLocaleString("pt-BR")}%: caem {money(cents(l.amount - cents((l.amount * card(l)!.percent) / 100)))}. O paciente paga {money(l.amount)}.</small> : null}</div>)}
      <button type="button" className="link" onClick={() => { setTouched(true); setLines([...shown, { method: "dinheiro", amount: Math.max(0, cents(target - total)) }]); }}>Dividir em outra forma</button></div>
    {current && total > target && <p className="alert bad">O valor passa do saldo da parcela, que é {money(target)}.</p>}
    {current && total > 0 && total < target && <p className="muted">Pagamento parcial. Vão faltar {money(target - total)} nesta parcela.</p>}
    {cashPart > 0 && <div className="change"><Field label="Dinheiro entregue pelo paciente"><MoneyInput value={received} onChange={setReceived} /></Field><div><span>Troco</span><strong>{received > cashPart ? money(received - cashPart) : money(0)}</strong></div></div>}
    <label className="check"><input type="checkbox" name="receipt" />Imprimir recibo</label></Drawer>;
}
