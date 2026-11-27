import type { CanvasBackground, Layer } from "../../components/types";

type GetCanvas = (id: number) => HTMLCanvasElement | undefined;
type ScratchPool = HTMLCanvasElement[];
export type CanvasRegion = { x: number; y: number; width: number; height: number };

function scratch(pool: ScratchPool, index: number, width: number, height: number) {
  const canvas = pool[index] ?? (pool[index] = document.createElement("canvas"));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return canvas;
}

/** Clipping uses the immediately preceding layer's effective alpha, including opacity. */
export function forEachEffectiveLayer(layers: Layer[], getCanvas: GetCanvas, pool: ScratchPool, visit: (layer: Layer, source: HTMLCanvasElement, index: number) => void) {
  let previous: HTMLCanvasElement | undefined;
  let previousOpacity = 1;
  layers.forEach((layer, index) => {
    if (layer.visible === false) { previous = undefined; previousOpacity = 1; return; }
    const raw = getCanvas(layer.id);
    if (!raw) { previous = undefined; return; }
    let source = raw;
    if (layer.clipping) {
      source = scratch(pool, index % 2, raw.width, raw.height);
      const ctx = source.getContext("2d")!;
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, source.width, source.height);
      if (previous) {
        ctx.drawImage(raw, 0, 0);
        ctx.globalCompositeOperation = "destination-in";
        ctx.globalAlpha = previousOpacity;
        ctx.drawImage(previous, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
    }
    visit(layer, source, index);
    previous = source;
    previousOpacity = layer.opacity / 100;
  });
}

export function compositeLayers(ctx: CanvasRenderingContext2D, layers: Layer[], getCanvas: GetCanvas, pool: ScratchPool, background?: CanvasBackground) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (background && background.mode !== "transparent") {
    ctx.fillStyle = background.mode === "white" ? "#ffffff" : background.color;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  forEachEffectiveLayer(layers, getCanvas, pool, (layer, source) => {
    ctx.globalCompositeOperation = layer.blendMode === "normal" ? "source-over" : layer.blendMode;
    ctx.globalAlpha = layer.opacity / 100;
    ctx.drawImage(source, 0, 0);
  });
  ctx.restore();
}

/** Composite just the requested source pixels, including opacity and clipping. */
export function compositeLayerRegion(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  getCanvas: GetCanvas,
  pool: ScratchPool,
  region: CanvasRegion,
  background?: CanvasBackground,
) {
  const { x, y, width, height } = region;
  if (width <= 0 || height <= 0) throw new Error("Cannot composite an empty layer region.");
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (background && background.mode !== "transparent") {
      ctx.fillStyle = background.mode === "white" ? "#ffffff" : background.color;
      ctx.fillRect(0, 0, width, height);
    }

    let previous: HTMLCanvasElement | undefined;
    let previousOpacity = 1;
    layers.forEach((layer, index) => {
      const raw = getCanvas(layer.id);
      if (!raw) {
        previous = undefined;
        return;
      }

      const cropped = scratch(pool, index * 2, width, height);
      const croppedContext = cropped.getContext("2d");
      if (!croppedContext) throw new Error("Could not allocate a layer sampling surface.");
      croppedContext.globalAlpha = 1;
      croppedContext.globalCompositeOperation = "source-over";
      croppedContext.clearRect(0, 0, width, height);
      croppedContext.drawImage(raw, x, y, width, height, 0, 0, width, height);

      let source = cropped;
      if (layer.clipping) {
        source = scratch(pool, index * 2 + 1, width, height);
        const clippedContext = source.getContext("2d");
        if (!clippedContext) throw new Error("Could not allocate a clipped layer sampling surface.");
        clippedContext.globalAlpha = 1;
        clippedContext.globalCompositeOperation = "source-over";
        clippedContext.clearRect(0, 0, width, height);
        if (previous) {
          clippedContext.drawImage(cropped, 0, 0);
          clippedContext.globalCompositeOperation = "destination-in";
          clippedContext.globalAlpha = previousOpacity;
          clippedContext.drawImage(previous, 0, 0);
        }
      }

      ctx.globalCompositeOperation = layer.blendMode === "normal" ? "source-over" : layer.blendMode;
      ctx.globalAlpha = layer.opacity / 100;
      ctx.drawImage(source, 0, 0);
      previous = source;
      previousOpacity = layer.opacity / 100;
    });
  } finally {
    ctx.restore();
  }
}

/** Bake the pair against its current backdrop, retaining only the pair's alpha. */
export function mergeLayerPair(layers: Layer[], upperIndex: number, getCanvas: GetCanvas, background: CanvasBackground) {
  const lower = layers[upperIndex - 1];
  const source = getCanvas(lower.id)!;
  const allocate = () => {
    const canvas = document.createElement("canvas");
    canvas.width = source.width; canvas.height = source.height;
    if (!canvas.getContext("2d")) throw new Error("Unable to allocate the merge canvas.");
    return canvas;
  };
  const backdrop = allocate(), result = allocate(), coverage = allocate();
  const pool: ScratchPool = [];
  const frozen = new Map<number, HTMLCanvasElement>();
  try {
    compositeLayers(backdrop.getContext("2d")!, layers.slice(0, upperIndex - 1), getCanvas, pool, background);
    compositeLayers(result.getContext("2d")!, layers.slice(0, upperIndex + 1), getCanvas, pool, background);
    const mask = coverage.getContext("2d")!;
    let clippingChain = true;
    forEachEffectiveLayer(layers, getCanvas, pool, (layer, effective, index) => {
      if (index === upperIndex - 1 || index === upperIndex) {
        mask.globalAlpha = layer.opacity / 100;
        mask.drawImage(effective, 0, 0);
      }
      if (index > upperIndex) {
        clippingChain = clippingChain && layer.clipping;
        if (clippingChain) {
          const copy = allocate();
          copy.getContext("2d")!.drawImage(effective, 0, 0);
          frozen.set(layer.id, copy);
        }
      }
    });
    const ctx = result.getContext("2d", { willReadFrequently: true })!;
    const base = backdrop.getContext("2d", { willReadFrequently: true })!;
    // Work in rows to avoid three additional document-sized ImageData allocations.
    for (let y = 0; y < source.height; y++) {
      const pixels = ctx.getImageData(0, y, source.width, 1);
      const b = base.getImageData(0, y, source.width, 1).data;
      const a = mask.getImageData(0, y, source.width, 1).data;
      for (let i = 0; i < pixels.data.length; i += 4) {
        const alpha = a[i + 3] / 255, finalAlpha = pixels.data[i + 3] / 255;
        for (let channel = 0; channel < 3; channel++) {
          pixels.data[i + channel] = alpha ? (pixels.data[i + channel] * finalAlpha - b[i + channel] * b[i + 3] / 255 * (1 - alpha)) / alpha : 0;
        }
        pixels.data[i + 3] = a[i + 3];
      }
      ctx.putImageData(pixels, 0, y);
    }
    return { canvas: result, frozen };
  } catch (error) {
    result.width = result.height = 1;
    frozen.forEach((canvas) => { canvas.width = canvas.height = 1; });
    throw error;
  } finally {
    [...pool, backdrop, coverage].forEach((canvas) => { canvas.width = canvas.height = 1; });
  }
}
