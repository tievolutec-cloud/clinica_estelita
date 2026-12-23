export const money = (v: number | null | undefined) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const pad = (n: number) => String(n).padStart(2, "0");
/** Data local no formato AAAA-MM-DD (toISOString usaria UTC e viraria o dia às 21h). */
export const isoDay = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const atTime = (day: string, time = "00:00") => new Date(`${day}T${time}:00`);
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const time = (v: string) => { const d = new Date(v); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const date = (v: string | null | undefined) => {
  if (!v) return "–";
  const day = v.length === 10 ? v : isoDay(new Date(v));
  return day.split("-").reverse().join("/");
};
export const dateTime = (v: string) => `${date(v)} às ${time(v)}`;
export const longDay = (d: Date) => { const s = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }); return s[0].toUpperCase() + s.slice(1); };
export function age(birth: string | null) {
  if (!birth) return null;
  const [y, m, d] = birth.split("-").map(Number), n = new Date();
  return n.getFullYear() - y - (n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d) ? 1 : 0);
}
export const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const digits = (s: string) => s.replace(/\D/g, "");
export function phone(v: string | null) {
  const d = digits(v || "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : v || "–";
}
export function cpf(v: string | null) { const d = digits(v || ""); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : v || "–"; }
export function validCpf(v: string) {
  const d = digits(v);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const check = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); return ((s * 10) % 11) % 10; };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}
export const initials = (n: string) => { const p = n.split(" ").filter(Boolean); return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase(); };
export const firstName = (n: string) => n.split(" ")[0];
export function whatsapp(number: string | null, text: string) {
  const d = digits(number || "");
  if (d.length < 10) return null;
  return `https://wa.me/${d.length > 11 ? d : "55" + d}?text=${encodeURIComponent(text)}`;
}
