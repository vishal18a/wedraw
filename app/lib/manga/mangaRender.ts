import type { CanvasDimensions } from "../canvas/canvasDocument";
import { panelVertices, type MangaBubble, type MangaObjects, type MangaPoint, type MangaTone } from "./manga";

type CachedTonePattern = { pattern: CanvasPattern; transformKey?: string };
const tonePatterns = new WeakMap<CanvasRenderingContext2D, Map<string, CachedTonePattern>>();
const TONE_PATTERN_LIMIT = 64;

function polygon(ctx: CanvasRenderingContext2D, points: MangaPoint[]) {
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
  ctx.closePath();
}

function tailedPolygon(ctx: CanvasRenderingContext2D, points: MangaPoint[], bubble: MangaBubble) {
  const center = { x: bubble.x + bubble.width / 2, y: bubble.y + bubble.height / 2 };
  const vx = bubble.tail.x - center.x, vy = bubble.tail.y - center.y;
  let edge = -1, position = 0, closest = Infinity;
  if (bubble.hasTail) points.forEach((a, i) => {
    const b = points[(i + 1) % points.length], ex = b.x - a.x, ey = b.y - a.y;
    const cross = vx * ey - vy * ex;
    if (Math.abs(cross) < 1e-8) return;
    const ax = a.x - center.x, ay = a.y - center.y;
    const t = (ax * ey - ay * ex) / cross, u = (ax * vy - ay * vx) / cross;
    if (t >= 0 && t < closest && u >= 0 && u <= 1) { edge = i; position = u; closest = t; }
  });
  ctx.moveTo(points[0].x, points[0].y);
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    if (i === edge) {
      const gap = Math.min(0.3, Math.min(bubble.width, bubble.height) * 0.12 / Math.hypot(b.x - a.x, b.y - a.y));
      for (const point of [
        { x: a.x + (b.x - a.x) * Math.max(0, position - gap), y: a.y + (b.y - a.y) * Math.max(0, position - gap) },
        bubble.tail,
        { x: a.x + (b.x - a.x) * Math.min(1, position + gap), y: a.y + (b.y - a.y) * Math.min(1, position + gap) },
      ]) ctx.lineTo(point.x, point.y);
    }
    ctx.lineTo(b.x, b.y);
  });
}

function tonePattern(ctx: CanvasRenderingContext2D, tone: MangaTone) {
  let cache = tonePatterns.get(ctx);
  if (!cache) { cache = new Map(); tonePatterns.set(ctx, cache); }
  const density = Math.max(0, Math.min(1, tone.density / 100));
  // Geometry, opacity and clipping do not change the tile's pixels. A shared
  // pattern's transform is updated immediately before each synchronous fill.
  const key = `${tone.pattern}:${density}`;
  const transformKey = `${tone.x}:${tone.y}:${tone.rotation}:${tone.scale}`;
  const transform = (entry: CachedTonePattern) => {
    if (entry.transformKey !== transformKey) {
      // Scale is the cell spacing in native page pixels (the tile has 16px cells).
      entry.pattern.setTransform(new DOMMatrix().translate(tone.x, tone.y).rotate(tone.rotation).scale(Math.max(0.5, tone.scale) / 16));
      entry.transformKey = transformKey;
    }
    return entry.pattern;
  };
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key); cache.set(key, cached); // Refresh least-recently-used order.
    return transform(cached);
  }
  // One small periodic tile, independent of the page's dimensions.
  const tile = document.createElement("canvas");
  tile.width = tile.height = 64;
  try {
    const ink = tile.getContext("2d");
    if (!ink) throw new Error("Unable to allocate a screentone tile.");
    ink.fillStyle = "#000";
    if (density === 1) ink.fillRect(0, 0, 64, 64);
    else if (density > 0 && tone.pattern === "dots") {
      const radius = 16 * Math.sqrt(density / Math.PI);
      // Include neighboring cells so large dots wrap cleanly at tile boundaries.
      for (let y = -8; y <= 72; y += 16) for (let x = -8; x <= 72; x += 16) {
        ink.beginPath(); ink.arc(x, y, radius, 0, Math.PI * 2); ink.fill();
      }
    } else if (density > 0) {
      const thickness = 16 * (tone.pattern === "crosshatch" ? 1 - Math.sqrt(1 - density) : density);
      for (let n = 0; n < 64; n += 16) {
        ink.fillRect(0, n, 64, thickness);
        if (tone.pattern === "crosshatch") ink.fillRect(n, 0, thickness, 64);
      }
    }
    const pattern = ctx.createPattern(tile, "repeat");
    if (!pattern) throw new Error("Unable to create a screentone pattern.");
    const entry: CachedTonePattern = { pattern };
    transform(entry);
    cache.set(key, entry);
    if (cache.size > TONE_PATTERN_LIMIT) cache.delete(cache.keys().next().value!);
    return pattern;
  } finally {
    // createPattern snapshots the tile pixels, so no source canvas is retained.
    tile.width = tile.height = 1;
  }
}

