import type { CanvasDimensions } from "../canvas/canvasDocument";
import type { EditorDocument } from "../canvas/editorDocument";
import { compositeLayers } from "../canvas/layerCompositor";

export type AnimationFrame = { id: number; hold: number; document?: EditorDocument };
export type AnimationProject = { size: CanvasDimensions; fps: number; frames: AnimationFrame[]; activeId: number; nextId: number };
export const ANIMATION_MEMORY_LIMIT = 128 * 1024 * 1024;
export const ANIMATION_HISTORY_LIMIT = 64 * 1024 * 1024;
export const animationPresets = [
  { name: "Sketch", width: 320, height: 240 }, { name: "Square", width: 480, height: 480 },
  { name: "Widescreen", width: 640, height: 360 }, { name: "HD", width: 1280, height: 720 }, { name: "Full HD", width: 1920, height: 1080 },
];
export function animationBytes(projects: AnimationProject[]) {
  const canvases = new Set<HTMLCanvasElement>();
  projects.forEach((project) => project.frames.forEach((frame) => frame.document?.canvases.forEach((canvas) => canvases.add(canvas))));
  return [...canvases].reduce((total, canvas) => total + canvas.width * canvas.height * 4, 0);
}
export function trimAnimationHistory(project: AnimationProject, retained: AnimationProject[] = []) {
  const documents = [...new Set([project, ...retained].flatMap((p) => p.frames.flatMap((frame) => frame.document ? [frame.document] : [])))];
  const bytes = () => documents.reduce((total, doc) => total + [...doc.undo, ...doc.redo].reduce((sum, snapshot) => sum + snapshot.layers.reduce((n, layer) => n + layer.image.data.byteLength, 0), 0), 0);
  let total = bytes();
  for (const doc of [...documents.filter((doc) => doc !== project.frames.find((frame) => frame.id === project.activeId)?.document), ...documents]) {
    while (total > ANIMATION_HISTORY_LIMIT && (doc.undo.length || doc.redo.length)) {
      // Disk-backed steps are retained; the editor releases their cached pixels
      // after the pending archive transaction commits.
      const stack = doc.undo.some((entry) => !entry.archiveKey) ? doc.undo : doc.redo;
      const index = stack.findIndex((entry) => !entry.archiveKey);
      if (index < 0) break;
      const [snapshot] = stack.splice(index, 1);
      total -= snapshot!.layers.reduce((sum, layer) => sum + layer.image.data.byteLength, 0);
    }
  }
}
export function cloneFrameDocument(doc: EditorDocument): EditorDocument {
  const canvases = new Map<number, HTMLCanvasElement>();
  doc.canvases.forEach((source, id) => {
    const canvas = document.createElement("canvas"); canvas.width = source.width; canvas.height = source.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Unable to duplicate this frame.");
    ctx.drawImage(source, 0, 0); canvases.set(id, canvas);
  });
  return { ...doc, size: { ...doc.size }, layers: doc.layers.map((layer) => ({ ...layer })), canvases, background: { ...doc.background }, selection: doc.selection ? { ...doc.selection } : null, undo: [], redo: [] };
}

/** Scale layer sources before compositing: timeline/onion previews never allocate document-sized buffers. */
export function renderFrame(frame: AnimationFrame, size: CanvasDimensions, canvas: HTMLCanvasElement, artworkOnly = false) {
  const ctx = canvas.getContext("2d")!;
  const doc = frame.document;
  const sources = new Map<number, HTMLCanvasElement>();
  const pool: HTMLCanvasElement[] = [];
  try {
    if (doc) {
      doc.canvases.forEach((source, id) => {
        if (canvas.width === size.width && canvas.height === size.height) { sources.set(id, source); return; }
        const scaled = document.createElement("canvas"); scaled.width = canvas.width; scaled.height = canvas.height;
        scaled.getContext("2d")!.drawImage(source, 0, 0, scaled.width, scaled.height); sources.set(id, scaled);
      });
    }
    compositeLayers(ctx, doc?.layers ?? [], (id) => sources.get(id), pool, artworkOnly ? undefined : doc?.background ?? { mode: "white", color: "#ffffff" });
  } finally {
    pool.forEach((temporary) => { temporary.width = temporary.height = 1; });
    sources.forEach((temporary, id) => { if (temporary !== doc?.canvases.get(id)) temporary.width = temporary.height = 1; });
  }
}
export function framePreview(frame: AnimationFrame, size: CanvasDimensions, maxSide: number, tint?: string) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, maxSide / Math.max(size.width, size.height));
  canvas.width = Math.max(1, Math.round(size.width * scale)); canvas.height = Math.max(1, Math.round(size.height * scale));
  renderFrame(frame, size, canvas, !!tint);
  if (tint) { const ctx = canvas.getContext("2d")!; ctx.globalCompositeOperation = "source-in"; ctx.fillStyle = tint; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.globalCompositeOperation = "source-over"; }
  return canvas;
}
