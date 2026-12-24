"use client";

import { PatientPlanCard } from "./convenios";
import { useMemo, useState } from "react";
import { ArrowLeft, MessageCircle, Plus, Printer } from "lucide-react";
import { age, cpf, date, dateTime, digits, firstName, initials, isoDay, money, phone, time, validCpf, whatsapp } from "@/lib/format";
import { finStatus, methodLabel, open, sum } from "@/lib/regras";
import { esc, printSheet } from "@/lib/imprimir";
import type { Patient } from "@/lib/types";
import type { Permission } from "@/lib/permissoes";
import { useApp, useIndex, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Page, Segmented, Stat, Tag, orNull, searchPatients, text } from "../ui";
import { AppointmentForm, STATUS } from "./agenda";
import { BUDGET, BudgetDetail, BudgetForm } from "./orcamentos";
import { Receive, Reverse } from "./caixa";
import { PatientProsthetics } from "./proteses";
import { Imagens } from "./imagens";
import { LaunchForm } from "./atendimento";
import { Odontograma } from "./odontograma";

export default function Pacientes() { const { path } = useApp(); return path[1] ? <Ficha id={path[1]} tab={path[2]} /> : <Lista />; }

function Lista() {
  const { can, go } = useApp(), { patients, loading } = useIndex(), [q, setQ] = useState(""), [show, setShow] = useState<"ativos" | "inativos">("ativos"), [adding, setAdding] = useState(false), [max, setMax] = useState(60);
  const found = useMemo(() => searchPatients(patients.filter((p) => p.active === (show === "ativos")), q), [patients, q, show]);
  return <Page title="Pacientes" sub={`${patients.filter((p) => p.active).length} ativos`} actions={can("pacientes.editar") && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} />Novo paciente</button>}>
    <div className="toolbar"><input className="filter" aria-label="Filtrar pacientes" placeholder="Filtrar por nome, CPF ou telefone" value={q} onChange={(e) => setQ(e.target.value)} /><Segmented label="Situação" value={show} onChange={setShow} options={[["ativos", "Ativos"], ["inativos", "Inativos"]]} /></div>
    <Card>{loading ? <Loading /> : found.length ? <><ul className="rows">{found.slice(0, max).map((p) => <li key={p.id}><button className="row-btn" onClick={() => go(`pacientes/${p.id}`)}><span className="avatar soft" aria-hidden="true">{initials(p.full_name)}</span><div className="grow"><strong>{p.full_name}</strong><small>{[age(p.birth_date) !== null && `${age(p.birth_date)} anos`, phone(p.whatsapp || p.phone)].filter(Boolean).join(" · ")}</small></div>{p.alert && <Tag tone="bad">{p.alert}</Tag>}</button></li>)}</ul>{found.length > max && <button className="btn" onClick={() => setMax(max + 100)}>Mostrar mais</button>}</> : <Empty title="Nenhum paciente encontrado" text={q ? "Confira a grafia ou busque pelo telefone." : undefined} />}</Card>
    {adding && <PatientForm onClose={() => setAdding(false)} onSaved={(id) => go(`pacientes/${id}`)} />}</Page>;
}

