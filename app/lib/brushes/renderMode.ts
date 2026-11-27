import type { BrushInput, BrushPreset, BrushRenderSettings, BrushTaper, BrushType } from "./types";

export const defaultRenderSettings: Readonly<BrushRenderSettings> = { enabled: false, strength: 50, edgeSoftness: 0, taperStrength: 30 };
export const renderSettingsStorageKey = "trade-brush-render-v1";
export const renderCompatibility = (type: BrushType): string | null => type === "texture"
  ? "Render Mode is not available for Texture Brush yet: custom tip shapes need shape-aware edge feathering to preserve their mask. Normal texture drawing remains available."
  : null;

export function sanitizeRenderSettings(value: unknown): BrushRenderSettings {
  const v = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const percent = (key: "strength" | "edgeSoftness" | "taperStrength") => typeof v[key] === "number" && Number.isFinite(v[key])
    ? Math.max(0, Math.min(100, v[key] as number)) : defaultRenderSettings[key];
  return { enabled: v.enabled === true, strength: percent("strength"), edgeSoftness: percent("edgeSoftness"), taperStrength: percent("taperStrength") };
}

export function renderModeEnabled(preset: BrushPreset): boolean {
  return !renderCompatibility(preset.type) && preset.render?.enabled === true;
}

export function renderTaper(preset: BrushPreset, taper: BrushTaper): BrushTaper {
  if (!renderModeEnabled(preset)) return taper;
  const tip = 100 - sanitizeRenderSettings(preset.render).taperStrength;
  return { startThickness: Math.min(taper.startThickness, tip), endThickness: Math.min(taper.endThickness, tip) };
}

/** Corner-cutting quadratic curves stay inside the input hull (no Catmull-Rom overshoot).
 * Position, pressure and tilt use the same weights; endpoints remain exact. */
export function renderCurvePoints(points: readonly BrushInput[], strength: number): readonly BrushInput[] {
  const amount = Math.max(0, Math.min(100, strength)) / 100;
  if (points.length < 3 || !amount) return points;
  const lerp = (a: BrushInput, b: BrushInput, t: number): BrushInput => {
    const mix = (x: number | undefined, y: number | undefined) => x === undefined && y === undefined ? undefined
      : (x ?? y ?? 0) * (1 - t) + (y ?? x ?? 0) * t;
    return { point: { x: a.point.x * (1 - t) + b.point.x * t, y: a.point.y * (1 - t) + b.point.y * t },
      pressure: mix(a.pressure, b.pressure), tiltX: mix(a.tiltX, b.tiltX), tiltY: mix(a.tiltY, b.tiltY) };
  };
  const result: BrushInput[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const control = points[i], start = lerp(control, points[i - 1], amount / 2), end = lerp(control, points[i + 1], amount / 2);
    result.push(start);
    const span = Math.hypot(control.point.x - start.point.x, control.point.y - start.point.y)
      + Math.hypot(end.point.x - control.point.x, end.point.y - control.point.y);
    const steps = Math.max(2, Math.ceil(span / 1.5));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      result.push(lerp(lerp(start, control, t), lerp(control, end, t), t));
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

/** Feather only the outside of a stamp. Interior pigment/grain is never blurred. */
export function renderEdgeCoverage(radius: number, softness: number): number {
  if (softness <= 0) return 1;
  const band = Math.max(0, Math.min(100, softness)) / 100 * 0.5;
  const t = Math.max(0, Math.min(1, (1 - radius) / band));
  return t * t * (3 - 2 * t);
}
