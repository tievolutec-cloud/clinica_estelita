"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { date, dateTime, money, plain } from "@/lib/format";
import { can } from "@/lib/regras";
import type { Asset, AssetAction } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Page, Tag, orNull, text } from "../ui";
import { useLocations } from "./estoque";

const BASE = ["Equipamentos", "Instrumentais", "Móveis"];
const EVENT: Record<AssetAction, string> = { mudanca: "Mudou de local", manutencao: "Foi para manutenção", retorno: "Voltou da manutenção", baixa: "Baixa" };

/** Bens duráveis. Todos consultam; só a administração cadastra, muda de local e dá baixa. */
export function Patrimonio({ tabs }: { tabs: React.ReactNode }) {
  const { role } = useApp(), { rows, loading, error } = useRows("assets", { order: ["name", "asc"] }), places = useLocations(), write = can.assets(role);
  const [view, setView] = useState("todos"), [find, setFind] = useState(""), [open, setOpen] = useState<string | null>(null), [form, setForm] = useState<Asset | null | undefined>(undefined);
  const live = rows.filter((a) => a.status !== "baixado"), cats = [...new Set([...BASE, ...live.map((a) => a.category)])], q = plain(find.trim()), asset = rows.find((a) => a.id === open);
  const list = (view === "baixados" ? rows.filter((a) => a.status === "baixado") : view === "manutencao" ? live.filter((a) => a.status === "manutencao") : view === "todos" ? live : live.filter((a) => a.category === view)).filter((a) => !q || plain(`${a.name} ${a.code ?? ""} ${a.serial ?? ""}`).includes(q));
  const place = (id: string | null) => places.find((l) => l.id === id)?.name ?? "Sem local";
  return <Page title="Estoque" sub={write ? "Móveis, instrumentais e equipamentos" : "Só a administração altera ou dá baixa"} actions={write && <button className="btn primary" onClick={() => setForm(null)}><Plus size={16} />Novo bem</button>}>
    {tabs}<div className="toolbar"><input className="filter" aria-label="Buscar bem" placeholder="Nome, plaqueta ou série" value={find} onChange={(e) => setFind(e.target.value)} /></div>
    <div className="chips" role="group" aria-label="Categoria">{[["todos", "Todos"], ...cats.map((c) => [c, c]), ["manutencao", "Em manutenção"], ["baixados", "Baixados"]].map(([v, l]) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{l}</button>)}</div><Failed error={error} />
    <Card>{loading ? <Loading /> : list.length ? <ul className="rows">{list.map((a) => <li key={a.id}><button className="row-btn" onClick={() => setOpen(a.id)}><div className="grow"><strong>{a.name}</strong><small>{[a.category, place(a.location_id), a.code].filter(Boolean).join(" · ")}</small></div>{a.status === "manutencao" && <Tag tone="warn">Em manutenção</Tag>}{a.status === "baixado" ? <Tag>Baixado</Tag> : <b className="amount">{a.quantity} un</b>}</button></li>)}</ul> : <Empty title="Nenhum bem aqui" />}</Card>
    {asset && form === undefined && <Detail asset={asset} write={write} place={place} onEdit={() => setForm(asset)} onClose={() => setOpen(null)} />}{form !== undefined && <AssetForm asset={form} cats={cats} onClose={() => setForm(undefined)} />}</Page>;
}

