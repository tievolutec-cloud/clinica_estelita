import { call, json } from "./http";
import { BankError, digits, type Bank, type BankState, type Conn } from "./tipos";

type Payment = { id: string; status: string; deleted?: boolean; value: number; netValue?: number; clientPaymentDate?: string | null; paymentDate?: string | null; bankSlipUrl?: string | null };

/** API v3 do Asaas. */
export function asaas({ sandbox, secret }: Conn, base = sandbox ? "https://api-sandbox.asaas.com/v3" : "https://api.asaas.com/v3"): Bank {
  const api = async <T>(path: string, method = "GET", body?: unknown) => json<T>(await call(base + path, { method, headers: { access_token: secret.apiKey ?? "", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), "Asaas");
  return {
    async test() { await api("/payments?limit=1"); },
    async webhook(url, email) {
      const old = await api<{ data?: { id: string; url: string; name: string }[] }>("/webhooks?limit=100"), hook = { name: "Clinica Estelita", url, email, enabled: true, interrupted: false, apiVersion: 3, sendType: "SEQUENTIALLY", events: ["PAYMENT_RECEIVED", "PAYMENT_CONFIRMED", "PAYMENT_DELETED", "PAYMENT_OVERDUE"] };
      const mine = old?.data?.find((w) => w.name === hook.name);
      await api(mine ? `/webhooks/${mine.id}` : "/webhooks", mine ? "PUT" : "POST", hook);
    },
    async create(c) {
      const doc = digits(c.payer.document), found = await api<{ data?: { id: string }[] }>(`/customers?cpfCnpj=${doc}&limit=1`);
      // Sem avisos do Asaas ao paciente: eles são cobrados à parte.
      const customer = found?.data?.[0]?.id ?? (await api<{ id: string }>("/customers", "POST", { name: c.payer.name, cpfCnpj: doc, email: c.payer.email || undefined, address: c.payer.street || undefined, addressNumber: c.payer.number || undefined, province: c.payer.district || undefined, postalCode: digits(c.payer.zip) || undefined, notificationDisabled: true })).id;
      return (await api<Payment>("/payments", "POST", { customer, billingType: "BOLETO", value: c.amount, dueDate: c.due, description: c.description, externalReference: c.id, daysAfterDueDateToRegistrationCancellation: c.days, ...(c.fine ? { fine: { value: c.fine } } : {}), ...(c.interest ? { interest: { value: c.interest } } : {}) })).id;
    },
    async find(c) { return (await api<{ data?: Payment[] }>(`/payments?externalReference=${encodeURIComponent(c.id)}&limit=1`))?.data?.[0]?.id ?? null; },
    async get(external): Promise<BankState> {
      const id = encodeURIComponent(external), p = await api<Payment>(`/payments/${id}`);
      if (p.deleted) return { external, status: "cancelado" };
      if (["RECEIVED", "CONFIRMED"].includes(p.status)) return { external, status: "pago", received: p.value, fee: p.netValue ? Math.max(0, Math.round((p.value - p.netValue) * 100) / 100) : 0, paidOn: (p.clientPaymentDate || p.paymentDate || "").slice(0, 10) || undefined };
      if (/REFUND|CHARGEBACK/.test(p.status) || p.status === "RECEIVED_IN_CASH") return { external, status: "cancelado", message: "O boleto mudou de situação direto no Asaas. Confira lá." };
      const line = await api<{ identificationField?: string }>(`/payments/${id}/identificationField`);
      // O PIX no boleto só existe se a conta Asaas tiver chave PIX.
      const pix = await api<{ payload?: string }>(`/payments/${id}/pixQrCode`).catch(() => null);
      return { external, status: line?.identificationField ? "aberto" : "emitindo", line: line?.identificationField, pix: pix?.payload };
    },
    async cancel(external) { await api(`/payments/${encodeURIComponent(external)}`, "DELETE"); },
    async pdf(external) {
      const p = await api<Payment>(`/payments/${encodeURIComponent(external)}`), url = p.bankSlipUrl ? new URL(p.bankSlipUrl) : null;
      if (!url || url.protocol !== "https:" || !/(^|\.)asaas\.com$/.test(url.hostname)) throw new BankError("O Asaas não devolveu o PDF.");
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new BankError("O Asaas não devolveu o PDF.");
      return new Uint8Array(await r.arrayBuffer());
    },
  };
}
