import type { EditorDocument } from "../canvas/editorDocument";
import type { CanvasDimensions } from "../canvas/canvasDocument";

export type MangaPoint = { x: number; y: number };
export type MangaRect = MangaPoint & { width: number; height: number };
export type MangaPanel = MangaRect & { id: string; points: MangaPoint[]; border: number; inset: number };
export type BubbleKind = "round" | "oval" | "thought" | "shout" | "narration";
export type MangaBubble = MangaRect & { id: string; kind: BubbleKind; text: string; fontSize: number; align: "left" | "center" | "right"; border: number; tail: MangaPoint; hasTail: boolean };
export type MangaTone = MangaRect & { id: string; pattern: "dots" | "lines" | "crosshatch"; density: number; scale: number; rotation: number; opacity: number; panelId?: string };
export type MangaRuler = { kind: "none" | "straight" | "parallel" | "symmetry" | "perspective"; angle: number; origin: MangaPoint; visible: boolean };
export type MangaObjects = { panels: MangaPanel[]; bubbles: MangaBubble[]; tones: MangaTone[]; ruler: MangaRuler; clipPanelId: string | null };
export type MangaPage = { id: string; name: string; document?: EditorDocument; objects: MangaObjects };
export type MangaProject = { id: string; title: string; chapter: string; size: CanvasDimensions; direction: "rtl" | "ltr"; pages: MangaPage[]; activeId: string; updatedAt: number; recentColors?: string[] };
export const MANGA_MEMORY_LIMIT = 256 * 1024 * 1024;
export const emptyObjects = (size: CanvasDimensions): MangaObjects => ({ panels: [], bubbles: [], tones: [], clipPanelId: null, ruler: { kind: "none", angle: 0, origin: { x: size.width / 2, y: size.height / 2 }, visible: true } });
export const newMangaPage = (size: CanvasDimensions, name: string): MangaPage => ({ id: crypto.randomUUID(), name, objects: emptyObjects(size) });
export function panelVertices(panel: MangaPanel): MangaPoint[] {
  return panel.points.map((p) => ({ x: panel.x + panel.inset + p.x * Math.max(1, panel.width - panel.inset * 2), y: panel.y + panel.inset + p.y * Math.max(1, panel.height - panel.inset * 2) }));
}
export function pointInPolygon(point: MangaPoint, vertices: MangaPoint[]) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i], b = vertices[j];
    if (((a.y > point.y) !== (b.y > point.y)) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
export function rulerPoint(point: MangaPoint, start: MangaPoint, ruler?: MangaRuler): MangaPoint {
  if (!ruler || ruler.kind === "none" || ruler.kind === "symmetry") return point;
  const anchor = ruler.kind === "straight" ? ruler.origin : start;
  const angle = ruler.kind === "perspective" ? Math.atan2(start.y - ruler.origin.y, start.x - ruler.origin.x) : ruler.angle * Math.PI / 180;
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const distance = (point.x - anchor.x) * dx + (point.y - anchor.y) * dy;
  return { x: anchor.x + distance * dx, y: anchor.y + distance * dy };
}
export function reflectPoint(point: MangaPoint, ruler: MangaRuler): MangaPoint {
  const angle = ruler.angle * Math.PI / 180;
  const dx = point.x - ruler.origin.x, dy = point.y - ruler.origin.y;
  const projection = dx * Math.cos(angle) + dy * Math.sin(angle);
  return { x: ruler.origin.x + 2 * projection * Math.cos(angle) - dx, y: ruler.origin.y + 2 * projection * Math.sin(angle) - dy };
}
/** Native-pixel object transforms keep dialogue tails attached and gutters valid. */
export function transformMangaObject<T extends MangaPanel | MangaBubble | MangaTone>(object: T, bounds: MangaRect): T {
  const next = { ...object, ...bounds };
  if ("tail" in object) Object.assign(next, { tail: {
    x: bounds.x + (object.tail.x - object.x) * bounds.width / object.width,
    y: bounds.y + (object.tail.y - object.y) * bounds.height / object.height,
  } });
  if ("inset" in object) Object.assign(next, { inset: Math.min(object.inset, Math.max(0, (Math.min(bounds.width, bounds.height) - 1) / 2)) });
  return next;
}
export function mangaBytes(project: MangaProject) {
  return project.pages.reduce((sum, page) => sum + [...(page.document?.canvases.values() ?? [])].reduce((n, c) => n + c.width * c.height * 4, 0), 0);
}
export function blankMangaDocument(size: CanvasDimensions): EditorDocument {
  const canvas = document.createElement("canvas"); canvas.width = size.width; canvas.height = size.height;
  if (!canvas.getContext("2d")) throw new Error("Unable to allocate this page. Try smaller dimensions.");
  return { size: { ...size }, layers: [{ id: 1, name: "Ink", opacity: 100, blendMode: "normal", alphaLock: false, clipping: false, visible: true, locked: false }], canvases: new Map([[1, canvas]]), activeLayerId: 1, nextLayerId: 2, background: { mode: "white", color: "#ffffff" }, selection: null, undo: [], redo: [] };
}
export function cloneMangaDocument(doc: EditorDocument): EditorDocument {
  const canvases = new Map<number, HTMLCanvasElement>();
  try {
    for (const [id, source] of doc.canvases) {
      const canvas = document.createElement("canvas"); canvas.width = source.width; canvas.height = source.height;
      canvases.set(id, canvas);
      const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Unable to duplicate this page.");
      ctx.drawImage(source, 0, 0);
    }
    return { ...doc, size: { ...doc.size }, background: { ...doc.background }, layers: doc.layers.map((l) => ({ ...l })), canvases, selection: doc.selection ? { ...doc.selection } : null, undo: [], redo: [] };
  } catch (error) { for (const canvas of canvases.values()) canvas.width = canvas.height = 1; throw error; }
}
