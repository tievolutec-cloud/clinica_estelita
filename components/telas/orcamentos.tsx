"use client";

import { useState } from "react";
import { Plus, Printer, Trash2 } from "lucide-react";
import { addDays, date, isoDay, money } from "@/lib/format";
import { addMonths, can, cents, planPrice, splitInstallments, sum } from "@/lib/regras";
import { esc, printSheet } from "@/lib/imprimir";
import type { Budget, BudgetStatus } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, MoneyInput, Page, PatientPicker, Segmented, Stat, Tag, orNull } from "../ui";

export const BUDGET: Record<BudgetStatus, [string, "" | "ok" | "warn" | "bad" | "info"]> = { rascunho: ["Rascunho", ""], enviado: ["Aguardando resposta", "warn"], aprovado: ["Aprovado", "ok"], parcial: ["Aprovado em parte", "ok"], recusado: ["Recusado", "bad"], cancelado: ["Cancelado", ""] };
type Filter = "abertos" | "aprovados" | "perdidos";
const GROUP: Record<Filter, BudgetStatus[]> = { abertos: ["rascunho", "enviado"], aprovados: ["aprovado", "parcial"], perdidos: ["recusado", "cancelado"] };

export default function Orcamentos() {
  const { role } = useApp(), { patientName } = useIndex(), { rows, loading, error } = useRows("budgets", { eq: { origin: "orcamento" }, order: ["created_at", "desc"] });
  const [filter, setFilter] = useState<Filter>("abertos"), [creating, setCreating] = useState(false), [chosen, setChosen] = useState<Budget | null>(null);
  const month = isoDay().slice(0, 7), recent = rows.filter((b) => isoDay(new Date(b.created_at)) >= isoDay(addDays(new Date(), -90))), answered = recent.filter((b) => ["aprovado", "parcial", "recusado"].includes(b.status)), won = answered.filter((b) => b.approved_at);
  const list = rows.filter((b) => GROUP[filter].includes(b.status));
  return <Page title="Orçamentos" actions={can.frontDesk(role) && <button className="btn primary" onClick={() => setCreating(true)}><Plus size={16} />Novo orçamento</button>}>
    <div className="stats"><Stat label="Em aberto" value={money(sum(rows.filter((b) => GROUP.abertos.includes(b.status)).map((b) => b.total)))} note={`${rows.filter((b) => GROUP.abertos.includes(b.status)).length} orçamentos`} />
      <Stat label="Aprovados neste mês" value={rows.filter((b) => b.approved_at && isoDay(new Date(b.approved_at)).startsWith(month)).length} />
      <Stat label="Aprovação em 90 dias" value={answered.length ? `${Math.round((won.length / answered.length) * 100)}%` : "–"} note={answered.length ? `${won.length} de ${answered.length} respondidos` : "Nenhum respondido"} /></div>
    <Segmented label="Situação" value={filter} onChange={setFilter} options={[["abertos", "Em aberto"], ["aprovados", "Aprovados"], ["perdidos", "Não fechados"]]} />
    <Failed error={error} />{loading ? <Loading /> : <Card>{list.length ? <ul className="rows">{list.map((b) => <li key={b.id}><button className="row-btn" onClick={() => setChosen(b)}><div className="grow"><strong>{patientName(b.patient_id)}</strong><small>Nº {b.number} · {date(b.created_at)}{b.valid_until && !b.approved_at ? ` · vale até ${date(b.valid_until)}` : ""}</small></div><Tag tone={BUDGET[b.status][1]}>{BUDGET[b.status][0]}</Tag><b className="amount">{money(b.total)}</b></button></li>)}</ul> : <Empty title="Nenhum orçamento aqui" />}</Card>}
    {creating && <BudgetForm onClose={() => setCreating(false)} />}{chosen && <BudgetDetail id={chosen.id} onClose={() => setChosen(null)} />}
  </Page>;
}

