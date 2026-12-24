/** Reduz uma imagem no navegador. Usada só na miniatura: o arquivo original é guardado intacto. */
export async function shrink(file: Blob, max: number): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("Não foi possível abrir esta imagem. Use JPG, PNG ou WebP."); });
  const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Não foi possível abrir esta imagem."))), "image/jpeg", 0.82));
}
