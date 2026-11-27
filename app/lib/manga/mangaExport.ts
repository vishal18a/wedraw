import type { CanvasDimensions } from "../canvas/canvasDocument";
import { compositeLayers } from "../canvas/layerCompositor";
import type { MangaPage, MangaProject } from "./manga";
import { drawMangaObjects } from "./mangaRender";

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text);
const free = (canvas: HTMLCanvasElement) => { canvas.width = canvas.height = 1; };

/** The returned full-resolution canvas belongs to the caller. */
export function renderMangaPage(page: MangaPage, size: CanvasDimensions, includeGuides = false): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const pool: HTMLCanvasElement[] = [];
  try {
    canvas.width = size.width; canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to allocate the manga export canvas.");
    const doc = page.document;
    compositeLayers(ctx, doc?.layers ?? [], (id) => doc?.canvases.get(id), pool, doc?.background ?? { mode: "white", color: "#ffffff" });
    drawMangaObjects(ctx, page.objects, size, includeGuides);
    return canvas;
  } catch (error) { free(canvas); throw error; }
  finally { pool.forEach(free); }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Unable to encode the manga page.")), type, 0.95));
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  try {
    anchor.href = url; anchor.download = filename; document.body.appendChild(anchor); anchor.click();
  } finally {
    anchor.remove();
    // Keep the URL alive until the browser has begun consuming the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function exportMangaPNG(page: MangaPage, size: CanvasDimensions, includeGuides = false): Promise<Blob> {
  const canvas = renderMangaPage(page, size, includeGuides);
  try { return await canvasBlob(canvas, "image/png"); }
  finally { free(canvas); }
}

export async function downloadMangaPNG(page: MangaPage, size: CanvasDimensions, filename: string, includeGuides = false) {
  downloadBlob(await exportMangaPNG(page, size, includeGuides), filename);
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let crc = n;
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc >>> 0;
});
function updateCrc32(crc: number, data: Uint8Array) {
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return crc;
}
async function crc32Blob(blob: Blob) {
  let crc = 0xffffffff;
  for (let offset = 0; offset < blob.size; offset += 1024 * 1024) {
    crc = updateCrc32(crc, new Uint8Array(await blob.slice(offset, offset + 1024 * 1024).arrayBuffer()));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function header(length: number) {
  const data = new Uint8Array(length), view = new DataView(data.buffer);
  return { data, u16: (at: number, n: number) => view.setUint16(at, n, true), u32: (at: number, n: number) => view.setUint32(at, n, true) };
}

export async function createStoredZip(entries: readonly { name: string; data: Blob }[]): Promise<Blob> {
  if (entries.length > 65535) throw new Error("Too many files for a ZIP archive.");
  const parts: BlobPart[] = [], directory: BlobPart[] = [];
  let offset = 0, directoryLength = 0;
  for (const entry of entries) {
    const name = bytes(entry.name), size = entry.data.size;
    if (!name.length || name.length > 65535 || size > 0xffffffff) throw new Error("A file exceeds the ZIP archive limits.");
    const crc = await crc32Blob(entry.data);
    if (offset + 30 + name.length + size > 0xffffffff) throw new Error("The ZIP archive exceeds 4 GB.");
    const local = header(30);
    local.u32(0, 0x04034b50); local.u16(4, 20); local.u16(6, 0x800); local.u16(12, 0x21);
    local.u32(14, crc); local.u32(18, size); local.u32(22, size); local.u16(26, name.length);
    parts.push(local.data, name, entry.data);
    const central = header(46);
    central.u32(0, 0x02014b50); central.u16(4, 20); central.u16(6, 20); central.u16(8, 0x800); central.u16(14, 0x21);
    central.u32(16, crc); central.u32(20, size); central.u32(24, size); central.u16(28, name.length); central.u32(42, offset);
    directory.push(central.data, name); directoryLength += 46 + name.length;
    offset += 30 + name.length + size;
  }
  if (offset + directoryLength > 0xffffffff) throw new Error("The ZIP archive exceeds 4 GB.");
  const end = header(22);
  end.u32(0, 0x06054b50); end.u16(8, entries.length); end.u16(10, entries.length); end.u32(12, directoryLength); end.u32(16, offset);
  return new Blob([...parts, ...directory, end.data], { type: "application/zip" });
}

/** Stored ZIP entries are emitted in canonical page order, including RTL projects. */
export async function exportMangaImages(project: MangaProject, includeGuides = false): Promise<Blob> {
  if (!project.pages.length) throw new Error("Add a page before exporting.");
  if (project.pages.length > 65535) throw new Error("Too many pages for a ZIP archive.");
  const digits = Math.max(3, String(project.pages.length).length);
  const entries: { name: string; data: Blob }[] = [];
  for (const [index, page] of project.pages.entries()) {
    const canvas = renderMangaPage(page, project.size, includeGuides);
    let blob: Blob;
    try { blob = await canvasBlob(canvas, "image/png"); } finally { free(canvas); }
    entries.push({ name: `page-${String(index + 1).padStart(digits, "0")}.png`, data: blob });
  }
  return createStoredZip(entries);
}

export async function exportFinishedManga(project: MangaProject): Promise<Blob> {
  if (!project.pages.length) throw new Error("Add a page before exporting.");
  if (project.pages.length === 1) return exportMangaPNG(project.pages[0], project.size);
  return exportMangaImages(project);
}

/** JPEG streams retain the page's pixel dimensions; all PDF offsets count bytes. */
export async function exportMangaPDF(project: MangaProject, includeGuides = false): Promise<Blob> {
  if (!project.pages.length) throw new Error("Add a page before exporting.");
  const parts: BlobPart[] = [], offsets: number[] = [0];
  let length = 0;
  const append = (part: Uint8Array<ArrayBuffer> | Blob) => { parts.push(part); length += part instanceof Blob ? part.size : part.byteLength; };
  const text = (value: string) => append(bytes(value));
  const object = (id: number, content: string) => { offsets[id] = length; text(`${id} 0 obj\n${content}\nendobj\n`); };
  append(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  object(1, `<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /Direction /${project.direction === "rtl" ? "R2L" : "L2R"} >> >>`);
  object(2, `<< /Type /Pages /Count ${project.pages.length} /Kids [${project.pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
  const { width, height } = project.size;
  for (const [index, page] of project.pages.entries()) {
    const canvas = renderMangaPage(page, project.size, includeGuides);
    let jpeg: Blob;
    try {
      const ctx = canvas.getContext("2d")!;
      ctx.save(); ctx.globalCompositeOperation = "destination-over"; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height); ctx.restore();
      jpeg = await canvasBlob(canvas, "image/jpeg");
      if (jpeg.type !== "image/jpeg") throw new Error("This browser cannot encode JPEG pages for PDF.");
    } finally { free(canvas); }
    const id = 3 + index * 3;
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im0 ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R >>`);
    offsets[id + 1] = length;
    text(`${id + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`);
    append(jpeg); text("\nendstream\nendobj\n");
    const commands = `q\n${width} 0 0 ${height} 0 0 cm\n/Im0 Do\nQ\n`;
    object(id + 2, `<< /Length ${bytes(commands).length} >>\nstream\n${commands}endstream`);
  }
  const xref = length, count = 3 + project.pages.length * 3;
  if (length > 9999999999) throw new Error("The PDF is too large.");
  text(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) text(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  text(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}
