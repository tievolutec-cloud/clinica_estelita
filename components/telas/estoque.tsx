"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, dateTime, isoDay } from "@/lib/format";
import { cents, stockText } from "@/lib/regras";
import type { StockItem, StockLocation, StockMove } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Page, Segmented, Tag, orNull, text } from "../ui";
import { Patrimonio } from "./patrimonio";

export const useLocations = () => useRows("stock_locations", { eq: { active: true }, order: ["name", "asc"] }).rows.toSorted((a, b) => a.kind.localeCompare(b.kind));

export default function Estoque() {
  const { path, go } = useApp(), tab = path[1] === "patrimonio" ? "patrimonio" : "insumos";
  const tabs = <Segmented label="Tipo de estoque" value={tab} onChange={(t) => go(t === "patrimonio" ? "estoque/patrimonio" : "estoque")} options={[["insumos", "Insumos"], ["patrimonio", "Patrimônio"]]} />;
  return tab === "patrimonio" ? <Patrimonio tabs={tabs} /> : <Insumos tabs={tabs} />;
}

function Insumos({ tabs }: { tabs: React.ReactNode }) {
  const { can } = useApp(), { rows, loading, error } = useRows("stock_items", { eq: { active: true }, order: ["name", "asc"] }), balances = useRows("stock_balances").rows, places = useLocations();
  const [view, setView] = useState("todos"), [form, setForm] = useState<StockItem | null | undefined>(undefined), [move, setMove] = useState<StockItem | null>(null), [edit, setEdit] = useState(false);
  const write = can("estoque.editar"), use = can("estoque.usar"), soon = isoDay(addDays(new Date(), 30)), low = rows.filter((s) => s.quantity <= s.min_quantity), place = places.find((l) => l.id === view);
  const at = (s: StockItem, l: string) => balances.find((b) => b.stock_item_id === s.id && b.location_id === l)?.quantity ?? 0;
  const list = view === "baixo" ? low : place ? rows.filter((s) => at(s, place.id) > 0) : rows, act = write || (use && (!place || place.kind === "consultorio"));
  return <Page title="Estoque" sub={low.length ? `${low.length} ${low.length === 1 ? "insumo" : "insumos"} no mínimo ou abaixo` : "Nenhum insumo abaixo do mínimo"} actions={<>{can("estoque.patrimonio") && <button className="btn" onClick={() => setEdit(true)}>Locais</button>}{write && <button className="btn primary" onClick={() => setForm(null)}><Plus size={16} />Novo insumo</button>}</>}>
    {tabs}<div className="chips" role="group" aria-label="Filtro">{[["todos", "Todos"], ...places.map((l) => [l.id, l.name]), ["baixo", `Repor (${low.length})`]].map(([v, l]) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{l}</button>)}</div><Failed error={error} />
    <Card>{loading ? <Loading /> : list.length ? <ul className="rows stock">{list.map((s) => <li key={s.id}><button className="grow plain" onClick={() => setForm(s)}><strong>{s.name}</strong>
      <small>{place ? `Total na clínica: ${stockText(s.quantity, s)}` : places.filter((l) => at(s, l.id) > 0).map((l) => `${l.name}: ${stockText(at(s, l.id), s)}`).join(" · ") || "Sem saldo"}</small>
      {(s.expires_at || s.quantity <= s.min_quantity) && <span className="tags">{s.quantity <= s.min_quantity && <Tag tone="bad">Repor</Tag>}{s.expires_at && (s.expires_at <= soon ? <Tag tone={s.expires_at < isoDay() ? "bad" : "warn"}>{s.expires_at < isoDay() ? "Vencido" : "Vence"} em {date(s.expires_at)}</Tag> : <Tag>Validade {date(s.expires_at)}</Tag>)}</span>}</button>
      <b className="amount">{stockText(place ? at(s, place.id) : s.quantity, s)}</b>{act && <button className="btn small" onClick={() => setMove(s)}>{write ? "Movimentar" : "Registrar uso"}</button>}</li>)}</ul>
      : <Empty title={place ? `Nada em ${place.name}` : "Nenhum insumo aqui"} text={place?.kind === "consultorio" ? "Transfira insumos do almoxarifado para cá." : undefined} />}</Card>
    {form !== undefined && <ItemForm item={form} places={places} readOnly={!write} onClose={() => setForm(undefined)} />}{move && <MoveForm item={move} places={places} start={place} at={(l) => at(move, l)} onClose={() => setMove(null)} />}{edit && <Places places={places} onClose={() => setEdit(false)} />}</Page>;
}

