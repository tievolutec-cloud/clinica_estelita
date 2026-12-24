import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, X509Certificate, createPrivateKey } from "node:crypto";
import { BankError, type Secret } from "./tipos";

const master = () => {
  const v = process.env.BOLETO_SECRET;
  if (!v || v.length < 32) throw new BankError("Falta configurar BOLETO_SECRET no servidor.");
  return scryptSync(v, "clinica-estelita-boletos", 32);
};
export function lock(s: Secret) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", master(), iv), body = Buffer.concat([c.update(JSON.stringify(s), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}
export function unlock(v: string): Secret {
  try {
    const [iv, tag, body] = v.split(".").map((x) => Buffer.from(x, "base64")), d = createDecipheriv("aes-256-gcm", master(), iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString("utf8")) as Secret;
  } catch (e) { if (e instanceof BankError) throw e; throw new BankError("Não foi possível abrir as chaves guardadas. Cadastre o banco de novo."); }
}
export const newToken = () => randomBytes(32).toString("hex");
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");

/** Confere se certificado e chave formam um par e devolve a validade. */
export function checkCert(cert: string, key: string) {
  let x: X509Certificate, k;
  try { x = new X509Certificate(cert); k = createPrivateKey(key); } catch { throw new BankError("Os arquivos não são um certificado e uma chave válidos (.crt e .key)."); }
  if (!x.checkPrivateKey(k)) throw new BankError("A chave não é deste certificado. Use os dois arquivos do mesmo download.");
  const until = new Date(x.validTo);
  if (until < new Date()) throw new BankError("Este certificado já venceu. Baixe um novo no banco.");
  return until.toISOString().slice(0, 10);
}
