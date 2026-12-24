"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, dateTime, isoDay, money } from "@/lib/format";
import { can, canSee } from "@/lib/regras";
import type { Prosthetic, ProstheticAction, ProstheticStatus } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Page, PatientPicker, Segmented, Stat, Tag, orNull, text } from "../ui";

const STATUS: Record<ProstheticStatus, [string, "" | "ok" | "warn" | "bad" | "info"]> = { a_enviar: ["A enviar", "warn"], no_laboratorio: ["No laboratório", "info"], recebida: ["Chegou", "ok"], instalada: ["Instalada", ""], cancelada: ["Cancelada", ""] };
const NEXT: Partial<Record<ProstheticStatus, ProstheticAction>> = { a_enviar: "enviar", no_laboratorio: "receber", recebida: "instalar" };
const DO: Record<ProstheticAction, string> = { enviar: "Enviar ao laboratório", receber: "Registrar chegada", ajuste: "Devolver para ajuste", instalar: "Marcar como instalada", cancelar: "Cancelar pedido" };
const DONE: Record<ProstheticAction, string> = { enviar: "Enviada ao laboratório", receber: "Chegou do laboratório", ajuste: "Voltou para ajuste", instalar: "Instalada no paciente", cancelar: "Cancelada" };
const isLate = (p: Prosthetic) => p.status === "no_laboratorio" && !!p.due_at && p.due_at < isoDay();
const isOpen = (p: Prosthetic) => p.status in NEXT;

/** Primeira consulta futura de cada paciente, para avisar se a prótese não chega a tempo. */
function useNextVisit(list: Prosthetic[]) {
  const ids = [...new Set(list.filter(isOpen).map((p) => p.patient_id))].sort(), now = new Date();
  now.setMinutes(0, 0, 0);
  const rows = useRows("appointments", ids.length ? { in: { patient_id: ids, status: ["agendado", "confirmado"] }, gte: { starts_at: now.toISOString() }, order: ["starts_at", "asc"] } : null).rows;
  return (patient: string) => rows.find((a) => a.patient_id === patient);
}

export default function Proteses() {
  const { role } = useApp(), { rows, loading, error } = useRows("prosthetics", { order: ["created_at", "desc"] }), [view, setView] = useState<"aberto" | "fim">("aberto"), [adding, setAdding] = useState(false);
  const live = rows.filter(isOpen), late = live.filter(isLate), lab = live.filter((p) => p.status === "no_laboratorio"), here = live.filter((p) => p.status === "recebida");
  // Atrasadas primeiro; depois o que já chegou, o que falta enviar e o que está no laboratório, por data.
  const rank = (p: Prosthetic) => (isLate(p) ? "0" : p.status === "recebida" ? "1" : p.status === "a_enviar" ? "2" : "3") + (p.due_at ?? "");
  const list = view === "aberto" ? live.toSorted((a, b) => rank(a).localeCompare(rank(b))) : rows.filter((p) => !isOpen(p));
  return <Page title="Próteses" sub="Do pedido ao laboratório até a instalação" actions={can.frontDesk(role) && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Novo pedido</button>}>
    <div className="stats"><Stat label="No laboratório" value={lab.length} note={late.length ? `${late.length} ${late.length === 1 ? "atrasada" : "atrasadas"}` : "Nenhuma atrasada"} tone={late.length ? "hot" : ""} /><Stat label="Chegaram" value={here.length} note="Falta instalar" tone={here.length ? "now" : ""} /><Stat label="A enviar" value={live.filter((p) => p.status === "a_enviar").length} note="Ainda na clínica" /></div>
    <Segmented label="Situação" value={view} onChange={setView} options={[["aberto", "Em andamento"], ["fim", "Concluídas"]]} /><Failed error={error} />
    <Card>{loading ? <Loading /> : list.length ? <ProstheticRows list={list} named /> : <Empty title={view === "aberto" ? "Nenhuma prótese em andamento" : "Nenhuma prótese concluída"} />}</Card>
    {adding && <ProstheticForm onClose={() => setAdding(false)} />}</Page>;
}

