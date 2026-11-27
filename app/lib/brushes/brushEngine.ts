import type {
  BrushEngine,
  BrushInput,
  BrushPoint,
  BrushPreset,
  BrushStamp,
} from "./types";
import { drawMaterialStamp } from "./brushTips";
import { renderModeEnabled } from "./renderMode";
import { drawMangaSegment, isMangaBrush, mangaSizePressure } from "./mangaBrushes";

type MaterialStroke = { engine: BrushEngine; end: BrushPoint; pressure?: number; remaining: number };
const materialStrokes = new WeakMap<CanvasRenderingContext2D, MaterialStroke>();
export const resetBrushStroke = (context: CanvasRenderingContext2D) => materialStrokes.delete(context);

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const clampPercent = (value: number) => clamp(value, 0, 100);

export const smoothBrushPoint = (previous: BrushPoint, point: BrushPoint, smoothness: number): BrushPoint => {
  const factor = smoothness === 0 ? 1 : Math.max(0.08, 1 - smoothness / 110);
  return {
    x: previous.x + (point.x - previous.x) * factor,
    y: previous.y + (point.y - previous.y) * factor,
  };
};

const resolvePressure = (preset: BrushPreset, inputPressure?: number) => {
  if (!preset.pressure.enabled || inputPressure === undefined) return 1;
  return clamp(
    inputPressure,
    preset.pressure.min,
    preset.pressure.max,
  );
};

/** Resolves input into renderer-ready values without drawing to a canvas. */
export const resolveBrushStamp = (
  preset: BrushPreset,
  input: BrushInput,
): BrushStamp => {
  const pressure = resolvePressure(preset, input.pressure);
  const pressureSize = 1 + preset.pressure.size * (mangaSizePressure(preset.type, pressure) - 1);
  const pressureOpacity = 1 + preset.pressure.opacity * (pressure - 1);
  const pressureFlow = 1 + preset.pressure.flow * (pressure - 1);
  const tiltX = Number.isFinite(input.tiltX) ? clamp(input.tiltX!, -90, 90) : 0;
  const tiltY = Number.isFinite(input.tiltY) ? clamp(input.tiltY!, -90, 90) : 0;

  return {
    edgeSoftness: renderModeEnabled(preset) ? Math.max(0, Math.min(100, preset.render?.edgeSoftness ?? 0)) : 0,
    point: input.point,
    pressure,
    tilt: clamp(Math.hypot(tiltX, tiltY) / 90, 0, 1),
    tiltAngle: Math.atan2(tiltY, tiltX),
    size: Math.max(0.001, Math.max(0.1, preset.size * pressureSize) * clamp(input.sizeScale ?? 1, 0, 1)),
    opacity: clampPercent(preset.opacity * pressureOpacity) / 100,
    flow: clampPercent(preset.flow * pressureFlow) / 100,
    hardness: clampPercent(preset.hardness) / 100,
    texture: preset.texture,
  };
};

export const getBrushSpacing = (preset: BrushPreset, size = preset.size) =>
  Math.max(0.1, size * clampPercent(preset.spacing) / 100);

export const createBrushEngine = (preset: BrushPreset): BrushEngine => ({
  preset,
  getStamp: (input) => resolveBrushStamp(preset, input),
  getSpacing: (size = preset.size) => getBrushSpacing(preset, size),
});

export type BrushRenderOptions = {
  sizeScale?: number;
  color: string;
  from: BrushPoint;
  to: BrushPoint;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
};

const hexToRgb = (color: string) => {
  const match = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;

  const value = match[1].length === 3
    ? match[1].split("").map((part) => `${part}${part}`).join("")
    : match[1];

  return {
    r: Number.parseInt(value.slice(0, 2), 16),
    g: Number.parseInt(value.slice(2, 4), 16),
    b: Number.parseInt(value.slice(4, 6), 16),
  };
};

