import { drawBrushDot, drawBrushSegment, resetBrushStroke } from "./brushEngine";
import { decodeHistoryImage, encodeHistoryImage, type HistoryImage } from "../history/drawingHistory";
import type { BrushEngine, BrushInput, BrushTaper } from "./types";
import { renderCurvePoints, renderModeEnabled, renderTaper, sanitizeRenderSettings } from "./renderMode";

export const defaultBrushTaper: BrushTaper = { startThickness: 100, endThickness: 100 };
const unit = (percentage: number) => Math.max(0, Math.min(100, percentage)) / 100;
const distance = (a: BrushInput, b: BrushInput) => Math.hypot(b.point.x - a.point.x, b.point.y - a.point.y);

/** Taper length is measured in document pixels, not pointer-event count or zoom.
 * Short strokes shorten the ramps so they still reach full body thickness. */
export function taperScale(at: number, length: number, size: number, taper: BrushTaper): number {
  if (length <= 0) return 1; // A tap stays a useful brush dot.
  const start = unit(taper.startThickness), end = unit(taper.endThickness);
  const ramp = Math.min(Math.max(12, size * 4), length / (start < 1 && end < 1 ? 2 : 1));
  return Math.min(
    start + (1 - start) * Math.min(1, Math.max(0, at) / ramp),
    end + (1 - end) * Math.min(1, Math.max(0, length - at) / ramp),
  );
}

function drawSolidTaper(context: CanvasRenderingContext2D, engine: BrushEngine,
  points: readonly BrushInput[], color: string, taper: BrushTaper, length: number, widthFactor = 1, alphaOverride?: number) {
  // One filled ribbon avoids repeatedly darkening the marker at resampled joins.
  // Pressure varies the ribbon width; its distance-weighted mean sets deposition.
  let weightedPressure = 0;
  for (let i = 1; i < points.length; i++) {
    weightedPressure += distance(points[i - 1], points[i]) * ((points[i - 1].pressure ?? 1) + (points[i].pressure ?? 1)) / 2;
  }
  const deposition = engine.getStamp({ point: points[0].point,
    pressure: points.some((point) => point.pressure !== undefined) ? weightedPressure / length : undefined });
  context.save();
  context.fillStyle = color; context.globalAlpha = alphaOverride ?? deposition.opacity * deposition.flow;
  context.beginPath();
  let at = 0;
  let previous = { point: points[0].point, radius: engine.getStamp({ ...points[0], sizeScale: taperScale(0, length, engine.preset.size, taper) }).size * widthFactor / 2 };
  const disc = (point: BrushInput["point"], radius: number) => {
    context.moveTo(point.x + radius, point.y);
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
  };
  disc(previous.point, previous.radius);
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1], to = points[i], span = distance(from, to);
    const steps = Math.max(1, Math.ceil(span / 2));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const point = { x: from.point.x + (to.point.x - from.point.x) * t, y: from.point.y + (to.point.y - from.point.y) * t };
      const pressure = from.pressure === undefined && to.pressure === undefined ? undefined
        : (from.pressure ?? to.pressure ?? 1) + ((to.pressure ?? from.pressure ?? 1) - (from.pressure ?? to.pressure ?? 1)) * t;
      const radius = engine.getStamp({ point, pressure, sizeScale: taperScale(at + span * t, length, engine.preset.size, taper) }).size * widthFactor / 2;
      const dx = point.x - previous.point.x, dy = point.y - previous.point.y, segment = Math.hypot(dx, dy);
      if (segment > 0) {
        const nx = -dy / segment, ny = dx / segment;
        context.moveTo(previous.point.x - nx * previous.radius, previous.point.y - ny * previous.radius);
        context.lineTo(point.x - nx * radius, point.y - ny * radius);
        context.lineTo(point.x + nx * radius, point.y + ny * radius);
        context.lineTo(previous.point.x + nx * previous.radius, previous.point.y + ny * previous.radius);
        context.closePath();
      }
      disc(point, radius); previous = { point, radius };
    }
    at += span;
  }
  context.fill(); context.restore();
}

function renderSegment(context: CanvasRenderingContext2D, engine: BrushEngine, color: string,
  from: BrushInput, to: BrushInput, at: number, length: number, taper: BrushTaper) {
  const span = distance(from, to);
  // Small geometry steps avoid visible width changes even when events are far apart.
  const steps = Math.max(1, Math.ceil(span / Math.max(0.5, Math.min(2, engine.preset.size * 0.08))));
  let previous = from.point;
  for (let index = 1; index <= steps; index++) {
    const t = index / steps;
    const point = { x: from.point.x + (to.point.x - from.point.x) * t, y: from.point.y + (to.point.y - from.point.y) * t };
    const interpolate = (a: number | undefined, b: number | undefined, fallback: number) =>
      (a ?? b ?? fallback) + ((b ?? a ?? fallback) - (a ?? b ?? fallback)) * t;
    drawBrushSegment(context, engine, {
      color, from: previous, to: point,
      pressure: from.pressure === undefined && to.pressure === undefined ? undefined : interpolate(from.pressure, to.pressure, 1),
      tiltX: interpolate(from.tiltX, to.tiltX, 0), tiltY: interpolate(from.tiltY, to.tiltY, 0),
      sizeScale: taperScale(at + span * t, length, engine.preset.size, taper),
    });
    previous = point;
  }
}

