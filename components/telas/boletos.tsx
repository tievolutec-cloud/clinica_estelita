"use client";

import { useState } from "react";
import { Barcode, Copy, FileText, RefreshCw } from "lucide-react";
import { addDays, date, isoDay, money } from "@/lib/format";
import { open } from "@/lib/regras";
import type { BankCharge, BankConnection, BankProvider, Installment } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Failed, Field, Segmented, Tag, text } from "../ui";
import { useClinic } from "./cartoes";

export const BANKS: Record<BankProvider, { name: string; hint: string }> = {
  inter: { name: "Banco Inter", hint: "Boleto com PIX. O dinheiro cai na conta do Inter." },
  asaas: { name: "Asaas", hint: "Boleto com PIX. O dinheiro cai na conta Asaas." },
  bradesco: { name: "Bradesco", hint: "Precisa da aprovação do Bradesco. Por enquanto, só guarda os dados." },
};
const TAG: Record<BankConnection["status"], [string, "ok" | "bad" | "warn"]> = { ok: ["Conectado", "ok"], erro: ["Com erro", "bad"], aguardando: ["Aguardando o banco", "warn"] };

/** Configurações: escolher o banco e cadastrar a conta. */
export function Boletos() {
  const { store, attempt, demo } = useApp(), c = useClinic(), { rows, error } = useRows("bank_connections"), [edit, setEdit] = useState<BankProvider | null>(null), soon = isoDay(addDays(new Date(), 30));
  if (!c) return null;
  const pick = (p: BankProvider | null) => attempt(() => store.update("clinics", c.id, { boleto_provider: p }), p ? `Boletos pelo ${BANKS[p].name}` : "Boleto automático desligado");
  return <div className="stack"><Failed error={error} /><Card title="Banco dos boletos"><p className="muted">Escolha por onde os boletos saem. Você pode trocar quando quiser: os que já foram emitidos continuam no banco de origem.</p>
    {demo && <p className="alert info">Na demonstração nenhum banco é usado. Não digite dados reais da conta aqui.</p>}
    <ul className="rows">{(Object.keys(BANKS) as BankProvider[]).map((p) => { const x = rows.find((r) => r.provider === p), on = c.boleto_provider === p; return <li key={p}><label className="check grow"><input type="radio" name="bank" checked={on} disabled={x?.status !== "ok"} onChange={() => void pick(p)} /><span className="grow"><strong>{BANKS[p].name}</strong><small>{BANKS[p].hint}</small>{x?.message && <small>{x.message}</small>}{x?.cert_expires_on && x.cert_expires_on <= soon && <small className="red">O certificado vence em {date(x.cert_expires_on)}. Baixe um novo no banco.</small>}</span></label>{x && <Tag tone={TAG[x.status][1]}>{TAG[x.status][0]}</Tag>}{x?.sandbox && <Tag tone="warn">Testes</Tag>}<button className="btn small" onClick={() => setEdit(p)}>{x ? "Alterar" : "Configurar"}</button></li>; })}
      <li><label className="check grow"><input type="radio" name="bank" checked={!c.boleto_provider} onChange={() => void pick(null)} /><span className="grow"><strong>Sem boleto automático</strong><small>A recepção cola o boleto emitido no banco, ou cobra por PIX.</small></span></label></li></ul></Card>
    <Card title="Depois do vencimento"><form className="form narrow" key={`${c.boleto_fine}-${c.boleto_interest}-${c.boleto_days}`} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), n = (k: string) => Number(text(f, k)); void attempt(() => store.update("clinics", c.id, { boleto_fine: n("fine"), boleto_interest: n("interest"), boleto_days: n("days") }), "Regras salvas"); }}>
      <Field label="Multa (%)" hint="Até 2%, o limite do Código do Consumidor."><input type="number" name="fine" inputMode="decimal" min={0} max={2} step="0.01" required defaultValue={c.boleto_fine} /></Field><Field label="Juros ao mês (%)" hint="Até 1%."><input type="number" name="interest" inputMode="decimal" min={0} max={1} step="0.01" required defaultValue={c.boleto_interest} /></Field><Field label="Aceita pagamento por quantos dias"><input type="number" name="days" inputMode="numeric" min={0} max={60} required defaultValue={c.boleto_days} /></Field><button className="btn primary">Salvar</button></form><p className="muted">Vale para os próximos boletos.</p></Card>
    {edit && <BankForm key={edit} provider={edit} old={rows.find((r) => r.provider === edit)} onClose={() => setEdit(null)} />}</div>;
}

