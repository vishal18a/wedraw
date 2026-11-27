import type { MangaProject } from "./manga";
import { MANGA_MEMORY_LIMIT } from "./manga";
import type { EditorDocument } from "../canvas/editorDocument";
import type { Layer } from "../../components/types";
import { LAYER_MEMORY_LIMIT, validateDimensions } from "../canvas/canvasDocument";
import { validatePrint } from "../settings/printPresets";
import { createDocumentPreview, MAX_DOCUMENT_PREVIEW_BYTES } from "../storage/documentPreview";
import { drawMangaObjects } from "./mangaRender";
import { createStoredZip } from "./mangaExport";
import { normalizeRecentColors } from "../storage/recentColors";

export type MangaProjectEntry = { id: string; title: string; chapter: string; updatedAt: number; pageCount: number; thumbnail?: Blob };
type StoredDocument = Omit<EditorDocument, "canvases" | "undo" | "redo" | "layers"> & {
  layers: (Layer & { image?: Blob })[];
};
type StoredProject = Omit<MangaProject, "pages"> & {
  version: 1;
  pages: (Omit<MangaProject["pages"][number], "document"> & { document?: StoredDocument })[];
};

const invalid = () => new Error("This manga project contains invalid or unsupported saved data.");
const MAX_METADATA_BYTES = 8 * 1024 * 1024;
const projectWriteQueues = new Map<string, Promise<void>>();

function enqueueProjectWrite<T>(projectId: string, operation: () => Promise<T>): Promise<T> {
  const previous = projectWriteQueues.get(projectId);
  let write: Promise<T>;
  try { write = previous ? previous.then(operation) : operation(); }
  catch (error) { write = Promise.reject(error); }
  const tail = write.then(() => undefined, () => undefined);
  projectWriteQueues.set(projectId, tail);
  void tail.then(() => {
    if (projectWriteQueues.get(projectId) === tail) projectWriteQueues.delete(projectId);
  });
  return write;
}

function storageError(error: unknown, action: string): Error {
  if (error instanceof Error && error.name === "QuotaExceededError") {
    return new Error("Manga storage is full. Free some browser storage and try again. Your previous save is unchanged.");
  }
  if (error instanceof Error && error.name === "SecurityError") {
    return new Error("Local manga storage is blocked by your browser. Allow site storage and try again.");
  }
  return new Error(`${action} ${error instanceof Error ? error.message : "Please try again."}`);
}

/** Bound metadata and compressed images, including unrecognized stored fields. */
function storedBytes(project: StoredProject): number {
  let metadata = 0, images = 0;
  try {
    const json = JSON.stringify(project, (key, value: unknown) => {
      metadata += key.length * 2 + 8;
      if (value instanceof Blob) {
        images += value.size;
        check(images <= MANGA_MEMORY_LIMIT);
        return null;
      }
      if (typeof value === "string") metadata += value.length * 2;
      check(metadata <= MAX_METADATA_BYTES);
      return value;
    });
    metadata = json.length * 2;
    check(metadata <= MAX_METADATA_BYTES && metadata + images <= MANGA_MEMORY_LIMIT);
  } catch { throw new Error("This manga project has invalid data or exceeds the stored project size limit (256 MiB; metadata 8 MiB)."); }
  return metadata + images;
}
function check(condition: unknown): asserts condition { if (!condition) throw invalid(); }
function record(value: unknown): asserts value is Record<string, unknown> {
  check(value !== null && typeof value === "object" && !Array.isArray(value));
}
function text(value: unknown, max = 1000): asserts value is string {
  check(typeof value === "string" && value.length <= max);
}
function id(value: unknown): asserts value is string { text(value, 200); check(value.length > 0); }
function number(value: unknown, min: number, max: number): asserts value is number {
  check(typeof value === "number" && Number.isFinite(value) && value >= min && value <= max);
}
function integer(value: unknown, min: number, max: number): asserts value is number {
  number(value, min, max); check(Number.isSafeInteger(value));
}
function choice(value: unknown, values: readonly string[]) { check(typeof value === "string" && values.includes(value)); }
function array(value: unknown, min: number, max: number): asserts value is unknown[] {
  check(Array.isArray(value) && value.length >= min && value.length <= max);
}
function point(value: unknown, bound: number) {
  record(value); number(value.x, -bound, bound); number(value.y, -bound, bound);
}
function rect(value: unknown, bound: number) {
  point(value, bound); record(value); number(value.width, 0, bound); number(value.height, 0, bound);
}

