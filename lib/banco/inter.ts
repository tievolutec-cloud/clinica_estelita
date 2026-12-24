import { call, json } from "./http";
import { BankError, digits, reference, type Bank, type BankState, type Conn, type NewCharge } from "./tipos";

type Item = { cobranca: { codigoSolicitacao?: string; seuNumero: string; situacao: string; dataSituacao?: string; valorTotalRecebido?: number | string }; boleto?: { linhaDigitavel?: string }; pix?: { pixCopiaECola?: string } };
const PATH = "/cobranca/v3/cobrancas";

/** API Cobrança v3 do Banco Inter Empresas (boleto com PIX). */
export function inter({ sandbox, settings, secret }: Conn, host = sandbox ? "https://cdpj-sandbox.partners.uatinter.co" : "https://cdpj.partners.bancointer.com.br"): Bank {
  const tls = { cert: secret.cert, key: secret.key }, account = digits(settings.account);
  let token: Promise<string> | null = null;
  const login = () => (token ??= call(`${host}/oauth/v2/token`, { ...tls, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: secret.clientId ?? "", client_secret: secret.clientSecret ?? "", grant_type: "client_credentials", scope: "boleto-cobranca.read boleto-cobranca.write" }).toString() }).then((r) => json<{ access_token: string }>(r, "Inter").access_token));
  const api = async <T>(path: string, method = "GET", body?: unknown) => {
    const headers: Record<string, string> = { Authorization: `Bearer ${await login()}`, "Content-Type": "application/json" };
    if (account) headers["x-conta-corrente"] = account;
    return json<T>(await call(host + path, { ...tls, method, headers, body: body ? JSON.stringify(body) : undefined }), "Inter");
  };
  return {
    async test() { await login(); },
    async webhook(url) { await api(`${PATH}/webhook`, "PUT", { webhookUrl: url }); },
    async create(c: NewCharge) {
      const doc = digits(c.payer.document);
      const r = await api<{ codigoSolicitacao: string }>(PATH, "POST", {
        seuNumero: reference(c.number), valorNominal: c.amount, dataVencimento: c.due, numDiasAgenda: c.days,
        pagador: { cpfCnpj: doc, tipoPessoa: doc.length === 14 ? "JURIDICA" : "FISICA", nome: c.payer.name.slice(0, 100), endereco: c.payer.street.slice(0, 90), numero: c.payer.number.slice(0, 10), bairro: c.payer.district.slice(0, 60), cidade: c.payer.city.slice(0, 60), uf: c.payer.uf.toUpperCase(), cep: digits(c.payer.zip), ...(c.payer.email ? { email: c.payer.email.slice(0, 50) } : {}) },
        ...(c.fine ? { multa: { codigo: "PERCENTUAL", taxa: c.fine } } : {}), ...(c.interest ? { mora: { codigo: "TAXAMENSAL", taxa: c.interest } } : {}),
        mensagem: { linha1: c.description.slice(0, 78) },
      });
      return r.codigoSolicitacao;
    },
    async find(c) {
      const q = new URLSearchParams({ dataInicial: c.due, dataFinal: c.due, filtrarDataPor: "VENCIMENTO", seuNumero: reference(c.number) });
      const r = await api<{ cobrancas?: Item[] }>(`${PATH}?${q}`);
      return r?.cobrancas?.find((x) => x.cobranca.seuNumero === reference(c.number))?.cobranca.codigoSolicitacao ?? null;
    },
    async get(external): Promise<BankState> {
      const { cobranca: c, boleto, pix } = await api<Item>(`${PATH}/${encodeURIComponent(external)}`), base = { external, line: boleto?.linhaDigitavel, pix: pix?.pixCopiaECola };
      if (c.situacao === "RECEBIDO") return { ...base, status: "pago", received: Number(c.valorTotalRecebido), paidOn: c.dataSituacao?.slice(0, 10) };
      if (c.situacao === "MARCADO_RECEBIDO") return { ...base, status: "cancelado", message: "Marcado como recebido direto no Inter. Confira e receba no caixa, se for o caso." };
      if (c.situacao === "CANCELADO" || c.situacao === "EXPIRADO") return { ...base, status: "cancelado", message: c.situacao === "EXPIRADO" ? "O boleto expirou no banco." : null };
      if (c.situacao === "FALHA_EMISSAO") return { ...base, status: "erro", message: "O Inter não conseguiu emitir. Confira o cadastro do titular." };
      // O Inter emite em segundo plano: sem linha digitável, ainda está processando.
      return { ...base, status: base.line ? "aberto" : "emitindo" };
    },
    async cancel(external) { await api(`${PATH}/${encodeURIComponent(external)}/cancelar`, "POST", { motivoCancelamento: "ACERTOS" }); },
    async pdf(external) {
      const r = await api<{ pdf: string }>(`${PATH}/${encodeURIComponent(external)}/pdf`);
      if (!r?.pdf) throw new BankError("O Inter não devolveu o PDF.");
      return Buffer.from(r.pdf, "base64");
    },
  };
}
