"use client";

import { useState } from "react";
import { Copy, MessageCircle, Plus } from "lucide-react";
import { firstName } from "@/lib/format";
import type { AccessProfile, Member } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Tag, text } from "../ui";

type Link = { name: string; url: string };

export function Usuarios() {
  const { store, attempt } = useApp(), { rows, loading, error } = useRows("clinic_members", { order: ["name", "asc"] }), [edit, setEdit] = useState<Member | "novo" | null>(null), [link, setLink] = useState<Link | null>(null), profiles = useRows("access_profiles", { order: ["created_at", "asc"] }).rows;
  const renew = async (m: Member) => { const url = await attempt(() => store.invite({ member: m.id })); if (url) { setEdit(null); setLink({ name: m.name, url }); } };
  return <Card title="Usuários e acessos" action={<button className="btn small" onClick={() => setEdit("novo")}><Plus size={15} />Novo usuário</button>}><p className="muted">Cada pessoa entra com o próprio e-mail e senha. Assim o histórico mostra quem fez cada coisa.</p><Failed error={error} />
    {loading ? <Loading /> : rows.length ? <ul className="rows">{rows.toSorted((a, b) => Number(b.active) - Number(a.active)).map((m) => <li key={m.id}><button className="row-btn" onClick={() => setEdit(m)}><div className="grow"><strong>{m.name}</strong><small>{m.email}</small></div>{!m.active && <Tag tone="bad">Bloqueado</Tag>}<Tag>{profiles.find((p) => p.id === m.profile_id)?.name}</Tag></button></li>)}</ul> : <Empty title="Nenhum usuário" />}
    {edit && profiles.length > 0 && <UserForm profiles={profiles} key={edit === "novo" ? edit : edit.id} m={edit === "novo" ? undefined : edit} onRenew={renew} onLink={setLink} onClose={() => setEdit(null)} />}{link && <LinkDrawer link={link} onClose={() => setLink(null)} />}</Card>;
}

function UserForm({ profiles, m, onRenew, onLink, onClose }: { profiles: AccessProfile[]; m?: Member; onRenew: (m: Member) => Promise<void>; onLink: (l: Link) => void; onClose: () => void }) {
  const { store, save, go } = useApp();
  return <Drawer title={m ? "Editar usuário" : "Novo usuário"} sub={m?.email ?? undefined} submit={m ? "Salvar" : "Criar e gerar link"} onClose={onClose} extra={m?.active && <button type="button" className="btn" onClick={() => void onRenew(m)}>Novo link de senha</button>} onSubmit={async (f) => {
    const name = text(f, "name"), profile = text(f, "profile");
    if (m) return save(() => store.rpc("set_member", { p_member: m.id, p_name: name, p_profile: profile, p_active: f.get("active") === "on" }), "Acesso atualizado");
    const url = await save(() => store.invite({ name, email: text(f, "email"), profile }));
    onLink({ name, url });
  }}>
    <Field label="Nome"><input name="name" required maxLength={120} defaultValue={m?.name} autoFocus={!m} /></Field>{!m && <Field label="E-mail" hint="É com ele que a pessoa vai entrar."><input name="email" type="email" required autoComplete="off" /></Field>}
    <fieldset className="choices"><legend>Perfil</legend>{profiles.map((p) => <label key={p.id}><input type="radio" name="profile" value={p.id} required defaultChecked={p.id === m?.profile_id} /><span className="grow"><strong>{p.name}</strong>{p.description && <small>{p.description}</small>}</span></label>)}</fieldset><button type="button" className="link" onClick={() => { onClose(); go("configuracoes/perfis"); }}>Ver ou mudar o que cada perfil pode fazer</button>
    {m && <label className="check"><input type="checkbox" name="active" defaultChecked={m.active} />Pode entrar no sistema</label>}{m && <p className="muted">Quem saiu da clínica deve ser bloqueado, não apagado: o que a pessoa fez continua no histórico.</p>}</Drawer>;
}

function LinkDrawer({ link, onClose }: { link: Link; onClose: () => void }) {
  const { notify, demo } = useApp(), message = `Olá, ${firstName(link.name)}! Crie sua senha do sistema da Clínica Estelita por este link: ${link.url}`;
  return <Drawer title="Link para criar a senha" sub={link.name} onClose={onClose}><p>Envie este link só para {firstName(link.name)}. Ele vale por cerca de 1 hora e serve uma vez.</p>{demo && <p className="alert info">Na demonstração o link é só um exemplo e não abre.</p>}<div className="boleto"><code>{link.url}</code><span className="inline"><button type="button" className="btn small" onClick={() => navigator.clipboard.writeText(link.url).then(() => notify("Copiado"), () => notify("Não foi possível copiar.", true))}><Copy size={15} />Copiar</button><a className="btn small" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} />Enviar no WhatsApp</a></span></div><p className="muted">Se vencer, abra o usuário e toque em Novo link de senha.</p></Drawer>;
}
