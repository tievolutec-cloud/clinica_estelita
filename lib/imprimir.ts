export const esc = (s: string | null | undefined) => (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Imprime (ou salva em PDF) uma folha A4 sem sair da tela. O corpo deve vir com textos já tratados por esc(). */
export function printSheet(clinic: { name: string; document: string | null; phone: string | null }, title: string, body: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open();
  doc.write(`<!doctype html><html lang="pt-BR"><title>${esc(title)}</title><style>@page{size:A4;margin:20mm}body{font:12pt/1.6 Arial,sans-serif;color:#111}header{border-bottom:1.5pt solid #1d5fa8;padding-bottom:8pt;margin-bottom:22pt}header b{font-size:15pt}header small{display:block;color:#444}h1{font-size:15pt;margin:0 0 14pt}p{margin:0 0 9pt;white-space:pre-wrap}table{width:100%;border-collapse:collapse}td,th{padding:5pt 4pt;border-bottom:.5pt solid #bbb;text-align:left}.r{text-align:right}.slip{display:flex;gap:14pt;border:.75pt dashed #888;padding:10pt;margin-bottom:10pt;break-inside:avoid}.slip svg{width:92pt;height:92pt;flex:none}.slip b{font-size:13pt}.slip small{display:block;word-break:break-all;font-size:7.5pt;color:#444}.slip p{margin:0 0 4pt}.sign{margin-top:60pt;width:260pt;border-top:.75pt solid #111;padding-top:4pt}</style>
  <header><b>${esc(clinic.name)}</b><small>${[clinic.document && `CNPJ ${esc(clinic.document)}`, clinic.phone && esc(clinic.phone)].filter(Boolean).join(" · ")}</small></header><h1>${esc(title)}</h1>${body}</html>`);
  doc.close();
  setTimeout(() => { frame.contentWindow!.focus(); frame.contentWindow!.print(); setTimeout(() => frame.remove(), 60000); }, 150);
}
