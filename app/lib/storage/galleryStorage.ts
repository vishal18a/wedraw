import type { EditorDocument } from "../canvas/editorDocument";
import type { Layer } from "../../components/types";
import { LAYER_MEMORY_LIMIT, validateDimensions } from "../canvas/canvasDocument";
import { createDocumentPreview } from "./documentPreview";

export type GalleryEntry = {
  id: string; name: string; width: number; height: number; layerCount: number;
  createdAt: number; updatedAt: number; preview: Blob;
};
type StoredArtwork = {
  id: string; version: 1;
  document: Omit<EditorDocument, "canvases" | "undo" | "redo" | "layers"> & {
    layers: (Layer & { image: Blob })[];
  };
};
let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (!database) {
    database = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === "undefined") { reject(new Error("Local gallery storage is unavailable in this browser.")); return; }
      const request = indexedDB.open("trade-art-gallery", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("artworks", { keyPath: "id" });
        request.result.createObjectStore("entries", { keyPath: "id" });
      };
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => { connection.close(); database = undefined; };
        resolve(connection);
      };
      request.onerror = () => reject(request.error ?? new Error("Could not open your gallery."));
      request.onblocked = () => reject(new Error("Gallery storage is blocked. Close other app tabs and try again."));
    }).catch((error: unknown) => { database = undefined; throw error; });
  }
  return database;
}

function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode artwork. Your previous save is unchanged.")), "image/png"));
}

export async function listGallery(): Promise<GalleryEntry[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("entries", "readonly");
    const request = transaction.objectStore("entries").getAll();
    request.onsuccess = () => resolve((request.result as GalleryEntry[]).sort((a, b) => b.updatedAt - a.updatedAt));
    request.onerror = () => reject(request.error ?? new Error("Could not read your gallery."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not read your gallery."));
  });
}

async function makePreview(doc: EditorDocument): Promise<Blob> {
  return createDocumentPreview({
    size: doc.size,
    layers: doc.layers,
    background: doc.background,
    getSource: (id) => doc.canvases.get(id),
  });
}

/** Lossless per-layer PNGs, not a flattened screenshot or temporary Undo record. */
export async function saveToGallery(doc: EditorDocument, name: string, existingId?: string): Promise<GalleryEntry> {
  const validation = validateDimensions(doc.size.width, doc.size.height);
  if (validation) throw new Error(validation);
  const db = await openDatabase();
  const id = existingId ?? crypto.randomUUID();
  const layers: StoredArtwork["document"]["layers"] = [];
  for (const layer of doc.layers) {
    const canvas = doc.canvases.get(layer.id);
    if (!canvas || canvas.width !== doc.size.width || canvas.height !== doc.size.height) throw new Error("A layer could not be saved. Your previous save is unchanged.");
    layers.push({ ...layer, image: await png(canvas) });
  }
  const preview = await makePreview(doc);
  const artwork: StoredArtwork = { id, version: 1, document: {
    size: { ...doc.size }, printSettings: doc.printSettings ? { ...doc.printSettings } : undefined,
    layers, activeLayerId: doc.activeLayerId, nextLayerId: doc.nextLayerId,
    background: { ...doc.background }, selection: doc.selection ? { ...doc.selection } : null,
  } };
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["artworks", "entries"], "readwrite");
    let entry: GalleryEntry;
    const entries = transaction.objectStore("entries");
    const previous = entries.get(id);
    previous.onsuccess = () => {
      const now = Date.now();
      entry = { id, name: name.trim().slice(0, 100) || "Untitled artwork", width: doc.size.width, height: doc.size.height,
        layerCount: layers.length, createdAt: (previous.result as GalleryEntry | undefined)?.createdAt ?? now, updatedAt: now, preview };
      try {
        transaction.objectStore("artworks").put(artwork);
        entries.put(entry);
      } catch (error) { transaction.abort(); reject(error); }
    };
    transaction.oncomplete = () => resolve(entry);
    transaction.onabort = () => reject(transaction.error ?? new Error("Save failed. Your previous saved artwork is unchanged."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Save failed. Your previous saved artwork is unchanged."));
  });
}

export async function openGalleryArtwork(id: string): Promise<EditorDocument> {
  const db = await openDatabase();
  const stored = await new Promise<StoredArtwork>((resolve, reject) => {
    const transaction = db.transaction("artworks", "readonly");
    const request = transaction.objectStore("artworks").get(id);
    request.onsuccess = () => request.result ? resolve(request.result as StoredArtwork) : reject(new Error("This artwork could not be found."));
    request.onerror = () => reject(request.error ?? new Error("Could not open this artwork."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Could not open this artwork."));
  });
  const doc = stored.document;
  if (stored.version !== 1 || !doc || validateDimensions(doc.size.width, doc.size.height)
    || !doc.layers.length || doc.layers.length * doc.size.width * doc.size.height * 4 > LAYER_MEMORY_LIMIT
    || new Set(doc.layers.map((layer) => layer.id)).size !== doc.layers.length) throw new Error("This saved artwork has invalid dimensions or exceeds the layer memory limit.");
  const canvases = new Map<number, HTMLCanvasElement>();
  try {
    for (const layer of doc.layers) {
      const bitmap = await createImageBitmap(layer.image);
      try {
        if (bitmap.width !== doc.size.width || bitmap.height !== doc.size.height) throw new Error("A saved layer has invalid dimensions.");
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        canvases.set(layer.id, canvas);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not allocate a saved layer.");
        context.drawImage(bitmap, 0, 0);
      } finally { bitmap.close(); }
    }
    const layers = doc.layers.map(({ image: _image, ...layer }) => { void _image; return layer; });
    return { ...doc, layers, canvases, undo: [], redo: [],
      activeLayerId: layers.some((layer) => layer.id === doc.activeLayerId) ? doc.activeLayerId : layers[0].id,
      nextLayerId: Math.max(doc.nextLayerId, ...layers.map((layer) => layer.id + 1)),
    };
  } catch (error) {
    for (const canvas of canvases.values()) canvas.width = canvas.height = 1;
    throw error;
  }
}

export function galleryError(error: unknown): string {
  if (error instanceof DOMException && error.name === "QuotaExceededError") return "Gallery storage is full. Save failed; your previous saved artwork is unchanged.";
  return error instanceof Error ? error.message : "Could not access the gallery. Please try again.";
}
