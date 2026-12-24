"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PERMISSION_GROUPS, PERMISSIONS, toggle, type Permission } from "@/lib/permissoes";
import type { AccessProfile } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, Tag, orNull, text } from "../ui";

const people = (n: number) => (n === 1 ? "1 usuário" : `${n} usuários`);

/** Configurações: o que cada perfil pode ver e fazer. */
export function Perfis() {
  const { rows, loading, error } = useRows("access_profiles", { order: ["created_at", "asc"] }), members = useRows("clinic_members").rows, [edit, setEdit] = useState<AccessProfile | "novo" | null>(null);
  const count = (id: string) => members.filter((m) => m.profile_id === id).length;
  return <Card title="Perfis de acesso" action={<button className="btn small" onClick={() => setEdit("novo")}><Plus size={15} />Novo perfil</button>}><p className="muted">Toque em um perfil para marcar o que ele pode ver e fazer. A mudança vale para todos os usuários dele.</p><Failed error={error} />
    {loading ? <Loading /> : rows.length ? <ul className="rows">{rows.map((p) => <li key={p.id}><button className="row-btn" onClick={() => setEdit(p)}><div className="grow"><strong>{p.name}</strong>{p.description && <small>{p.description}</small>}<small>{people(count(p.id))}</small></div><Tag tone={p.full_access ? "info" : ""}>{p.full_access ? "Acesso total" : `${p.permissions.length} de ${PERMISSIONS.length}`}</Tag></button></li>)}</ul> : <Empty title="Nenhum perfil" />}
    {edit && <ProfileForm key={edit === "novo" ? edit : edit.id} p={edit === "novo" ? undefined : edit} all={rows} users={edit === "novo" ? 0 : count(edit.id)} onClose={() => setEdit(null)} />}</Card>;
}

function ProfileForm({ p, all, users, onClose }: { p?: AccessProfile; all: AccessProfile[]; users: number; onClose: () => void }) {
  const { store, save } = useApp(), [marked, setMarked] = useState<Permission[]>(p?.permissions ?? []), [removing, setRemoving] = useState(false);
  if (p?.full_access) return <Drawer title={p.name} sub={people(users)} onClose={onClose}><p>Este perfil vê e altera tudo, e é o único que cuida de usuários, perfis e das chaves do banco.</p><p className="muted">Ele não pode ser editado, para a clínica nunca ficar sem quem administre o sistema.</p></Drawer>;
  if (p && removing) return <Drawer key="excluir" title="Excluir perfil" sub={p.name} submit="Excluir" danger onClose={() => setRemoving(false)} onSubmit={async () => { await save(() => store.rpc("delete_profile", { p_profile: p.id }), "Perfil excluído"); onClose(); }}><p>Ninguém usa este perfil. Ele deixa de aparecer na lista.</p></Drawer>;
  return <Drawer key="editar" title={p ? "Editar perfil" : "Novo perfil"} sub={p ? people(users) : undefined} size="large" submit="Salvar" disabled={!marked.length} onClose={onClose} extra={p && !users && <button type="button" className="link" onClick={() => setRemoving(true)}>Excluir perfil</button>}
    onSubmit={(f) => save(() => store.rpc("save_profile", { p_profile: p?.id ?? null, p_name: text(f, "name"), p_description: orNull(f, "description"), p_permissions: marked }), "Perfil salvo")}>
    <div className="form"><Field label="Nome" wide><input name="name" required maxLength={60} defaultValue={p?.name} placeholder="Ex.: Auxiliar de dentista" autoFocus={!p} /></Field><Field label="Para que serve" wide><input name="description" maxLength={200} defaultValue={p?.description ?? ""} /></Field>
      {!p && <Field label="Começar igual a" wide hint="Depois é só marcar e desmarcar."><select defaultValue="" onChange={(e) => setMarked(all.find((x) => x.id === e.target.value)?.permissions ?? [])}><option value="">Nenhum, tudo desmarcado</option>{all.filter((x) => !x.full_access).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}</div>
    <div className="perms">{PERMISSION_GROUPS.map((g) => { const keys = g.items.map((i) => i[0] as Permission), on = keys.filter((k) => marked.includes(k)).length; return <fieldset className="choices" key={g.title}><legend>{g.title}</legend>
      {keys.length > 1 && <label className="all"><input type="checkbox" checked={on === keys.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length; }} onChange={(e) => setMarked(toggle(marked, keys, e.target.checked))} /><span className="grow">Marcar tudo em {g.title}</span></label>}
      {g.items.map(([k, label, hint]) => <label key={k}><input type="checkbox" checked={marked.includes(k)} onChange={(e) => setMarked(toggle(marked, [k], e.target.checked))} /><span className="grow"><strong>{label}</strong>{hint && <small>{hint}</small>}</span></label>)}</fieldset>; })}</div>
    <p className="muted">Quem estiver com o sistema aberto precisa atualizar a página para ver o menu novo. O bloqueio já vale na hora.</p></Drawer>;
}
