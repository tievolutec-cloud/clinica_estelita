"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { addDays, date, dateTime, isoDay } from "@/lib/format";
import { can } from "@/lib/regras";
import type { StockItem } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Page, Segmented, Tag, orNull, text } from "../ui";

export default function Estoque() {
  const { role } = useApp(), { rows, loading, error } = useRows("stock_items", { eq: { active: true }, order: ["name", "asc"] }), [only, setOnly] = useState<"todos" | "baixo">("todos"), [form, setForm] = useState<StockItem | null | undefined>(undefined), [move, setMove] = useState<StockItem | null>(null);
  const write = can.frontDesk(role), soon = isoDay(addDays(new Date(), 30)), low = rows.filter((s) => s.quantity <= s.min_quantity), list = only === "baixo" ? low : rows;
  return <Page title="Estoque" sub={low.length ? `${low.length} itens no mínimo ou abaixo` : "Nenhum item abaixo do mínimo"} actions={write && <button className="btn primary" onClick={() => setForm(null)}><Plus size={16} />Novo item</button>}>
    <Segmented label="Filtro" value={only} onChange={setOnly} options={[["todos", "Todos"], ["baixo", `Repor (${low.length})`]]} /><Failed error={error} />
    <Card>{loading ? <Loading /> : list.length ? <ul className="rows">{list.map((s) => <li key={s.id}><button className="grow plain" onClick={() => setForm(s)}><strong>{s.name}</strong><small>{[s.category, `mínimo ${s.min_quantity}`, s.expires_at && `validade ${date(s.expires_at)}`].filter(Boolean).join(" · ")}</small></button>{s.expires_at && s.expires_at <= soon && <Tag tone={s.expires_at < isoDay() ? "bad" : "warn"}>{s.expires_at < isoDay() ? "Vencido" : "Vence logo"}</Tag>}{s.quantity <= s.min_quantity && <Tag tone="bad">Repor</Tag>}<b className="amount">{s.quantity} {s.unit}</b>{write && <button className="btn small" onClick={() => setMove(s)}>Movimentar</button>}</li>)}</ul> : <Empty title="Nenhum item aqui" />}</Card>
    {form !== undefined && <ItemForm item={form} readOnly={!write} onClose={() => setForm(undefined)} />}{move && <MoveForm item={move} onClose={() => setMove(null)} />}</Page>;
}
function ItemForm({ item, readOnly, onClose }: { item: StockItem | null; readOnly: boolean; onClose: () => void }) {
  const { store, save } = useApp(), moves = useRows("stock_movements", item ? { eq: { stock_item_id: item.id }, order: ["created_at", "desc"], limit: 15 } : null).rows;
  return <Drawer title={item ? item.name : "Novo item"} onClose={onClose} onSubmit={readOnly ? undefined : (f) => save(async () => {
    const row = { name: text(f, "name"), category: orNull(f, "category"), unit: text(f, "unit"), min_quantity: Number(text(f, "min")), expires_at: orNull(f, "exp") };
    if (item) return store.update("stock_items", item.id, row);
    const made = await store.insert("stock_items", row), q = Number(text(f, "qty"));
    if (q > 0) await store.rpc("stock_move", { p_item: made.id, p_type: "entrada", p_quantity: q, p_notes: "Quantidade inicial" });
  }, "Item salvo")}><div className="form"><Field label="Nome" wide><input name="name" required defaultValue={item?.name} /></Field><Field label="Categoria"><input name="category" defaultValue={item?.category ?? ""} /></Field><Field label="Unidade"><input name="unit" required defaultValue={item?.unit ?? "un"} /></Field>{!item && <Field label="Quantidade atual"><input type="number" name="qty" min={0} step="any" defaultValue={0} /></Field>}<Field label="Avisar quando chegar a"><input type="number" name="min" min={0} step="any" defaultValue={item?.min_quantity ?? 0} /></Field><Field label="Validade"><input type="date" name="exp" defaultValue={item?.expires_at ?? ""} /></Field></div>
    {moves.length > 0 && <><h3>Movimentações</h3><ul className="rows">{moves.map((m) => <li key={m.id}><div className="grow"><strong>{({ entrada: "Entrada", saida: "Saída", ajuste: "Contagem" })[m.movement_type]}</strong><small>{dateTime(m.created_at)}{m.notes ? ` · ${m.notes}` : ""}</small></div><b className="amount">{m.quantity}</b></li>)}</ul></>}</Drawer>;
}
function MoveForm({ item, onClose }: { item: StockItem; onClose: () => void }) {
  const { store, save } = useApp(), [type, setType] = useState<"saida" | "entrada" | "ajuste">("saida");
  return <Drawer title={item.name} sub={`Há ${item.quantity} ${item.unit}`} submit="Registrar" onClose={onClose} onSubmit={(f) => save(() => store.rpc("stock_move", { p_item: item.id, p_type: type, p_quantity: Number(text(f, "qty")), p_notes: orNull(f, "notes") }), "Estoque atualizado")}><Segmented label="Tipo" value={type} onChange={setType} options={[["saida", "Saída"], ["entrada", "Entrada"], ["ajuste", "Contagem"]]} /><Field label={type === "ajuste" ? "Quantidade contada agora" : "Quantidade"}><input type="number" name="qty" min={0} step="any" required autoFocus /></Field><Field label="Observação"><input name="notes" /></Field></Drawer>;
}
