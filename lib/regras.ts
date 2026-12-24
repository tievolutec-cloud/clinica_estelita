import type { ByMethod, CashMovement, FinStatus, Installment, Method, Role, StockItem } from "./types";

export const METHODS: { id: Method; label: string }[] = [
  { id: "dinheiro", label: "Dinheiro" }, { id: "pix", label: "PIX" }, { id: "debito", label: "Cartão de débito" },
  { id: "credito", label: "Cartão de crédito" }, { id: "transferencia", label: "Transferência" }, { id: "boleto", label: "Boleto" },
];
export const methodLabel = (m: string | null) => METHODS.find((x) => x.id === m)?.label ?? "Sem forma";
export const cents = (n: number) => Math.round(Number(n || 0) * 100) / 100;
export const sum = (values: number[]) => cents(values.reduce((a, b) => a + Number(b || 0), 0));

/** Saldo esperado por forma. Só "dinheiro" representa o que está fisicamente na gaveta. */
export function expectedByMethod(opening: number, movements: Pick<CashMovement, "movement_type" | "payment_method" | "amount">[]): Record<Method, number> {
  const out: Record<Method, number> = { dinheiro: cents(opening), pix: 0, debito: 0, credito: 0, transferencia: 0, boleto: 0 };
  for (const m of movements) {
    const sign = m.movement_type === "entrada" || m.movement_type === "suprimento" ? 1 : -1;
    out[m.payment_method] = cents(out[m.payment_method] + sign * Number(m.amount));
  }
  return out;
}
export function differences(expected: ByMethod, counted: ByMethod): Record<Method, number> {
  return Object.fromEntries(METHODS.map(({ id }) => [id, cents((counted[id] ?? 0) - (expected[id] ?? 0))])) as Record<Method, number>;
}

/** Divide em parcelas sem perder centavos: a sobra vai nas primeiras. */
export function splitInstallments(total: number, count: number): number[] {
  const all = Math.round(total * 100), base = Math.floor(all / count), rest = all - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < rest ? 1 : 0)) / 100);
}
export function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
export const open = (i: Pick<Installment, "amount" | "paid_amount">) => cents(Number(i.amount) - Number(i.paid_amount));
export function finStatus(row: { amount: number; paid_amount: number; due_date: string; status: FinStatus }, today: string): FinStatus {
  if (row.status === "cancelado") return "cancelado";
  if (open(row) <= 0) return "pago";
  if (row.due_date < today) return "vencido";
  return row.paid_amount > 0 ? "parcial" : "pendente";
}

/** "2 caixas e 40 un": mostra a embalagem fechada e o que sobrou aberto. */
export function stockText(q: number, item: Pick<StockItem, "unit" | "pack_name" | "pack_size">) {
  const n = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  const units = (x: number) => `${n(x)} ${item.unit}${x > 1 && item.unit.length > 3 && !item.unit.endsWith("s") ? "s" : ""}`;
  if (!item.pack_name || !item.pack_size || q < item.pack_size) return units(q);
  const packs = Math.floor(q / item.pack_size), rest = cents(q - packs * item.pack_size);
  return `${n(packs)} ${item.pack_name}${packs > 1 ? "s" : ""}${rest ? ` e ${units(rest)}` : ""}`;
}

export type Screen = "inicio" | "agenda" | "pacientes" | "proteses" | "contatos" | "orcamentos" | "caixa" | "financeiro" | "estoque" | "relatorios" | "configuracoes";
const ACCESS: Record<Screen, Role[]> = {
  inicio: ["admin", "recepcao", "dentista", "financeiro", "gestor"],
  agenda: ["admin", "recepcao", "dentista", "gestor"],
  pacientes: ["admin", "recepcao", "dentista", "financeiro", "gestor"],
  proteses: ["admin", "recepcao", "dentista", "gestor"],
  contatos: ["admin", "recepcao", "gestor"],
  orcamentos: ["admin", "recepcao", "dentista", "gestor"],
  caixa: ["admin", "recepcao", "financeiro", "gestor"],
  financeiro: ["admin", "financeiro", "gestor"],
  estoque: ["admin", "recepcao", "dentista", "gestor"],
  relatorios: ["admin", "financeiro", "gestor"],
  configuracoes: ["admin"],
};
export const canSee = (role: Role, screen: Screen) => ACCESS[screen].includes(role);
export const can = {
  clinical: (r: Role) => r === "admin" || r === "dentista",
  frontDesk: (r: Role) => ["admin", "recepcao", "dentista"].includes(r),
  cash: (r: Role) => ["admin", "recepcao", "financeiro"].includes(r),
  stock: (r: Role) => r === "admin" || r === "recepcao",
  assets: (r: Role) => r === "admin",
  finance: (r: Role) => ["admin", "financeiro"].includes(r),
};
export const ROLE_LABEL: Record<Role, string> = { admin: "Administração", recepcao: "Recepção", dentista: "Dentista", financeiro: "Financeiro", gestor: "Gestão" };