const read = async (f: FormData, k: string) => { const v = f.get(k); return v instanceof File && v.size ? (v.size > 20000 ? Promise.reject(new Error("Este arquivo não parece um certificado.")) : v.text()) : ""; };
function BankForm({ provider, old, onClose }: { provider: BankProvider; old?: BankConnection; onClose: () => void }) {
  const { store, save, notify, demo } = useApp(), c = useClinic(), [env, setEnv] = useState<"testes" | "producao">(old?.sandbox ? "testes" : "producao"), s = old?.settings ?? {}, same = old && old.sandbox === (env === "testes");
  const key = { disabled: demo, required: !demo && !same && provider !== "bradesco", autoComplete: "off", placeholder: demo ? "Desligado na demonstração" : same ? "Já guardado. Preencha só para trocar." : "" };
  return <Drawer title={BANKS[provider].name} submit={provider === "bradesco" ? "Guardar" : "Salvar e testar"} onClose={onClose} onSubmit={async (f) => {
    const r = await save(async () => store.bank({ action: "salvar", provider, sandbox: env === "testes", email: text(f, "email"), settings: { account: text(f, "account"), agency: text(f, "agency"), wallet: text(f, "wallet"), agreement: text(f, "agreement") }, secret: demo ? {} : { clientId: text(f, "clientId"), clientSecret: text(f, "clientSecret"), apiKey: text(f, "apiKey"), cert: await read(f, "cert"), key: await read(f, "key") } }));
    if (r.status === "erro") throw new Error(r.message || "O banco recusou a conexão.");
    notify(r.message || "Banco conectado");
  }}>
    <Segmented label="Ambiente" value={env} onChange={setEnv} options={[["producao", "Produção"], ["testes", "Testes"]]} /><p className="muted">{env === "testes" ? "Só para treino, com chaves de testes do banco. Estes boletos não valem e não dão baixa em mensalidade." : "Boletos de verdade, que os associados podem pagar."}</p>
    {provider === "asaas" ? <><p className="muted">No Asaas: Integrações, Chaves de API.</p><Field label="Chave de API"><input name="apiKey" type="password" {...key} /></Field><Field label="E-mail para avisos do Asaas" hint="O Asaas escreve para cá se a integração parar."><input name="email" type="email" required={!demo} defaultValue={c?.email ?? ""} /></Field></> : <>
      {provider === "inter" ? <p className="muted">No Internet Banking do Inter Empresas: Soluções para sua empresa, Nova Integração. Marque só as permissões de cobrança (boleto) e baixe a chave e o certificado.</p> : <p className="alert warn">Peça ao gerente ou ao portal de desenvolvedores do Bradesco a API de Cobrança. O banco exige certificado digital A1 da clínica.</p>}
      <div className="form"><Field label="Client ID" wide><input name="clientId" {...key} /></Field><Field label="Client Secret" wide><input name="clientSecret" type="password" {...key} /></Field><Field label="Certificado (.crt)"><input name="cert" type="file" accept=".crt,.pem,.cer" disabled={demo} required={key.required} /></Field><Field label="Chave (.key)"><input name="key" type="file" accept=".key,.pem" disabled={demo} required={key.required} /></Field>
        {provider === "bradesco" && <><Field label="Agência"><input name="agency" inputMode="numeric" disabled={demo} defaultValue={s.agency} /></Field><Field label="Carteira"><input name="wallet" inputMode="numeric" disabled={demo} defaultValue={s.wallet} /></Field><Field label="Convênio"><input name="agreement" inputMode="numeric" disabled={demo} defaultValue={s.agreement} /></Field></>}
        <Field label="Conta corrente" hint={provider === "inter" ? "Só se a integração tiver mais de uma conta." : undefined}><input name="account" inputMode="numeric" disabled={demo} defaultValue={s.account} /></Field></div></>}
    {!demo && <p className="muted">As chaves ficam cifradas no servidor. Depois de salvas, ninguém consegue vê-las pelo sistema.</p>}</Drawer>;
}