/** Validate the entire chapter before decoding even the first image. */
function validate(value: unknown, images: boolean): asserts value is StoredProject {
  record(value); check(value.version === 1); id(value.id); text(value.title); text(value.chapter);
  number(value.updatedAt, 0, Number.MAX_SAFE_INTEGER); choice(value.direction, ["rtl", "ltr"]);
  record(value.size);
  const size = value.size;
  number(size.width, 1, 8192); number(size.height, 1, 8192);
  check(!validateDimensions(size.width, size.height));
  // Objects may extend past the trim edge, but must have bounded, finite geometry.
  const bound = Math.max(size.width, size.height) * 4;
  array(value.pages, 1, 1000); id(value.activeId);
  const pageIds = new Set<string>();
  let bytes = 0;
  for (const page of value.pages) {
    record(page); id(page.id); check(!pageIds.has(page.id)); pageIds.add(page.id); text(page.name);
    record(page.objects);
    const objects = page.objects;
    array(objects.panels, 0, 10000); array(objects.bubbles, 0, 10000); array(objects.tones, 0, 10000);
    const objectIds = new Set<string>(), panelIds = new Set<string>();
    for (const object of [...objects.panels, ...objects.bubbles, ...objects.tones]) {
      record(object); id(object.id); check(!objectIds.has(object.id)); objectIds.add(object.id); rect(object, bound);
    }
    for (const panel of objects.panels) {
      record(panel); panelIds.add(panel.id as string); array(panel.points, 3, 256);
      for (const p of panel.points) { record(p); number(p.x, 0, 1); number(p.y, 0, 1); }
      number(panel.border, 0, bound); number(panel.inset, 0, bound);
    }
    for (const bubble of objects.bubbles) {
      record(bubble); choice(bubble.kind, ["round", "oval", "thought", "shout", "narration"]);
      text(bubble.text, 100000); number(bubble.fontSize, 1, bound); number(bubble.border, 0, bound);
      choice(bubble.align, ["left", "center", "right"]); point(bubble.tail, bound); check(typeof bubble.hasTail === "boolean");
    }
    for (const tone of objects.tones) {
      record(tone); choice(tone.pattern, ["dots", "lines", "crosshatch"]);
      number(tone.density, 0, 100); number(tone.scale, 0.01, bound); number(tone.rotation, -36000, 36000); number(tone.opacity, 0, 100);
      check(tone.panelId === undefined || panelIds.has(tone.panelId as string));
    }
    check(objects.clipPanelId === null || panelIds.has(objects.clipPanelId as string));
    record(objects.ruler); choice(objects.ruler.kind, ["none", "straight", "parallel", "symmetry", "perspective"]);
    number(objects.ruler.angle, -36000, 36000); point(objects.ruler.origin, bound); check(typeof objects.ruler.visible === "boolean");
    if (page.document === undefined) continue;
    record(page.document);
    const doc = page.document;
    record(doc.size); check(doc.size.width === size.width && doc.size.height === size.height);
    array(doc.layers, 1, 1024);
    const documentBytes = doc.layers.length * size.width * size.height * 4;
    if (documentBytes > LAYER_MEMORY_LIMIT) throw new Error("This manga project contains an invalid page document exceeding the editor's 128 MiB layer memory limit.");
    bytes += documentBytes;
    // Reserve space for one decoded bitmap alongside the restored canvases.
    check(bytes + size.width * size.height * 4 <= MANGA_MEMORY_LIMIT);
    const layerIds = new Set<number>();
    for (const layer of doc.layers) {
      record(layer); integer(layer.id, 1, Number.MAX_SAFE_INTEGER - 1); check(!layerIds.has(layer.id)); layerIds.add(layer.id);
      text(layer.name); number(layer.opacity, 0, 100); choice(layer.blendMode, ["normal", "multiply", "screen", "overlay", "darken", "lighten"]);
      check(typeof layer.alphaLock === "boolean" && typeof layer.clipping === "boolean");
      check(layer.visible === undefined || typeof layer.visible === "boolean");
      check(layer.locked === undefined || typeof layer.locked === "boolean");
      if (images) check(layer.image instanceof Blob && layer.image.type === "image/png" && layer.image.size >= 33);
    }
    integer(doc.activeLayerId, 1, Number.MAX_SAFE_INTEGER - 1); check(layerIds.has(doc.activeLayerId));
    integer(doc.nextLayerId, 1, Number.MAX_SAFE_INTEGER); check([...layerIds].every((n) => n < (doc.nextLayerId as number)));
    record(doc.background); choice(doc.background.mode, ["white", "transparent", "custom"]); text(doc.background.color, 100);
    check(/^#[\da-f]{6}$/i.test(doc.background.color));
    if (doc.selection !== null) {
      rect(doc.selection, bound); record(doc.selection);
      number(doc.selection.x, 0, size.width); number(doc.selection.y, 0, size.height);
      check((doc.selection.x as number) + (doc.selection.width as number) <= size.width && (doc.selection.y as number) + (doc.selection.height as number) <= size.height);
    }
    if (doc.printSettings !== undefined) {
      record(doc.printSettings); text(doc.printSettings.preset); choice(doc.printSettings.unit, ["mm", "in"]);
      check(typeof doc.printSettings.showGuides === "boolean");
      number(doc.printSettings.widthMm, 0.01, 10000); number(doc.printSettings.heightMm, 0.01, 10000);
      number(doc.printSettings.dpi, 72, 600); number(doc.printSettings.bleedMm, 0, 25);
      check(!validatePrint(doc.printSettings as Parameters<typeof validatePrint>[0]));
    }
  }
  check(pageIds.has(value.activeId));
  const storage = storedBytes(value as StoredProject);
  check(bytes + (bytes ? size.width * size.height * 4 : 0) + storage <= MANGA_MEMORY_LIMIT);
}

// No gallery stores or gallery database connections are used here.
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("Local manga storage is unavailable in this browser.")); return; }
    const request = indexedDB.open("trade-manga-projects", 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore("projects", { keyPath: "id" });
      request.result.createObjectStore("entries", { keyPath: "id" });
    };
    request.onerror = () => reject(storageError(request.error, "Could not open manga storage."));
    request.onblocked = () => { blocked = true; reject(new Error("Manga storage is blocked. Close other app tabs and try again.")); };
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return; }
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

