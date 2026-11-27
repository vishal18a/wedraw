import type { BrushPoint, BrushPreset, BrushStamp, BrushType } from "./types";

export const isMangaBrush = (type: BrushType) =>
  type === "g-pen" || type === "mapping-pen" || type === "turnip-pen"
  || type === "fine-liner" || type === "hatching" || type === "screentone";

/** Nib flex affects width only, leaving opaque ink at light pressure. */
export function mangaSizePressure(type: BrushType, pressure: number): number {
  if (type === "g-pen") return pressure ** 1.8;
  if (type === "mapping-pen") return pressure ** 1.25;
  if (type === "turnip-pen") return Math.sqrt(pressure);
  return pressure;
}

function ribbon(ctx: CanvasRenderingContext2D, a: BrushStamp, b: BrushStamp, scale = 1) {
  const start = a.point, end = b.point;
  const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
  const ra = a.size * scale / 2, rb = b.size * scale / 2;
  ctx.beginPath();
  if (length) {
    const nx = -dy / length, ny = dx / length;
    ctx.moveTo(start.x - nx * ra, start.y - ny * ra);
    ctx.lineTo(end.x - nx * rb, end.y - ny * rb);
    ctx.lineTo(end.x + nx * rb, end.y + ny * rb);
    ctx.lineTo(start.x + nx * ra, start.y + ny * ra);
    ctx.closePath();
  }
  // Matching winding keeps the caps and ribbon a single filled silhouette.
  for (const [point, radius] of [[start, ra], [end, rb]] as const) {
    ctx.moveTo(point.x + radius, point.y);
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  }
}

/** Patterns use document coordinates, so pointer sampling never shifts their grid.
 * The caller owns save/restore; clipping respects selections and alpha lock. */
export function drawMangaSegment(ctx: CanvasRenderingContext2D, preset: BrushPreset,
  start: BrushStamp, end: BrushStamp, color: string) {
  const alpha = end.opacity * end.flow;
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  const patterned = preset.type === "hatching" || preset.type === "screentone";
  const softness = end.edgeSoftness ?? 0;
  if (patterned && softness > 0) {
    let previousAlpha = 0;
    for (let band = 1; band <= 8; band++) {
      const t = band / 8, target = alpha * t * t * (3 - 2 * t);
      const scale = 1 - softness / 200 * (band - 1) / 7;
      ctx.save();
      drawMangaSegment(ctx, preset, { ...start, size: start.size * scale, edgeSoftness: 0 },
        { ...end, size: end.size * scale, edgeSoftness: 0,
          opacity: (target - previousAlpha) / Math.max(0.000001, 1 - previousAlpha), flow: 1 }, color);
      ctx.restore();
      previousAlpha = target;
    }
    return;
  }
  if (!patterned) {
    let previousAlpha = 0;
    const bands = softness > 0 ? 8 : 1;
    for (let band = 1; band <= bands; band++) {
      const t = band / bands, target = alpha * t * t * (3 - 2 * t);
      ctx.globalAlpha = (target - previousAlpha) / Math.max(0.000001, 1 - previousAlpha);
      ribbon(ctx, start, end, 1 - softness / 200 * (band - 1) / Math.max(1, bands - 1));
      ctx.fill();
      previousAlpha = target;
    }
    return;
  }

  ribbon(ctx, start, end);
  ctx.clip();
  const radius = Math.max(start.size, end.size) / 2;
  const left = Math.min(start.point.x, end.point.x) - radius;
  const right = Math.max(start.point.x, end.point.x) + radius;
  const top = Math.min(start.point.y, end.point.y) - radius;
  const bottom = Math.max(start.point.y, end.point.y) + radius;
  const scale = Number.isFinite(preset.texture.scale) ? Math.max(0.25, preset.texture.scale) : 1;
  const spacing = Math.max(0.25, Math.min(4, preset.spacing / 12));
  const intensity = Math.max(0, Math.min(100, preset.texture.intensity)) / 100;
  const pressureAt = (point: BrushPoint) => {
    const dx = end.point.x - start.point.x, dy = end.point.y - start.point.y;
    const squaredLength = dx * dx + dy * dy;
    const t = squaredLength ? Math.max(0, Math.min(1,
      ((point.x - start.point.x) * dx + (point.y - start.point.y) * dy) / squaredLength)) : 1;
    return start.pressure + (end.pressure - start.pressure) * t;
  };
  if (preset.type === "screentone") {
    const pitch = 8 * scale * spacing;
    ctx.beginPath();
    // Include centers just beyond the bounds: their dots can intersect the clip.
    for (let y = Math.floor(top / pitch) * pitch; y <= bottom + pitch; y += pitch) {
      for (let x = Math.floor(left / pitch) * pitch; x <= right + pitch; x += pitch) {
        const dotRadius = pitch * Math.sqrt(intensity / Math.PI) * (0.3 + 0.7 * pressureAt({ x, y }));
        ctx.moveTo(x + dotRadius, y);
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else {
    // x + y = constant produces a fixed 45-degree hatch across every segment.
    const pitch = 6 * scale * spacing * Math.SQRT2;
    ctx.lineCap = "butt";
    ctx.lineWidth = scale * (0.35 + intensity * 2) * (0.35 + 0.65 * (start.pressure + end.pressure) / 2);
    ctx.beginPath();
    for (let offset = Math.floor((left + top) / pitch) * pitch; offset <= right + bottom; offset += pitch) {
      ctx.moveTo(offset - top, top);
      ctx.lineTo(offset - bottom, bottom);
    }
    ctx.stroke();
  }
}
