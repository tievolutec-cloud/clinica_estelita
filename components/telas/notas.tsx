"use client";

import { useState } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { cpf, date, isoDay, money } from "@/lib/format";
import { sum } from "@/lib/regras";
import type { Invoice } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Page, Segmented, Stat, Tag, orNull, text } from "../ui";
import { Switch, useClinic } from "./cartoes";

const EMISSOR = "https://www.nfse.gov.br/EmissorNacional", CONSULTA = "https://www.nfse.gov.br/ConsultaPublica";
const STATUS: Record<Invoice["status"], [string, "" | "ok" | "warn" | "bad"]> = { pendente: ["A emitir", "warn"], emitida: ["Emitida", "ok"], cancelada: ["Cancelada", ""], dispensada: ["Sem nota", ""] };

export default function Notas() {
  const { can, attempt, store } = useApp(), { patientName } = useIndex(), { rows, loading, error } = useRows("invoices", { order: ["created_at", "desc"] }), [view, setView] = useState<"pendente" | "emitida" | "outras">("pendente"), [pick, setPick] = useState<Invoice | null>(null);
  const month = isoDay().slice(0, 7), pays = useRows("payments", { eq: { invoice_id: null, reversed_at: null }, order: ["paid_at", "desc"], limit: 100 }).rows, write = can("notas.editar");
  const pending = rows.filter((n) => n.status === "pendente"), fix = rows.filter((n) => n.must_cancel), done = rows.filter((n) => n.status === "emitida" && n.issued_on?.startsWith(month)), who = (n: Invoice) => n.payer_name ?? patientName(n.patient_id);
  const list = view === "outras" ? rows.filter((n) => n.status === "cancelada" || n.status === "dispensada") : rows.filter((n) => n.status === view);
  const Row = ({ n }: { n: Invoice }) => <li><button className="row-btn" onClick={() => setPick(n)}><div className="grow"><strong>{who(n)}</strong><small>{n.description}</small><small>{n.status === "emitida" ? `Nota ${n.number}, ${date(n.issued_on)}` : `Recebido em ${date(n.created_at)}`}{n.reason ? ` · ${n.reason}` : ""}</small></div><Tag tone={n.must_cancel ? "bad" : STATUS[n.status][1]}>{n.must_cancel ? "Falta cancelar" : STATUS[n.status][0]}</Tag><b className="amount">{money(n.amount)}</b></button></li>;
  return <Page title="Notas fiscais" sub="Uma nota para cada recebimento"><div className="stats"><Stat label="A emitir" value={pending.length} note={money(sum(pending.map((n) => n.amount)))} tone={pending.length ? "now" : ""} /><Stat label="Emitidas neste mês" value={done.length} note={money(sum(done.map((n) => n.amount)))} /><Stat label="Falta cancelar" value={fix.length} note="Recebimento estornado depois da nota" tone={fix.length ? "hot" : ""} /></div>
    <Failed error={error} />{fix.length > 0 && <Card title="Cancelar no emissor"><ul className="rows">{fix.map((n) => <Row key={n.id} n={n} />)}</ul></Card>}
    <Segmented label="Situação" value={view} onChange={setView} options={[["pendente", "A emitir"], ["emitida", "Emitidas"], ["outras", "Canceladas e sem nota"]]} />
    <Card>{loading ? <Loading /> : list.length ? <ul className="rows">{list.slice(0, 200).map((n) => <Row key={n.id} n={n} />)}</ul> : <Empty title={view === "pendente" ? "Nenhuma nota a emitir" : "Nada aqui"} />}</Card>
    {view === "pendente" && pays.length > 0 && <Card title="Recebimentos sem nota"><ul className="rows">{pays.map((p) => <li key={p.id}><div className="grow"><strong>{patientName(p.patient_id)}</strong><small>{p.notes || "Recebimento"} · {date(p.paid_at)}</small></div><b className="amount">{money(p.amount)}</b>{write && <button className="btn small" onClick={() => attempt(() => store.rpc("request_invoice", { p_payment: p.id }), "Nota incluída na lista")}>Incluir</button>}</li>)}</ul></Card>}
    {pick && <InvoiceDrawer n={pick} who={who(pick)} onClose={() => setPick(null)} />}</Page>;
}
function InvoiceDrawer({ n, who, onClose }: { n: Invoice; who: string; onClose: () => void }) {
  const { store, save, notify, can } = useApp(), { patient } = useIndex(), c = useClinic(), [mode, setMode] = useState<"" | "motivo">(""), p = patient(n.patient_id), f = c?.fiscal ?? {}, doc = n.payer_document ?? (p?.cpf ? cpf(p.cpf) : ""), a = p?.address ?? {}, pending = n.status === "pendente", act = pending ? "dispensar" : "cancelar";
  const data = ([["Quem recebe a nota", who], ["CPF ou CNPJ", doc], ["E-mail", p?.email ?? ""], ["Endereço", [a.rua, a.numero, a.bairro, a.cidade, a.uf, a.cep].filter(Boolean).join(", ")], ["Código do serviço", f.servico ?? ""], ["Descrição", [f.descricao, n.description].filter(Boolean).join(": ")], ["Valor", n.amount.toFixed(2).replace(".", ",")], ["ISS (%)", f.iss ?? ""]] as const).filter(([k, v]) => v || k === "CPF ou CNPJ" || k === "Código do serviço");
  const copy = (v: string) => navigator.clipboard.writeText(v).then(() => notify("Copiado"), () => notify("Não foi possível copiar.", true));
  if (mode) return <Drawer key="motivo" title={pending ? "Não emitir nota" : "Registrar cancelamento"} sub={`${who}, ${money(n.amount)}`} submit="Confirmar" danger onClose={() => setMode("")} onSubmit={async (x) => { await save(() => store.rpc("invoice_action", { p_invoice: n.id, p_action: act, p_number: null, p_key: null, p_date: null, p_reason: text(x, "reason") }), "Situação atualizada"); onClose(); }}><p>{pending ? "Use só quando a nota não for devida ou já existir outra. Na dúvida, fale com o contador." : "Cancele primeiro no emissor. Isto só registra aqui que a nota foi cancelada."}</p><Field label="Motivo"><textarea name="reason" required rows={3} autoFocus /></Field></Drawer>;
  const write = can("notas.editar"), rows = <dl className="copy">{data.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v ? "" : "red"}>{v || "Falta cadastrar"}</dd>{v && <button type="button" className="icon" aria-label={`Copiar ${k}`} onClick={() => copy(v)}><Copy size={16} /></button>}</div>)}</dl>;
  if (pending && write) return <Drawer key="emitir" title="Emitir nota" sub={`${who}, ${money(n.amount)}`} size="large" submit="Registrar nota emitida" onClose={onClose} extra={<button type="button" className="btn" onClick={() => setMode("motivo")}>Não emitir</button>} onSubmit={(x) => save(() => store.rpc("invoice_action", { p_invoice: n.id, p_action: "emitir", p_number: text(x, "number"), p_key: orNull(x, "key"), p_date: text(x, "date"), p_reason: null }), "Nota registrada")}>
    <h3>1. Emita no portal do governo</h3><p className="muted">Copie os dados e cole no Emissor Nacional.</p>{rows}<a className="btn" href={EMISSOR} target="_blank" rel="noreferrer"><ExternalLink size={16} />Abrir o Emissor Nacional</a>
    <h3>2. Guarde o número aqui</h3><div className="form"><Field label="Número da nota"><input name="number" required inputMode="numeric" /></Field><Field label="Data"><input type="date" name="date" required defaultValue={isoDay()} max={isoDay()} /></Field><Field label="Chave de acesso (opcional)" wide hint="São 50 números. Serve para consultar a nota depois."><input name="key" inputMode="numeric" /></Field></div></Drawer>;
  return <Drawer key="ver" title={n.status === "emitida" ? `Nota ${n.number}` : STATUS[n.status][0]} sub={`${who}, ${money(n.amount)}`} onClose={onClose} extra={n.status === "emitida" && write && <button type="button" className="btn" onClick={() => setMode("motivo")}>Registrar cancelamento</button>}>
    {n.must_cancel && <p className="alert bad">O recebimento foi estornado. Cancele a nota no emissor e registre aqui.</p>}{n.issued_on && <p>Emitida em {date(n.issued_on)}.</p>}{n.reason && <p>{n.reason}</p>}{rows}
    {n.access_key && <><p className="muted">Chave: {n.access_key}</p><div className="inline"><button type="button" className="btn small" onClick={() => copy(n.access_key!)}><Copy size={15} />Copiar chave</button><a className="btn small" href={CONSULTA} target="_blank" rel="noreferrer"><ExternalLink size={15} />Consultar nota</a></div></>}</Drawer>;
}