type Line = { procedure_id: string | null; description: string; tooth_number: number | null; surface: string | null; quantity: number; unit_price: number };
export function BudgetForm({ patient, budget, onClose }: { patient?: string; budget?: Budget; onClose: () => void }) {
  const items = useRows("budget_items", budget ? { eq: { budget_id: budget.id }, order: ["created_at", "asc"] } : null);
  if (budget && items.loading) return null;
  return <BudgetEditor patient={patient ?? budget?.patient_id} budget={budget} initial={items.rows.map(({ procedure_id, description, tooth_number, surface, quantity, unit_price }) => ({ procedure_id, description, tooth_number, surface, quantity, unit_price }))} onClose={onClose} />;
}
function BudgetEditor({ patient, budget, initial, onClose }: { patient?: string; budget?: Budget; initial: Line[]; onClose: () => void }) {
  const { store, save } = useApp(), { providers } = useIndex(), procedures = useRows("procedures", { eq: { active: true }, order: ["name", "asc"] }).rows;
  const [who, setWho] = useState(patient ?? null), [lines, setLines] = useState(initial), [discount, setDiscount] = useState(budget?.discount ?? 0);
  // Associado em dia: o orçamento já sai com o preço do plano dele.
  const mine = useRows("patient_plans", who ? { eq: { patient_id: who, kind: "proprio" } } : null).rows.find((m) => !m.blocked), plan = useRows("health_plans", mine ? { eq: { id: mine.plan_id } } : null).rows[0], prices = useRows("plan_prices", mine ? { eq: { plan_id: mine.plan_id } } : null).rows, price = (p: { id: string; price: number }) => planPrice(p, plan, prices).patient;
  const gross = sum(lines.map((l) => cents(l.quantity * l.unit_price)));
  const edit = (i: number, patch: Partial<Line>) => setLines(lines.map((l, x) => (x === i ? { ...l, ...patch } : l)));
  return <Drawer title={budget ? `Orçamento nº ${budget.number}` : "Novo orçamento"} size="large" submit="Salvar orçamento" disabled={!who || !lines.length || discount > gross} onClose={onClose}
    onSubmit={(f) => save(() => store.rpc("save_budget", { p_budget: budget?.id ?? null, p_patient: who!, p_provider: orNull(f, "provider"), p_discount: discount, p_valid_until: orNull(f, "valid"), p_notes: orNull(f, "notes"), p_items: lines }), "Orçamento salvo")}>
    {!budget && <div className="field"><span>Paciente</span><PatientPicker value={who} onChange={setWho} autoFocus={!who} /></div>}
    <div className="field"><span>Procedimentos</span>{lines.map((l, i) => <div className="line" key={i}><div className="line-top"><strong>{l.description}</strong><button type="button" className="icon" aria-label={`Remover ${l.description}`} onClick={() => setLines(lines.filter((_, x) => x !== i))}><Trash2 size={16} /></button></div>
      <div className="line-fields"><label>Dente<input inputMode="numeric" value={l.tooth_number ?? ""} placeholder="–" onChange={(e) => edit(i, { tooth_number: Number(e.target.value.replace(/\D/g, "").slice(0, 2)) || null })} /></label><label>Qtd.<input type="number" min={1} max={99} value={l.quantity} onChange={(e) => edit(i, { quantity: Math.max(1, Math.floor(Number(e.target.value))) })} /></label><label>Valor<MoneyInput value={l.unit_price} onChange={(unit_price) => edit(i, { unit_price })} /></label></div></div>)}
      <select aria-label="Adicionar procedimento" value="" onChange={(e) => { const p = procedures.find((x) => x.id === e.target.value); if (p) setLines([...lines, { procedure_id: p.id, description: p.name, tooth_number: null, surface: null, quantity: 1, unit_price: price(p) }]); }}><option value="">Adicionar procedimento…</option>{procedures.map((p) => <option key={p.id} value={p.id}>{p.name} ({money(price(p))})</option>)}</select>{plan && <small>Preços de associado, {plan.name}.</small>}</div>
    <div className="form"><Field label="Profissional"><select name="provider" defaultValue={budget?.provider_id ?? ""}><option value="">A definir</option>{providers.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Vale até"><input type="date" name="valid" defaultValue={budget?.valid_until ?? isoDay(addDays(new Date(), 30))} /></Field><Field label="Desconto"><MoneyInput value={discount} onChange={setDiscount} /></Field><Field label="Observação" wide><textarea name="notes" rows={2} defaultValue={budget?.notes ?? ""} /></Field></div>
    <p className="total">Total <strong>{money(gross - discount)}</strong></p></Drawer>;
}

export function BudgetDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { store, save, attempt, role } = useApp(), { patientName, provider } = useIndex(), b = useRows("budgets", { eq: { id } }).rows[0], items = useRows("budget_items", { eq: { budget_id: id }, order: ["created_at", "asc"] }).rows, clinic = useRows("clinics").rows[0];
  const [mode, setMode] = useState<"" | "editar" | "aprovar">(""), [done, setDone] = useState<string | null>(null);
  if (!b) return null;
  if (mode === "editar") return <BudgetForm budget={b} onClose={() => setMode("")} />;
  if (mode === "aprovar") return <Approve budget={b} onClose={onClose} onBack={() => setMode("")} />;
  if (done) return <Drawer title="Concluir procedimento" sub={items.find((i) => i.id === done)?.description} submit="Concluir" onClose={() => setDone(null)} onSubmit={(f) => save(() => store.rpc("complete_item", { p_item: done, p_provider: b.provider_id, p_note: orNull(f, "note") }), "Procedimento concluído")}><Field label="Evolução para o prontuário"><textarea name="note" rows={5} autoFocus placeholder="O que foi feito, materiais e orientações" /></Field></Drawer>;
  const status = (s: BudgetStatus) => attempt(() => store.update("budgets", b.id, { status: s }), "Orçamento atualizado");
  const print = () => clinic && printSheet(clinic, b.origin === "atendimento" ? `Atendimento de ${date(b.created_at)}` : `Orçamento nº ${b.number}`, `<p>Paciente: ${esc(patientName(b.patient_id))}${provider(b.provider_id) ? `\nProfissional: ${esc(provider(b.provider_id)!.name)}` : ""}\nData: ${date(b.created_at)}${b.valid_until ? `\nVálido até ${date(b.valid_until)}` : ""}</p><table><tr><th>Procedimento<th>Dente<th class=r>Qtd.<th class=r>Valor</tr>${items.map((i) => `<tr><td>${esc(i.description)}<td>${i.tooth_number ?? ""}<td class=r>${i.quantity}<td class=r>${money(i.total)}</tr>`).join("")}${b.discount ? `<tr><td colspan=3>Desconto<td class=r>− ${money(b.discount)}</tr>` : ""}<tr><th colspan=3>Total<th class=r>${money(b.total)}</tr></table>${b.notes ? `<p></p><p>${esc(b.notes)}</p>` : ""}<div class=sign>Paciente ou responsável</div>`);
  const open = !b.approved_at, front = can.frontDesk(role);
  return <Drawer title={patientName(b.patient_id)} sub={b.origin === "atendimento" ? `Atendimento de ${date(b.created_at)}` : `Orçamento nº ${b.number} de ${date(b.created_at)}`} size="large" onClose={onClose} extra={<><button type="button" className="btn" onClick={print}><Printer size={16} />Imprimir</button>{open && front && <button type="button" className="btn" onClick={() => setMode("editar")}>Editar</button>}{open && (role === "admin" || role === "recepcao") && <button type="button" className="btn primary" onClick={() => setMode("aprovar")}>Aprovar</button>}</>}>
    <div className="inline"><Tag tone={BUDGET[b.status][1]}>{BUDGET[b.status][0]}</Tag>{open && front && <>{b.status !== "enviado" && <button type="button" className="link" onClick={() => status("enviado")}>Marcar como entregue ao paciente</button>}{b.status !== "recusado" && <button type="button" className="link" onClick={() => status("recusado")}>Paciente recusou</button>}</>}</div>
    <ul className="rows">{items.map((i) => <li key={i.id}><div className="grow"><strong>{i.description}</strong><small>{[i.tooth_number && `Dente ${i.tooth_number}`, i.quantity > 1 && `${i.quantity} unidades`, i.done_at && `Feito em ${date(i.done_at)}`].filter(Boolean).join(" · ")}</small></div>{!open && (i.done_at ? <Tag tone="ok">Feito</Tag> : !i.approved ? <Tag>Não aprovado</Tag> : can.clinical(role) ? <button type="button" className="btn small" onClick={() => setDone(i.id)}>Concluir</button> : <Tag tone="info">A fazer</Tag>)}<b className="amount">{money(i.total)}</b></li>)}</ul>
    {b.discount > 0 && <p className="total small">Desconto <span>− {money(b.discount)}</span></p>}<p className="total">Total <strong>{money(b.total)}</strong></p>{b.notes && <p className="muted">{b.notes}</p>}</Drawer>;
}

