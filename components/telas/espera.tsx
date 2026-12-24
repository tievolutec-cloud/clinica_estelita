"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { date, firstName, phone, whatsapp } from "@/lib/format";
import type { Waiting } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Drawer, Empty, Field, PatientPicker, orNull, text } from "../ui";
import { AppointmentForm } from "./agenda";

const PERIOD = { manha: "de manhã", tarde: "à tarde", qualquer: "qualquer horário" };
export const useWaiting = () => useRows("waitlist", { eq: { status: "esperando" }, order: ["created_at", "asc"] }).rows;

export function Espera() {
  const { store, attempt, go, can } = useApp(), { patient, patientName, provider } = useIndex(), rows = useWaiting(), [adding, setAdding] = useState(false), [book, setBook] = useState<Waiting | null>(null);
  return <><div className="card-head"><h2>Quem quer vir antes</h2>{can("contatos.espera") && <button className="btn small" onClick={() => setAdding(true)}>Adicionar paciente</button>}</div>
    {rows.length ? <ul className="rows">{rows.map((w) => { const p = patient(w.patient_id), url = p && whatsapp(p.whatsapp || p.phone, `Olá, ${firstName(p.full_name)}! Aqui é da Clínica Estelita. Abriu um horário${w.procedure_name ? ` para ${w.procedure_name.toLowerCase()}` : ""}. Você tem interesse?`);
      return <li key={w.id} className="charge"><button className="grow plain" onClick={() => go(`pacientes/${w.patient_id}`)}><strong>{patientName(w.patient_id)}</strong><small>{[w.procedure_name || "Avaliação", PERIOD[w.period], provider(w.provider_id)?.name].filter(Boolean).join(" · ")}</small><small>{[`Desde ${date(w.created_at)}`, phone(p?.whatsapp || p?.phone || null), w.notes].filter(Boolean).join(" · ")}</small></button>
        <span className="charge-actions">{url && <a className="btn small" href={url} target="_blank" rel="noreferrer"><MessageCircle size={15} />WhatsApp</a>}{can("contatos.espera") && <>{can("agenda.editar") && <button className="btn small primary" onClick={() => setBook(w)}>Agendar</button>}<button className="link" onClick={() => attempt(() => store.update("waitlist", w.id, { status: "desistiu" }), "Retirado da lista")}>Retirar</button></>}</span></li>; })}</ul> : <Empty title="Ninguém esperando" text="Coloque aqui quem aceita vir se abrir um horário." />}
    {adding && <WaitForm onClose={() => setAdding(false)} />}{book && <AppointmentForm waiting={book} patient={book.patient_id} provider={book.provider_id} onClose={() => setBook(null)} />}</>;
}

function WaitForm({ onClose }: { onClose: () => void }) {
  const { store, save } = useApp(), { providers } = useIndex(), procedures = useRows("procedures", { eq: { active: true }, order: ["name", "asc"] }).rows, rows = useWaiting(), [who, setWho] = useState<string | null>(null), already = rows.some((w) => w.patient_id === who);
  return <Drawer title="Lista de espera" submit="Colocar na lista" disabled={!who || already} onClose={onClose} onSubmit={(f) => save(() => store.insert("waitlist", { patient_id: who!, provider_id: orNull(f, "provider"), procedure_name: orNull(f, "procedure"), period: text(f, "period") as Waiting["period"], notes: orNull(f, "notes") }), "Paciente na lista de espera")}>
    <div className="field"><span>Paciente</span><PatientPicker value={who} onChange={setWho} autoFocus /></div>{already && <p className="alert warn">Este paciente já está na lista de espera.</p>}
    <div className="form"><Field label="Procedimento" wide><select name="procedure"><option value="">Avaliação</option>{procedures.filter((p) => p.name !== "Avaliação").map((p) => <option key={p.id}>{p.name}</option>)}</select></Field><Field label="Quando pode"><select name="period"><option value="qualquer">Qualquer horário</option><option value="manha">De manhã</option><option value="tarde">À tarde</option></select></Field><Field label="Profissional"><select name="provider"><option value="">Qualquer um</option>{providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Observação" wide><textarea name="notes" rows={2} /></Field></div></Drawer>;
}
