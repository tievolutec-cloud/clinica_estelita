"use client";

import { useEffect, useState } from "react";
import { FileText, Plus } from "lucide-react";
import { date, isoDay } from "@/lib/format";
import { shrink } from "@/lib/imagem";
import type { PatientFile } from "@/lib/types";
import { useApp, useRows } from "../app-context";
import { Card, Drawer, Empty, Failed, Field, Loading, orNull, text } from "../ui";

const KINDS = ["Panorâmica", "Periapical", "Interproximal", "Foto", "Tomografia", "Laudo", "Outro"], MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"], MAX = 20 * 1024 * 1024;

/** Links temporários dos arquivos privados. */
function useUrls(paths: string[]) {
  const { store } = useApp(), [urls, setUrls] = useState<Record<string, string>>({}), key = JSON.stringify(paths);
  useEffect(() => { const list = JSON.parse(key) as string[]; if (!list.length) return; let live = true; store.fileUrls(list).then((u) => { if (live) setUrls((old) => ({ ...old, ...u })); }, () => {}); return () => { live = false; }; }, [store, key]);
  return urls;
}

export function Imagens({ patientId }: { patientId: string }) {
  const { can } = useApp(), { rows, loading, error } = useRows("patient_files", { eq: { patient_id: patientId, archived_at: null }, order: ["taken_at", "desc"] }), [adding, setAdding] = useState(false), [open, setOpen] = useState<PatientFile | null>(null);
  const urls = useUrls(rows.flatMap((f) => (f.thumb_path ? [f.thumb_path] : [])));
  return <Card title="Radiografias e imagens" action={can("prontuario.editar") && <button className="btn small" onClick={() => setAdding(true)}><Plus size={15} />Adicionar</button>}><Failed error={error} />
    {loading ? <Loading /> : rows.length ? <ul className="gallery">{rows.map((f) => <li key={f.id}><button onClick={() => setOpen(f)}><span className="thumb">{f.thumb_path ? urls[f.thumb_path] && <img src={urls[f.thumb_path]} alt="" loading="lazy" /> : <FileText size={34} />}</span><strong>{f.kind}{f.tooth_number ? `, dente ${f.tooth_number}` : ""}</strong><small>{date(f.taken_at)}</small></button></li>)}</ul> : <Empty title="Nenhuma imagem" text="Guarde aqui radiografias, fotos e laudos em PDF." />}
    {adding && <Upload patientId={patientId} onClose={() => setAdding(false)} />}{open && <Viewer file={open} onClose={() => setOpen(null)} />}</Card>;
}

function Upload({ patientId, onClose }: { patientId: string; onClose: () => void }) {
  const { store, save } = useApp(), [files, setFiles] = useState<File[]>([]), [sent, setSent] = useState(0);
  async function send(f: FormData) {
    const wrong = files.find((x) => !MIME.includes(x.type)), big = files.find((x) => x.size > MAX);
    if (wrong) throw new Error(`"${wrong.name}" não é JPG, PNG, WebP ou PDF.`);
    if (big) throw new Error(`"${big.name}" passa de 20 MB.`);
    const row = { patient_id: patientId, kind: text(f, "kind"), tooth_number: Number(text(f, "tooth")) || null, taken_at: text(f, "date"), notes: orNull(f, "notes") };
    await save(async () => {
      for (const [i, file] of files.entries()) {
        const name = `${patientId}/${crypto.randomUUID()}`, ext = file.type.split("/")[1], thumb = file.type === "application/pdf" ? null : await shrink(file, 480);
        const path = await store.putFile(`${name}.${ext}`, file), thumb_path = thumb && (await store.putFile(`${name}.thumb.jpeg`, thumb));
        await store.insert("patient_files", { ...row, path, thumb_path, mime: file.type });
        setSent(i + 1);
        // Se um arquivo falhar, os já enviados não entram de novo na próxima tentativa.
        setFiles((old) => old.filter((x) => x !== file));
      }
    }, files.length > 1 ? `${files.length} arquivos guardados` : "Arquivo guardado");
  }
  return <Drawer title="Adicionar imagem" submit="Guardar na ficha" disabled={!files.length} onClose={onClose} onSubmit={send}>
    <Field label="Arquivos" hint="JPG, PNG, WebP ou PDF, até 20 MB cada. O original é guardado sem perder qualidade."><input type="file" multiple accept={MIME.join(",")} onChange={(e) => setFiles([...(e.target.files ?? [])])} /></Field>
    {files.length > 0 && <p className="muted">{files.length === 1 ? files[0].name : `${files.length} arquivos escolhidos`}{sent > 0 && `, ${sent} já guardados`}</p>}
    <div className="form"><Field label="Tipo"><select name="kind">{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field><Field label="Data da imagem"><input type="date" name="date" required max={isoDay()} defaultValue={isoDay()} /></Field><Field label="Dente"><input name="tooth" inputMode="numeric" pattern="[1-8][1-8]" maxLength={2} placeholder="Opcional" title="Número do dente, de 11 a 88" /></Field><Field label="Observação" wide><textarea name="notes" rows={3} /></Field></div></Drawer>;
}

function Viewer({ file: f, onClose }: { file: PatientFile; onClose: () => void }) {
  const { store, save, can } = useApp(), url = useUrls([f.path])[f.path], [archive, setArchive] = useState(false), pdf = f.mime === "application/pdf";
  return <Drawer key={archive ? "arquivar" : "ver"} title={`${f.kind}${f.tooth_number ? `, dente ${f.tooth_number}` : ""}`} sub={date(f.taken_at)} size="large" submit={archive ? "Arquivar" : undefined} danger={archive} onClose={archive ? () => setArchive(false) : onClose}
    onSubmit={archive ? async (d) => { await save(() => store.update("patient_files", f.id, { archived_at: new Date().toISOString(), archive_reason: text(d, "reason") }), "Imagem arquivada"); setTimeout(onClose, 150); } : undefined}
    extra={!archive && can("prontuario.editar") && <button type="button" className="link" onClick={() => setArchive(true)}>Arquivar</button>}>
    {archive ? <><p>A imagem sai da ficha, mas continua guardada, porque faz parte do prontuário.</p><Field label="Motivo"><textarea name="reason" required rows={3} autoFocus /></Field></>
      : <>{!url ? <Loading /> : pdf ? <a className="btn primary" href={url} target="_blank" rel="noreferrer">Abrir PDF</a> : <a href={url} target="_blank" rel="noreferrer" title="Abrir em tamanho original"><img className="full-image" src={url} alt={`${f.kind} de ${date(f.taken_at)}`} /></a>}{!pdf && url && <p className="muted">Toque na imagem para abrir em tamanho original.</p>}{f.notes && <p>{f.notes}</p>}</>}</Drawer>;
}
