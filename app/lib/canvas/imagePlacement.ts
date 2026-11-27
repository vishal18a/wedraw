import type { CanvasDimensions } from "./canvasDocument";

export type ImagePlacementRect = { x: number; y: number; width: number; height: number; quarterTurns?: number; mirrorX?: boolean; mirrorY?: boolean };
export type LayerTransform = "rotate-left" | "rotate-right" | "mirror-horizontal" | "mirror-vertical";
export type ResizeCorner = "nw" | "ne" | "sw" | "se";
const MAX_EDGE = 32768;

export function fitImagePlacement(image: CanvasDimensions, document: CanvasDimensions): ImagePlacementRect {
  const scale = Math.min(1, document.width / image.width, document.height / image.height);
  const width = image.width * scale, height = image.height * scale;
  return { x: (document.width - width) / 2, y: (document.height - height) / 2, width, height };
}

export function placementPoint(clientX: number, clientY: number,
  rect: { left: number; top: number; width: number; height: number }, document: CanvasDimensions) {
  return { x: (clientX - rect.left) * document.width / rect.width,
    y: (clientY - rect.top) * document.height / rect.height };
}

export function resizeImagePlacement(start: ImagePlacementRect, corner: ResizeCorner, point: { x: number; y: number }): ImagePlacementRect {
  const west = corner.includes("w"), north = corner.includes("n");
  const anchorX = west ? start.x + start.width : start.x;
  const anchorY = north ? start.y + start.height : start.y;
  const ratio = start.width / start.height;
  const dx = west ? anchorX - point.x : point.x - anchorX;
  const dy = north ? anchorY - point.y : point.y - anchorY;
  // Project the drag onto the original aspect-ratio diagonal; never flip a tip.
  const width = Math.max(Math.max(1, ratio), Math.min(MAX_EDGE, MAX_EDGE * ratio, (dx + dy / ratio) / (1 + 1 / (ratio * ratio))));
  const height = width / ratio;
  return { ...start, x: west ? anchorX - width : anchorX, y: north ? anchorY - height : anchorY, width, height };
}

export function validImagePlacement(rect: ImagePlacementRect): boolean {
  return [rect.x, rect.y, rect.width, rect.height, rect.quarterTurns ?? 0].every(Number.isFinite) && Number.isInteger(rect.quarterTurns ?? 0) && rect.width > 0 && rect.height > 0
    && rect.width <= MAX_EDGE && rect.height <= MAX_EDGE;
}

/** Rotate the placement bounds around their center, without resampling the source. */
export function rotateImagePlacement(rect: ImagePlacementRect, direction: -1 | 1): ImagePlacementRect {
  return { ...rect, x: rect.x + (rect.width - rect.height) / 2, y: rect.y + (rect.height - rect.width) / 2,
    width: rect.height, height: rect.width, quarterTurns: ((rect.quarterTurns ?? 0) + direction + 4) % 4 };
}

/** Mirrors use document axes; preview and final pixels share exactly this transform. */
export function paintTransformedImage(ctx: CanvasRenderingContext2D, source: CanvasImageSource, rect: ImagePlacementRect) {
  const turns = rect.quarterTurns ?? 0, odd = Math.abs(turns % 2) === 1;
  const width = odd ? rect.height : rect.width, height = odd ? rect.width : rect.height;
  ctx.save();
  try {
    ctx.translate(rect.x + rect.width / 2, rect.y + rect.height / 2);
    ctx.scale(rect.mirrorX ? -1 : 1, rect.mirrorY ? -1 : 1);
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(source, -width / 2, -height / 2, width, height);
  } finally { ctx.restore(); }
}
