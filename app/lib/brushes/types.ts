/** The brush families supported by the brush engine. */
export type BrushType =
  | "pencil"
  | "ink-pen"
  | "marker"
  | "airbrush"
  | "watercolor"
  | "oil-paint"
  | "crayon"
  | "charcoal"
  | "calligraphy"
  | "texture"
  | "g-pen"
  | "mapping-pen"
  | "turnip-pen"
  | "fine-liner"
  | "hatching"
  | "screentone";

export type BrushTexture =
  | "smooth"
  | "graphite"
  | "ink"
  | "marker"
  | "spray"
  | "paper"
  | "bristle"
  | "wax"
  | "charcoal"
  | "calligraphy"
  | "custom";

export type FunctionalBrushType = BrushType;

export const isFunctionalBrush = (type: BrushType): type is FunctionalBrushType =>
  ["pencil", "ink-pen", "marker", "airbrush", "watercolor", "oil-paint", "crayon", "charcoal", "calligraphy", "texture",
    "g-pen", "mapping-pen", "turnip-pen", "fine-liner", "hatching", "screentone"].includes(type);

/** A decoded, origin-clean alpha mask; RGB is replaced by the drawing color. */
export type BrushTip = {
  mask: HTMLCanvasElement;
  name: string;
};

export type BrushPoint = {
  x: number;
  y: number;
};

export type BrushPreset = {
  render?: BrushRenderSettings;
  taper?: BrushTaper;
  id: string;
  name: string;
  type: BrushType;
  description: string;
  size: number;
  opacity: number;
  smoothness: number;
  spacing: number;
  hardness: number;
  flow: number;
  pressure: PressureSettings;
  texture: TextureSettings;
};

export type PressureSettings = {
  enabled: boolean;
  size: number;
  opacity: number;
  flow: number;
  min: number;
  max: number;
};

export type TextureSettings = {
  tip?: BrushTip;
  type: BrushTexture;
  scale: number;
  intensity: number;
  rotationJitter: number;
};

export type BrushInput = {
  /** Multiplier applied after tablet pressure, used for geometric stroke taper. */
  sizeScale?: number;
  point: BrushPoint;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
};

/** Resolved values consumed by a future canvas or bitmap renderer. */
export type BrushStamp = {
  edgeSoftness?: number;
  point: BrushPoint;
  size: number;
  opacity: number;
  flow: number;
  hardness: number;
  texture: TextureSettings;
  pressure: number;
  tilt: number;
  tiltAngle: number;
};

export type BrushEngine = {
  preset: BrushPreset;
  getStamp(input: BrushInput): BrushStamp;
  getSpacing(size?: number): number;
};

export type BrushTaper = { startThickness: number; endThickness: number };

export type BrushRenderSettings = {
  enabled: boolean;
  strength: number;
  edgeSoftness: number;
  taperStrength: number;
};