const MOVE: Record<StockMove | "saida", string> = { entrada: "Entrada", transferencia: "Transferência", uso: "Uso", perda: "Perda", ajuste: "Contagem", saida: "Saída" };
function ItemForm({ item, places, readOnly, onClose }: { item: StockItem | null; places: StockLocation[]; readOnly: boolean; onClose: () => void }) {
  const { store, save } = useApp(), moves = useRows("stock_movements", item ? { eq: { stock_item_id: item.id }, order: ["created_at", "desc"], limit: 30 } : null).rows;
  const [unit, setUnit] = useState(item?.unit ?? "un"), [pack, setPack] = useState(item?.pack_name ?? ""), name = (id: string | null) => places.find((l) => l.id === id)?.name ?? "Local";
  return <Drawer title={item ? item.name : "Novo insumo"} sub={item ? `Total na clínica: ${stockText(item.quantity, item)}` : undefined} onClose={onClose} onSubmit={readOnly ? undefined : (f) => save(async () => {
    const row = { name: text(f, "name"), category: orNull(f, "category"), unit: text(f, "unit"), pack_name: orNull(f, "pack"), pack_size: pack.trim() ? Number(text(f, "size")) : null, min_quantity: Number(text(f, "min")), expires_at: orNull(f, "exp") };
    return item ? store.update("stock_items", item.id, row) : store.insert("stock_items", row);
  }, item ? "Insumo salvo" : "Insumo criado. Registre a entrada em Movimentar.")}>
    {!readOnly && <div className="form"><Field label="Nome" wide><input name="name" required defaultValue={item?.name} /></Field><Field label="Categoria"><input name="category" defaultValue={item?.category ?? ""} /></Field><Field label="Unidade de uso" hint="Como sai no dia a dia: un, tubete, seringa."><input name="unit" required value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
      <Field label="Embalagem" hint="Se vem em caixa ou pacote. Pode ficar vazio."><input name="pack" value={pack} placeholder="caixa" onChange={(e) => setPack(e.target.value)} /></Field>{pack.trim() && <Field label={`Quantos ${unit} por ${pack.trim()}`}><input type="number" name="size" min={2} step="any" required defaultValue={item?.pack_size ?? ""} /></Field>}
      <Field label={`Avisar quando chegar a (${unit})`}><input type="number" name="min" min={0} step="any" defaultValue={item?.min_quantity ?? 0} /></Field><Field label="Validade mais próxima"><input type="date" name="exp" defaultValue={item?.expires_at ?? ""} /></Field></div>}
    {item && <><h3>Histórico</h3>{moves.length ? <ul className="rows">{moves.map((m) => <li key={m.id}><div className="grow"><strong>{MOVE[m.movement_type]}{m.location_id && (m.to_location_id ? `: ${name(m.location_id)} para ${name(m.to_location_id)}` : `: ${name(m.location_id)}`)}</strong>
      {m.balance_after !== null && <small>{m.to_location_id ? `Ficou ${stockText(m.balance_after, item)} em ${name(m.location_id)} e ${stockText(m.to_balance_after ?? 0, item)} em ${name(m.to_location_id)}` : `De ${stockText(m.balance_before ?? 0, item)} para ${stockText(m.balance_after, item)}`}</small>}
      <small>{[dateTime(m.created_at), m.created_by_name, m.notes].filter(Boolean).join(" · ")}</small></div><b className="amount">{stockText(m.quantity, item)}</b></li>)}</ul> : <p className="muted">Nenhuma movimentação ainda.</p>}</>}</Drawer>;
}

