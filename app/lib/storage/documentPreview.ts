import type { CanvasBackground, Layer } from "../../components/types";
import type { CanvasDimensions } from "../canvas/canvasDocument";
import { compositeLayers } from "../canvas/layerCompositor";

const PREVIEW_MAX_SIDE = 320;
export const MAX_DOCUMENT_PREVIEW_BYTES = 512 * 1024;

type PreviewOptions = {
  size: CanvasDimensions;
  layers: Layer[];
  background: CanvasBackground;
  getSource: (id: number) => CanvasImageSource | undefined | Promise<CanvasImageSource | undefined>;
  releaseSource?: (source: CanvasImageSource) => void;
  drawOverlay?: (context: CanvasRenderingContext2D) => void;
};

/** Composite a downscaled, isolated preview without changing source artwork. */
export async function createDocumentPreview({
  size,
  layers,
  background,
  getSource,
  releaseSource,
  drawOverlay,
}: PreviewOptions): Promise<Blob> {
  const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(size.width, size.height));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  const output = document.createElement("canvas");
  output.width = width;
  output.height = height;
  const context = output.getContext("2d");
  if (!context) throw new Error("Could not create the saved-project preview.");

  const sources = new Map<number, HTMLCanvasElement>();
  const scaledSources: HTMLCanvasElement[] = [];
  const scratch: HTMLCanvasElement[] = [];
  try {
    for (const layer of layers) {
      const source = await getSource(layer.id);
      if (!source) continue;
      try {
        const scaled = document.createElement("canvas");
        scaledSources.push(scaled);
        scaled.width = width;
        scaled.height = height;
        const scaledContext = scaled.getContext("2d");
        if (!scaledContext) throw new Error("Could not scale a saved-project preview layer.");
        scaledContext.drawImage(source, 0, 0, width, height);
        sources.set(layer.id, scaled);
      } finally {
        releaseSource?.(source);
      }
    }

    compositeLayers(context, layers, (id) => sources.get(id), scratch, background);
    drawOverlay?.(context);
    const preview = await new Promise<Blob>((resolve, reject) => {
      try {
        output.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode the saved-project preview.")), "image/png");
      } catch (error) {
        reject(error);
      }
    });
    if (preview.type !== "image/png" || preview.size > MAX_DOCUMENT_PREVIEW_BYTES) {
      throw new Error("The saved-project preview exceeded its storage limit.");
    }
    return preview;
  } finally {
    for (const canvas of [output, ...scaledSources, ...scratch]) canvas.width = canvas.height = 1;
  }
}