function Approve({ budget: b, onClose, onBack }: { budget: Budget; onClose: () => void; onBack: () => void }) {
  const { store, save } = useApp(), items = useRows("budget_items", { eq: { budget_id: b.id }, order: ["created_at", "asc"] }).rows;
  const [skip, setSkip] = useState<string[]>([]), [down, setDown] = useState(0), [count, setCount] = useState(1), [first, setFirst] = useState(isoDay());
  const chosen = items.filter((i) => !skip.includes(i.id)), gross = sum(items.map((i) => i.total)), sel = sum(chosen.map((i) => i.total)), total = gross ? cents(sel - cents((b.discount * sel) / gross)) : 0, parts = splitInstallments(Math.max(0, cents(total - down)), count);
  return <Drawer title="Aprovar orçamento" sub="Isto cria as parcelas a receber do paciente" submit="Aprovar" disabled={!chosen.length || down > total} onClose={onBack} onSubmit={async () => { await save(() => store.rpc("approve_budget", { p_budget: b.id, p_items: chosen.map((i) => i.id), p_down: down, p_installments: count, p_first_due: first }), "Orçamento aprovado"); onClose(); }}>
    <fieldset className="choices"><legend>O que o paciente aprovou</legend>{items.map((i) => <label key={i.id}><input type="checkbox" checked={!skip.includes(i.id)} onChange={() => setSkip(skip.includes(i.id) ? skip.filter((x) => x !== i.id) : [...skip, i.id])} /><span className="grow"><strong>{i.description}</strong>{i.tooth_number && <small>Dente {i.tooth_number}</small>}</span><b>{money(i.total)}</b></label>)}</fieldset>
    <div className="form"><Field label="Entrada hoje"><MoneyInput value={down} onChange={setDown} /></Field><Field label="Parcelas"><select value={count} onChange={(e) => setCount(Number(e.target.value))}>{Array.from({ length: 24 }, (_, i) => <option key={i} value={i + 1}>{i + 1}x</option>)}</select></Field><Field label="Primeiro vencimento"><input type="date" required value={first} onChange={(e) => e.target.value && setFirst(e.target.value)} /></Field></div>
    <p className="total">Total aprovado <strong>{money(total)}</strong></p>
    {total - down > 0 && <p className="muted">{count === 1 ? `Uma parcela de ${money(parts[0])} em ${date(first)}.` : `${count} parcelas de ${money(parts[parts.length - 1])}${parts[0] !== parts[parts.length - 1] ? ` (as primeiras de ${money(parts[0])})` : ""}, de ${date(first)} a ${date(addMonths(first, count - 1))}.`}</p>}</Drawer>;
}
