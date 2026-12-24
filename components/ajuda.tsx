"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Search, X } from "lucide-react";
import { does, searchTopics, topicsFor, type Topic } from "@/lib/ajuda";
import type { Screen } from "@/lib/regras";
import { useApp, useRows } from "./app-context";
import { Empty } from "./ui";

/** Os nomes de botões vêm entre asteriscos no texto. */
const rich = (s: string) => s.split("**").map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
const listed = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}` : names[0]);

export default function Ajuda({ open, screen, shows, label, onGo, onClose }: { open: boolean; screen: Screen; shows: (s: Screen) => boolean; label: (s: Screen) => string; onGo: (to: string) => void; onClose: () => void }) {
  const { profile } = useApp(), topics = useMemo(() => topicsFor(profile), [profile]), profiles = useRows("access_profiles", open ? { order: ["created_at", "asc"] } : null).rows;
  const [query, setQuery] = useState(""), [id, setId] = useState(""), [opened, setOpened] = useState<string[]>([]), body = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open && window.matchMedia("(min-width: 761px)").matches) input.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => { body.current?.scrollTo(0, 0); }, [id, query]);
  const topic = topics.find((t) => t.id === id), who = topic ? profiles.filter((p) => does(p, topic)).map((p) => p.name) : [], found = useMemo(() => searchTopics(topics, query), [topics, query]);
  const related = (topic?.more ?? []).map((m) => topics.find((t) => t.id === m)).filter((t): t is Topic => !!t), here = topics.filter((t) => t.screen === screen), groups = [...new Set(topics.map((t) => t.group))];
  const list = (items: Topic[]) => <ul>{items.map((t) => <li key={t.id}><button onClick={() => setId(t.id)}><span>{t.title}</span><ChevronRight size={17} /></button></li>)}</ul>;

  return <aside className="help" aria-label="Ajuda" hidden={!open} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
    <header><div><h2>Ajuda</h2><button className="icon" aria-label="Fechar ajuda" onClick={onClose}><X size={20} /></button></div>
      <div className="search"><Search size={17} /><input ref={input} aria-label="Buscar na ajuda" value={query} placeholder="O que você quer fazer?" onChange={(e) => { setQuery(e.target.value); setId(""); }} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) setId(found[0].id); }} />{query && <button aria-label="Limpar busca" onClick={() => { setQuery(""); setId(""); input.current?.focus(); }}><X size={16} /></button>}</div></header>
    <div className="help-body" ref={body}>
      {topic ? <article className="topic"><button className="link back" onClick={() => setId("")}><ArrowLeft size={16} />{query.trim() ? "Resultados" : "Todos os assuntos"}</button>
        <h2>{topic.title}</h2><p>{rich(topic.intro)}</p>
        {topic.needs && who.length > 0 && (does(profile, topic) ? <p className="who">Quem faz: {listed(who)}</p> : <p className="alert warn">Seu perfil não faz isto. Quem faz: {listed(who)}.</p>)}
        <ol className="steps">{topic.steps.map((s) => <li key={s}><span>{rich(s)}</span></li>)}</ol>
        {shows(topic.screen) && <button className="btn primary" onClick={() => onGo(topic.to ?? (topic.screen === "inicio" ? "" : topic.screen))}>Ir para {label(topic.screen)}</button>}
        {topic.notes && <div className="know"><h3>Bom saber</h3><ul>{topic.notes.map((n) => <li key={n}>{rich(n)}</li>)}</ul></div>}
        {related.length > 0 && <div className="help-list"><h3>Veja também</h3>{list(related)}</div>}</article>
        : query.trim() ? (found.length ? <div className="help-list">{list(found.slice(0, 12))}</div> : <Empty title="Nada encontrado" text="Tente outra palavra, como caixa, agenda ou senha." />)
          : <>{here.length > 0 && <div className="help-list"><h3>Nesta tela</h3>{list(here.slice(0, 6))}</div>}
            <div className="help-list"><h3>Todos os assuntos</h3>{groups.map((g) => <details key={g} open={opened.includes(g)} onToggle={(e) => { const on = e.currentTarget.open; setOpened((o) => (on ? [...o.filter((x) => x !== g), g] : o.filter((x) => x !== g))); }}><summary>{g}<ChevronRight size={17} /></summary>{list(topics.filter((t) => t.group === g))}</details>)}</div></>}
    </div></aside>;
}
