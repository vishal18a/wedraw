import { defaultBrushPresets } from "./brushPresets";
import type { BrushTaper, FunctionalBrushType } from "./types";

export type BrushSettingsId = FunctionalBrushType | "eraser" | "blend";

export type BrushSettings = {
  size: number;
  opacity?: number;
  smoothness?: number;
  spacing?: number;
  flow?: number;
  softness?: number;
  blendStrength?: number;
  wetness?: number;
  colorPickup?: number;
  wetPaint?: boolean;
  sampleAllLayers?: boolean;
  taper?: BrushTaper;
};

export type BrushSettingsById = Record<BrushSettingsId, BrushSettings>;

export const brushSettingsStorageKey = "trade-brush-settings-v1";
export const brushSizePresets = [
  { label: "SM", size: 5 },
  { label: "MD", size: 10 },
  { label: "LG", size: 20 },
] as const;

export function createDefaultBrushSettings(): BrushSettingsById {
  const settings = {} as BrushSettingsById;
  for (const preset of defaultBrushPresets) {
    settings[preset.type] = {
      size: preset.size,
      opacity: preset.opacity,
      smoothness: preset.smoothness,
      spacing: preset.spacing,
      taper: { ...(preset.taper ?? { startThickness: 100, endThickness: 100 }) },
      ...(preset.type === "airbrush" ? { flow: preset.flow, softness: 100 - preset.hardness } : {}),
    };
  }
  settings.eraser = { size: 14, smoothness: 50 };
  settings.blend = {
    size: 32,
    blendStrength: 55,
    softness: 60,
    wetPaint: false,
    colorPickup: 60,
    wetness: 55,
    sampleAllLayers: false,
  };
  return settings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validatedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(Math.max(min, Math.min(max, value)))
    : fallback;
}

export function sanitizeBrushSize(value: unknown, id: BrushSettingsId, fallback = 1): number {
  return validatedNumber(value, fallback, 1, id === "blend" ? 200 : 100);
}

export function sanitizeBrushSettings(value: unknown): BrushSettingsById {
  const defaults = createDefaultBrushSettings();
  const source = isRecord(value) ? value : {};
  const result = {} as BrushSettingsById;

  for (const id of Object.keys(defaults) as BrushSettingsId[]) {
    const defaultSettings = defaults[id];
    const saved = isRecord(source[id]) ? source[id] : {};
    const setting: BrushSettings = {
      size: sanitizeBrushSize(saved.size, id, defaultSettings.size),
    };
    for (const key of ["opacity", "smoothness", "spacing", "flow", "softness", "blendStrength", "wetness", "colorPickup"] as const) {
      if (defaultSettings[key] === undefined) continue;
      const minimum = key === "spacing" ? 1 : 0;
      setting[key] = validatedNumber(saved[key], defaultSettings[key]!, minimum, 100);
    }
    for (const key of ["wetPaint", "sampleAllLayers"] as const) {
      if (defaultSettings[key] !== undefined) setting[key] = saved[key] === true;
    }
    if (defaultSettings.taper) {
      const taper = isRecord(saved.taper) ? saved.taper : {};
      setting.taper = {
        startThickness: validatedNumber(taper.startThickness, defaultSettings.taper.startThickness, 0, 100),
        endThickness: validatedNumber(taper.endThickness, defaultSettings.taper.endThickness, 0, 100),
      };
    }
    result[id] = setting;
  }
  return result;
}
