"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, isoDay, money } from "@/lib/format";
import { cardFee, cents, settlements, sum } from "@/lib/regras";
import type { CardFee, Settings } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Segmented, Stat, Tag } from "../ui";

export const useClinic = () => useRows("clinics").rows[0];
/** Liga e desliga uma parte do sistema, com efeito na hora. */
export function Switch({ name, label, hint }: { name: "deduct_card_fee" | "use_plans" | "use_invoices" | "invoice_auto"; label: string; hint: string }) {
  const { store, attempt } = useApp(), c = useClinic();
  if (!c) return null;
  return <label className="switch"><span><strong>{label}</strong><small>{hint}</small></span><input type="checkbox" role="switch" checked={c[name]} onChange={(e) => { const on = e.target.checked; void attempt(() => store.update("clinics", c.id, { [name]: on } as Partial<Settings>), on ? "Ligado" : "Desligado"); }} /></label>;
}
const pct = (n: number) => `${Number(n).toLocaleString("pt-BR")}%`;
const times = (f: Pick<CardFee, "method" | "from_installments" | "to_installments">) => (f.method === "debito" ? "Débito" : f.to_installments === 1 ? "Crédito à vista" : f.from_installments === f.to_installments ? `Crédito em ${f.from_installments}x` : `Crédito de ${f.from_installments}x a ${f.to_installments}x`);

export function TaxasCartao() {
  const c = useClinic(), { rows, loading, error } = useRows("card_fees", { order: ["starts_on", "desc"] }), [adding, setAdding] = useState(false), today = isoDay();
  const live = (f: CardFee) => f.starts_on > today || Array.from({ length: f.to_installments - f.from_installments + 1 }, (_, i) => f.from_installments + i).some((n) => cardFee(rows, f.method, n, today)?.id === f.id);
  const list = rows.filter(live).toSorted((a, b) => b.method.localeCompare(a.method) || a.from_installments - b.from_installments);
  return <Card title="Taxas da maquininha" action={<button className="btn small" onClick={() => setAdding(true)}><Plus size={15} />Nova taxa</button>}>
    <Switch name="deduct_card_fee" label="Descontar a taxa do cartão" hint="Mostra quanto cai de verdade no banco. O paciente paga o mesmo valor." />
    <Failed error={error} />{c && !c.deduct_card_fee ? <p className="muted">Desligado: o sistema considera o valor cheio. As taxas ficam guardadas para quando ligar de novo.</p> : loading ? <Loading /> : list.length ? <ul className="rows">{list.map((f) => <li key={f.id}><div className="grow"><strong>{times(f)}</strong><small>Cai em {f.days} {f.days === 1 ? "dia" : "dias"}{f.monthly ? ", uma parcela por mês" : ""} · {f.starts_on > today ? "Começa" : "Desde"} {date(f.starts_on)}</small></div>{f.starts_on > today && <Tag tone="info">Programada</Tag>}<b className="amount">{pct(f.percent)}</b></li>)}</ul> : <Empty title="Nenhuma taxa cadastrada" text="Use os percentuais do contrato da maquininha." />}
    <p className="muted">Para mudar, crie outra taxa para as mesmas parcelas. O que já foi recebido continua com a taxa da época.</p>{adding && <FeeForm onClose={() => setAdding(false)} />}</Card>;
}
function FeeForm({ onClose }: { onClose: () => void }) {
  const { store, save } = useApp(), [method, setMethod] = useState<CardFee["method"]>("credito"), [a, setA] = useState(1), [b, setB] = useState(1), [percent, setPercent] = useState(""), [days, setDays] = useState("30"), [monthly, setMonthly] = useState(false), [start, setStart] = useState(isoDay()), credit = method === "credito";
  const opts = Array.from({ length: 24 }, (_, i) => <option key={i} value={i + 1}>{i + 1}x</option>), fee = cents(Number(percent));
  return <Drawer title="Nova taxa de cartão" submit="Criar taxa" disabled={credit && a > b} onClose={onClose} onSubmit={() => save(() => store.insert("card_fees", { method, from_installments: credit ? a : 1, to_installments: credit ? b : 1, percent: fee, days: Number(days), monthly: credit && b > 1 && monthly, starts_on: start }), "Taxa criada")}>
    <Segmented label="Cartão" value={method} onChange={setMethod} options={[["credito", "Crédito"], ["debito", "Débito"]]} />
    <div className="form">{credit && <><Field label="De"><select value={a} onChange={(e) => { const n = Number(e.target.value); setA(n); if (n > b) setB(n); }}>{opts}</select></Field><Field label="Até"><select value={b} onChange={(e) => setB(Number(e.target.value))}>{opts}</select></Field></>}
      <Field label="Taxa (%)"><input type="number" inputMode="decimal" required min={0} max={99} step="0.01" value={percent} onChange={(e) => setPercent(e.target.value)} /></Field><Field label="Cai em quantos dias"><input type="number" inputMode="numeric" required min={0} max={60} value={days} onChange={(e) => setDays(e.target.value)} /></Field><Field label="Começa em"><input type="date" required min={isoDay()} value={start} onChange={(e) => setStart(e.target.value)} /></Field></div>
    {credit && b > 1 && <label className="check"><input type="checkbox" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} />Cai uma parcela por mês, sem antecipar</label>}
    {percent !== "" && <p className="alert info">De {money(200)} no cartão, a taxa é {money(cents(2 * fee))} e caem <strong>{money(cents(200 - 2 * fee))}</strong>.</p>}</Drawer>;
}