function ProstheticRows({ list, named = false }: { list: Prosthetic[]; named?: boolean }) {
  const { role } = useApp(), { patientName } = useIndex(), visit = useNextVisit(list), [pick, setPick] = useState<{ id: string; act?: ProstheticAction } | null>(null), chosen = list.find((p) => p.id === pick?.id);
  return <><ul className="rows">{list.map((p) => { const v = visit(p.patient_id), late = isLate(p), risk = p.status === "no_laboratorio" && v && p.due_at && isoDay(new Date(v.starts_at)) < p.due_at, next = NEXT[p.status]; return <li key={p.id}><button className="grow plain" onClick={() => setPick({ id: p.id })}><strong>{named ? patientName(p.patient_id) : p.description}</strong>
      <small>{[named && p.description, p.teeth && (/^\d/.test(p.teeth) ? `dente ${p.teeth}` : p.teeth), p.lab].filter(Boolean).join(" · ")}</small>
      {p.status === "no_laboratorio" && <small className={late ? "red" : ""}>{late ? "Era para" : "Entrega em"} {date(p.due_at)}</small>}{v && isOpen(p) && <small className={risk ? "red" : ""}>Consulta em {date(v.starts_at)}{risk ? ", antes da entrega" : ""}</small>}</button>
      <span className="status"><Tag tone={late ? "bad" : STATUS[p.status][1]}>{late ? "Atrasada" : STATUS[p.status][0]}</Tag>{next && can.frontDesk(role) && <button className="btn small" onClick={() => setPick({ id: p.id, act: next })}>{{ enviar: "Enviar", receber: "Chegou", instalar: "Instalar" }[next as "enviar"]}</button>}</span></li>; })}</ul>
    {pick && chosen && <Detail item={chosen} start={pick.act ?? null} onClose={() => setPick(null)} />}</>;
}

export function PatientProsthetics({ id }: { id: string }) {
  const { role } = useApp(), rows = useRows("prosthetics", { eq: { patient_id: id }, order: ["created_at", "desc"] }).rows, [adding, setAdding] = useState(false);
  return <Card title="Próteses" action={can.frontDesk(role) && <button className="link" onClick={() => setAdding(true)}>Novo pedido</button>}>{rows.length ? <ProstheticRows list={rows} /> : <p className="muted">Nenhum pedido ao laboratório.</p>}{adding && <ProstheticForm patient={id} onClose={() => setAdding(false)} />}</Card>;
}
export function ProstheticAlerts() {
  const { go } = useApp(), rows = useRows("prosthetics", { in: { status: ["no_laboratorio", "recebida"] } }).rows, late = rows.filter(isLate), here = rows.filter((p) => p.status === "recebida"), { patientName } = useIndex();
  return late.length + here.length ? <Card title="Próteses" action={<button className="link" onClick={() => go("proteses")}>Ver todas</button>}><ul className="rows">{[...late, ...here].slice(0, 5).map((p) => <li key={p.id}><div className="grow"><strong>{patientName(p.patient_id)}</strong><small>{p.description}</small></div>{isLate(p) ? <Tag tone="bad">Atrasada</Tag> : <Tag tone="ok">Chegou</Tag>}</li>)}</ul></Card> : null;
}