async function read(store: "entries" | "projects", key?: string): Promise<unknown> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const request = key === undefined ? tx.objectStore(store).getAll() : tx.objectStore(store).get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(storageError(tx.error, "Could not read manga storage."));
    });
  } finally { db.close(); }
}

export async function listMangaProjects(): Promise<MangaProjectEntry[]> {
  const entries = await read("entries");
  check(Array.isArray(entries));
  return entries.map((entry: unknown) => {
    record(entry); id(entry.id); text(entry.title); text(entry.chapter);
    number(entry.updatedAt, 0, Number.MAX_SAFE_INTEGER); integer(entry.pageCount, 1, 1000);
    const thumbnail = entry.thumbnail instanceof Blob && entry.thumbnail.type === "image/png"
      && entry.thumbnail.size > 0 && entry.thumbnail.size <= MAX_DOCUMENT_PREVIEW_BYTES ? entry.thumbnail : undefined;
    return { id: entry.id, title: entry.title, chapter: entry.chapter, updatedAt: entry.updatedAt, pageCount: entry.pageCount, ...(thumbnail ? { thumbnail } : {}) };
  }).sort((a, b) => b.updatedAt - a.updatedAt);
}

async function deleteMangaProjectNow(projectId: string): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["projects", "entries"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(storageError(tx.error, "Could not delete the manga project."));
      try {
        tx.objectStore("projects").delete(projectId);
        tx.objectStore("entries").delete(projectId);
      } catch (error) {
        tx.abort();
        reject(storageError(error, "Could not delete the manga project."));
      }
    });
  } finally { db.close(); }
}

