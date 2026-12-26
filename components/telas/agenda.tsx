"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, MessageCircle, Plus } from "lucide-react";
import { addDays, atTime, date, firstName, isoDay, longDay, time, whatsapp } from "@/lib/format";

import type { Appointment, AppointmentStatus, ScheduleBlock, Waiting } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { useWaiting } from "./espera";
import { LaunchForm } from "./atendimento";
import { Card, Drawer, Empty, Failed, Field, Loading, Page, PatientPicker, Segmented, orNull, text } from "../ui";

export const STATUS: Record<AppointmentStatus, string> = { agendado: "Agendado", confirmado: "Confirmado", aguardando: "Na recepção", em_atendimento: "Em atendimento", finalizado: "Concluído", faltou: "Faltou", cancelado: "Cancelado" };
const NEXT: Partial<Record<AppointmentStatus, [AppointmentStatus, string]>> = { agendado: ["confirmado", "Confirmar"], confirmado: ["aguardando", "Chegou"], aguardando: ["em_atendimento", "Iniciar"], em_atendimento: ["finalizado", "Concluir"] };
const PX = 1.3;
const minutes = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };

/** Quem marcou foi o próprio paciente, pelo site. */
export const FromSite = ({ appointment: a }: { appointment: Appointment }) => (a.origin === "site" ? <i className="from-site">Site</i> : null);

/** Mostra a situação e avança para a próxima etapa com um toque. */
export function StatusButton({ appointment: a }: { appointment: Appointment }) {
  const { store, attempt, can } = useApp(), next = NEXT[a.status], [launch, setLaunch] = useState(false);
  const finish = a.status === "em_atendimento" && can("agenda.lancar");
  return <span className="status"><i className={`st ${a.status}`}>{STATUS[a.status]}</i>{finish ? <button className="btn small primary" onClick={() => setLaunch(true)}>Lançar atendimento</button> : next && can("agenda.editar") && <button className="btn small" onClick={() => attempt(() => store.update("appointments", a.id, { status: next[0] }))}>{next[1]}</button>}{launch && <LaunchForm patientId={a.patient_id} appointment={a} onClose={() => setLaunch(false)} />}</span>;
}
export const confirmText = (name: string, a: Appointment) => `Olá, ${firstName(name)}! Aqui é da Clínica Estelita. Podemos confirmar seu atendimento no dia ${date(a.starts_at)} às ${time(a.starts_at)}?`;