function Detail({ asset: a, write, place, onEdit, onClose }: { asset: Asset; write: boolean; place: (id: string | null) => string; onEdit: () => void; onClose: () => void }) {
  const { store, save } = useApp(), events = useRows("asset_events", { eq: { asset_id: a.id }, order: ["created_at", "desc"] }).rows, places = useLocations(), [act, setAct] = useState<AssetAction | null>(null);
  const data = [["Categoria", a.category], ["Local", place(a.location_id)], ["Quantidade", a.quantity], ["Plaqueta", a.code], ["Marca e modelo", a.brand], ["Número de série", a.serial], ["Comprado em", a.acquired_at && date(a.acquired_at)], ["Valor de compra", a.value !== null && money(a.value)], ["Observações", a.notes]].filter(([, v]) => v || v === 0);
  const LABEL: Record<AssetAction, string> = { mudanca: "Mudar de local", manutencao: "Enviar para manutenção", retorno: "Voltou da manutenção", baixa: "Dar baixa" };
  return <Drawer key={act ?? "ver"} title={a.name} sub={a.status === "manutencao" ? "Em manutenção" : a.status === "baixado" ? "Baixado" : "Em uso"} onClose={act ? () => setAct(null) : onClose} submit={act ? LABEL[act] : undefined} danger={act === "baixa"}
    onSubmit={act ? (f) => save(() => store.rpc("asset_action", { p_asset: a.id, p_action: act, p_quantity: act === "baixa" ? Number(text(f, "qty")) : null, p_location: act === "mudanca" ? text(f, "to") : null, p_reason: orNull(f, "reason") }), "Patrimônio atualizado") : undefined}>
    {act ? <><h3>{LABEL[act]}</h3>{act === "mudanca" && <Field label="Novo local"><select name="to" required>{places.filter((l) => l.id !== a.location_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
      {act === "baixa" && <Field label={`Quantidade (há ${a.quantity})`}><input type="number" name="qty" min={1} max={a.quantity} step={1} required defaultValue={1} /></Field>}
      <Field label={act === "baixa" || act === "manutencao" ? "Motivo" : "Observação"}><textarea key={act} name="reason" rows={3} required={act === "baixa" || act === "manutencao"} /></Field></>
      : <>{write && a.status !== "baixado" && <div className="inline"><button type="button" className="btn small" onClick={onEdit}>Editar</button><button type="button" className="btn small" onClick={() => setAct("mudanca")}>{LABEL.mudanca}</button><button type="button" className="btn small" onClick={() => setAct(a.status === "manutencao" ? "retorno" : "manutencao")}>{LABEL[a.status === "manutencao" ? "retorno" : "manutencao"]}</button><button type="button" className="btn small" onClick={() => setAct("baixa")}>{LABEL.baixa}</button></div>}
        <dl className="data">{data.map(([k, v]) => <div key={String(k)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <h3>Histórico</h3><ul className="rows">{events.map((e) => <li key={e.id}><div className="grow"><strong>{EVENT[e.event_type]}{e.event_type === "baixa" ? ` de ${e.quantity} un` : ""}{e.to_location_id ? `: ${place(e.from_location_id)} para ${place(e.to_location_id)}` : ""}</strong><small>{[dateTime(e.created_at), e.created_by_name, e.reason].filter(Boolean).join(" · ")}</small></div></li>)}<li><div className="grow"><strong>Cadastrado</strong><small>{dateTime(a.created_at)}</small></div></li></ul></>}</Drawer>;
}

function AssetForm({ asset: a, cats, onClose }: { asset: Asset | null; cats: string[]; onClose: () => void }) {
  const { store, save } = useApp(), places = useLocations(), [value, setValue] = useState(a?.value ?? 0);
  return <Drawer title={a ? "Editar bem" : "Novo bem"} onClose={onClose} onSubmit={(f) => save(async () => {
    const row = { name: text(f, "name"), category: text(f, "category"), code: orNull(f, "code"), brand: orNull(f, "brand"), serial: orNull(f, "serial"), acquired_at: orNull(f, "date"), value: value || null, notes: orNull(f, "notes") };
    return a ? store.update("assets", a.id, row) : store.insert("assets", { ...row, quantity: Number(text(f, "qty")), location_id: orNull(f, "place") });
  }, "Bem salvo")}><div className="form"><Field label="Nome" wide><input name="name" required defaultValue={a?.name} /></Field>
    <Field label="Subcategoria" hint="Escolha ou escreva uma nova."><input name="category" list="asset-cats" required defaultValue={a?.category} /></Field><datalist id="asset-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist><Field label="Plaqueta ou código"><input name="code" defaultValue={a?.code ?? ""} /></Field>
    {!a && <><Field label="Quantidade"><input type="number" name="qty" min={1} step={1} required defaultValue={1} /></Field><Field label="Local"><select name="place">{places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field></>}
    <Field label="Marca e modelo"><input name="brand" defaultValue={a?.brand ?? ""} /></Field><Field label="Número de série"><input name="serial" defaultValue={a?.serial ?? ""} /></Field><Field label="Comprado em"><input type="date" name="date" defaultValue={a?.acquired_at ?? ""} /></Field><Field label="Valor de compra"><MoneyInput value={value} onChange={setValue} /></Field>
    <Field label="Observações" wide><textarea name="notes" rows={3} defaultValue={a?.notes ?? ""} /></Field></div></Drawer>;
}