export function DadosFiscais() {
  const { store, attempt } = useApp(), c = useClinic();
  if (!c) return null;
  const f = c.fiscal ?? {};
  return <Card title="Nota fiscal"><Switch name="use_invoices" label="Usar notas fiscais" hint="Mostra a tela de notas no menu." />{c.use_invoices && <><Switch name="invoice_auto" label="Criar a nota em todo recebimento" hint="Desligado, a recepção escolhe os recebimentos que vão para a lista. Combine com o contador." />
    <form className="form narrow" onSubmit={(e) => { e.preventDefault(); const x = new FormData(e.currentTarget); void attempt(() => store.update("clinics", c.id, { fiscal: { regime: text(x, "regime"), inscricao: text(x, "inscricao"), servico: text(x, "servico"), iss: text(x, "iss"), descricao: text(x, "descricao") } }), "Dados salvos"); }}>
      <Field label="Regime de imposto" wide><select name="regime" defaultValue={f.regime ?? ""}><option value="">A confirmar com o contador</option><option>Simples Nacional</option><option>Lucro Presumido</option><option>Lucro Real</option></select></Field>
      <Field label="Inscrição municipal"><input name="inscricao" defaultValue={f.inscricao} /></Field><Field label="Código do serviço"><input name="servico" defaultValue={f.servico} /></Field><Field label="ISS (%)"><input name="iss" inputMode="decimal" defaultValue={f.iss} /></Field><Field label="Texto antes da descrição"><input name="descricao" defaultValue={f.descricao} placeholder="Ex.: Serviços odontológicos" /></Field><button className="btn primary">Salvar</button></form><p className="muted">Quem define o código e o imposto é o contador. O sistema não calcula imposto.</p></>}</Card>;
}
