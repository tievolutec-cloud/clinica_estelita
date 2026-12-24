"use client";

import { useState } from "react";
import { addDays, date, isoDay, money } from "@/lib/format";
import { METHODS, sum } from "@/lib/regras";
import { useIndex, useRows } from "../app-context";
import { Card, Empty, Failed, Loading, Page, Stat } from "../ui";

export default function Relatorios() {
  const { providers } = useIndex(), month = isoDay().slice(0, 7), [from, setFrom] = useState(`${month}-01`), [to, setTo] = useState(isoDay());
  const a = new Date(`${from}T00:00:00`).toISOString(), b = addDays(new Date(`${to}T00:00:00`), 1).toISOString(), range = (k: string) => ({ gte: { [k]: a }, lt: { [k]: b } });
  const pays = useRows("payments", range("paid_at")), drawer = useRows("cash_movements", { eq: { category: "estorno" }, ...range("created_at") }).rows, bankBack = useRows("payments", { eq: { cash_session_id: null }, ...range("reversed_at") }).rows, moves: { amount: number; payment_method: string }[] = [...drawer, ...bankBack], expenses = useRows("cash_movements", { eq: { category: "despesa" }, ...range("created_at") }).rows, paid = useRows("accounts_payable", range("paid_at")).rows, appts = useRows("appointments", range("starts_at")).rows, done = useRows("budget_items", range("done_at")).rows, budgets = useRows("budgets").rows, claims = useRows("plan_claim_events", { gte: { happened_on: from }, lt: { happened_on: isoDay(addDays(new Date(`${to}T00:00:00`), 1)) } }).rows, company = sum(claims.map((e) => e.amount)), fees = sum(pays.rows.filter((p) => !p.reversed_at).map((p) => p.fee_amount));
  // Estorno conta no dia em que foi feito, para o relatório bater com os fechamentos de caixa.
  const inn = sum(pays.rows.map((p) => p.amount)) - sum(moves.map((m) => m.amount)) + company, out = sum(paid.map((p) => p.amount)) + sum(expenses.map((m) => m.amount));
  const cats = [...new Set(paid.map((p) => p.category || "Outros"))].map((c) => ({ label: c, value: sum(paid.filter((p) => (p.category || "Outros") === c).map((p) => p.amount)) })); if (expenses.length) cats.push({ label: "Despesas da gaveta", value: sum(expenses.map((m) => m.amount)) });
  const finished = appts.filter((x) => x.status === "finalizado").length, missed = appts.filter((x) => x.status === "faltou").length;
  const net = (i: { total: number; budget_id: string }) => { const x = budgets.find((y) => y.id === i.budget_id); return x && x.discount ? i.total * (x.total / (x.total + x.discount)) : i.total; };
  const prov = providers.map((p) => ({ label: p.name, visits: appts.filter((x) => x.provider_id === p.id && x.status === "finalizado").length, value: sum(done.filter((i) => i.done_by === p.id).map(net)) })).filter((x) => x.visits || x.value);
  const procs = Object.entries(appts.filter((x) => x.status === "finalizado").reduce<Record<string, number>>((m, x) => { const k = x.procedure_name || "Atendimento"; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1]);
  const preset = (m: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + m); setFrom(isoDay(d)); setTo(m === 0 ? isoDay() : isoDay(new Date(d.getFullYear(), d.getMonth() + 1, 0))); };
  return <Page title="Relatórios" sub={`De ${date(from)} a ${date(to)}`}><div className="toolbar"><button className="btn small" onClick={() => preset(0)}>Este mês</button><button className="btn small" onClick={() => preset(-1)}>Mês passado</button><input type="date" aria-label="De" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /><input type="date" aria-label="Até" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
    <Failed error={pays.error} />{pays.loading ? <Loading /> : <div className="stack"><div className="stats"><Stat label="Recebido" value={money(inn)} note="Já sem os estornos" /><Stat label="Pago" value={money(out)} note="Contas e despesas da gaveta" /><Stat label="Resultado" value={money(inn - out - fees)} tone={inn < out + fees ? "hot" : ""} note={fees ? `Recebido menos pago e ${money(fees)} de taxas de cartão e boleto` : "Recebido menos pago"} /><Stat label="Faltas" value={finished + missed ? `${Math.round((missed / (finished + missed)) * 100)}%` : "–"} note={`${missed} faltas, ${finished} atendidos`} /></div>
      <div className="cols even"><Card title="Recebido por forma"><Bars rows={METHODS.map((m) => ({ label: m.label, value: sum(pays.rows.filter((p) => p.payment_method === m.id).map((p) => p.amount)) - sum(moves.filter((x) => x.payment_method === m.id).map((x) => x.amount)) })).concat(company ? [{ label: "Convênios de empresas", value: company }] : []).filter((x) => x.value)} format={money} /></Card><Card title="Pago por categoria"><Bars rows={cats} format={money} /></Card>
        <Card title="Atendimentos por procedimento"><Bars rows={procs.slice(0, 8).map(([label, value]) => ({ label, value }))} format={String} /></Card>
        <Card title="Por profissional">{prov.length ? <div className="table-wrap"><table><thead><tr><th>Profissional</th><th>Atendimentos</th><th>Procedimentos concluídos</th></tr></thead><tbody>{prov.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.visits}</td><td>{money(p.value)}</td></tr>)}</tbody></table></div> : <Empty title="Sem dados no período" />}<p className="muted">Valor dos itens de orçamento concluídos no período, não o valor recebido.</p></Card></div></div>}</Page>;
}
function Bars({ rows, format }: { rows: { label: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return rows.length ? <ul className="bars">{[...rows].sort((a, b) => b.value - a.value).map((r) => <li key={r.label}><span>{r.label}</span><b>{format(r.value)}</b><i style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} /></li>)}</ul> : <Empty title="Sem dados no período" />;
}