function MoveForm({ item, places, start, at, onClose }: { item: StockItem; places: StockLocation[]; start?: StockLocation; at: (l: string) => number; onClose: () => void }) {
  const { store, save, can } = useApp(), all = can("estoque.editar"), rooms = places.filter((l) => l.kind === "consultorio"), depot = places.find((l) => l.kind === "almoxarifado");
  const first = (t: StockMove) => (t === "uso" ? (start?.kind === "consultorio" ? start : rooms.find((l) => at(l.id) > 0) ?? rooms[0]) : start ?? depot)?.id ?? "";
  const [type, setType] = useState<StockMove>(all ? (start?.kind === "consultorio" ? "uso" : "transferencia") : "uso"), [from, setFrom] = useState(first(type)), [to, setTo] = useState(""), [qty, setQty] = useState("");
  const [packs, setPacks] = useState(type === "transferencia" && !!item.pack_size), q = cents(Number(qty) * (packs && item.pack_size ? item.pack_size : 1)), has = at(from), dest = to || (from === depot?.id ? rooms[0] : depot)?.id || "";
  const after = cents(type === "entrada" ? has + q : type === "ajuste" ? q : has - q), name = (id: string) => places.find((l) => l.id === id)?.name ?? "";
  const pick = (t: StockMove) => { setType(t); setFrom(first(t)); setPacks(!!item.pack_size && (t === "entrada" || t === "transferencia")); };
  const from_ = type === "uso" && !all ? rooms : places;
  return <Drawer title={all ? item.name : `Usar ${item.name}`} sub={`Total na clínica: ${stockText(item.quantity, item)}`} submit="Registrar" disabled={!from || after < 0} onClose={onClose}
    onSubmit={(f) => save(() => store.rpc("stock_move", { p_item: item.id, p_type: type, p_location: from, p_to: type === "transferencia" ? dest : null, p_quantity: q, p_notes: orNull(f, "notes") }), "Estoque atualizado")}>
    {all && <Segmented label="Tipo" value={type} onChange={pick} options={[["transferencia", "Transferir"], ["uso", "Uso"], ["entrada", "Entrada"], ["perda", "Perda"], ["ajuste", "Contagem"]]} />}
    <div className="form"><Field label={type === "transferencia" ? "De" : "Local"}><select value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value === to) setTo(""); }}>{from_.map((l) => <option key={l.id} value={l.id}>{l.name} ({stockText(at(l.id), item)})</option>)}</select></Field>
      {type === "transferencia" && <Field label="Para"><select required value={dest} onChange={(e) => setTo(e.target.value)}>{places.filter((l) => l.id !== from).map((l) => <option key={l.id} value={l.id}>{l.name} ({stockText(at(l.id), item)})</option>)}</select></Field>}
      <Field label={type === "ajuste" ? "Quantidade contada agora" : type === "uso" ? "Quanto usou" : "Quantidade"}><input type="number" inputMode="decimal" min={0} step="any" required autoFocus value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      {item.pack_size && <Field label="Em"><select value={packs ? "p" : "u"} onChange={(e) => setPacks(e.target.value === "p")}><option value="u">{item.unit}</option><option value="p">{item.pack_name} com {item.pack_size}</option></select></Field>}</div>
    {qty !== "" && (after < 0 ? <p className="alert bad">Só há {stockText(has, item)} em {name(from)}.</p> : <p className="total small">Fica em {name(from)} <strong>{stockText(after, item)}</strong></p>)}
    {qty !== "" && after >= 0 && type === "transferencia" && dest && <p className="total small">Fica em {name(dest)} <strong>{stockText(cents(at(dest) + q), item)}</strong></p>}
    <Field label={type === "perda" || type === "ajuste" ? "Motivo" : "Observação"}><input name="notes" required={type === "perda" || type === "ajuste"} /></Field></Drawer>;
}

function Places({ places, onClose }: { places: StockLocation[]; onClose: () => void }) {
  const { store, save } = useApp();
  return <Drawer title="Locais de estoque" sub="Onde ficam os insumos e os bens da clínica" submit="Adicionar local" onClose={onClose} onSubmit={(f) => save(() => store.insert("stock_locations", { name: text(f, "name"), kind: text(f, "kind") as StockLocation["kind"] }), "Local criado")}>
    <ul className="rows">{places.map((l) => <li key={l.id}><strong className="grow">{l.name}</strong><Tag>{l.kind === "almoxarifado" ? "Almoxarifado" : "Consultório"}</Tag></li>)}</ul>
    <div className="form"><Field label="Novo local"><input name="name" required placeholder="Consultório 3" /></Field><Field label="Tipo"><select name="kind"><option value="consultorio">Consultório</option><option value="almoxarifado">Almoxarifado</option></select></Field></div></Drawer>;
}
