"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, dateTime, isoDay, money } from "@/lib/format";
import { can, cents, sum } from "@/lib/regras";
import type { CommissionLine, CommissionRule } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Segmented, Stat, Tag, orNull } from "../ui";

const rateText = (r: Pick<CommissionRule, "kind" | "rate">) => (r.rate === 0 ? "Sem comissão" : r.kind === "fixo" ? money(r.rate) : `${r.rate.toLocaleString("pt-BR")}%`);
const BASIS = { recebido: "conforme o paciente paga", realizado: "quando o serviço é feito" };

/** Configurações: regras com data de início. Nada é editado; uma regra nova substitui a anterior. */
export function RegrasComissao() {
  const { store, attempt } = useApp(), { provider } = useIndex(), { rows, loading, error } = useRows("commission_rules", { order: ["starts_on", "desc"] }), procs = useRows("procedures").rows, [adding, setAdding] = useState(false), [old, setOld] = useState(false), today = isoDay();
  const scope = (r: CommissionRule) => `${r.procedure_id}|${r.provider_id}`, rank = (r: CommissionRule) => (r.procedure_id ? 2 : 0) + (r.provider_id ? 1 : 0);
  const newer = (a: CommissionRule, b: CommissionRule) => a.starts_on > b.starts_on || (a.starts_on === b.starts_on && a.created_at > b.created_at);
  const state = (r: CommissionRule) => (r.ends_on && r.ends_on < today ? "Encerrada" : r.starts_on > today ? "Programada" : rows.some((x) => x.id !== r.id && scope(x) === scope(r) && x.starts_on <= today && (!x.ends_on || x.ends_on >= today) && newer(x, r)) ? "Substituída" : "Em vigor");
  const live = rows.filter((r) => ["Em vigor", "Programada"].includes(state(r))).toSorted((a, b) => rank(b) - rank(a) || (newer(a, b) ? 1 : -1)), past = rows.filter((r) => !live.includes(r));
  const Row = ({ r }: { r: CommissionRule }) => { const s = state(r); return <li><div className="grow"><strong>{r.procedure_id ? procs.find((p) => p.id === r.procedure_id)?.name : "Todos os serviços"}</strong><small>{provider(r.provider_id)?.name ?? "Todos os profissionais"}{r.rate > 0 && `, ${BASIS[r.basis]}`}</small><small>{s === "Programada" ? "Começa" : "Desde"} {date(r.starts_on)}{r.ends_on ? ` até ${date(r.ends_on)}` : ""}{r.notes ? ` · ${r.notes}` : ""}</small></div><Tag tone={s === "Em vigor" ? "ok" : s === "Programada" ? "info" : ""}>{s}</Tag><b className="amount">{rateText(r)}</b>
    {live.includes(r) && !r.ends_on && <button className="btn small" onClick={() => attempt(() => store.update("commission_rules", r.id, { ends_on: isoDay(addDays(new Date(), -1)) }), "Regra encerrada")}>Encerrar</button>}</li>; };
  return <Card title="Regras de comissão" action={<button className="btn small" onClick={() => setAdding(true)}><Plus size={15} />Nova regra</button>}>
    <p className="muted">Quando duas regras servem, vale a mais específica: a do serviço vem antes da do profissional, e as duas vêm antes da geral. O que já foi feito não muda.</p><Failed error={error} />
    {loading ? <Loading /> : live.length ? <ul className="rows">{live.map((r) => <Row key={r.id} r={r} />)}</ul> : <Empty title="Nenhuma regra em vigor" text="Sem regra, o sistema não calcula comissão." />}
    {past.length > 0 && <><button className="link" onClick={() => setOld(!old)}>{old ? "Esconder" : "Ver"} regras anteriores ({past.length})</button>{old && <ul className="rows">{past.map((r) => <Row key={r.id} r={r} />)}</ul>}</>}
    {adding && <RuleForm onClose={() => setAdding(false)} />}</Card>;
}
function RuleForm({ onClose }: { onClose: () => void }) {
  const { store, save } = useApp(), { providers } = useIndex(), procs = useRows("procedures", { eq: { active: true }, order: ["name", "asc"] }).rows, [proc, setProc] = useState(""), [who, setWho] = useState(""), [kind, setKind] = useState<CommissionRule["kind"]>("percentual"), [pct, setPct] = useState(""), [fixed, setFixed] = useState(0), [basis, setBasis] = useState<CommissionRule["basis"]>("recebido"), [start, setStart] = useState(isoDay());
  const rate = kind === "fixo" ? fixed : cents(Number(pct)), price = procs.find((p) => p.id === proc)?.price ?? 200, ready = kind === "fixo" || pct !== "";
  return <Drawer title="Nova regra de comissão" submit="Criar regra" onClose={onClose} onSubmit={(f) => save(() => store.insert("commission_rules", { procedure_id: proc || null, provider_id: who || null, kind, rate, basis, starts_on: start, notes: orNull(f, "notes") }), "Regra criada")}>
    <div className="form"><Field label="Serviço" wide><select value={proc} onChange={(e) => setProc(e.target.value)}><option value="">Todos os serviços</option>{procs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Profissional" wide><select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Todos os profissionais</option>{providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field></div>
    <Segmented label="Tipo de comissão" value={kind} onChange={setKind} options={[["percentual", "Percentual"], ["fixo", "Valor fixo"]]} />
    <div className="form">{kind === "fixo" ? <Field label="Valor por serviço"><MoneyInput value={fixed} onChange={setFixed} /></Field> : <Field label="Percentual (%)"><input type="number" inputMode="decimal" min={0} max={100} step="0.01" required value={pct} onChange={(e) => setPct(e.target.value)} /></Field>}<Field label="Começa em"><input type="date" required min={isoDay()} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
      <Field label="Quando o profissional tem direito" wide><select value={basis} onChange={(e) => setBasis(e.target.value as CommissionRule["basis"])}><option value="recebido">Conforme o paciente paga</option><option value="realizado">Quando o serviço é feito</option></select></Field><Field label="Observação" wide><input name="notes" /></Field></div>
    {ready && <p className="alert info">{rate === 0 ? "Com zero, estes serviços ficam sem comissão." : <>Num serviço de {money(price)}, a comissão é <strong>{money(kind === "fixo" ? rate : cents((price * rate) / 100))}</strong>{basis === "recebido" ? ", liberada na proporção do que o paciente pagar." : ", mesmo que o paciente ainda não tenha pago."}</>}</p>}</Drawer>;
}

/** Contas: quanto cada profissional tem a receber e o fechamento. */
export function Comissoes() {
  const { role } = useApp(), { providers } = useIndex(), { rows, loading, error } = useRows("commission_lines", { order: ["done_on", "desc"] }), [open, setOpen] = useState<string | null>(null), [close, setClose] = useState<string | null>(null);
  const of = (id: string) => rows.filter((l) => l.provider_id === id), due = (l: CommissionLine[]) => sum(l.map((x) => x.earned - x.paid)), wait = (l: CommissionLine[]) => sum(l.map((x) => x.full_amount - x.earned));
  const list = providers.filter((p) => rows.some((l) => l.provider_id === p.id));
  return <><div className="stats"><Stat label="A fechar" value={money(due(rows))} note="Já liberado aos profissionais" /><Stat label="Esperando pagamento" value={money(wait(rows))} note="Depende de o paciente pagar" /></div><Failed error={error} />
    <Card title="Por profissional">{loading ? <Loading /> : list.length ? <ul className="rows">{list.map((p) => { const l = of(p.id); return <li key={p.id}><button className="grow plain" onClick={() => setOpen(p.id)}><strong>{p.name}</strong><small>{l.length} {l.length === 1 ? "serviço" : "serviços"}{wait(l) > 0 && ` · ${money(wait(l))} esperando pagamento`}</small></button><b className="amount">{money(due(l))}</b>{can.finance(role) && due(l) > 0 && <button className="btn small" onClick={() => setClose(p.id)}>Fechar</button>}</li>; })}</ul> : <Empty title="Nenhuma comissão ainda" text="Aparece quando um serviço com regra de comissão é concluído. As regras ficam em Configurações." />}</Card>
    {open && <Statement id={open} name={providers.find((p) => p.id === open)!.name} lines={of(open)} onClose={() => setOpen(null)} />}{close && <CloseForm id={close} name={providers.find((p) => p.id === close)!.name} total={due(of(close))} onClose={() => setClose(null)} />}</>;
}
function Statement({ id, name, lines, onClose }: { id: string; name: string; lines: CommissionLine[]; onClose: () => void }) {
  const { patientName } = useIndex(), payouts = useRows("commission_payouts", { eq: { provider_id: id }, order: ["created_at", "desc"] }).rows, bills = useRows("accounts_payable", payouts.length ? { in: { id: payouts.map((p) => p.payable_id) } } : null).rows;
  return <Drawer title={name} sub="Extrato de comissão" size="large" onClose={onClose}><ul className="rows">{lines.map((l) => { const due = cents(l.earned - l.paid), wait = cents(l.full_amount - l.earned); return <li key={l.id}><div className="grow"><strong>{l.description}{l.tooth_number ? `, dente ${l.tooth_number}` : ""}</strong><small>{patientName(l.patient_id)} · {date(l.done_on)}</small><small>{l.kind === "fixo" ? `${money(l.rate)} por serviço` : `${rateText(l)} de ${money(l.net)}`}, {BASIS[l.basis]}</small></div>
      <Tag tone={due < 0 ? "bad" : due > 0 ? "info" : wait > 0 ? "warn" : l.full_amount ? "ok" : ""}>{due < 0 ? `A descontar ${money(-due)}` : due > 0 ? (wait > 0 ? `${money(due)} liberado` : "A fechar") : wait > 0 ? "Esperando pagamento" : l.full_amount ? "Fechada" : "Cobrança cancelada"}</Tag><b className="amount">{money(l.full_amount)}</b></li>; })}</ul>
    {payouts.length > 0 && <><h3>Fechamentos</h3><ul className="rows">{payouts.map((p) => { const b = bills.find((x) => x.id === p.payable_id); return <li key={p.id}><div className="grow"><strong>{dateTime(p.created_at)}</strong><small>{p.created_by_name}</small></div><Tag tone={b?.status === "pago" ? "ok" : ""}>{b?.status === "pago" ? "Pago" : b?.status === "cancelado" ? "Cancelado" : "Em Contas a pagar"}</Tag><b className="amount">{money(p.amount)}</b></li>; })}</ul></>}</Drawer>;
}
function CloseForm({ id, name, total, onClose }: { id: string; name: string; total: number; onClose: () => void }) {
  const { store, save } = useApp(), [due, setDue] = useState(isoDay());
  return <Drawer title="Fechar comissão" sub={name} submit={`Fechar ${money(total)}`} onClose={onClose} onSubmit={() => save(() => store.rpc("close_commission", { p_provider: id, p_due: due }), "Comissão lançada em Contas a pagar")}><p>O valor liberado até agora vira uma conta a pagar. Se um paciente tiver o pagamento estornado depois, a diferença é descontada no próximo fechamento.</p><Field label="Vencimento"><input type="date" required value={due} onChange={(e) => setDue(e.target.value)} /></Field><p className="total">Total <strong>{money(total)}</strong></p></Drawer>;
}
