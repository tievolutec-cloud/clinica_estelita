const plain = (s: string, max: number) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .-]/g, "").trim().slice(0, max).trim();
const field = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;
function crc16(text: string) {
  let crc = 0xffff;
  for (const c of text) { crc ^= c.charCodeAt(0) << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
/** CPF, CNPJ e telefone podem ser digitados com pontuação. Telefone precisa começar com +55. */
export function pixKey(raw: string) {
  const k = raw.trim();
  if (k.includes("@")) return k.toLowerCase();
  if (k.startsWith("+")) return `+${k.replace(/\D/g, "")}`;
  return /^[\d./-]+$/.test(k) ? k.replace(/\D/g, "") : k.toLowerCase();
}
/** "Copia e cola" de PIX estático (padrão BR Code do Banco Central). O dinheiro cai direto na chave; a baixa é feita por quem recebe. */
export function pixCode(p: { key: string; name: string; city: string; amount: number; id: string }) {
  const body = field("00", "01") + field("26", field("00", "br.gov.bcb.pix") + field("01", pixKey(p.key))) + field("52", "0000") + field("53", "986") + (p.amount > 0 ? field("54", p.amount.toFixed(2)) : "") + field("58", "BR")
    + field("59", plain(p.name, 25) || "CLINICA") + field("60", plain(p.city, 15) || "BRASIL") + field("62", field("05", p.id.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***")) + "6304";
  return body + crc16(body);
}