function PatientForm({ patient: p, onClose, onSaved }: { patient?: Patient; onClose: () => void; onSaved?: (id: string) => void }) {
  const { store, save } = useApp(), { patients } = useIndex(), use = useRows("clinics").rows[0]?.use_plans, firms = useRows("health_plans", { eq: { kind: "empresa" }, order: ["name", "asc"] }).rows.filter((x) => x.active || x.id === p?.plan_id);
  return <Drawer title={p ? "Editar cadastro" : "Novo paciente"} onClose={onClose} onSubmit={async (f) => {
    const doc = digits(text(f, "cpf"));
    if (doc && !validCpf(doc)) throw new Error("Este CPF não é válido. Confira os números.");
    const same = doc && patients.find((x) => x.id !== p?.id && digits(x.cpf || "") === doc);
    if (same) throw new Error(`Este CPF já está no cadastro de ${same.full_name}.`);
    const row = { full_name: text(f, "full_name"), cpf: doc || null, birth_date: orNull(f, "birth_date"), whatsapp: orNull(f, "whatsapp"), phone: orNull(f, "phone") || orNull(f, "whatsapp"), email: orNull(f, "email"), guardian_name: orNull(f, "guardian_name"), alert: orNull(f, "alert"), notes: orNull(f, "notes"), active: f.get("active") === "on" || !p, ...(use && firms.length ? { plan_id: orNull(f, "plan"), plan_card: orNull(f, "card"), plan_valid_until: orNull(f, "valid") } : {}),
      address: { rua: text(f, "rua"), numero: text(f, "numero"), bairro: text(f, "bairro"), cidade: text(f, "cidade"), uf: text(f, "uf"), cep: text(f, "cep") } };
    const out = await save(async () => { if (p) { await store.update("patients", p.id, row); return p.id; } return (await store.insert("patients", row)).id; }, "Cadastro salvo");
    onSaved?.(out);
  }}><div className="form"><Field label="Nome completo" wide><input name="full_name" required minLength={3} defaultValue={p?.full_name} autoFocus /></Field>
    <Field label="Nascimento"><input type="date" name="birth_date" max={isoDay()} defaultValue={p?.birth_date ?? ""} /></Field><Field label="CPF"><input name="cpf" inputMode="numeric" defaultValue={p?.cpf ? cpf(p.cpf) : ""} /></Field>
    <Field label="WhatsApp"><input name="whatsapp" inputMode="tel" defaultValue={p?.whatsapp ?? ""} /></Field><Field label="Outro telefone"><input name="phone" inputMode="tel" defaultValue={p?.phone ?? ""} /></Field><Field label="E-mail" wide><input type="email" name="email" defaultValue={p?.email ?? ""} /></Field>
    <Field label="Responsável, se for menor" wide><input name="guardian_name" defaultValue={p?.guardian_name ?? ""} /></Field><Field label="Alerta para a equipe" wide hint="Aparece em vermelho na agenda e na ficha. Ex.: alergia a anestésico."><input name="alert" defaultValue={p?.alert ?? ""} /></Field>
    <Field label="Rua" wide><input name="rua" defaultValue={p?.address?.rua} /></Field><Field label="Número"><input name="numero" defaultValue={p?.address?.numero} /></Field><Field label="Bairro"><input name="bairro" defaultValue={p?.address?.bairro} /></Field><Field label="Cidade"><input name="cidade" defaultValue={p?.address?.cidade ?? "Terra Alta"} /></Field><Field label="UF"><input name="uf" maxLength={2} defaultValue={p?.address?.uf ?? "PA"} /></Field><Field label="CEP"><input name="cep" inputMode="numeric" defaultValue={p?.address?.cep} /></Field>
    {use && firms.length > 0 && <><Field label="Convênio de empresa" wide><select key={firms.length} name="plan" defaultValue={p?.plan_id ?? ""}><option value="">Nenhum</option>{firms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="Número da carteirinha"><input name="card" defaultValue={p?.plan_card ?? ""} /></Field><Field label="Validade"><input type="date" name="valid" defaultValue={p?.plan_valid_until ?? ""} /></Field></>}
    <Field label="Observações" wide><textarea name="notes" rows={2} defaultValue={p?.notes ?? ""} /></Field>{p && <label className="check wide"><input type="checkbox" name="active" defaultChecked={p.active} />Cadastro ativo</label>}</div></Drawer>;
}

const TABS = [["resumo", "Resumo"], ["odontograma", "Odontograma"], ["evolucoes", "Evoluções"], ["imagens", "Imagens"], ["anamnese", "Anamnese"], ["orcamentos", "Orçamentos"], ["financeiro", "Financeiro"], ["documentos", "Documentos"]] as const;
type Tab = (typeof TABS)[number][0];
const NEEDS: Partial<Record<Tab, Permission>> = { odontograma: "prontuario.ver", evolucoes: "prontuario.ver", imagens: "prontuario.ver", anamnese: "prontuario.ver", documentos: "prontuario.ver", orcamentos: "orcamentos.ver", financeiro: "caixa.ver" };

function Ficha({ id, tab: raw }: { id: string; tab?: string }) {
  const { can, go } = useApp(), { patient, loading } = useIndex(), p = patient(id), [editing, setEditing] = useState(false), [booking, setBooking] = useState(false), [launch, setLaunch] = useState(false);
  if (!p) return loading ? <Loading /> : <Empty title="Paciente não encontrado" action={<button className="btn" onClick={() => go("pacientes")}>Ver pacientes</button>} />;
  const tabs = TABS.filter(([t]) => !NEEDS[t] || can(NEEDS[t])), tab = (tabs.find(([t]) => t === raw)?.[0] ?? "resumo") as Tab, wa = whatsapp(p.whatsapp || p.phone, `Olá, ${firstName(p.full_name)}! Aqui é da Clínica Estelita.`);
  return <div className="page"><button className="link back" onClick={() => go("pacientes")}><ArrowLeft size={16} />Pacientes</button>
    <header className="page-head"><div><h1>{p.full_name}</h1><p>{[age(p.birth_date) !== null && `${age(p.birth_date)} anos`, phone(p.whatsapp || p.phone), p.guardian_name && `Responsável: ${p.guardian_name}`, !p.active && "Cadastro inativo"].filter(Boolean).join(" · ")}</p></div>
      <div className="actions">{wa && <a className="btn" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>}{can("pacientes.editar") && <button className="btn" onClick={() => setEditing(true)}>Editar</button>}{can("agenda.editar") && <button className={can("agenda.lancar") ? "btn" : "btn primary"} onClick={() => setBooking(true)}>Agendar</button>}{can("agenda.lancar") && <button className="btn primary" onClick={() => setLaunch(true)}>Lançar atendimento</button>}</div></header>
    {p.alert && <p className="alert bad"><strong>Atenção:</strong> {p.alert}</p>}
    <nav className="tabs" aria-label="Ficha">{tabs.map(([t, l]) => <button key={t} aria-current={t === tab ? "page" : undefined} onClick={() => go(`pacientes/${id}/${t}`)}>{l}</button>)}</nav>
    {tab === "resumo" && <Resumo p={p} />}{tab === "odontograma" && <Odontograma patientId={id} />}{tab === "evolucoes" && <Evolucoes id={id} />}{tab === "imagens" && <Imagens patientId={id} />}{tab === "anamnese" && <AnamneseTab p={p} />}{tab === "orcamentos" && <Orcs id={id} />}{tab === "financeiro" && <Fin id={id} />}{tab === "documentos" && <Docs p={p} />}
    {editing && <PatientForm patient={p} onClose={() => setEditing(false)} />}{launch && <LaunchForm patientId={id} onClose={() => setLaunch(false)} />}{booking && <AppointmentForm patient={id} onClose={() => setBooking(false)} />}</div>;
}

function Resumo({ p }: { p: Patient }) {
  const { sees } = useApp(), { provider } = useIndex(), appts = useRows("appointments", { eq: { patient_id: p.id }, order: ["starts_at", "desc"] }), budgets = useRows("budgets", { eq: { patient_id: p.id } }).rows, items = useRows("budget_items", budgets.length ? { in: { budget_id: budgets.map((b) => b.id) } } : null).rows;
  const [pick, setPick] = useState<(typeof appts.rows)[number] | null>(null), now = new Date().toISOString();
  const next = appts.rows.filter((a) => new Date(a.starts_at) > new Date(now) && a.status !== "cancelado").at(-1), todo = items.filter((i) => i.approved && !i.done_at), a = p.address || {};
  return <><div className="stats"><Stat label="Próximo atendimento" value={next ? `${date(next.starts_at)}` : "Nenhum"} note={next ? `${time(next.starts_at)}, ${next.procedure_name}` : "Sem horário marcado"} /><Stat label="Procedimentos a fazer" value={todo.length} note={todo.slice(0, 2).map((i) => i.description).join(", ") || "Nada pendente"} /><Stat label="Faltas" value={appts.rows.filter((x) => x.status === "faltou").length} note={`Em ${appts.rows.length} agendamentos`} /></div>
    <div className="cols"><Card title="Atendimentos">{appts.loading ? <Loading /> : appts.rows.length ? <ul className="rows">{appts.rows.slice(0, 20).map((x) => <li key={x.id}><button className="row-btn" onClick={() => setPick(x)}><div className="grow"><strong>{x.procedure_name}</strong><small>{dateTime(x.starts_at)}{provider(x.provider_id) ? ` · ${provider(x.provider_id)!.name}` : ""}</small></div><i className={`st ${x.status}`}>{STATUS[x.status]}</i></button></li>)}</ul> : <Empty title="Nenhum atendimento ainda" />}</Card>
      <div className="stack"><Card title="Cadastro"><dl className="data">{([["Nascimento", date(p.birth_date)], ["CPF", cpf(p.cpf)], ["Telefone", phone(p.phone)], ["E-mail", p.email || "–"], ["Endereço", [a.rua, a.numero, a.bairro, a.cidade, a.uf].filter(Boolean).join(", ") || "–"], ["Paciente desde", date(p.created_at)], ["Observações", p.notes || "–"]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Card><PatientPlanCard id={p.id} />{sees("proteses") && <PatientProsthetics id={p.id} />}</div></div>
    {pick && <AppointmentForm appointment={pick} onClose={() => setPick(null)} />}</>;
}
function Evolucoes({ id }: { id: string }) {
  const { store, save, can } = useApp(), { providers, provider } = useIndex(), { rows, loading, error } = useRows("medical_records", { eq: { patient_id: id }, order: ["created_at", "desc"] }), [adding, setAdding] = useState(false);
  return <Card title="Evoluções" action={can("prontuario.editar") && <button className="btn small" onClick={() => setAdding(true)}><Plus size={15} />Nova evolução</button>}><Failed error={error} />{loading ? <Loading /> : rows.length ? <ol className="timeline">{rows.map((r) => <li key={r.id}><small>{dateTime(r.created_at)}{provider(r.provider_id) ? ` · ${provider(r.provider_id)!.name}` : ""}</small><strong>{r.title}</strong>{r.procedure_name && <em>{r.procedure_name}</em>}<p>{r.content}</p></li>)}</ol> : <Empty title="Nenhuma evolução registrada" />}
    {adding && <Drawer title="Nova evolução" sub="Depois de salva, não pode ser alterada. Correções entram como novo registro." onClose={() => setAdding(false)} onSubmit={(f) => save(() => store.insert("medical_records", { patient_id: id, title: text(f, "title"), content: text(f, "content"), provider_id: orNull(f, "provider"), procedure_name: null }), "Evolução registrada")}>
      <Field label="Título"><input name="title" required defaultValue="Evolução clínica" /></Field><Field label="Profissional"><select name="provider" required defaultValue=""><option value="" disabled>Escolha</option>{providers.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="Descrição"><textarea name="content" required rows={10} autoFocus /></Field></Drawer>}</Card>;
}
const QUESTIONS: [string, string][] = [["queixa", "Queixa principal"], ["alergias", "Alergias"], ["medicamentos", "Medicamentos em uso"], ["condicoes", "Doenças e cirurgias (coração, pressão, diabetes, outras)"], ["anestesia", "Reação anterior a anestesia"], ["sangramento", "Sangramento ou problema de cicatrização"], ["gestante", "Gestante ou amamentando"], ["habitos", "Hábitos (fumo, bebida, ranger os dentes)"]];
function AnamneseTab({ p }: { p: Patient }) {
  const { store, save, can } = useApp(), { rows, loading, error } = useRows("anamneses", { eq: { patient_id: p.id }, order: ["created_at", "desc"] }), [adding, setAdding] = useState(false), last = rows[0];
  return <Card title={last ? `Anamnese de ${date(last.created_at)}` : "Anamnese"} action={can("prontuario.editar") && <button className="btn small" onClick={() => setAdding(true)}>{last ? "Atualizar" : "Preencher"}</button>}><Failed error={error} />{loading ? <Loading /> : last ? <><dl className="data">{QUESTIONS.map(([k, l]) => <div key={k}><dt>{l}</dt><dd>{last.answers[k] || "Não informado"}</dd></div>)}</dl>{rows.length > 1 && <p className="muted">Versões anteriores guardadas: {rows.slice(1).map((r) => date(r.created_at)).join(", ")}.</p>}</> : <Empty title="Ainda não preenchida" text="Registre antes do primeiro procedimento." />}
    {adding && <Drawer title="Anamnese" sub="A versão anterior fica guardada" size="large" onClose={() => setAdding(false)} onSubmit={(f) => save(async () => { const alerts = orNull(f, "alerts"); await store.insert("anamneses", { patient_id: p.id, answers: Object.fromEntries(QUESTIONS.map(([k]) => [k, text(f, k)])), alerts }); if (alerts !== p.alert) await store.update("patients", p.id, { alert: alerts }); }, "Anamnese salva")}>
      {QUESTIONS.map(([k, l]) => <Field key={k} label={l}><textarea name={k} rows={2} defaultValue={last?.answers[k] ?? ""} /></Field>)}<Field label="Alerta para a equipe" hint="Aparece em vermelho na agenda e na ficha."><input name="alerts" defaultValue={p.alert ?? ""} /></Field></Drawer>}</Card>;
}
function Orcs({ id }: { id: string }) {
  const { can } = useApp(), { rows, loading } = useRows("budgets", { eq: { patient_id: id }, order: ["created_at", "desc"] }), [adding, setAdding] = useState(false), [pick, setPick] = useState<string | null>(null);
  return <Card title="Orçamentos e tratamentos" action={can("orcamentos.editar") && <button className="btn small" onClick={() => setAdding(true)}><Plus size={15} />Novo orçamento</button>}>{loading ? <Loading /> : rows.length ? <ul className="rows">{rows.map((b) => <li key={b.id}><button className="row-btn" onClick={() => setPick(b.id)}><div className="grow"><strong>{b.origin === "atendimento" ? "Atendimento" : `Orçamento nº ${b.number}`}</strong><small>{date(b.created_at)}</small></div>{b.origin === "atendimento" ? <Tag tone="ok">Feito</Tag> : <Tag tone={BUDGET[b.status][1]}>{BUDGET[b.status][0]}</Tag>}<b className="amount">{money(b.total)}</b></button></li>)}</ul> : <Empty title="Nenhum orçamento" />}{adding && <BudgetForm patient={id} onClose={() => setAdding(false)} />}{pick && <BudgetDetail id={pick} onClose={() => setPick(null)} />}</Card>;
}
export const FIN: Record<string, [string, "" | "ok" | "warn" | "bad" | "info"]> = { pendente: ["A vencer", ""], pago: ["Pago", "ok"], parcial: ["Pago em parte", "info"], vencido: ["Vencido", "bad"], cancelado: ["Cancelado", ""] };
function Fin({ id }: { id: string }) {
  const { can } = useApp(), today = isoDay(), accounts = useRows("accounts_receivable", { eq: { patient_id: id } }), inst = useRows("receivable_installments", accounts.rows.length ? { in: { account_receivable_id: accounts.rows.map((a) => a.id) }, order: ["due_date", "asc"] } : null).rows, payments = useRows("payments", { eq: { patient_id: id }, order: ["paid_at", "desc"] }).rows;
  const [receive, setReceive] = useState<string | null>(null), [reverse, setReverse] = useState<(typeof payments)[number] | null>(null), due = inst.filter((i) => open(i) > 0 && i.status !== "cancelado"), late = due.filter((i) => i.due_date < today);
  return <><div className="stats"><Stat label="Em aberto" value={money(sum(due.map(open)))} /><Stat label="Vencido" value={money(sum(late.map(open)))} tone={late.length ? "hot" : ""} /><Stat label="Já pago" value={money(sum(payments.filter((p) => !p.reversed_at).map((p) => p.amount)))} /></div>
    <div className="cols"><Card title="Parcelas" action={can("caixa.receber") && <button className="btn small primary" onClick={() => setReceive("")}>Receber</button>}><Failed error={accounts.error} />{inst.length ? <ul className="rows">{inst.map((i) => { const s = FIN[finStatus(i, today)]; return <li key={i.id}><div className="grow"><strong>{accounts.rows.find((a) => a.id === i.account_receivable_id)?.description}, parcela {i.installment_number}</strong><small>Vencimento {date(i.due_date)}</small></div><Tag tone={s[1]}>{s[0]}</Tag><b className="amount">{money(open(i) || i.amount)}</b>{open(i) > 0 && can("caixa.receber") && <button className="btn small" onClick={() => setReceive(i.id)}>Receber</button>}</li>; })}</ul> : <Empty title="Nenhuma parcela" text="As parcelas nascem quando um orçamento é aprovado." />}</Card>
      <Card title="Pagamentos">{payments.length ? <ul className="rows">{payments.map((p) => <li key={p.id}><div className="grow"><strong>{p.notes || "Recebimento"}</strong><small>{dateTime(p.paid_at)} · {methodLabel(p.payment_method)}{p.reversed_at ? ` · Estornado: ${p.reversal_reason}` : ""}</small></div>{p.reversed_at ? <Tag>Estornado</Tag> : can("caixa.estornar") && <button className="btn small" onClick={() => setReverse(p)}>Estornar</button>}<b className="amount">{money(p.amount)}</b></li>)}</ul> : <Empty title="Nenhum pagamento" />}</Card></div>
    {receive !== null && <Receive patientId={id} installmentId={receive || null} onClose={() => setReceive(null)} />}{reverse && <Reverse paymentId={reverse.id} label={`${reverse.notes || "Recebimento"}, ${money(reverse.amount)}`} onClose={() => setReverse(null)} />}</>;
}
const KINDS: Record<string, (p: Patient) => string> = {
  Atestado: (p) => `Atesto, para os devidos fins, que ${p.full_name} esteve em atendimento nesta clínica em ${date(isoDay())}, das ___ às ___ horas, necessitando de ___ dia(s) de afastamento.`,
  Receita: (p) => `Paciente: ${p.full_name}\n\nUso oral:\n1. `, "Declaração de comparecimento": (p) => `Declaro que ${p.full_name} compareceu a esta clínica em ${date(isoDay())}, das ___ às ___ horas.`,
  "Pedido de exame": (p) => `Paciente: ${p.full_name}\n\nSolicito: `, "Termo de consentimento": (p) => `Eu, ${p.guardian_name || p.full_name}, declaro que recebi explicações sobre o procedimento proposto, seus riscos e alternativas, e autorizo sua realização.`, "Orientações pós-procedimento": () => "",
};
function Docs({ p }: { p: Patient }) {
  const { store, save, can } = useApp(), { providers, provider } = useIndex(), clinic = useRows("clinics").rows[0], { rows, error } = useRows("patient_documents", { eq: { patient_id: p.id }, order: ["created_at", "desc"] });
  const [kind, setKind] = useState(""), [content, setContent] = useState("");
  const print = (title: string, body: string, prov: string | null) => { const x = provider(prov); if (clinic) printSheet(clinic, title, `<p>${esc(body)}</p><p></p><p>${date(isoDay())}</p><div class=sign>${x ? esc(x.name) + (x.council ? `<br>${esc(x.council)}` : "") : "Profissional responsável"}</div>`); };
  return <Card title="Documentos" action={can("prontuario.editar") && <select aria-label="Novo documento" value="" onChange={(e) => { setKind(e.target.value); setContent(KINDS[e.target.value]?.(p) ?? ""); }}><option value="">Novo documento…</option>{Object.keys(KINDS).map((k) => <option key={k}>{k}</option>)}</select>}><Failed error={error} />
    {rows.length ? <ul className="rows">{rows.map((d) => <li key={d.id}><div className="grow"><strong>{d.title}</strong><small>{dateTime(d.created_at)}{provider(d.provider_id) ? ` · ${provider(d.provider_id)!.name}` : ""}</small></div><button className="btn small" onClick={() => print(d.title, d.content, d.provider_id)}><Printer size={15} />Imprimir</button></li>)}</ul> : <Empty title="Nenhum documento" text="Escolha um modelo em Novo documento." />}
    {kind && <Drawer title={kind} size="large" submit="Salvar e imprimir" onClose={() => setKind("")} onSubmit={async (f) => { const prov = orNull(f, "provider"); await save(() => store.insert("patient_documents", { patient_id: p.id, provider_id: prov, kind, title: kind, content }), "Documento salvo"); print(kind, content, prov); }}>
      <Field label="Profissional que assina"><select name="provider" required defaultValue=""><option value="" disabled>Escolha</option>{providers.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field><Field label="Texto" hint="Modelo inicial. O profissional deve revisar antes de assinar."><textarea rows={14} required value={content} onChange={(e) => setContent(e.target.value)} /></Field></Drawer>}</Card>;
}