const colorWithAlpha = (color: string, alpha: number) => {
  const rgb = hexToRgb(color);
  return rgb
    ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clamp(alpha, 0, 1)})`
    : color;
};

const distanceBetween = (from: BrushPoint, to: BrushPoint) =>
  Math.hypot(to.x - from.x, to.y - from.y);

const pointAlong = (from: BrushPoint, to: BrushPoint, progress: number) => ({
  x: from.x + (to.x - from.x) * progress,
  y: from.y + (to.y - from.y) * progress,
});

const drawRoundLine = (
  context: CanvasRenderingContext2D,
  options: BrushRenderOptions,
  stamp: BrushStamp,
  alpha = stamp.opacity,
) => {
  context.lineCap = "round";
  context.lineJoin = "round";
  context.lineWidth = stamp.size;
  context.globalAlpha = clamp(alpha * stamp.flow, 0, 1);
  context.strokeStyle = options.color;
  context.beginPath();
  context.moveTo(options.from.x, options.from.y);
  context.lineTo(options.to.x, options.to.y);
  context.stroke();
};

const drawPencilStamp = (
  context: CanvasRenderingContext2D,
  point: BrushPoint,
  stamp: BrushStamp,
  color: string,
) => {
  const radius = stamp.size / 2;
  const alpha = stamp.opacity * stamp.flow;

  context.globalAlpha = alpha;
  context.fillStyle = color;
  const softness = stamp.edgeSoftness ?? 0;
  if (softness > 0) {
    context.save(); context.translate(point.x, point.y); context.rotate(stamp.tiltAngle); context.scale(1 + stamp.tilt * 2, 1);
    const gradient = context.createRadialGradient(0, 0, radius * (1 - softness / 200), 0, 0, radius);
    gradient.addColorStop(0, color); gradient.addColorStop(1, colorWithAlpha(color, 0));
    context.fillStyle = gradient;
    context.beginPath(); context.arc(0, 0, radius, 0, Math.PI * 2); context.fill();
    context.restore();
  } else {
    context.beginPath();
    context.ellipse(point.x, point.y, radius * (1 + stamp.tilt * 2), radius, stamp.tiltAngle, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = color;

  // A deterministic grain keeps the stroke textured without flickering on redraw.
  const grainCount = Math.max(2, Math.round(stamp.texture.intensity / 15));
  for (let index = 0; index < grainCount; index += 1) {
    const seed = Math.sin(
      (point.x * 12.9898 + point.y * 78.233 + index * 37.719) * 0.1,
    );
    const offset = (seed - Math.floor(seed) - 0.5) * radius;
    context.globalAlpha = alpha * (0.12 + (index % 3) * 0.06);
    context.beginPath();
    context.arc(point.x + offset, point.y - offset, Math.max(0.25, radius * 0.18), 0, Math.PI * 2);
    context.fill();
  }
};

const drawAirbrushStamp = (
  context: CanvasRenderingContext2D,
  point: BrushPoint,
  stamp: BrushStamp,
  color: string,
) => {
  const radius = stamp.size / 2;
  const gradient = context.createRadialGradient(
    point.x,
    point.y,
    0,
    point.x,
    point.y,
    radius,
  );
  const alpha = stamp.opacity * stamp.flow;
  const softness = 1 - stamp.hardness;

  gradient.addColorStop(0, colorWithAlpha(color, alpha));
  gradient.addColorStop((0.35 + softness * 0.25) * (1 - (stamp.edgeSoftness ?? 0) / 200), colorWithAlpha(color, alpha * 0.45));
  gradient.addColorStop(1, colorWithAlpha(color, 0));

  context.globalAlpha = 1;
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, Math.PI * 2);
  context.fill();
};

/**
 * Draws one interpolated pointer segment. The function owns canvas state and
 * deliberately keeps rendering out of React so pointer movement stays cheap.
 */
export const drawBrushSegment = (
  context: CanvasRenderingContext2D,
  engine: BrushEngine,
  options: BrushRenderOptions,
) => {
  const end = engine.getStamp({ ...options, point: options.to });
  const length = distanceBetween(options.from, options.to);

  context.save();
  // Preserve source-atop when the caller has enabled alpha lock.

  if (isMangaBrush(engine.preset.type)) {
    const stored = materialStrokes.get(context);
    const continuing = stored?.engine === engine && distanceBetween(stored.end, options.from) < 0.001;
    const start = engine.getStamp({ ...options, point: options.from,
      pressure: continuing ? stored.pressure : options.pressure });
    drawMangaSegment(context, engine.preset, start, end, options.color);
    materialStrokes.set(context, { engine, end: options.to, pressure: options.pressure, remaining: 0 });
  } else if (engine.preset.type === "airbrush" || engine.preset.type === "pencil") {
    if (options.sizeScale !== undefined) {
      // Taper geometry is finely sampled; carry stamp spacing between those
      // samples so it doesn't add extra spray/graphite with every geometry step.
      const stored = materialStrokes.get(context);
      const continuing = stored?.engine === engine && distanceBetween(stored.end, options.from) < 0.001;
      let travel = continuing ? stored.remaining : 0;
      while (travel <= length) {
        const point = pointAlong(options.from, options.to, length ? travel / length : 1);
        const stamp = engine.getStamp({ ...options, point });
        if (engine.preset.type === "airbrush") drawAirbrushStamp(context, point, stamp, options.color);
        else drawPencilStamp(context, point, stamp, options.color);
        travel += engine.getSpacing(stamp.size);
      }
      materialStrokes.set(context, { engine, end: options.to, pressure: options.pressure, remaining: travel - length });
      context.restore();
      return;
    }
    const spacing = engine.getSpacing(end.size);
    const stampCount = Math.max(1, Math.ceil(length / spacing));

    for (let index = 1; index <= stampCount; index += 1) {
      const point = pointAlong(options.from, options.to, index / stampCount);
      const stamp = engine.getStamp({ ...options, point });

      if (engine.preset.type === "airbrush") {
        drawAirbrushStamp(context, point, stamp, options.color);
      } else {
        drawPencilStamp(context, point, stamp, options.color);
      }
    }
  } else if (engine.preset.type === "marker" || engine.preset.type === "ink-pen") {
    drawRoundLine(context, options, end);
  } else {
    const stored = materialStrokes.get(context);
    const continuing = stored?.engine === engine && distanceBetween(stored.end, options.from) < 0.001;
    const state: MaterialStroke = continuing ? stored : { engine, end: options.from, pressure: options.pressure, remaining: 0 };
    const previousPressure = state.pressure ?? options.pressure ?? 1;
    // Carry spacing across pointer events, so event frequency cannot add extra paint.
    let distance = state.remaining;
    const nibSpacing = engine.preset.type === "calligraphy" ? 0.04 : 1;
    while (distance <= length) {
      const t = length === 0 ? 1 : distance / length;
      const point = pointAlong(options.from, options.to, t);
      const stamp = engine.getStamp({ ...options, point, pressure: previousPressure + ((options.pressure ?? 1) - previousPressure) * t });
      drawMaterialStamp(context, engine.preset, stamp, options.color);
      distance += Math.max(0.1, engine.getSpacing(stamp.size) * nibSpacing);
    }
    materialStrokes.set(context, { engine, end: options.to, pressure: options.pressure, remaining: distance - length });
  }

  context.restore();
};

export const drawBrushDot = (
  context: CanvasRenderingContext2D,
  engine: BrushEngine,
  point: BrushPoint,
  color: string,
  pressure?: number,
  tilt?: { tiltX: number; tiltY: number },
) => {
  drawBrushSegment(context, engine, {
    color,
    from: point,
    to: point,
    pressure,
    ...tilt,
  });
};
