"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, atTime, date, firstName, isoDay, longDay, money, time } from "@/lib/format";
import { finStatus, open, sum, stockText } from "@/lib/regras";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Empty, Loading, Page, Stat } from "../ui";
import type { Appointment } from "@/lib/types";
import { AppointmentForm, FromSite, StatusButton } from "./agenda";
import { ProstheticAlerts } from "./proteses";
import { ToCharge } from "./atendimento";
import { useCash } from "./caixa";

export default function Inicio() {
  const { can, sees, go } = useApp(), { patientName, patient, provider } = useIndex();
  const today = isoDay(), [adding, setAdding] = useState(false);
  const day = useRows("appointments", !sees("agenda") ? null : { gte: { starts_at: atTime(today).toISOString() }, lt: { starts_at: atTime(isoDay(addDays(new Date(), 1))).toISOString() }, order: ["starts_at", "asc"] }, 15000);
  const list = day.rows.filter((a) => a.status !== "cancelado"), waiting = list.filter((a) => a.status === "aguardando");
  return <Page title={longDay(new Date())} sub={!sees("agenda") ? undefined : list.length ? `${list.length} atendimentos hoje` : "Nenhum atendimento hoje"} actions={can("agenda.editar") && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Agendar</button>}>
    <div className="stats">{sees("agenda") && <><Stat label="Na recepção agora" value={waiting.length} note={waiting.map((a) => firstName(patientName(a.patient_id))).join(", ") || "Ninguém esperando"} tone={waiting.length ? "now" : ""} />
      <Stat label="Falta confirmar" value={list.filter((a) => a.status === "agendado").length} note="Atendimentos de hoje" />
      <Stat label="Concluídos" value={`${list.filter((a) => a.status === "finalizado").length} de ${list.length}`} note="Atendimentos de hoje" /></>}
      {sees("caixa") && <CashStat />}</div>
    <div className="cols">
      {sees("agenda") && <Card title="Agenda de hoje" action={<button className="link" onClick={() => go("agenda")}>Abrir agenda</button>}>{day.loading ? <Loading /> : list.length ? <ul className="rows">{list.map((a) => <li key={a.id}><time>{time(a.starts_at)}</time>
        <button className="grow plain" onClick={() => go(`pacientes/${a.patient_id}`)}><strong>{patientName(a.patient_id)}<FromSite appointment={a} /></strong><small>{a.procedure_name}{provider(a.provider_id) ? ` · ${provider(a.provider_id)!.name}` : ""}</small>{patient(a.patient_id)?.alert && <small className="red">{patient(a.patient_id)!.alert}</small>}</button><StatusButton appointment={a} /></li>)}</ul> : <Empty title="Agenda livre" />}</Card>}
      <div className="stack">{sees("agenda") && <SiteBookings />}{can("caixa.receber") && <ToCharge />}{sees("proteses") && <ProstheticAlerts />}{sees("caixa") && <Late />}{sees("financeiro") && <ToPay />}{sees("estoque") && <LowStock />}</div>
    </div>
    {adding && <AppointmentForm onClose={() => setAdding(false)} />}
  </Page>;
}
/** O paciente marca sozinho para outro dia: sem este aviso, a recepção só veria ao abrir a data. */
function SiteBookings() {
  const { patientName } = useIndex(), [open_, setOpen] = useState<Appointment | null>(null), [now] = useState(() => new Date().toISOString());
  const rows = useRows("appointments", { eq: { origin: "site", status: "agendado" }, gte: { starts_at: now }, order: ["starts_at", "asc"] }, 15000).rows;
  if (!rows.length) return null;
  return <Card title="Agendados pelo site, para confirmar"><ul className="rows">{rows.map((a) => <li key={a.id}><button className="row-btn" onClick={() => setOpen(a)}><i className="swatch site" /><div className="grow"><strong>{patientName(a.patient_id)}</strong><small>{date(a.starts_at)} às {time(a.starts_at)}</small></div></button></li>)}</ul>
    {open_ && <AppointmentForm appointment={open_} onClose={() => setOpen(null)} />}</Card>;
}
function CashStat() { const { session, expected } = useCash(); return <Stat label="Caixa" value={session ? money(expected?.dinheiro) : "Fechado"} note={session ? "Dinheiro na gaveta" : "Abra para receber"} />; }
function Late() {
  const { go } = useApp(), { patientName } = useIndex(), today = isoDay();
  const accounts = useRows("accounts_receivable").rows, late = useRows("receivable_installments", { lt: { due_date: today }, order: ["due_date", "asc"] }).rows.filter((i) => finStatus(i, today) === "vencido");
  const patientOf = (id: string) => accounts.find((a) => a.id === id)?.patient_id ?? null;
  return <Card title="Parcelas vencidas">{late.length ? <><p className="card-total">{money(sum(late.map(open)))}</p><ul className="rows">{late.slice(0, 5).map((i) => <li key={i.id}><button className="row-btn" onClick={() => go(`pacientes/${patientOf(i.account_receivable_id)}/financeiro`)}><div className="grow"><strong>{patientName(patientOf(i.account_receivable_id))}</strong><small>Venceu em {date(i.due_date)}</small></div><b className="amount">{money(open(i))}</b></button></li>)}</ul></> : <Empty title="Nenhuma parcela vencida" />}</Card>;
}
function ToPay() {
  const { go } = useApp(), limit = isoDay(addDays(new Date(), 8));
  const rows = useRows("accounts_payable", { lt: { due_date: limit }, order: ["due_date", "asc"] }).rows.filter((p) => !p.paid_at && p.status !== "cancelado");
  return <Card title="A pagar nos próximos 7 dias" action={<button className="link" onClick={() => go("financeiro")}>Ver contas</button>}>{rows.length ? <ul className="rows">{rows.map((p) => <li key={p.id}><div className="grow"><strong>{p.description}</strong><small className={p.due_date < isoDay() ? "red" : ""}>{p.due_date < isoDay() ? "Venceu" : "Vence"} em {date(p.due_date)}</small></div><b className="amount">{money(p.amount)}</b></li>)}</ul> : <Empty title="Nada a pagar" />}</Card>;
}
function LowStock() {
  const { go } = useApp(), low = useRows("stock_items", { eq: { active: true } }).rows.filter((s) => s.quantity <= s.min_quantity);
  return low.length ? <Card title="Estoque baixo" action={<button className="link" onClick={() => go("estoque")}>Ver estoque</button>}><ul className="rows">{low.map((s) => <li key={s.id}><div className="grow"><strong>{s.name}</strong><small>Mínimo: {stockText(s.min_quantity, s)}</small></div><b className="amount">{stockText(s.quantity, s)}</b></li>)}</ul></Card> : null;
}
