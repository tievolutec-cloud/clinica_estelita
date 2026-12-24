"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Banknote, BarChart3, Boxes, CalendarDays, CircleQuestionMark, HeartHandshake, ReceiptText, FileText, Home, LogOut, Menu, MessageCircle, PackageOpen, Search, Settings, Users, WalletCards, X } from "lucide-react";
import type { Screen } from "@/lib/regras";
import { initials, phone } from "@/lib/format";
import { DEFAULT_PROFILES } from "@/lib/permissoes";
import { demoStore } from "@/lib/store/demo";
import { supabaseStore } from "@/lib/store/supabase";
import { createClient } from "@/lib/supabase/client";
import { AppProvider, type Profile, useApp, useIndex, useRows } from "./app-context";
import { Empty, searchPatients } from "./ui";
import Ajuda from "./ajuda";
import Inicio from "./telas/inicio";
import Agenda from "./telas/agenda";
import Pacientes from "./telas/pacientes";
import Proteses from "./telas/proteses";
import Contatos from "./telas/contatos";
import Orcamentos from "./telas/orcamentos";
import Caixa from "./telas/caixa";
import Convenios from "./telas/convenios";
import Notas from "./telas/notas";
import Financeiro from "./telas/financeiro";
import Estoque from "./telas/estoque";
import Relatorios from "./telas/relatorios";
import Configuracoes from "./telas/configuracoes";

const NAV: { group: string; items: [Screen, string, typeof Home][] }[] = [
  { group: "Atendimento", items: [["inicio", "Início", Home], ["agenda", "Agenda", CalendarDays], ["pacientes", "Pacientes", Users], ["proteses", "Próteses", PackageOpen], ["contatos", "Contatos do dia", MessageCircle]] },
  { group: "Dinheiro", items: [["orcamentos", "Orçamentos", FileText], ["caixa", "Caixa", Banknote], ["convenios", "Convênios", HeartHandshake], ["notas", "Notas fiscais", ReceiptText], ["financeiro", "Contas", WalletCards]] },
  { group: "Gestão", items: [["estoque", "Estoque", Boxes], ["relatorios", "Relatórios", BarChart3], ["configuracoes", "Configurações", Settings]] },
];
const SCREENS: Record<Screen, React.ComponentType> = { inicio: Inicio, agenda: Agenda, pacientes: Pacientes, proteses: Proteses, contatos: Contatos, orcamentos: Orcamentos, caixa: Caixa, convenios: Convenios, notas: Notas, financeiro: Financeiro, estoque: Estoque, relatorios: Relatorios, configuracoes: Configuracoes };

export type SistemaProps = { demo?: boolean; clinicId?: string; profile?: Profile; userName?: string };

export default function Sistema({ demo = false, clinicId = "", profile: given = { ...DEFAULT_PROFILES[0], id: "demo-p0" }, userName = "Demonstração" }: SistemaProps) {
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState(given);
  // Só no navegador: a demonstração usa localStorage e datas relativas a hoje.
  useEffect(() => setReady(true), []);
  const store = useMemo(() => (!ready ? null : demo ? demoStore(window.localStorage) : supabaseStore(clinicId)), [ready, demo, clinicId]);
  if (!store) return <div className="boot">Abrindo o sistema…</div>;
  return <AppProvider key={profile.id} store={store} profile={profile} userName={userName} demo={demo} base={demo ? "/demo" : ""}>
    <Shell onProfile={setProfile} onReset={() => { if ("reset" in store) { (store as ReturnType<typeof demoStore>).reset(); window.location.reload(); } }} />
  </AppProvider>;
}

