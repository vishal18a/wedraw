export type Tool = "pen" | "eraser" | "bucket" | "select" | "liquify";

export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";
export type CanvasBackground = { mode: "white" | "transparent" | "custom"; color: string };
export type SelectionRect = { x: number; y: number; width: number; height: number };

export type Layer = {
  id: number;
  name: string;
  opacity: number;
  blendMode: BlendMode;
  alphaLock: boolean;
  clipping: boolean;
  visible?: boolean;
  locked?: boolean;
};

export const layerDefaults = { opacity: 100, blendMode: "normal" as const, alphaLock: false, clipping: false, visible: true, locked: false };