function bubblePath(ctx: CanvasRenderingContext2D, bubble: MangaBubble) {
  const { x, y, width: w, height: h, kind } = bubble;
  const cx = x + w / 2, cy = y + h / 2;
  ctx.beginPath();
  if (kind === "round" || kind === "oval") {
    const rx = kind === "round" ? Math.min(w, h) / 2 : w / 2;
    const ry = kind === "round" ? rx : h / 2;
    const angle = Math.atan2((bubble.tail.y - cy) / ry, (bubble.tail.x - cx) / rx);
    const start = bubble.hasTail ? angle + 0.22 : 0, end = bubble.hasTail ? angle + Math.PI * 2 - 0.22 : Math.PI * 2;
    if (kind === "round") ctx.arc(cx, cy, rx, start, end);
    else ctx.ellipse(cx, cy, rx, ry, 0, start, end);
    if (bubble.hasTail) ctx.lineTo(bubble.tail.x, bubble.tail.y);
  }
  else if (kind === "narration") tailedPolygon(ctx, [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], bubble);
  else if (kind === "shout") {
    const points: MangaPoint[] = [];
    for (let i = 0; i < 40; i++) {
      const angle = i * Math.PI / 20, radius = i % 2 ? 0.79 : 1;
      points.push({ x: cx + Math.cos(angle) * w / 2 * radius, y: cy + Math.sin(angle) * h / 2 * radius });
    }
    tailedPolygon(ctx, points, bubble);
  } else {
    // Scalloped cloud, with a continuous perimeter rather than overlapping outlines.
    const lobes = 14;
    for (let i = 0; i < lobes; i++) {
      const a = i * Math.PI * 2 / lobes, b = (i + 1) * Math.PI * 2 / lobes;
      if (!i) ctx.moveTo(cx + Math.cos(a) * w * 0.43, cy + Math.sin(a) * h * 0.43);
      const mid = (a + b) / 2;
      ctx.quadraticCurveTo(cx + Math.cos(mid) * w * 0.61, cy + Math.sin(mid) * h * 0.61,
        cx + Math.cos(b) * w * 0.43, cy + Math.sin(b) * h * 0.43);
    }
  }
  ctx.closePath();
}