function Shell({ onProfile, onReset }: { onProfile: (p: Profile) => void; onReset: () => void }) {
  const { profile, sees, userName, demo, path, go, toasts } = useApp();
  const [menu, setMenu] = useState(false), [help, setHelp] = useState(false), [turn, setTurn] = useState(0), clinic = useRows("clinics").rows[0], profiles = useRows("access_profiles", demo ? { order: ["created_at", "asc"] } : null).rows;
  const shows = (s: Screen) => sees(s) && (s === "convenios" ? !!clinic?.use_plans : s === "notas" ? !!clinic?.use_invoices : true);
  const screen = (path[0] || "inicio") as Screen;
  const Current = SCREENS[screen];
  const open = (s: Screen) => { setMenu(false); go(s === "inicio" ? "" : s); };
  async function leave() { await createClient().auth.signOut(); window.location.href = "/login"; }
  const quick = (["inicio", "agenda", "pacientes", "caixa"] as Screen[]).filter((s) => sees(s));
  const all = NAV.flatMap((g) => g.items);

  const openHelp = () => { setMenu(false); setHelp(true); };
  // No celular a ajuda cobre a tela, então ela fecha ao ir para a função. Reabrindo, volta no mesmo tópico.
  const visit = (to: string) => { if (window.matchMedia("(max-width: 1180px)").matches) setHelp(false); setTurn((t) => t + 1); go(to); };

  return <div className={help ? "shell helping" : "shell"}>
    <aside className={menu ? "side open" : "side"}>
      <div className="brand"><div><strong>Clínica Estelita</strong><small>Terra Alta, PA</small></div><button className="icon only-mobile" aria-label="Fechar menu" onClick={() => setMenu(false)}><X size={20} /></button></div>
      <nav aria-label="Principal">{NAV.map((g) => { const items = g.items.filter(([s]) => shows(s)); return items.length > 0 && <div key={g.group}><h2>{g.group}</h2>
        {items.map(([s, label, Icon]) => <button key={s} aria-current={s === screen ? "page" : undefined} onClick={() => open(s)}><Icon size={18} />{label}</button>)}</div>; })}
        <div><h2>Suporte</h2><button aria-expanded={help} onClick={openHelp}><CircleQuestionMark size={18} />Ajuda</button></div></nav>
      <div className="me"><span className="avatar">{initials(userName)}</span><div><strong>{userName}</strong><small>{profile.name}</small></div>{!demo && <button className="icon" aria-label="Sair" onClick={leave}><LogOut size={18} /></button>}</div>
    </aside>
    {menu && <button className="scrim" aria-label="Fechar menu" onClick={() => setMenu(false)} />}
    <div className="main">
      {demo && <div className="demo-bar"><span><b>Demonstração<i>.</i></b> <i>Pessoas e valores são fictícios.</i></span><label>Ver como <select value={profile.id} onChange={(e) => onProfile(profiles.find((p) => p.id === e.target.value)!)}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><button onClick={onReset}>Recomeçar</button></div>}
      <GlobalSearch onHelp={() => (help ? setHelp(false) : openHelp())} />
      <main>{Current && sees(screen) ? <div className="enter" key={`${turn}/${path.slice(0, 2).join("/")}`}><Current /></div> : <Empty title="Tela não disponível" text="Ela não existe ou o seu perfil não tem acesso." action={<button className="btn" onClick={() => go("")}>Ir para o início</button>} />}</main>
    </div>
    <Ajuda open={help} screen={screen} shows={shows} label={(s) => all.find(([x]) => x === s)![1]} onGo={visit} onClose={() => setHelp(false)} />
    <nav className="tabbar" aria-label="Atalhos">{quick.map((s) => { const [, label, Icon] = all.find(([x]) => x === s)!; return <button key={s} aria-current={s === screen ? "page" : undefined} onClick={() => open(s)}><Icon size={21} />{label}</button>; })}<button onClick={() => setMenu(true)}><Menu size={21} />Menu</button></nav>
    <div className="toasts" aria-live="polite">{toasts.map((t) => <div key={t.id} className={t.bad ? "bad" : ""}>{t.text}</div>)}</div>
  </div>;
}

function GlobalSearch({ onHelp }: { onHelp: () => void }) {
  const { go, sees } = useApp(), { patients } = useIndex();
  const [text, setText] = useState(""), input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const found = text.trim().length > 1 ? searchPatients(patients, text).slice(0, 7) : [];
  const pick = (id: string) => { setText(""); input.current?.blur(); go(`pacientes/${id}`); };
  return <div className="topbar">{sees("pacientes") && <div className="search"><Search size={17} /><input ref={input} aria-label="Buscar paciente" value={text} onChange={(e) => setText(e.target.value)} placeholder="Buscar paciente por nome, CPF ou telefone"
    onKeyDown={(e) => { if (e.key === "Enter" && found[0]) pick(found[0].id); if (e.key === "Escape") setText(""); }} /><kbd>Ctrl K</kbd>
    {text.trim().length > 1 && <div className="results">{found.map((p) => <button key={p.id} onClick={() => pick(p.id)}><strong>{p.full_name}</strong><small>{phone(p.whatsapp || p.phone)}</small></button>)}{!found.length && <p>Nenhum paciente encontrado.</p>}</div>}</div>}<button className="help-btn" onClick={onHelp}><CircleQuestionMark size={19} /><span>Ajuda</span></button></div>;
}
