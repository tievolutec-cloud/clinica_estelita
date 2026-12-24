"use client";

import { useMemo, useState } from "react";
import { MessageCircle } from "lucide-react";
import { addDays, age, atTime, date, firstName, isoDay, phone, time, whatsapp } from "@/lib/format";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Empty, Loading, Page, Segmented } from "../ui";
import { Espera, useWaiting } from "./espera";
import { confirmText, StatusButton } from "./agenda";

type Tab = "confirmar" | "espera" | "retornos" | "aniversarios";
export default function Contatos() {
  const { go, path } = useApp(), waiting = useWaiting(), { patients, patientName, patient } = useIndex(), [tab, setTab] = useState<Tab>(path[1] === "espera" ? "espera" : "confirmar"), [months, setMonths] = useState(6);
  const appts = useRows("appointments", { order: ["starts_at", "asc"] }), today = isoDay();
  const next = useMemo(() => { const end = +addDays(atTime(isoDay()), 3), now = Date.now(); return appts.rows.filter((a) => a.status === "agendado" && +new Date(a.starts_at) > now && +new Date(a.starts_at) < end); }, [appts.rows]);
  const back = useMemo(() => {
    const limit = new Date(); limit.setMonth(limit.getMonth() - months);
    const last = new Map<string, string>(), future = new Set<string>();
    for (const a of appts.rows) { if (a.status === "finalizado") last.set(a.patient_id, a.starts_at); if (new Date(a.starts_at) > new Date() && a.status !== "cancelado") future.add(a.patient_id); }
    return patients.filter((p) => p.active && last.has(p.id) && new Date(last.get(p.id)!) < limit && !future.has(p.id)).map((p) => ({ p, last: last.get(p.id)! }));
  }, [appts.rows, patients, months]);
  const birthdays = useMemo(() => { const days = Array.from({ length: 7 }, (_, i) => isoDay(addDays(new Date(), i)).slice(5)); return patients.filter((p) => p.active && p.birth_date && days.includes(p.birth_date.slice(5))).sort((a, b) => days.indexOf(a.birth_date!.slice(5)) - days.indexOf(b.birth_date!.slice(5))); }, [patients]);
  const Wa = ({ id, message }: { id: string; message: string }) => { const p = patient(id), url = p && whatsapp(p.whatsapp || p.phone, message); return url ? <a className="btn small" href={url} target="_blank" rel="noreferrer"><MessageCircle size={15} />WhatsApp</a> : <small className="muted">Sem telefone</small>; };
  const Person = ({ id, note }: { id: string; note: string }) => <button className="grow plain" onClick={() => go(`pacientes/${id}`)}><strong>{patientName(id)}</strong><small>{note} · {phone(patient(id)?.whatsapp || patient(id)?.phone || null)}</small></button>;
  return <Page title="Contatos do dia" sub="A mensagem abre pronta no WhatsApp. Você revisa e envia.">
    <Segmented label="Lista" value={tab} onChange={setTab} options={[["confirmar", `Confirmar (${next.length})`], ["espera", `Espera (${waiting.length})`], ["retornos", `Retornos (${back.length})`], ["aniversarios", `Aniversários (${birthdays.length})`]]} />
    {appts.loading ? <Loading /> : <Card>
      {tab === "confirmar" && (next.length ? <ul className="rows">{next.map((a) => <li key={a.id}><time>{time(a.starts_at)}</time><Person id={a.patient_id} note={`${date(a.starts_at)} · ${a.procedure_name}`} /><Wa id={a.patient_id} message={confirmText(patientName(a.patient_id), a)} /><StatusButton appointment={a} /></li>)}</ul> : <Empty title="Tudo confirmado" text="Nenhum atendimento dos próximos três dias espera confirmação." />)}
      {tab === "espera" && <Espera />}
      {tab === "retornos" && <><label className="inline">Sem vir há mais de <select value={months} onChange={(e) => setMonths(Number(e.target.value))}>{[3, 6, 9, 12].map((m) => <option key={m} value={m}>{m} meses</option>)}</select></label>
        {back.length ? <ul className="rows">{back.map(({ p, last }) => <li key={p.id}><Person id={p.id} note={`Última vez em ${date(last)}`} /><Wa id={p.id} message={`Olá, ${firstName(p.full_name)}! Aqui é da Clínica Estelita. Faz um tempo desde a sua última visita. Quer marcar uma avaliação?`} /></li>)}</ul> : <Empty title="Ninguém para chamar" />}</>}
      {tab === "aniversarios" && (birthdays.length ? <ul className="rows">{birthdays.map((p) => { const is = p.birth_date!.slice(5) === today.slice(5); return <li key={p.id}><Person id={p.id} note={is ? `Faz ${age(p.birth_date)} anos hoje` : `Aniversário em ${p.birth_date!.slice(8)}/${p.birth_date!.slice(5, 7)}`} />{is && <Wa id={p.id} message={`Olá, ${firstName(p.full_name)}! A equipe da Clínica Estelita deseja um feliz aniversário!`} />}</li>; })}</ul> : <Empty title="Nenhum aniversário nos próximos 7 dias" />)}
    </Card>}
  </Page>;
}
