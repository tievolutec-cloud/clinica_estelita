"use client";

import { useMemo, useState } from "react";
import { date } from "@/lib/format";
import type { OdontoEvent } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Empty, Failed, Field, Segmented, orNull, text } from "../ui";

const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => (a > b ? a - i : a + i));
const ADULT = [[range(18, 11), range(21, 28)], [range(48, 41), range(31, 38)]], CHILD = [[range(55, 51), range(61, 65)], [range(85, 81), range(71, 75)]];
/** Faces desenhadas: topo, direita, base, esquerda, centro. A leitura muda conforme arcada e lado. */
function faces(n: number): [string, string, string, string, string] {
  const q = Math.floor(n / 10), upper = [1, 2, 5, 6].includes(q), right = [1, 4, 5, 8].includes(q);
  return [upper ? "V" : "L", right ? "M" : "D", upper ? "P" : "V", right ? "D" : "M", n % 10 <= 3 ? "I" : "O"];
}
const NAME: Record<string, string> = { V: "Vestibular", L: "Lingual", P: "Palatina", M: "Mesial", D: "Distal", O: "Oclusal", I: "Incisal" };
const SHAPES = ["0,0 32,0 23,9 9,9", "32,0 32,32 23,23 23,9", "0,32 32,32 23,23 9,23", "0,0 0,32 9,23 9,9", "9,9 23,9 23,23 9,23"];
const SIT = { planejado: "A fazer", em_tratamento: "Em andamento", realizado: "Feito" } as const;
const BASE = ["Cárie", "Restauração", "Canal", "Coroa", "Implante", "Extração", "Ausente", "Fratura", "Selante"];

export function Odontograma({ patientId }: { patientId: string }) {
  const { store, attempt, can } = useApp(), { rows, error } = useRows("odontogram_events", { eq: { patient_id: patientId }, order: ["created_at", "desc"] });
  const [set, setSet] = useState<"adulto" | "leite">("adulto"), [tooth, setTooth] = useState<number | null>(null), [sel, setSel] = useState<string[]>([]);
  const byTooth = useMemo(() => { const m = new Map<number, OdontoEvent[]>(); rows.forEach((r) => m.set(r.tooth_number, [...(m.get(r.tooth_number) || []), r])); return m; }, [rows]);
  const pick = (n: number) => { setTooth(n); setSel([]); };
  const colorOf = (n: number, face: string) => byTooth.get(n)?.find((e) => !e.surface || e.surface.split(",").includes(face))?.status ?? "";
  const draw = (n: number) => { const f = faces(n), gone = byTooth.get(n)?.find((e) => ["Ausente", "Extração", "Extração simples", "Extração de siso"].includes(e.event_type) && e.status === "realizado"); return <button key={n} className="tooth" aria-pressed={tooth === n} aria-label={`Dente ${n}${byTooth.has(n) ? `, ${byTooth.get(n)![0].event_type}` : ""}`} onClick={() => pick(n)}>
    <svg viewBox="-1 -1 34 34">{SHAPES.map((s, i) => <polygon key={i} points={s} className={gone ? "gone" : colorOf(n, f[i])} />)}{gone && <path d="M2 2 30 30M30 2 2 30" className="cross" />}</svg><span>{n}</span></button>; };
  return <><Failed error={error} /><Card title="Odontograma" action={<Segmented label="Dentição" value={set} onChange={(v) => { setSet(v); setTooth(null); }} options={[["adulto", "Permanentes"], ["leite", "De leite"]]} />}>
    <div className="arches">{(set === "adulto" ? ADULT : CHILD).map((arch, i) => <div className="arch" key={i}>{arch.map((side, j) => <div key={j}>{side.map(draw)}</div>)}</div>)}</div>
    <div className="legend"><span><i className="planejado" />A fazer</span><span><i className="em_tratamento" />Em andamento</span><span><i className="realizado" />Feito</span></div></Card>
    <div className={can("prontuario.editar") ? "cols" : ""}>{!can("prontuario.editar") ? null : tooth ? <Card title={`Dente ${tooth}`}><form key={tooth} className="form" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), el = e.currentTarget; void attempt(() => store.insert("odontogram_events", { patient_id: patientId, tooth_number: tooth, surface: sel.join(",") || null, event_type: text(f, "type"), status: text(f, "status"), notes: orNull(f, "notes") }), `Dente ${tooth} atualizado`).then((ok) => { if (ok) { el.reset(); setSel([]); } }); }}>
        <div className="field wide"><span>Faces (nenhuma marcada = dente inteiro)</span><div className="chips">{faces(tooth).map((f) => <button type="button" key={f} aria-pressed={sel.includes(f)} onClick={() => setSel(sel.includes(f) ? sel.filter((x) => x !== f) : [...sel, f])}>{NAME[f]}</button>)}</div></div>
        <Field label="O que foi visto"><select name="type">{BASE.map((b) => <option key={b}>{b}</option>)}</select></Field><Field label="Situação"><select name="status">{Object.entries(SIT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field><Field label="Observação" wide><input name="notes" /></Field><button className="btn primary">Registrar</button></form></Card> : <Card><Empty title="Toque em um dente" text="Você vê o histórico dele e registra o que encontrou." /></Card>}
      <Card title={tooth ? "Histórico do dente" : "Últimos registros"}>{(tooth ? byTooth.get(tooth) || [] : rows).length ? <ul className="rows">{(tooth ? byTooth.get(tooth)! : rows).slice(0, 12).map((e) => <li key={e.id}><div className="grow"><strong>{!tooth && `Dente ${e.tooth_number}: `}{e.event_type}</strong><small>{[date(e.created_at), e.surface && e.surface.split(",").map((f) => NAME[f] ?? f).join(", "), e.notes].filter(Boolean).join(" · ")}</small></div><i className={`st ${e.status}`}>{SIT[e.status as keyof typeof SIT] ?? e.status}</i></li>)}</ul> : <Empty title="Sem registros" />}</Card></div></>;
}