function drawBubble(ctx: CanvasRenderingContext2D, bubble: MangaBubble) {
  if (bubble.width <= 0 || bubble.height <= 0) return;
  ctx.save();
  try {
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = Math.max(0, bubble.border); ctx.lineJoin = "round";
    const paint = () => { ctx.fill(); if (bubble.border > 0) ctx.stroke(); };
    const cx = bubble.x + bubble.width / 2, cy = bubble.y + bubble.height / 2;
    if (bubble.hasTail && bubble.kind === "thought") {
      const dx = bubble.tail.x - cx, dy = bubble.tail.y - cy;
      const angle = Math.atan2(dy, dx);
      const rx = bubble.width / 2, ry = bubble.height / 2;
      const distance = 1 / Math.hypot(Math.cos(angle) / rx, Math.sin(angle) / ry);
      const bx = cx + Math.cos(angle) * distance * 0.82, by = cy + Math.sin(angle) * distance * 0.82;
      for (let i = 3; i >= 1; i--) {
        const t = i / 3;
        ctx.beginPath(); ctx.arc(bx + (bubble.tail.x - bx) * t, by + (bubble.tail.y - by) * t,
          Math.max(2, Math.min(rx, ry) * (0.14 - t * 0.09)), 0, Math.PI * 2); paint();
      }
    }
    bubblePath(ctx, bubble); paint();
    // Clip text to its editable bubble. Manual line breaks and long words are preserved.
    ctx.clip();
    const fontSize = Math.max(1, bubble.fontSize), lineHeight = fontSize * 1.2;
    ctx.font = `${fontSize}px sans-serif`; ctx.textAlign = bubble.align; ctx.textBaseline = "top"; ctx.fillStyle = "#000";
    const diameter = Math.min(bubble.width, bubble.height);
    const textWidth = (bubble.kind === "round" ? diameter : bubble.width) * (bubble.kind === "narration" ? 0.88 : 0.68);
    const lines: string[] = [];
    for (const paragraph of bubble.text.split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        if (line && ctx.measureText(`${line} ${word}`).width > textWidth) { lines.push(line); line = ""; }
        for (const char of word) {
          if (line && ctx.measureText(line + char).width > textWidth) { lines.push(line); line = ""; }
          line += char;
        }
        line += " ";
      }
      lines.push(line.trimEnd());
    }
    const tx = bubble.align === "center" ? cx : cx + (bubble.align === "left" ? -1 : 1) * textWidth / 2;
    const top = Math.max(bubble.y + fontSize * 0.35, cy - lines.length * lineHeight / 2);
    lines.forEach((line, i) => ctx.fillText(line.trimEnd(), tx, top + i * lineHeight));
  } finally { ctx.restore(); }
}

/** Draw editable overlays without changing their objects or the underlying ink layers. */
export function drawMangaObjects(ctx: CanvasRenderingContext2D, objects: MangaObjects, includeGuides?: boolean): void;
export function drawMangaObjects(ctx: CanvasRenderingContext2D, objects: MangaObjects, size: CanvasDimensions, includeGuides?: boolean): void;
export function drawMangaObjects(ctx: CanvasRenderingContext2D, objects: MangaObjects, sizeOrGuides: CanvasDimensions | boolean = false, guides = false) {
  const size = typeof sizeOrGuides === "boolean" ? ctx.canvas : sizeOrGuides;
  const includeGuides = typeof sizeOrGuides === "boolean" ? sizeOrGuides : guides;
  ctx.save();
  try {
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1; ctx.setLineDash([]);
    for (const tone of objects.tones) {
      ctx.save();
      try {
        const panel = objects.panels.find((p) => p.id === tone.panelId);
        if (panel) { polygon(ctx, panelVertices(panel)); ctx.clip(); }
        ctx.globalAlpha = Math.max(0, Math.min(1, tone.opacity / 100));
        ctx.fillStyle = tonePattern(ctx, tone); ctx.fillRect(tone.x, tone.y, tone.width, tone.height);
      } finally { ctx.restore(); }
    }
    ctx.strokeStyle = "#000"; ctx.lineJoin = "miter";
    for (const panel of objects.panels) {
      if (panel.border <= 0) continue;
      polygon(ctx, panelVertices(panel)); ctx.lineWidth = panel.border; ctx.stroke();
    }
    for (const bubble of objects.bubbles) drawBubble(ctx, bubble);
    const ruler = objects.ruler;
    if (includeGuides && ruler.visible && ruler.kind !== "none") {
      ctx.strokeStyle = "#3b82f6"; ctx.lineWidth = 1; ctx.setLineDash([8, 6]);
      const length = Math.hypot(size.width, size.height) * 2;
      const line = (angle: number, offset = 0) => {
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const x = ruler.origin.x - dy * offset, y = ruler.origin.y + dx * offset;
        ctx.beginPath(); ctx.moveTo(x - dx * length, y - dy * length); ctx.lineTo(x + dx * length, y + dy * length); ctx.stroke();
      };
      const angle = ruler.angle * Math.PI / 180;
      if (ruler.kind === "perspective") for (let i = 0; i < 12; i++) line(angle + i * Math.PI / 12);
      else if (ruler.kind === "parallel") for (let i = -4; i <= 4; i++) line(angle, i * Math.min(size.width, size.height) / 8);
      else line(angle);
    }
  } finally { ctx.restore(); }
}
