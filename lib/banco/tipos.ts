import type { BankCharge, BankProvider, BankSettings } from "../types";

/** Chaves do banco. Só existem no servidor; no banco de dados ficam cifradas. */
export type Secret = { clientId?: string; clientSecret?: string; cert?: string; key?: string; apiKey?: string };
export type Conn = { provider: BankProvider; sandbox: boolean; settings: BankSettings; secret: Secret };
export type Payer = { name: string; document: string; email: string | null; street: string; number: string; district: string; city: string; uf: string; zip: string };
export type NewCharge = { id: string; number: number; amount: number; due: string; description: string; fine: number; interest: number; days: number; payer: Payer };
/** Situação de um boleto, já traduzida do vocabulário de cada banco. */
export type BankState = { external: string; status: BankCharge["status"]; line?: string | null; pix?: string | null; message?: string | null; received?: number; fee?: number; paidOn?: string };

export interface Bank {
  /** Lança um erro legível quando as chaves não funcionam. */
  test(): Promise<void>;
  /** Pede ao banco que avise o sistema quando um boleto for pago. */
  webhook(url: string, email: string): Promise<void>;
  create(c: NewCharge): Promise<string>;
  /** Acha um boleto que o banco criou mas cuja resposta se perdeu. */
  find(c: { id: string; number: number; createdAt: string; due: string }): Promise<string | null>;
  get(external: string): Promise<BankState>;
  cancel(external: string): Promise<void>;
  pdf(external: string): Promise<Uint8Array>;
}
export class BankError extends Error {
  /** certain: o banco respondeu que recusou. Sem isso, o boleto pode ter sido criado. */
  constructor(message: string, readonly certain = true, readonly status = 0) { super(message); }
}
export const digits = (v: string | null | undefined) => (v || "").replace(/\D/g, "");
/** Referência curta e única: o Inter aceita até 15 caracteres. */
export const reference = (n: number) => `EST${n}`;

export function payerProblem(p: Payer, provider: BankProvider) {
  if (![11, 14].includes(digits(p.document).length)) return "Falta o CPF do titular.";
  if (provider === "asaas") return null;
  const missing = [!p.street && "rua", digits(p.zip).length !== 8 && "CEP", !p.city && "cidade", p.uf.length !== 2 && "UF"].filter(Boolean);
  return missing.length ? `Falta no cadastro do titular: ${missing.join(", ")}.` : null;
}