export default function Agenda() {
  const { can, sees, go } = useApp(), waiting = useWaiting().length, { providers, patientName, provider } = useIndex();
  const [day, setDay] = useState(isoDay()), [view, setView] = useState<"dia" | "semana" | "lista">("dia"), [who, setWho] = useState("");
  const [form, setForm] = useState<{ appointment?: Appointment; day?: string; time?: string; provider?: string | null } | null>(null), [blocking, setBlocking] = useState(false), [block, setBlock] = useState<ScheduleBlock | null>(null);
  useEffect(() => { if (window.matchMedia("(max-width: 760px)").matches) setView("lista"); }, []);
  const base = atTime(day), start = view === "semana" ? addDays(base, -((base.getDay() + 6) % 7)) : base, span = view === "semana" ? 6 : 1;
  const range = { gte: { starts_at: start.toISOString() }, lt: { starts_at: addDays(start, span).toISOString() } };
  const appts = useRows("appointments", { ...range, order: ["starts_at", "asc"] }, 15000), blocks = useRows("schedule_blocks", range).rows;
  const write = can("agenda.editar");
  const visible = appts.rows.filter((a) => !who || a.provider_id === who);
  const active = providers.filter((p) => p.active || appts.rows.some((a) => a.provider_id === p.id)).filter((p) => !who || p.id === who);
  const columns = view === "semana"
    ? Array.from({ length: 6 }, (_, i) => { const d = isoDay(addDays(start, i)); return { key: d, day: d, provider: who || null, title: addDays(start, i).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }), color: "", test: (x: { starts_at: string; provider_id: string | null }) => isoDay(new Date(x.starts_at)) === d }; })
    : [...active.map((p) => ({ key: p.id, day, provider: p.id as string | null, title: p.name, color: p.color, test: (x: { provider_id: string | null }) => x.provider_id === p.id })),
      ...(visible.some((a) => !a.provider_id) || !active.length ? [{ key: "none", day, provider: null, title: "Sem profissional", color: "#8a97a8", test: (x: { provider_id: string | null }) => !x.provider_id }] : [])];
  const list = <Card>{visible.length ? <ul className="rows">{visible.map((a) => <li key={a.id}><time>{time(a.starts_at)}</time><button className="grow plain" onClick={() => setForm({ appointment: a })}><strong>{patientName(a.patient_id)}<FromSite appointment={a} /></strong><small>{a.procedure_name}{provider(a.provider_id) ? ` · ${provider(a.provider_id)!.name}` : ""}</small></button><StatusButton appointment={a} /></li>)}</ul> : <Empty title="Nenhum atendimento neste dia" />}</Card>;

  return <Page title="Agenda" actions={write && <><button className="btn" onClick={() => setBlocking(true)}>Bloquear horário</button><button className="btn primary" onClick={() => setForm({ day })}><Plus size={16} />Agendar</button></>}>
    <div className="toolbar"><div className="day-nav"><button className="icon" aria-label="Anterior" onClick={() => setDay(isoDay(addDays(base, view === "semana" ? -7 : -1)))}><ChevronLeft size={19} /></button><button className="btn small" onClick={() => setDay(isoDay())}>Hoje</button><button className="icon" aria-label="Próximo" onClick={() => setDay(isoDay(addDays(base, view === "semana" ? 7 : 1)))}><ChevronRight size={19} /></button>
      <input type="date" aria-label="Escolher dia" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></div>
      <select aria-label="Profissional" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Todos os profissionais</option>{providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <Segmented label="Visualização" value={view} onChange={setView} options={[["dia", "Dia"], ["semana", "Semana"], ["lista", "Lista"]]} />
      {visible.some((a) => a.origin === "site") && <span className="legend"><i />Agendado pelo site</span>}</div>
    {waiting > 0 && sees("contatos") && <button className="link" onClick={() => go("contatos/espera")}>{waiting} na lista de espera</button>}
    <h2 className="day-title">{view === "semana" ? `Semana de ${date(isoDay(start))} a ${date(isoDay(addDays(start, 5)))}` : longDay(base)}</h2>
    <Failed error={appts.error} />
    {appts.loading ? <Loading /> : view === "lista" ? list : <Grid columns={columns} appts={visible} blocks={blocks.filter((b) => !who || !b.provider_id || b.provider_id === who)} onPick={(a) => setForm({ appointment: a })} onBlock={setBlock} onNew={write ? (d, t, p) => setForm({ day: d, time: t, provider: p }) : undefined} week={view === "semana"} />}
    {form && <AppointmentForm {...form} onClose={() => setForm(null)} />}
    {blocking && <BlockForm day={day} onClose={() => setBlocking(false)} />}
    {block && <BlockForm block={block} day={day} onClose={() => setBlock(null)} />}
  </Page>;
}