export function deleteMangaProject(projectId: string): Promise<void> {
  id(projectId);
  return enqueueProjectWrite(projectId, () => deleteMangaProjectNow(projectId));
}

async function exportMangaProjectArchiveNow(projectId: string): Promise<Blob> {
  const value = await read("projects", projectId);
  if (value === undefined) throw new Error("This manga project could not be found.");
  validate(value, true); check(value.id === projectId);
  const stored = value;
  const files: { name: string; data: Blob }[] = [];
  const project = {
    ...stored,
    pages: stored.pages.map((page, pageIndex) => ({
      ...page,
      document: page.document ? {
        ...page.document,
        layers: page.document.layers.map(({ image, ...layer }) => {
          if (!image) throw invalid();
          const path = `layers/page-${String(pageIndex + 1).padStart(3, "0")}-layer-${layer.id}.png`;
          files.push({ name: path, data: image });
          return { ...layer, image: path };
        }),
      } : undefined,
    })),
  };
  for (const page of stored.pages) {
    for (const layer of page.document?.layers ?? []) await validatePng(layer.image!, stored.size.width, stored.size.height);
  }
  const manifest = new Blob([JSON.stringify({ format: "manga-studio-project", version: 1, project })], { type: "application/json" });
  return createStoredZip([{ name: "project.json", data: manifest }, ...files]);
}

export function exportMangaProjectArchive(projectId: string): Promise<Blob> {
  id(projectId);
  return enqueueProjectWrite(projectId, () => exportMangaProjectArchiveNow(projectId));
}

function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => blob && blob.type === "image/png" ? resolve(blob) : reject(new Error("Could not encode a manga layer. Your previous save is unchanged.")), "image/png");
    } catch (error) { reject(storageError(error, "Could not encode a manga layer. Your previous save is unchanged.")); }
  });
}

/**
 * Caller must capture the active editor page, set busy/readOnly, and await a
 * rendering frame before calling. Keep ALL source canvases frozen until this
 * promise settles: sequential encoding snapshots only the current layer.
 * Histories are session-only; blank pages keep their document unallocated.
 */
export function saveMangaProject(project: MangaProject): Promise<void> {
  id(project.id);
  return enqueueProjectWrite(project.id, () => saveMangaProjectNow(project));
}

