import type { Tool } from "../../components/types";
import type { BrushType } from "../brushes/types";
import type { MangaRuler } from "../manga/manga";

export type ArtistLevel = "easy" | "medium" | "expert";
export const artistLevelStorageKey = "trade.artist-level.v1";
export const artistLevels = ["easy", "medium", "expert"] as const;
export const artistLevelDetails = {
  easy: { label: "Easy", description: "Just draw and have fun!", color: "#4ade80" },
  medium: { label: "Medium", description: "Explore more creative tools.", color: "#facc15" },
  expert: { label: "Expert", description: "Full control over your artwork.", color: "#f87171" },
} as const;

// Only capabilities implemented by this app belong here. Add a capability to
// its minimum level; higher levels inherit the lower-level controls.
const easyFeatures = {
  brushLibrary: false, brushSize: false, brushOpacity: false, layers: false,
  selection: false, zoom: false, referenceImport: false, objectEditing: false,
  screentones: false, rulers: false, polygonPanels: false,
  advancedBrush: false, advancedLayers: false, advancedTones: false,
  advancedPanels: false, professionalExport: false, colorDetails: false, liquify: false,
};
const mediumFeatures = { ...easyFeatures, brushLibrary: true, brushSize: true,
  brushOpacity: true, layers: true, selection: true, zoom: true,
  referenceImport: true, objectEditing: true, screentones: true, rulers: true, liquify: true,
  colorDetails: true };
export const artistFeatures = {
  easy: easyFeatures,
  medium: mediumFeatures,
  expert: { ...mediumFeatures, polygonPanels: true, advancedBrush: true,
    advancedLayers: true, advancedTones: true, advancedPanels: true, professionalExport: true },
} as const;
export type ArtistFeature = keyof typeof easyFeatures;
export const canUseFeature = (level: ArtistLevel, feature: ArtistFeature): boolean => artistFeatures[level][feature];
export const isArtistLevel = (value: unknown): value is ArtistLevel => typeof value === "string" && artistLevels.includes(value as ArtistLevel);
export const artistLevelAt = (value: number): ArtistLevel => artistLevels[Math.max(0, Math.min(2, Number.isFinite(value) ? Math.round(value) : 0))];
export const canUseTool = (level: ArtistLevel, tool: Tool): boolean => tool === "select"
  ? artistFeatures[level].selection
  : tool === "liquify"
    ? artistFeatures[level].liquify
    : ["pen", "eraser", "bucket"].includes(tool);
export const canUseBrush = (level: ArtistLevel, brush: BrushType): boolean => level !== "easy" || brush === "pencil" || brush === "airbrush";
export const canUseMangaMode = (level: ArtistLevel, mode: string): boolean => {
  if (mode === "ink" || mode === "bubble") return true;
  if (mode === "select") return artistFeatures[level].objectEditing;
  if (mode === "tone") return artistFeatures[level].screentones;
  if (mode === "rectangle") return artistFeatures[level].advancedPanels;
  if (mode === "polygon") return artistFeatures[level].polygonPanels;
  return false;
};
export const canUseRuler = (level: ArtistLevel, kind: MangaRuler["kind"]): boolean => kind === "none" || (artistFeatures[level].rulers && (kind !== "symmetry" || level === "expert"));

/** Storage failures never prevent drawing, and no browser globals run at import. */
export function readArtistLevel(storage: Pick<Storage, "getItem">): ArtistLevel {
  try { const saved = storage.getItem(artistLevelStorageKey); return isArtistLevel(saved) ? saved : "easy"; } catch { return "easy"; }
}
export function writeArtistLevel(storage: Pick<Storage, "setItem">, level: ArtistLevel): boolean {
  try { storage.setItem(artistLevelStorageKey, level); return true; } catch { return false; }
}
