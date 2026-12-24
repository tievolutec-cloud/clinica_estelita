import { request } from "node:https";
import { BankError } from "./tipos";

type Opts = { method?: string; headers?: Record<string, string>; body?: string; cert?: string; key?: string };
/** HTTPS com certificado de cliente, que o fetch não oferece. */
export function call(url: string, { method = "GET", headers = {}, body, cert, key }: Opts = {}) {
  return new Promise<{ status: number; body: Buffer }>((ok, no) => {
    const lost = () => new BankError("O banco não respondeu. Confira de novo em alguns minutos.", false);
    let req;
    try {
      req = request(url, { method, headers: { "User-Agent": "clinica-estelita", ...(body ? { "Content-Length": String(Buffer.byteLength(body)) } : {}), ...headers }, cert, key, timeout: 20000 }, (res) => {
        const parts: Buffer[] = [];
        res.on("data", (d: Buffer) => parts.push(d)); res.on("error", () => no(lost()));
        res.on("end", () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(parts) }));
      });
    } catch { return no(new BankError("O certificado ou a chave não são válidos.")); }
    req.on("timeout", () => req.destroy()); req.on("error", () => no(lost()));
    req.end(body);
  });
}
export function json<T>(r: { status: number; body: Buffer }, bank: string): T {
  let data: unknown = null;
  try { data = r.body.length ? JSON.parse(r.body.toString("utf8")) : null; } catch { /* resposta que não é JSON */ }
  if (r.status >= 200 && r.status < 300) return data as T;
  if (r.status === 401 || r.status === 403) throw new BankError(`O ${bank} recusou as chaves. Confira os dados e as permissões da integração.`, true, r.status);
  const d = (data ?? {}) as { detail?: string; title?: string; violacoes?: { razao?: string }[]; errors?: { description?: string }[] };
  const why = d.errors?.map((e) => e.description).filter(Boolean).join(" ") || d.violacoes?.map((v) => v.razao).filter(Boolean).join(" ") || d.detail || d.title;
  throw new BankError(`${bank}: ${why || `erro ${r.status}`}`.slice(0, 300), r.status < 500, r.status);
}