async function saveMangaProjectNow(project: MangaProject): Promise<void> {
  const sources: HTMLCanvasElement[][] = [];
  const stored: StoredProject = {
    version: 1, id: project.id, title: project.title, chapter: project.chapter, size: { ...project.size },
    direction: project.direction, activeId: project.activeId, updatedAt: project.updatedAt,
    recentColors: normalizeRecentColors(project.recentColors),
    pages: project.pages.map((page) => {
      const doc = page.document;
      const canvases = doc?.layers.map((layer) => {
        const canvas = doc.canvases.get(layer.id);
        check(canvas && canvas.width === project.size.width && canvas.height === project.size.height);
        return canvas;
      }) ?? [];
      if (doc) check(doc.canvases.size === doc.layers.length);
      sources.push(canvases);
      return { id: page.id, name: page.name, objects: structuredClone(page.objects), document: doc ? {
        size: { ...doc.size }, layers: doc.layers.map((layer) => ({ ...layer })), activeLayerId: doc.activeLayerId, nextLayerId: doc.nextLayerId,
        background: { ...doc.background }, selection: doc.selection ? { ...doc.selection } : null,
        printSettings: doc.printSettings ? { ...doc.printSettings } : undefined,
      } : undefined };
    }),
  };
  validate(stored, false);
  const rawBytes = sources.flat().reduce((sum, canvas) => sum + canvas.width * canvas.height * 4, 0);
  const oneLayerBytes = rawBytes ? stored.size.width * stored.size.height * 4 : 0;
  // Allow for the image keys/null placeholders added to the frozen metadata.
  const metadataBytes = storedBytes(stored) + sources.flat().length * 32;
  let encodedBytes = 0;
  const checkBudget = (additionalBytes = 0) => {
    if (rawBytes + oneLayerBytes + metadataBytes + encodedBytes + additionalBytes > MANGA_MEMORY_LIMIT) {
      throw new Error("This manga project is too large to save within the 256 MiB manga memory limit, including one layer snapshot and encoded images. Reduce its dimensions or layers. Your previous save is unchanged.");
    }
  };
  checkBudget();
  // Metadata is already frozen. The caller keeps pixels frozen; encode only
  // one layer at a time to avoid duplicating the entire project's canvases.
  for (let p = 0; p < stored.pages.length; p++) {
    const doc = stored.pages[p].document;
    if (!doc) continue;
    for (let l = 0; l < doc.layers.length; l++) {
      const source = sources[p][l];
      check(source.width === stored.size.width && source.height === stored.size.height);
      const image = await png(source);
      encodedBytes += image.size;
      checkBudget();
      await validatePng(image, stored.size.width, stored.size.height);
      doc.layers[l].image = image;
    }
  }
  validate(stored, true);
  const cover = project.pages[0];
  const thumbnail = cover.document ? await createDocumentPreview({
    size: project.size,
    layers: cover.document.layers,
    background: cover.document.background,
    getSource: (layerId) => cover.document?.canvases.get(layerId),
    drawOverlay: (context) => {
      context.save();
      try {
        context.scale(context.canvas.width / project.size.width, context.canvas.height / project.size.height);
        drawMangaObjects(context, cover.objects, project.size, false);
      } finally { context.restore(); }
    },
  }) : undefined;
  if (thumbnail) checkBudget(thumbnail.size);
  // Encoding and validation finish before the atomic replacement transaction.
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["projects", "entries"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(storageError(tx.error, "Manga save failed. Your previous save is unchanged."));
      try {
        tx.objectStore("projects").put(stored);
        const entries = tx.objectStore("entries");
        const previousRequest = entries.get(stored.id);
        previousRequest.onsuccess = () => {
          const previous = previousRequest.result as MangaProjectEntry | undefined;
          const previousThumbnail = previous?.thumbnail instanceof Blob && previous.thumbnail.type === "image/png"
            && previous.thumbnail.size > 0 && previous.thumbnail.size <= MAX_DOCUMENT_PREVIEW_BYTES ? previous.thumbnail : undefined;
          const entry: MangaProjectEntry = {
            id: stored.id, title: stored.title, chapter: stored.chapter, updatedAt: stored.updatedAt, pageCount: stored.pages.length,
            ...(thumbnail ? { thumbnail } : previousThumbnail ? { thumbnail: previousThumbnail } : {}),
          };
          entries.put(entry);
        };
      } catch (error) { tx.abort(); reject(storageError(error, "Manga save failed. Your previous save is unchanged.")); }
    });
  } finally { db.close(); }
}

/** Persist palette metadata without re-encoding the project's artwork. */
async function writeMangaProjectRecentColors(projectId: string, colors: unknown): Promise<boolean> {
  id(projectId);
  const recentColors = normalizeRecentColors(colors);
  const db = await openDatabase();
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction(["projects", "entries"], "readwrite");
      const projects = tx.objectStore("projects");
      let found = false;
      const request = projects.get(projectId);
      request.onsuccess = () => {
        if (request.result === undefined) return;
        try {
          record(request.result);
          check(request.result.id === projectId);
          const updatedAt = Date.now();
          projects.put({ ...request.result, recentColors, updatedAt });
          const entries = tx.objectStore("entries");
          const entryRequest = entries.get(projectId);
          entryRequest.onsuccess = () => {
            try {
              if (entryRequest.result !== undefined) {
                record(entryRequest.result);
                check(entryRequest.result.id === projectId);
                entries.put({ ...entryRequest.result, updatedAt });
              }
              found = true;
            } catch (error) {
              tx.abort();
              reject(storageError(error, "Could not save recent colors."));
            }
          };
          entryRequest.onerror = () => {
            tx.abort();
            reject(storageError(entryRequest.error, "Could not save recent colors."));
          };
        } catch (error) {
          tx.abort();
          reject(storageError(error, "Could not save recent colors."));
        }
      };
      request.onerror = () => {
        tx.abort();
        reject(storageError(request.error, "Could not save recent colors."));
      };
      tx.oncomplete = () => resolve(found);
      tx.onabort = () => reject(storageError(tx.error, "Could not save recent colors."));
    });
  } finally { db.close(); }
}