function Detail({ item: p, start, onClose }: { item: Prosthetic; start: ProstheticAction | null; onClose: () => void }) {
  const { store, save, role } = useApp(), { patientName, provider } = useIndex(), [act, setAct] = useState(start), [edit, setEdit] = useState(false), [cost, setCost] = useState(p.cost ?? 0), [bill, setBill] = useState(false);
  const events = useRows("prosthetic_events", { eq: { prosthetic_id: p.id }, order: ["created_at", "desc"] }).rows, write = can.frontDesk(role) && isOpen(p), next = NEXT[p.status];
  if (edit) return <ProstheticForm item={p} onClose={() => setEdit(false)} />;
  const data = [["Situação", STATUS[p.status][0]], ["Laboratório", p.lab], ["Dente ou região", p.teeth], ["Cor", p.shade], ["Profissional", provider(p.provider_id)?.name], ["Enviada em", p.sent_at && date(p.sent_at)], ["Entrega prevista", p.due_at && date(p.due_at)], ["Chegou em", p.received_at && date(p.received_at)], ["Instalada em", p.installed_at && date(p.installed_at)], ["Custo", p.cost !== null && money(p.cost)], ["Observações", p.notes]].filter(([, v]) => v);
  return <Drawer key={act ?? "ver"} title={act ? DO[act] : p.description} sub={act ? `${p.description}, ${patientName(p.patient_id)}` : patientName(p.patient_id)} submit={act ? DO[act] : undefined} danger={act === "cancelar"} onClose={act && !start ? () => setAct(null) : onClose}
    onSubmit={act ? (f) => save(() => store.rpc("prosthetic_action", { p_id: p.id, p_action: act, p_date: orNull(f, "due"), p_cost: act === "receber" && cost ? cost : null, p_payable_due: act === "receber" && bill ? orNull(f, "bill") : null, p_notes: orNull(f, "notes") }), DONE[act]) : undefined}>
    {act ? <>{(act === "enviar" || act === "ajuste") && <Field label="Entrega prevista"><input type="date" name="due" required min={isoDay()} defaultValue={isoDay(addDays(new Date(), 7))} /></Field>}
      {act === "receber" && (p.payable_id ? <p className="muted">O custo de {money(p.cost)} já está em Contas a pagar.</p> : <><Field label="Custo do laboratório"><MoneyInput value={cost} onChange={setCost} /></Field><label className="check"><input type="checkbox" checked={bill} onChange={(e) => setBill(e.target.checked)} />Lançar em Contas a pagar</label>{bill && <Field label="Vencimento da conta"><input type="date" name="bill" required defaultValue={isoDay()} /></Field>}</>)}
      {act === "cancelar" && p.payable_id && <p className="alert warn">A conta do laboratório continua em Contas a pagar. Cancele por lá se não for pagar.</p>}
      <Field label={act === "ajuste" ? "O que precisa ajustar" : act === "cancelar" ? "Motivo" : "Observação"}><textarea name="notes" rows={3} required={act === "ajuste" || act === "cancelar"} /></Field></>
      : <>{write && <div className="inline">{next && <button type="button" className="btn small primary" onClick={() => setAct(next)}>{DO[next]}</button>}{p.status === "recebida" && <button type="button" className="btn small" onClick={() => setAct("ajuste")}>{DO.ajuste}</button>}<button type="button" className="btn small" onClick={() => setEdit(true)}>Editar</button><button type="button" className="link" onClick={() => setAct("cancelar")}>{DO.cancelar}</button></div>}
        <dl className="data">{data.map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{p.payable_id && canSee(role, "financeiro") && <p className="muted">Custo lançado em Contas a pagar.</p>}
        <h3>Histórico</h3><ul className="rows">{events.map((e) => <li key={e.id}><div className="grow"><strong>{DONE[e.event_type]}</strong>{e.due_at && <small>Entrega prevista para {date(e.due_at)}</small>}<small>{[dateTime(e.created_at), e.created_by_name, e.notes].filter(Boolean).join(" · ")}</small></div></li>)}<li><div className="grow"><strong>Pedido criado</strong><small>{dateTime(p.created_at)}</small></div></li></ul></>}</Drawer>;
}

function ProstheticForm({ item, patient: fixed, onClose }: { item?: Prosthetic; patient?: string; onClose: () => void }) {
  const { store, save } = useApp(), { providers, patientName } = useIndex(), all = useRows("prosthetics").rows, [patient, setPatient] = useState<string | null>(item?.patient_id ?? fixed ?? null);
  const seen = (k: "lab" | "description") => [...new Set(all.map((p) => p[k]))].sort();
  return <Drawer title={item ? "Editar pedido" : "Novo pedido de prótese"} sub={item || fixed ? patientName(patient) : undefined} submit={item ? "Salvar" : "Criar pedido"} disabled={!patient} onClose={onClose} onSubmit={(f) => save(async () => {
    const row = { provider_id: orNull(f, "provider"), description: text(f, "description"), teeth: orNull(f, "teeth"), shade: orNull(f, "shade"), lab: text(f, "lab"), notes: orNull(f, "notes") };
    return item ? store.update("prosthetics", item.id, row) : store.insert("prosthetics", { ...row, patient_id: patient! });
  }, item ? "Pedido salvo" : "Pedido criado. Falta enviar ao laboratório.")}>
    {!item && !fixed && <div className="field"><span>Paciente</span><PatientPicker value={patient} onChange={setPatient} autoFocus /></div>}
    <div className="form"><Field label="Trabalho" wide><input name="description" list="kinds" required placeholder="Coroa, prótese total, placa…" defaultValue={item?.description} /></Field><datalist id="kinds">{seen("description").map((x) => <option key={x} value={x} />)}</datalist>
      <Field label="Laboratório"><input name="lab" list="labs" required defaultValue={item?.lab} /></Field><datalist id="labs">{seen("lab").map((x) => <option key={x} value={x} />)}</datalist><Field label="Profissional"><select name="provider" defaultValue={item?.provider_id ?? ""}><option value="">Não informado</option>{providers.filter((x) => x.active || x.id === item?.provider_id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      <Field label="Dente ou região"><input name="teeth" placeholder="26 ou superior" defaultValue={item?.teeth ?? ""} /></Field><Field label="Cor"><input name="shade" placeholder="A2" defaultValue={item?.shade ?? ""} /></Field><Field label="Observações para o laboratório" wide><textarea name="notes" rows={3} defaultValue={item?.notes ?? ""} /></Field></div></Drawer>;
}