/** Emite um ou vários boletos, um por vez, e conta o resultado. */
export function useIssue() {
  const { store, save, notify } = useApp(), c = useClinic(), [left, setLeft] = useState(0), today = isoDay();
  const can = (d: Installment, charges: BankCharge[]) => open(d) > 0 && d.due_date >= today && !charges.some((x) => x.installment_id === d.id && x.status === "aberto");
  const run = async (ids: string[]) => {
    let ok = 0, why = "";
    for (let i = 0; i < ids.length; i++) { setLeft(ids.length - i); try { await store.bank({ action: "emitir", id: ids[i] }); ok++; } catch (e) { why = e instanceof Error ? e.message : "Falha ao emitir."; } }
    setLeft(0); await save(async () => undefined);
    const failed = ids.length - ok;
    notify(failed ? `${ok ? `${ok} ${ok === 1 ? "emitido" : "emitidos"}, ` : ""}${failed} com problema. ${why}` : ok === 1 ? "Boleto emitido" : `${ok} boletos emitidos`, failed > 0);
  };
  return { on: !!c?.boleto_provider, left, can, run };
}
export function CheckButton() {
  const { store, attempt, notify } = useApp(), [busy, setBusy] = useState(false);
  return <button className="btn" disabled={busy} onClick={async () => { setBusy(true); const r = await attempt(() => store.bank({ action: "conferir" })); setBusy(false); if (r) notify(r.failed ? `${r.failed} não puderam ser conferidos. Tente de novo.` : r.paid ? `${r.paid} ${r.paid === 1 ? "boleto pago, com baixa feita" : "boletos pagos, com baixa feita"}` : "Tudo conferido, nenhum pagamento novo", !!r.failed); }}><RefreshCw size={16} />{busy ? "Conferindo" : "Conferir no banco"}</button>;
}

/** Boleto de uma mensalidade, dentro da cobrança. */
export function BoletoBox({ d }: { d: Installment }) {
  const { store, attempt, notify, demo } = useApp(), issue = useIssue(), charges = useRows("bank_charges", { eq: { installment_id: d.id }, order: ["number", "desc"] }).rows, live = charges.find((x) => x.status === "aberto" || x.status === "emitindo"), last = charges[0], [busy, setBusy] = useState(false);
  const act = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); } }, pdf = live && store.bankPdf(live.id);
  if (live?.status === "aberto") return <div className="boleto"><strong><Barcode size={16} />Boleto de {money(live.amount)}, {BANKS[live.provider].name}</strong>{live.sandbox && <Tag tone="warn">Testes, não vale para pagar</Tag>}<code>{live.line}</code><span className="inline">
    <button type="button" className="btn small" onClick={() => navigator.clipboard.writeText(live.line ?? "").then(() => notify("Copiado"), () => notify("Não foi possível copiar.", true))}><Copy size={15} />Copiar</button>{pdf && <a className="btn small" href={pdf} target="_blank" rel="noreferrer"><FileText size={15} />Abrir PDF</a>}
    <button type="button" className="btn small" disabled={busy} onClick={() => act(() => attempt(() => store.bank({ action: "cancelar", id: live.id }), "Boleto cancelado"))}>Cancelar boleto</button>{demo && <button type="button" className="btn small" disabled={busy} onClick={() => act(() => attempt(() => store.bank({ action: "simular", id: live.id }), "Pagamento simulado: a baixa entrou sozinha"))}>Simular pagamento</button>}</span><small>Quando o associado pagar, a baixa entra sozinha.</small></div>;
  if (!issue.on) return null;
  const late = d.due_date < isoDay();
  return <div className="boleto"><strong><Barcode size={16} />Boleto</strong>{live ? <small>O banco ainda está processando.{live.message && ` ${live.message}`}</small> : last?.message && <small className="red">{last.message}</small>}
    {late && !live ? <small>A mensalidade já venceu. Cobre por PIX ou receba no caixa.</small> : <><button type="button" className="btn small" disabled={busy} onClick={() => act(() => issue.run([d.id]))}>{busy ? "Emitindo" : live ? "Tentar de novo" : "Emitir boleto"}</button><small>Usa o CPF e o endereço completo do titular.</small></>}</div>;
}

/** Boletos pagos duas vezes: alguém precisa devolver o dinheiro. */
export function Refunds() {
  const { store, save, role } = useApp(), rows = useRows("bank_charges", { eq: { must_refund: true } }).rows, [pick, setPick] = useState<BankCharge | null>(null);
  if (!rows.length) return null;
  return <>{rows.map((x) => <p className="alert bad" key={x.id}>Boleto de {money(x.received ?? x.amount)} pago em {date(x.paid_on)}, mas a mensalidade já estava paga ou cancelada. Confira e devolva. {(role === "admin" || role === "financeiro") && <button className="btn small" onClick={() => setPick(x)}>Já resolvi</button>}</p>)}
    {pick && <Drawer title="Pagamento em dobro" sub={money(pick.received ?? pick.amount)} submit="Marcar como resolvido" onClose={() => setPick(null)} onSubmit={(f) => save(() => store.rpc("resolve_refund", { p_charge: pick.id, p_note: text(f, "note") }), "Resolvido")}><Field label="Como foi resolvido"><textarea name="note" required rows={3} autoFocus placeholder="Devolvido por PIX, por exemplo" /></Field></Drawer>}</>;
}