export function updateMangaProjectRecentColors(projectId: string, colors: unknown): Promise<boolean> {
  id(projectId);
  return enqueueProjectWrite(projectId, () => writeMangaProjectRecentColors(projectId, colors));
}

/** Rebuild a thumbnail for older saves that predate the separate preview entry. */
export async function generateMangaProjectThumbnail(projectId: string): Promise<Blob | undefined> {
  id(projectId);
  const value = await read("projects", projectId);
  if (value === undefined) return undefined;
  validate(value, true);
  const stored = value;
  const cover = stored.pages[0];
  const doc = cover.document;
  if (!doc) return undefined;
  const layers = doc.layers.map(({ image: _image, ...layer }) => { void _image; return layer; });
  return createDocumentPreview({
    size: stored.size,
    layers,
    background: doc.background,
    getSource: async (layerId) => {
      const layer = doc.layers.find((item) => item.id === layerId);
      return layer?.image ? createImageBitmap(layer.image) : undefined;
    },
    releaseSource: (source) => {
      if ("close" in source && typeof source.close === "function") source.close();
    },
    drawOverlay: (context) => {
      context.save();
      try {
        context.scale(context.canvas.width / stored.size.width, context.canvas.height / stored.size.height);
        drawMangaObjects(context, cover.objects, stored.size, false);
      } finally { context.restore(); }
    },
  });
}

// Inspect IHDR before decoding so forged metadata cannot trigger an oversized decode.
async function validatePng(blob: Blob, width: number, height: number) {
  const header = new Uint8Array(await blob.slice(0, 33).arrayBuffer());
  check(header.length === 33 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => header[i] === v));
  const view = new DataView(header.buffer);
  check(view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 && view.getUint32(16) === width && view.getUint32(20) === height);
}

export async function openMangaProject(projectId: string): Promise<MangaProject> {
  id(projectId);
  const stored = await read("projects", projectId);
  if (stored === undefined) throw new Error("This manga project could not be found.");
  validate(stored, true); check(stored.id === projectId);
  for (const page of stored.pages) if (page.document) {
    for (const layer of page.document.layers) await validatePng(layer.image!, stored.size.width, stored.size.height);
  }
  const allocated: HTMLCanvasElement[] = [];
  try {
    const pages: MangaProject["pages"] = [];
    for (const page of stored.pages) {
      let restored: EditorDocument | undefined;
      const doc = page.document;
      if (doc) {
        const canvases = new Map<number, HTMLCanvasElement>();
        for (const layer of doc.layers) {
          const bitmap = await createImageBitmap(layer.image!);
          try {
            check(bitmap.width === stored.size.width && bitmap.height === stored.size.height);
            const canvas = document.createElement("canvas");
            allocated.push(canvas);
            canvas.width = bitmap.width; canvas.height = bitmap.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Could not allocate a manga layer.");
            ctx.drawImage(bitmap, 0, 0); canvases.set(layer.id, canvas);
          } finally { bitmap.close(); }
        }
        restored = { size: doc.size, printSettings: doc.printSettings, activeLayerId: doc.activeLayerId, nextLayerId: doc.nextLayerId,
          background: doc.background, selection: doc.selection, canvases, undo: [], redo: [],
          layers: doc.layers.map(({ image, ...layer }) => { void image; return layer; }),
        };
      }
      pages.push({ id: page.id, name: page.name, objects: page.objects, ...(restored ? { document: restored } : {}) });
    }
    return { id: stored.id, title: stored.title, chapter: stored.chapter, size: stored.size, direction: stored.direction,
      activeId: stored.activeId, updatedAt: stored.updatedAt, recentColors: normalizeRecentColors(stored.recentColors), pages };
  } catch (error) {
    for (const canvas of allocated) canvas.width = canvas.height = 0;
    throw storageError(error, "Could not decode this manga project. Try closing other projects or tabs and reopening it.");
  }
}

/** Compatibility with callers using the original storage API. */
export const loadMangaProject = openMangaProject;