type Column = { key: string; day: string; provider: string | null; title: string; color: string; test: (x: { starts_at: string; provider_id: string | null }) => boolean };
function Grid({ columns, appts, blocks, onPick, onBlock, onNew, week }: { columns: Column[]; appts: Appointment[]; blocks: ScheduleBlock[]; onPick: (a: Appointment) => void; onBlock: (b: ScheduleBlock) => void; onNew?: (day: string, time: string, provider: string | null) => void; week: boolean }) {
  const { patientName, provider } = useIndex();
  const from = Math.min(7 * 60, ...appts.map((a) => Math.floor(minutes(a.starts_at) / 60) * 60)), to = Math.max(18 * 60, ...appts.map((a) => Math.ceil(minutes(a.ends_at) / 60) * 60));
  const hours = Array.from({ length: (to - from) / 60 }, (_, i) => from / 60 + i), height = (to - from) * PX;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  const nowTop = (now.getHours() * 60 + now.getMinutes() - from) * PX;
  return <div className="grid-scroll"><div className="grid" style={{ gridTemplateColumns: `52px repeat(${columns.length}, minmax(${week ? 130 : 190}px, 1fr))` }}>
    <div className="corner" />{columns.map((c) => <div key={c.key} className={`col-head ${week && c.day === isoDay() ? "today" : ""}`}>{c.color && <i style={{ background: c.color }} />}{c.title}</div>)}
    <div className="hours" style={{ height }}>{hours.map((h) => <span key={h} style={{ top: (h * 60 - from) * PX }}>{h}h</span>)}</div>
    {columns.map((c) => { const items = lanes(appts.filter(c.test).filter((a) => a.status !== "cancelado")); return <div key={c.key} className="col" style={{ height, backgroundSize: `100% ${60 * PX}px` }} onClick={(e) => { if (!onNew || e.target !== e.currentTarget) return; const m = from + Math.floor((e.nativeEvent.offsetY / PX) / 15) * 15; onNew(c.day, `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, c.provider); }}>
      {blocks.filter((b) => (week ? isoDay(new Date(b.starts_at)) === c.day : !b.provider_id || b.provider_id === c.provider)).map((b) => { const top = Math.max(0, minutes(b.starts_at) - from); return <button key={b.id} className="block" style={{ top: top * PX, height: Math.max(18, (minutes(b.ends_at) - from - top) * PX) }} onClick={() => onBlock(b)}>{b.reason}</button>; })}
      {items.map(({ a, lane, of }) => <button key={a.id} className={`appt ${a.status} ${a.origin === "site" ? "site" : ""}`} title={`${time(a.starts_at)} · ${patientName(a.patient_id)} · ${a.procedure_name} · ${STATUS[a.status]}${a.origin === "site" ? " · Agendado pelo site" : ""}`} style={{ top: (minutes(a.starts_at) - from) * PX, height: Math.max(26, ((+new Date(a.ends_at) - +new Date(a.starts_at)) / 60000) * PX - 2), left: `calc(${(lane / of) * 100}% + 3px)`, width: `calc(${100 / of}% - 6px)`, borderLeftColor: provider(a.provider_id)?.color ?? "#8a97a8" }} onClick={() => onPick(a)}>
        <strong><FromSite appointment={a} />{patientName(a.patient_id)}</strong>{+new Date(a.ends_at) - +new Date(a.starts_at) >= 30 * 60000 && <small>{time(a.starts_at)} · {STATUS[a.status]}</small>}{+new Date(a.ends_at) - +new Date(a.starts_at) >= 40 * 60000 && <small>{a.procedure_name}</small>}</button>)}
      {c.day === isoDay() && nowTop > 0 && nowTop < height && <div className="now" style={{ top: nowTop }} />}</div>; })}
  </div></div>;
}
/** Encaixes no mesmo horário aparecem lado a lado. */
function lanes(list: Appointment[]) {
  const out: { a: Appointment; lane: number; of: number }[] = []; let group: typeof out = [], end = 0;
  const flush = () => { const of = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => { g.of = of; }); out.push(...group); group = []; };
  for (const a of list) {
    if (+new Date(a.starts_at) >= end) { flush(); end = 0; }
    let lane = 0; while (group.some((g) => g.lane === lane && +new Date(g.a.ends_at) > +new Date(a.starts_at))) lane++;
    group.push({ a, lane, of: 1 }); end = Math.max(end, +new Date(a.ends_at));
  }
  flush(); return out;
}

export function AppointmentForm({ appointment: a, day, time: at, provider: prov, patient: givenPatient, waiting, onClose }: { appointment?: Appointment; day?: string; time?: string; provider?: string | null; patient?: string; waiting?: Waiting; onClose: () => void }) {
  const { store, save, attempt, notify, can, sees, go } = useApp(), { providers, patient } = useIndex(), procedures = useRows("procedures", { eq: { active: true }, order: ["name", "asc"] }).rows;
  const [who, setWho] = useState<string | null>(a?.patient_id ?? givenPatient ?? null), [date_, setDate] = useState(a ? isoDay(new Date(a.starts_at)) : day || isoDay()), [hour, setHour] = useState(a ? time(a.starts_at) : at || ""), [provider, setProvider] = useState(a ? a.provider_id ?? "" : prov ?? "");
  const [procedure, setProcedure] = useState(a?.procedure_name ?? waiting?.procedure_name ?? ""), [length, setLength] = useState(a ? Math.round((+new Date(a.ends_at) - +new Date(a.starts_at)) / 60000) : 30), [quick, setQuick] = useState(false);
  const write = can("agenda.editar"), starts = hour ? atTime(date_, hour) : null, ends = starts && new Date(+starts + length * 60000);
  const range = { gte: { starts_at: atTime(date_).toISOString() }, lt: { starts_at: addDays(atTime(date_), 1).toISOString() } };
  const same = useRows("appointments", range).rows, blocks = useRows("schedule_blocks", range).rows;
  const { patientName } = useIndex();
  const clash = useMemo(() => {
    if (!starts || !ends) return "";
    const hit = (x: { starts_at: string; ends_at: string }) => new Date(x.starts_at) < ends && new Date(x.ends_at) > starts;
    const b = blocks.find((x) => (!x.provider_id || x.provider_id === provider) && hit(x));
    if (b) return `Horário bloqueado: ${b.reason}.`;
    const o = same.find((x) => x.id !== a?.id && !["cancelado", "faltou"].includes(x.status) && ((provider && x.provider_id === provider) || x.patient_id === who) && hit(x));
    return o ? `${patientName(o.patient_id)} já está marcado das ${time(o.starts_at)} às ${time(o.ends_at)}.` : "";
  }, [starts, ends, blocks, same, provider, who, a, patientName]);
  const person = patient(who), wa = a && person && whatsapp(person.whatsapp || person.phone, confirmText(person.full_name, a));
  const setStatus = (status: AppointmentStatus) => attempt(async () => {
    await store.update("appointments", a!.id, { status });
    if (status !== "cancelado" || !sees("contatos") || new Date(a!.starts_at) < new Date()) return;
    const n = (await store.list("waitlist", { eq: { status: "esperando" } })).length;
    if (n) notify(`Horário livre: ${n} na lista de espera, em Contatos do dia.`);
  }, `Marcado como ${STATUS[status].toLowerCase()}`).then(onClose);
  return <Drawer title={a ? "Atendimento" : "Agendar"} submit={clash ? "Encaixar mesmo assim" : a ? "Salvar" : "Agendar"} disabled={!who || !write} onClose={onClose} onSubmit={write ? async (f) => {
    const row = { patient_id: who!, provider_id: provider || null, starts_at: starts!.toISOString(), ends_at: ends!.toISOString(), procedure_name: procedure || "Avaliação", notes: orNull(f, "notes") };
    await save(() => (a ? store.update("appointments", a.id, row) : store.insert("appointments", row).then((made) => (waiting ? store.update("waitlist", waiting.id, { status: "agendado", appointment_id: made.id }) : undefined))), a ? "Atendimento atualizado" : "Agendado");
  } : undefined}>
    {a ? <><div className="picked"><div><strong>{person?.full_name ?? "Paciente"}</strong>{person?.alert && <small className="red">{person.alert}</small>}</div><button type="button" className="btn small" onClick={() => { onClose(); go(`pacientes/${a.patient_id}`); }}>Abrir ficha</button></div>
      {a.origin === "site" && <p className="site-note">Agendado pelo site em {date(a.created_at)} às {time(a.created_at)}. Confirme com o paciente e escolha o profissional.</p>}
      <div className="status-set">{(Object.keys(STATUS) as AppointmentStatus[]).map((s) => <button type="button" key={s} aria-pressed={a.status === s} disabled={!write} onClick={() => setStatus(s)}>{STATUS[s]}</button>)}</div>
      {wa && ["agendado", "confirmado"].includes(a.status) && <a className="btn" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />Pedir confirmação no WhatsApp</a>}</>
      : quick ? <QuickPatient onDone={(id) => { setWho(id); setQuick(false); }} /> : <div className="field"><span>Paciente</span><PatientPicker value={who} onChange={setWho} autoFocus={!who} />{!who && can("pacientes.editar") && <button type="button" className="link" onClick={() => setQuick(true)}>Cadastrar novo paciente</button>}</div>}
    <div className="form"><Field label="Procedimento" wide><select value={procedure} onChange={(e) => { setProcedure(e.target.value); const p = procedures.find((x) => x.name === e.target.value); if (p) setLength(p.duration_min); }}><option value="">Avaliação</option>{procedure && !procedures.some((p) => p.name === procedure) && <option>{procedure}</option>}{procedures.filter((p) => p.name !== "Avaliação").map((p) => <option key={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Profissional" wide><select value={provider} onChange={(e) => setProvider(e.target.value)}><option value="">A definir</option>{providers.filter((p) => p.active || p.id === provider).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Dia"><input type="date" required value={date_} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field><Field label="Hora"><input type="time" required step={300} value={hour} onChange={(e) => setHour(e.target.value)} /></Field>
      <Field label="Duração"><select value={length} onChange={(e) => setLength(Number(e.target.value))}>{[...new Set([15, 20, 30, 40, 45, 60, 90, 120, 180, length])].sort((x, y) => x - y).map((m) => <option key={m} value={m}>{m} min</option>)}</select></Field>
      <Field label="Observação" wide><textarea name="notes" rows={2} defaultValue={a?.notes ?? ""} /></Field></div>
    {clash && <p className="alert warn">{clash}</p>}</Drawer>;
}
function QuickPatient({ onDone }: { onDone: (id: string) => void }) {
  const { store, attempt } = useApp(), [name, setName] = useState(""), [tel, setTel] = useState("");
  return <div className="quick"><Field label="Nome completo"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="WhatsApp"><input inputMode="tel" value={tel} onChange={(e) => setTel(e.target.value)} /></Field>
    <button type="button" className="btn" disabled={name.trim().length < 3} onClick={() => attempt(() => store.insert("patients", { full_name: name.trim(), whatsapp: tel || null, phone: tel || null }), "Paciente cadastrado").then((p) => p && onDone(p.id))}>Cadastrar e continuar</button></div>;
}
function BlockForm({ day, block, onClose }: { day: string; block?: ScheduleBlock; onClose: () => void }) {
  const { store, save, can } = useApp(), { providers } = useIndex(), write = can("agenda.editar");
  return <Drawer title="Bloquear horário" onClose={onClose} onSubmit={write ? (f) => {
    const s = atTime(text(f, "day"), text(f, "from")), e = atTime(text(f, "day"), text(f, "to"));
    if (e <= s) throw new Error("O fim precisa ser depois do início.");
    const row = { provider_id: orNull(f, "provider"), starts_at: s.toISOString(), ends_at: e.toISOString(), reason: text(f, "reason") };
    return save(() => (block ? store.update("schedule_blocks", block.id, row) : store.insert("schedule_blocks", row).then(() => undefined)), "Bloqueio salvo");
  } : undefined}><div className="form"><Field label="Profissional" wide><select name="provider" defaultValue={block?.provider_id ?? ""}><option value="">Clínica inteira</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
    <Field label="Dia" wide><input type="date" name="day" required defaultValue={block ? isoDay(new Date(block.starts_at)) : day} /></Field><Field label="Das"><input type="time" name="from" required defaultValue={block ? time(block.starts_at) : "12:00"} /></Field><Field label="Até"><input type="time" name="to" required defaultValue={block ? time(block.ends_at) : "13:30"} /></Field>
    <Field label="Motivo" wide><input name="reason" required defaultValue={block?.reason} placeholder="Ex.: almoço, reunião, folga" /></Field></div></Drawer>;
}