/** Shared by completed artwork and the actual-renderer settings/library previews. */
export function drawTaperedStroke(context: CanvasRenderingContext2D, engine: BrushEngine,
  points: readonly BrushInput[], color: string, taper = engine.preset.taper ?? defaultBrushTaper) {
  if (!points.length) return;
  const enhanced = renderModeEnabled(engine.preset), render = sanitizeRenderSettings(engine.preset.render);
  if (enhanced) { points = renderCurvePoints(points, render.strength); taper = renderTaper(engine.preset, taper); }
  resetBrushStroke(context);
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  if (!length) {
    const input = points.at(-1)!;
    if (enhanced && render.edgeSoftness > 0 && (engine.preset.type === "ink-pen" || engine.preset.type === "marker")) {
      const stamp = engine.getStamp(input), radius = stamp.size / 2, { x, y } = input.point;
      context.save();
      const edge = context.createRadialGradient(x, y, radius * (1 - render.edgeSoftness / 200), x, y, radius);
      edge.addColorStop(0, color); edge.addColorStop(1, "transparent");
      context.globalAlpha = stamp.opacity * stamp.flow; context.fillStyle = edge;
      context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill(); context.restore();
      return;
    }
    drawBrushDot(context, engine, input.point, color, input.pressure, { tiltX: input.tiltX ?? 0, tiltY: input.tiltY ?? 0 });
    return;
  }
  if (!enhanced && taper.startThickness === 100 && taper.endThickness === 100) {
    for (let i = 1; i < points.length; i++) drawBrushSegment(context, engine, {
      ...points[i], color, from: points[i - 1].point, to: points[i].point,
    });
    return;
  }
  if (engine.preset.type === "ink-pen" || engine.preset.type === "marker") {
    if (enhanced && render.edgeSoftness > 0) {
      // Nested ribbons feather only the silhouette, never blur underlying artwork.
      // Alpha is corrected per band so the center retains the requested opacity.
      let weighted = 0;
      for (let i = 1; i < points.length; i++) weighted += distance(points[i - 1], points[i]) * ((points[i - 1].pressure ?? 1) + (points[i].pressure ?? 1)) / 2;
      const stamp = engine.getStamp({ point: points[0].point, pressure: points.some((p) => p.pressure !== undefined) ? weighted / length : undefined });
      const alpha = stamp.opacity * stamp.flow;
      let previousAlpha = 0;
      for (let band = 1; band <= 8; band++) {
        const t = band / 8, target = alpha * t * t * (3 - 2 * t);
        drawSolidTaper(context, engine, points, color, taper, length, 1 - render.edgeSoftness / 200 * (band - 1) / 7,
          (target - previousAlpha) / Math.max(0.000001, 1 - previousAlpha));
        previousAlpha = target;
      }
      return;
    }
    drawSolidTaper(context, engine, points, color, taper, length);
    return;
  }
  let at = 0;
  for (let i = 1; i < points.length; i++) {
    renderSegment(context, engine, color, points[i - 1], points[i], at, length, taper);
    at += distance(points[i - 1], points[i]);
  }
}

export type TaperStroke = {
  base: HistoryImage;
  engine: BrushEngine;
  color: string;
  taper: BrushTaper;
  points: BrushInput[];
  length: number;
  livePoint?: BrushInput;
};

export function beginTaperStroke(context: CanvasRenderingContext2D, engine: BrushEngine, color: string, input: BrushInput): TaperStroke | null {
  const taper = renderTaper(engine.preset, engine.preset.taper ?? defaultBrushTaper);
  if (!renderModeEnabled(engine.preset) && taper.startThickness === 100 && taper.endThickness === 100) return null;
  // Keep only the active layer's lossless base; never restore the composited canvas.
  return { base: encodeHistoryImage(context.getImageData(0, 0, context.canvas.width, context.canvas.height)),
    engine, color, taper: { ...taper }, points: [input], length: 0 };
}

export function appendTaperStroke(context: CanvasRenderingContext2D, stroke: TaperStroke, input: BrushInput) {
  const previous = stroke.points[stroke.points.length - 1];
  if (renderModeEnabled(stroke.engine.preset) && (stroke.engine.preset.render?.strength ?? 0) > 0) {
    stroke.points.push(input);
    // One-sample lookahead rounds the live corner without painting backwards.
    // Final replay uses the same curves and completes the delayed tail on lift.
    if (stroke.points.length < 3) return;
    const curve = renderCurvePoints(stroke.points.slice(-3), stroke.engine.preset.render!.strength);
    let from = stroke.livePoint ?? stroke.points[0];
    for (const to of curve.slice(1, -1)) {
      renderSegment(context, stroke.engine, stroke.color, from, to, stroke.length, Number.MAX_VALUE, { ...stroke.taper, endThickness: 100 });
      stroke.length += distance(from, to); from = to;
    }
    stroke.livePoint = from;
    return;
  }
  const span = distance(previous, input);
  // End position isn't known during contact. Show the start taper live; finalize
  // both tips on release by replaying over the immutable pre-stroke layer.
  renderSegment(context, stroke.engine, stroke.color, previous, input, stroke.length,
    Number.MAX_VALUE, { ...stroke.taper, endThickness: 100 });
  stroke.points.push(input); stroke.length += span;
}

export function finishTaperStroke(context: CanvasRenderingContext2D, stroke: TaperStroke) {
  context.putImageData(new ImageData(decodeHistoryImage(stroke.base), stroke.base.width, stroke.base.height), 0, 0);
  // putImageData restores pixels without changing the caller's selection clip,
  // alpha lock, or compositing mode. Replay stays inside those existing constraints.
  drawTaperedStroke(context, stroke.engine, stroke.points, stroke.color, stroke.taper);
}
