"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { money } from "@/lib/format";
import type { Permission } from "@/lib/permissoes";
import type { Procedure, Professional } from "@/lib/types";
import { useApp, useIndex, useRows } from "../app-context";
import { Boletos } from "./boletos";
import { TaxasCartao } from "./cartoes";
import { PlanosConfig } from "./convenios";
import { DadosFiscais } from "./notas";
import { RegrasComissao } from "./comissoes";
import { Perfis } from "./perfis";
import { Usuarios } from "./usuarios";
import { Card, Drawer, Empty, Field, MoneyInput, Page, Segmented, Tag, orNull, text } from "../ui";

type Tab = "procedimentos" | "profissionais" | "comissoes" | "cartoes" | "convenios" | "boletos" | "notas" | "usuarios" | "perfis" | "clinica";
/** Sem permissão listada, só quem tem acesso total. */
const TABS: [Tab, string, React.ComponentType, Permission?][] = [
  ["procedimentos", "Procedimentos e preços", Procs, "config.precos"], ["profissionais", "Profissionais", Profs, "config.profissionais"], ["comissoes", "Comissões", RegrasComissao, "config.comissoes"], ["cartoes", "Cartões", TaxasCartao, "config.clinica"], ["convenios", "Convênios", PlanosConfig, "config.clinica"],
  ["boletos", "Boletos", Boletos, "config.clinica"], ["notas", "Nota fiscal", DadosFiscais, "config.clinica"], ["usuarios", "Usuários", Usuarios], ["perfis", "Perfis", Perfis], ["clinica", "Dados da clínica", ClinicData, "config.clinica"],
];
export default function Configuracoes() {
  const { path, go, can, full } = useApp(), tabs = TABS.filter(([, , , p]) => (p ? can(p) : full)), [tab, , Panel] = tabs.find(([t]) => t === path[1]) ?? tabs[0];
  return <Page title="Configurações"><Segmented label="Seção" value={tab} onChange={(t) => go(`configuracoes/${t}`)} options={tabs.map(([t, label]) => [t, label])} /><Panel /></Page>;
}
function Procs() {
  const { store, save } = useApp(), rows = useRows("procedures", { order: ["name", "asc"] }).rows, [edit, setEdit] = useState<Procedure | null | undefined>(undefined), [price, setPrice] = useState(0), cats = [...new Set(rows.map((r) => r.category))].sort();
  const start = (p: Procedure | null) => { setEdit(p); setPrice(p?.price ?? 0); };
  return <Card title="Procedimentos e preços" action={<button className="btn small" onClick={() => start(null)}><Plus size={15} />Novo procedimento</button>}>{cats.length ? cats.map((c) => <div key={c} className="group"><h3>{c}</h3><ul className="rows">{rows.filter((r) => r.category === c).map((p) => <li key={p.id}><button className="row-btn" onClick={() => start(p)}><div className="grow"><strong>{p.name}</strong><small>{p.duration_min} minutos</small></div>{!p.active && <Tag>Inativo</Tag>}<b className="amount">{money(p.price)}</b></button></li>)}</ul></div>) : <Empty title="Nenhum procedimento" text="Cadastre os procedimentos e os preços da clínica." />}
    {edit !== undefined && <Drawer title={edit ? "Editar procedimento" : "Novo procedimento"} onClose={() => setEdit(undefined)} onSubmit={(f) => { const row = { name: text(f, "name"), category: text(f, "category"), price, duration_min: Number(text(f, "min")), active: !edit || f.get("active") === "on" }; return save(() => (edit ? store.update("procedures", edit.id, row) : store.insert("procedures", row).then(() => undefined)), "Procedimento salvo"); }}><div className="form"><Field label="Nome" wide><input name="name" required defaultValue={edit?.name} /></Field><Field label="Grupo" wide><input name="category" list="cats" required defaultValue={edit?.category} /></Field><datalist id="cats">{cats.map((c) => <option key={c} value={c} />)}</datalist><Field label="Preço"><MoneyInput value={price} onChange={setPrice} /></Field><Field label="Duração em minutos"><input type="number" name="min" min={5} max={600} required defaultValue={edit?.duration_min ?? 30} /></Field>{edit && <label className="check wide"><input type="checkbox" name="active" defaultChecked={edit.active} />Disponível para novos orçamentos</label>}</div><p className="muted">Mudar o preço não altera orçamentos já feitos.</p></Drawer>}</Card>;
}
function Profs() {
  const { store, save } = useApp(), { providers } = useIndex(), [edit, setEdit] = useState<Professional | null | undefined>(undefined);
  return <Card title="Profissionais" action={<button className="btn small" onClick={() => setEdit(null)}><Plus size={15} />Novo profissional</button>}>{providers.length ? <ul className="rows">{providers.map((p) => <li key={p.id}><button className="row-btn" onClick={() => setEdit(p)}><i className="swatch" style={{ background: p.color }} /><div className="grow"><strong>{p.name}</strong><small>{[p.specialty, p.council].filter(Boolean).join(" · ")}</small></div>{!p.active && <Tag>Inativo</Tag>}</button></li>)}</ul> : <Empty title="Nenhum profissional" text="Cadastre quem atende para montar a agenda." />}
    {edit !== undefined && <Drawer title={edit ? "Editar profissional" : "Novo profissional"} onClose={() => setEdit(undefined)} onSubmit={(f) => { const row = { name: text(f, "name"), specialty: orNull(f, "specialty"), council: orNull(f, "council"), color: text(f, "color"), active: !edit || f.get("active") === "on" }; return save(() => (edit ? store.update("professionals", edit.id, row) : store.insert("professionals", row).then(() => undefined)), "Profissional salvo"); }}><div className="form"><Field label="Nome" wide><input name="name" required defaultValue={edit?.name} /></Field><Field label="Especialidade"><input name="specialty" defaultValue={edit?.specialty ?? ""} /></Field><Field label="Registro (CRO, CRM…)"><input name="council" defaultValue={edit?.council ?? ""} /></Field><Field label="Cor na agenda"><input type="color" name="color" defaultValue={edit?.color ?? "#2563a8"} /></Field>{edit && <label className="check wide"><input type="checkbox" name="active" defaultChecked={edit.active} />Atende na clínica</label>}</div></Drawer>}</Card>;
}
function ClinicData() {
  const { store, attempt } = useApp(), c = useRows("clinics").rows[0];
  if (!c) return null;
  return <><Card title="Dados da clínica"><p className="muted">Aparecem no topo de recibos, receitas e orçamentos impressos.</p><form className="form narrow" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void attempt(() => store.update("clinics", c.id, { name: text(f, "name"), legal_name: orNull(f, "legal"), document: orNull(f, "doc"), phone: orNull(f, "phone"), email: orNull(f, "email") }), "Dados salvos"); }}><Field label="Nome" wide><input name="name" required defaultValue={c.name} /></Field><Field label="Razão social" wide><input name="legal" defaultValue={c.legal_name ?? ""} /></Field><Field label="CNPJ"><input name="doc" defaultValue={c.document ?? ""} /></Field><Field label="Telefone"><input name="phone" defaultValue={c.phone ?? ""} /></Field><Field label="E-mail" wide><input type="email" name="email" defaultValue={c.email ?? ""} /></Field><button className="btn primary">Salvar</button></form></Card>
    <Card title="Agendamento pelo site"><p className="muted">O paciente escolhe um horário livre no site e ele entra na agenda em roxo. Para fechar um dia ou um horário, use Bloquear horário na agenda.</p><form className="form narrow" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void attempt(() => store.update("clinics", c.id, { site_booking: f.get("site") === "on", site_slots: Number(text(f, "slots")) }), "Agendamento pelo site atualizado"); }}><label className="check wide"><input type="checkbox" name="site" defaultChecked={c.site_booking} />Aceitar agendamentos pelo site</label><Field label="Pacientes por horário"><input type="number" name="slots" min={1} max={10} required defaultValue={c.site_slots} /></Field><button className="btn primary">Salvar</button></form></Card></>;
}
