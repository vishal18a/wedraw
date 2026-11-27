import type { ReactNode, Ref } from "react";
import type { MangaObjects } from "../manga/manga";
import type { ArtistLevel } from "../settings/artistLevels";
import type { CanvasBackground, Layer, SelectionRect } from "../../components/types";
import type { CanvasDimensions } from "./canvasDocument";
import type { PrintSettings } from "../settings/printPresets";
import type { HistoryImage } from "../history/drawingHistory";

export type LayerSnapshot = Layer & { image: HistoryImage };
export type HistorySnapshot = { background: CanvasBackground; selection: SelectionRect | null; layers: LayerSnapshot[]; activeLayerId: number; mangaObjects?: MangaObjects; archiveKey?: string; archived?: boolean };
export type EditorDocument = {
  size: CanvasDimensions; printSettings?: PrintSettings;
  layers: Layer[]; canvases: Map<number, HTMLCanvasElement>; activeLayerId: number; nextLayerId: number;
  background: CanvasBackground; selection: SelectionRect | null;
  undo: HistorySnapshot[]; redo: HistorySnapshot[];
};
export type EditorAPI = { capture: () => EditorDocument | undefined; peek: () => EditorDocument | undefined; load: (document: EditorDocument) => void; create: (size: CanvasDimensions) => void; busy?: () => boolean; dismissPanels?: () => void; recordHistory?: () => void };
export type EditorProps = {
  artistLevel?: ArtistLevel;
  apiRef?: Ref<EditorAPI>; active?: boolean; animationMode?: boolean; readOnly?: boolean;
  previewCanvas?: HTMLCanvasElement; onionPrevious?: HTMLCanvasElement; onionNext?: HTMLCanvasElement;
  canAllocateLayer?: (bytes: number) => boolean; historyBudget?: number;
  manga?: { objects: MangaObjects; overlay: ReactNode; editing: boolean; onUseDrawingTools?: () => void; onRestoreObjects?: (objects: MangaObjects) => void };
  studioTools?: { manga: ReactNode; advanced: ReactNode };
  projectId?: string;
  recentColors?: string[];
  onRecentColorsChange?: (colors: string[]) => void;
  onDocumentChange?: () => void;
  controlsBottom?: number;
};
