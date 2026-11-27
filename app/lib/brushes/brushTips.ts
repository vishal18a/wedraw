import type { BrushPreset, BrushStamp, BrushTip } from "./types";
import { renderEdgeCoverage, renderModeEnabled } from "./renderMode";

const RESOLUTION = 128;
const tipCache = new Map<string, HTMLCanvasElement>();
const pngCache = new WeakMap<HTMLCanvasElement, Map<string, HTMLCanvasElement>>();
const noise = (x: number, y: number, seed = 0) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Local PNGs: transparent images use alpha; opaque images use dark-on-white luminance. */
export async function loadPNGBrushTip(file: Blob & { name?: string }): Promise<BrushTip> {
  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => signature[i] === v)) {
    throw new Error("Choose a valid PNG brush tip.");
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas is unavailable.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    let transparent = false;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) { transparent = true; break; }
    let coverage = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = transparent ? data[i + 3] : 255 - (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = alpha;
      coverage += data[i + 3];
    }
    if (!coverage) throw new Error("The PNG brush tip is empty.");
    ctx.putImageData(pixels, 0, 0);
    return { mask: canvas, name: file.name || "PNG tip" };
  } finally {
    image.close();
  }
}

function materialTip(preset: BrushPreset, color: string): HTMLCanvasElement {
  const { type } = preset;
  const { intensity, scale } = preset.texture;
  const softness = renderModeEnabled(preset) ? preset.render?.edgeSoftness ?? 0 : 0;
  const key = `${type}:${color}:${intensity}:${scale}:${softness}`;
  const cached = tipCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = RESOLUTION;
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.createImageData(RESOLUTION, RESOLUTION);
  const grain = intensity / 100;
  for (let y = 0; y < RESOLUTION; y++) {
    for (let x = 0; x < RESOLUTION; x++) {
      const nx = (x - 63.5) / 63.5;
      const ny = (y - 63.5) / 63.5;
      const radius = Math.hypot(nx, ny);
      const fine = noise(Math.floor(x / Math.max(0.5, scale)), Math.floor(y / Math.max(0.5, scale)));
      const coarse = noise(Math.floor(x / 7), Math.floor(y / 7), 4);
      let alpha = 0;
      switch (type) {
        case "watercolor": {
          const edge = Math.max(0, 1 - radius + (coarse - 0.5) * 0.16);
          const body = Math.min(1, edge * 5);
          const pigmentRim = Math.exp(-Math.pow((radius - 0.77) / 0.12, 2));
          alpha = body * (0.18 + pigmentRim * 0.16) * (1 - grain * fine * 0.6);
          break;
        }
        case "oil-paint": {
          // Parallel bristles leave persistent furrows rather than round speckles.
          const shape = Math.hypot(nx * 0.85, ny * 1.25);
          const bristle = noise(0, Math.floor(y / 2), 12);
          alpha = shape < 0.94 + coarse * 0.06 ? (0.38 + bristle * 0.62) * (1 - grain * fine * 0.2) : 0;
          if (bristle < grain * 0.15) alpha *= 0.15;
          break;
        }
        case "crayon":
          alpha = radius < 0.9 + coarse * 0.1 && fine > grain * (0.25 + coarse * 0.45)
            ? (0.3 + fine * 0.65) * Math.min(1, (1 - radius) * 12) : 0;
          break;
        case "charcoal":
          alpha = radius < 1 && fine > 0.25 + grain * coarse * 0.5
            ? Math.pow(1 - radius, 0.45) * (0.2 + coarse * 0.8) * fine : 0;
          break;
        case "texture": {
          // Clustered pores produce a stippled/sponge pattern, not a solid disc.
          const cellX = Math.floor(x / (10 * scale));
          const cellY = Math.floor(y / (10 * scale));
          const dot = Math.hypot(x / (10 * scale) - cellX - 0.5, y / (10 * scale) - cellY - 0.5);
          alpha = radius < 1 && dot < 0.12 + noise(cellX, cellY, 7) * 0.3
            ? (0.3 + coarse * 0.7) * Math.min(1, (1 - radius) * 5) : 0;
          break;
        }
      }
      const offset = (y * RESOLUTION + x) * 4;
      if (softness > 0) alpha *= renderEdgeCoverage(type === "oil-paint" ? Math.hypot(nx * 0.85, ny * 1.25) : radius, softness);
      pixels.data[offset] = pixels.data[offset + 1] = pixels.data[offset + 2] = 255;
      pixels.data[offset + 3] = Math.max(0, Math.min(255, alpha * 255));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, RESOLUTION, RESOLUTION);
  if (tipCache.size >= 64) tipCache.clear();
  tipCache.set(key, canvas);
  return canvas;
}

function tintPNG(tip: BrushTip, color: string) {
  let colors = pngCache.get(tip.mask);
  if (!colors) { colors = new Map(); pngCache.set(tip.mask, colors); }
  const cached = colors.get(color);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = tip.mask.width;
  canvas.height = tip.mask.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(tip.mask, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (colors.size >= 16) colors.clear();
  colors.set(color, canvas);
  return canvas;
}

export function drawMaterialStamp(ctx: CanvasRenderingContext2D, preset: BrushPreset, stamp: BrushStamp, color: string) {
  const { x, y } = stamp.point;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = stamp.opacity * stamp.flow;
  if (preset.type === "calligraphy") {
    ctx.rotate(stamp.tilt > 0.05 ? stamp.tiltAngle : -Math.PI / 4);
    ctx.fillStyle = color;
    if ((stamp.edgeSoftness ?? 0) > 0) {
      const radius = stamp.size / 2;
      ctx.scale(1, Math.max(0.15, stamp.size * 0.09) / radius);
      const edge = ctx.createRadialGradient(0, 0, radius * (1 - stamp.edgeSoftness! / 200), 0, 0, radius);
      edge.addColorStop(0, color); edge.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = edge; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill(); ctx.restore(); return;
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, stamp.size / 2, Math.max(0.15, stamp.size * 0.09), 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const tip = preset.type === "texture" && preset.texture.tip
      ? tintPNG(preset.texture.tip, color) : materialTip(preset, color);
    const jitter = (noise(Math.floor(x * 2), Math.floor(y * 2), 2) - 0.5) * 2;
    ctx.rotate((preset.type === "oil-paint" ? 0.15 : 0) + jitter * preset.texture.rotationJitter * Math.PI / 180);
    if (preset.type === "charcoal" || preset.type === "crayon") {
      ctx.rotate(stamp.tiltAngle);
      ctx.scale(1 + stamp.tilt * 1.5, 1);
    }
    // Normalize deposition to distance so dense spacing doesn't saturate washes.
    const spacing = Math.max(0.01, preset.spacing / 100);
    if (preset.type === "watercolor") ctx.globalAlpha *= Math.min(1, spacing * 1.6);
    if (preset.type === "crayon" || preset.type === "charcoal") ctx.globalAlpha *= Math.min(1, spacing * 2.5);
    const aspect = tip.width / tip.height;
    const width = stamp.size * Math.min(1, aspect);
    const height = stamp.size / Math.max(1, aspect);
    ctx.drawImage(tip, -width / 2, -height / 2, width, height);
  }
  ctx.restore();
}
