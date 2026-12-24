"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, isoDay, money } from "@/lib/format";
import { addMonths, finStatus, METHODS, methodLabel, open, sum } from "@/lib/regras";
import type { Method, Payable } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Page, Segmented, Stat, Tag, orNull, text, tabFrom } from "../ui";
import { Cartoes } from "./cartoes";
import { Comissoes } from "./comissoes";
import { Receive, useCash } from "./caixa";
import { FIN } from "./pacientes";

export default function Financeiro() {
  const { can, path } = useApp(), [tab, setTab] = useState(tabFrom(path[1], ["receber", "pagar", "cartoes", "comissoes", "previsao"] as const)), [adding, setAdding] = useState(false);
  return <Page title="Contas" sub="O que entra e o que sai, por vencimento" actions={tab === "pagar" && can("contas.editar") && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Nova conta a pagar</button>}>
    <Segmented label="Contas" value={tab} onChange={setTab} options={[["receber", "A receber"], ["pagar", "A pagar"], ["cartoes", "Cartões"], ["comissoes", "Comissões"], ["previsao", "Previsão"]]} />{tab === "receber" ? <Receber /> : tab === "pagar" ? <Pagar /> : tab === "cartoes" ? <Cartoes /> : tab === "comissoes" ? <Comissoes /> : <Previsao />}{adding && <PayableForm onClose={() => setAdding(false)} />}</Page>;
}
function useDue() {
  const accounts = useRows("accounts_receivable"), inst = useRows("receivable_installments", { order: ["due_date", "asc"] }), map = useMemo(() => new Map(accounts.rows.map((a) => [a.id, a])), [accounts.rows]);
  return { due: inst.rows.filter((i) => open(i) > 0 && i.status !== "cancelado"), account: (id: string) => map.get(id), loading: inst.loading || accounts.loading, error: inst.error || accounts.error };
}
function Receber() {
  const { can, go } = useApp(), { patientName } = useIndex(), { due, account, loading, error } = useDue(), today = isoDay(), [only, setOnly] = useState<"todas" | "vencidas" | "mes">("todas"), [pick, setPick] = useState<{ p: string | null; i: string } | null>(null);
  const late = due.filter((i) => i.due_date < today), month = due.filter((i) => i.due_date.startsWith(today.slice(0, 7))), list = only === "vencidas" ? late : only === "mes" ? month : due;
  if (loading) return <Loading />;
  return <><Failed error={error} /><div className="stats"><Stat label="Vencido" value={money(sum(late.map(open)))} note={`${late.length} ${late.length === 1 ? "parcela" : "parcelas"}`} tone={late.length ? "hot" : ""} /><Stat label="Vence neste mês" value={money(sum(month.map(open)))} /><Stat label="Total em aberto" value={money(sum(due.map(open)))} /></div>
    <Card title="Parcelas" action={<select aria-label="Filtro" value={only} onChange={(e) => setOnly(e.target.value as typeof only)}><option value="todas">Todas</option><option value="vencidas">Vencidas</option><option value="mes">Deste mês</option></select>}>{list.length ? <ul className="rows">{list.slice(0, 200).map((i) => { const a = account(i.account_receivable_id), s = FIN[finStatus(i, today)]; return <li key={i.id}><button className="grow plain" onClick={() => a?.patient_id && go(`pacientes/${a.patient_id}/financeiro`)}><strong>{patientName(a?.patient_id ?? null)}</strong><small>{a?.description}, parcela {i.installment_number} · {date(i.due_date)}</small></button><Tag tone={s[1]}>{s[0]}</Tag><b className="amount">{money(open(i))}</b>{can("caixa.receber") && <button className="btn small" onClick={() => setPick({ p: a?.patient_id ?? null, i: i.id })}>Receber</button>}</li>; })}</ul> : <Empty title="Nenhuma parcela aqui" />}</Card>
    {pick && <Receive patientId={pick.p} installmentId={pick.i} onClose={() => setPick(null)} />}</>;
}
function Pagar() {
  const { can, attempt, store } = useApp(), { rows, loading, error } = useRows("accounts_payable", { order: ["due_date", "asc"] }), today = isoDay(), [show, setShow] = useState<"abertas" | "pagas">("abertas"), [pay, setPay] = useState<Payable | null>(null), [edit, setEdit] = useState<Payable | null>(null);
  const openRows = rows.filter((p) => !p.paid_at && p.status !== "cancelado"), late = openRows.filter((p) => p.due_date < today), list = show === "abertas" ? openRows : rows.filter((p) => p.paid_at).reverse();
  if (loading) return <Loading />;
  return <><Failed error={error} /><div className="stats"><Stat label="Vencido" value={money(sum(late.map((p) => p.amount)))} tone={late.length ? "hot" : ""} /><Stat label="Total em aberto" value={money(sum(openRows.map((p) => p.amount)))} /><Stat label="Pago neste mês" value={money(sum(rows.filter((p) => p.paid_at && isoDay(new Date(p.paid_at)).startsWith(today.slice(0, 7))).map((p) => p.amount)))} /></div>
    <Card title="Contas a pagar" action={<select aria-label="Filtro" value={show} onChange={(e) => setShow(e.target.value as typeof show)}><option value="abertas">Em aberto</option><option value="pagas">Pagas</option></select>}>{list.length ? <ul className="rows">{list.map((p) => <li key={p.id}><button className="grow plain" disabled={!!p.paid_at || !can("contas.editar")} onClick={() => setEdit(p)}><strong>{p.description}</strong><small>{[p.supplier, p.category, p.paid_at ? `Pago em ${date(p.paid_at)}, ${methodLabel(p.paid_method)}` : `Vence em ${date(p.due_date)}`].filter(Boolean).join(" · ")}</small></button>{!p.paid_at && p.due_date < today && <Tag tone="bad">Vencida</Tag>}<b className="amount">{money(p.amount)}</b>{!p.paid_at && can("contas.editar") && <button className="btn small" onClick={() => setPay(p)}>Pagar</button>}</li>)}</ul> : <Empty title="Nenhuma conta aqui" />}</Card>
    {pay && <PayForm payable={pay} onClose={() => setPay(null)} />}{edit && <PayableForm payable={edit} onClose={() => setEdit(null)} onCancel={() => attempt(() => store.update("accounts_payable", edit.id, { status: "cancelado" }), "Conta cancelada").then(() => setEdit(null))} />}</>;
}
function PayForm({ payable: p, onClose }: { payable: Payable; onClose: () => void }) {
  const { store, save } = useApp(), cash = useCash(), [method, setMethod] = useState<Method>("pix"), [from, setFrom] = useState(false);
  return <Drawer title="Registrar pagamento" sub={`${p.description}, ${money(p.amount)}`} submit={`Pagar ${money(p.amount)}`} onClose={onClose} onSubmit={() => save(() => store.rpc("pay_payable", { p_payable: p.id, p_method: method, p_from_cash: method === "dinheiro" && from }), "Conta paga")}>
    <p className="muted">Isto só registra no sistema. O pagamento em si é feito no banco ou em dinheiro.</p><Field label="Como foi pago"><select value={method} onChange={(e) => setMethod(e.target.value as Method)}>{METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
    {method === "dinheiro" && <label className="check"><input type="checkbox" checked={from} disabled={!cash.session} onChange={(e) => setFrom(e.target.checked)} />{cash.session ? `Saiu da gaveta do caixa (há ${money(cash.expected?.dinheiro)})` : "O caixa está fechado, então não sai da gaveta"}</label>}</Drawer>;
}
const CATS = ["Contas da clínica", "Materiais", "Laboratório e próteses", "Equipe", "Estrutura", "Impostos", "Marketing", "Outros"];
function PayableForm({ payable: p, onClose, onCancel }: { payable?: Payable; onClose: () => void; onCancel?: () => void }) {
  const { store, save } = useApp(), [amount, setAmount] = useState(p?.amount ?? 0);
  return <Drawer title={p ? "Editar conta" : "Nova conta a pagar"} disabled={!amount} onClose={onClose} extra={onCancel && <button type="button" className="btn" onClick={onCancel}>Cancelar conta</button>} onSubmit={(f) => save(async () => {
    const row = { description: text(f, "description"), supplier: orNull(f, "supplier"), category: text(f, "category"), due_date: text(f, "due"), amount };
    if (p) return store.update("accounts_payable", p.id, row);
    for (let i = 0; i < Number(text(f, "repeat")); i++) await store.insert("accounts_payable", { ...row, due_date: addMonths(row.due_date, i) });
  }, "Conta salva")}><div className="form"><Field label="Descrição" wide><input name="description" required defaultValue={p?.description} autoFocus /></Field><Field label="Fornecedor" wide><input name="supplier" defaultValue={p?.supplier ?? ""} /></Field><Field label="Valor"><MoneyInput value={amount} onChange={setAmount} /></Field><Field label="Vencimento"><input type="date" name="due" required defaultValue={p?.due_date ?? isoDay()} /></Field><Field label="Categoria"><select name="category" defaultValue={p?.category ?? CATS[0]}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></Field>{!p && <Field label="Repetir"><select name="repeat"><option value="1">Não repetir</option>{[2, 3, 6, 12].map((n) => <option key={n} value={n}>Por {n} meses</option>)}</select></Field>}</div></Drawer>;
}
function Previsao() {
  const { due, loading } = useDue(), pay = useRows("accounts_payable", { order: ["due_date", "asc"] }).rows.filter((p) => !p.paid_at && p.status !== "cancelado"), today = isoDay();
  const weeks = Array.from({ length: 8 }, (_, i) => { const a = isoDay(addDays(new Date(), i * 7)), b = isoDay(addDays(new Date(), i * 7 + 7)), inside = (d: string) => d >= a && d < b; return { a, b: isoDay(addDays(new Date(), i * 7 + 6)), inn: sum(due.filter((x) => inside(x.due_date)).map(open)), out: sum(pay.filter((x) => inside(x.due_date)).map((x) => x.amount)) }; });
  let acc = 0; const lateIn = sum(due.filter((x) => x.due_date < today).map(open)), lateOut = sum(pay.filter((x) => x.due_date < today).map((x) => x.amount));
  if (loading) return <Loading />;
  return <Card title="Próximas 8 semanas"><p className="muted">Considera só parcelas e contas já lançadas. Fora desta conta: {money(lateIn)} vencidos a receber e {money(lateOut)} vencidos a pagar.</p><div className="table-wrap"><table><thead><tr><th>Semana</th><th>A receber</th><th>A pagar</th><th>Resultado</th><th>Acumulado</th></tr></thead><tbody>{weeks.map((w) => { const r = sum([w.inn, -w.out]); acc = sum([acc, r]); return <tr key={w.a}><td>{date(w.a).slice(0, 5)} a {date(w.b).slice(0, 5)}</td><td>{money(w.inn)}</td><td>{money(w.out)}</td><td className={r < 0 ? "red" : ""}>{money(r)}</td><td className={acc < 0 ? "red" : ""}><b>{money(acc)}</b></td></tr>; })}</tbody></table></div></Card>;
}