/** Contas: o que já foi passado no cartão e ainda vai cair no banco. */
export function Cartoes() {
  const from = addDays(new Date(), -400).toISOString(), [since] = useState(from), { rows, loading, error } = useRows("payments", { in: { payment_method: ["debito", "credito"] }, gte: { paid_at: since } }), today = isoDay(), month = today.slice(0, 7), c = useClinic();
  const valid = rows.filter((p) => !p.reversed_at), all = valid.flatMap(settlements).filter((s) => s.date >= today), soon = isoDay(addDays(new Date(), 30)), now = valid.filter((p) => isoDay(new Date(p.paid_at)).startsWith(month)), missing = now.filter((p) => !p.settles_on);
  const days = [...new Set(all.map((s) => s.date))].sort().map((d) => ({ d, n: all.filter((s) => s.date === d).length, v: sum(all.filter((s) => s.date === d).map((s) => s.amount)) }));
  if (loading) return <Loading />;
  return <><Failed error={error} /><div className="stats"><Stat label="Cai nos próximos 30 dias" value={money(sum(all.filter((s) => s.date <= soon).map((s) => s.amount)))} note="Já sem a taxa" /><Stat label="Total a cair" value={money(sum(all.map((s) => s.amount)))} /><Stat label="Taxas neste mês" value={money(sum(now.map((p) => p.fee_amount)))} note={`De ${money(sum(now.map((p) => p.amount)))} no cartão`} /></div>
    {missing.length > 0 && <p className="alert warn">{c?.deduct_card_fee ? `${missing.length} ${missing.length === 1 ? "venda no cartão deste mês está" : "vendas no cartão deste mês estão"} sem taxa cadastrada e fora desta previsão. Cadastre em Configurações, Cartões.` : "O desconto da taxa está desligado, então as vendas novas não entram nesta previsão."}</p>}
    <Card title="Previsão por dia">{days.length ? <ul className="rows">{days.map((x) => <li key={x.d}><div className="grow"><strong>{date(x.d)}</strong><small>{x.n} {x.n === 1 ? "venda" : "vendas"}</small></div><b className="amount">{money(x.v)}</b></li>)}</ul> : <Empty title="Nada a cair" />}<p className="muted">Dias corridos. Fim de semana e feriado podem empurrar para o próximo dia útil.</p></Card></>;
}
