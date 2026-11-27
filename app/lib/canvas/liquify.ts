export type LiquifyMode = "push" | "pinch" | "expand" | "twirl" | "restore";
export type LiquifyTwirlDirection = "clockwise" | "counterclockwise";
export type LiquifySettings = {
  size: number;
  strength: number;
  softness: number;
  mode: LiquifyMode;
  twirlDirection: LiquifyTwirlDirection;
};
export type LiquifyPixelRegion = {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  left: number;
  top: number;
};
export type LiquifyPoint = { x: number; y: number };
export type LiquifyBaselineTiles = Map<string, LiquifyPixelRegion>;
export type LiquifyRect = { left: number; top: number; width: number; height: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const smoothStep = (value: number) => value * value * (3 - 2 * value);

function falloff(distance: number, radius: number, softness: number) {
  if (distance >= radius) return 0;
  const innerRadius = radius * (1 - clamp(softness, 0, 100) / 100);
  if (distance <= innerRadius || innerRadius >= radius) return 1;
  return 1 - smoothStep((distance - innerRadius) / (radius - innerRadius));
}

function samplePremultiplied(region: LiquifyPixelRegion, x: number, y: number) {
  const localX = clamp(x - region.left - 0.5, 0, region.width - 1);
  const localY = clamp(y - region.top - 0.5, 0, region.height - 1);
  const x0 = Math.floor(localX), y0 = Math.floor(localY);
  const x1 = Math.min(region.width - 1, x0 + 1), y1 = Math.min(region.height - 1, y0 + 1);
  const tx = localX - x0, ty = localY - y0;
  const samples = [
    [y0 * region.width + x0, (1 - tx) * (1 - ty)],
    [y0 * region.width + x1, tx * (1 - ty)],
    [y1 * region.width + x0, (1 - tx) * ty],
    [y1 * region.width + x1, tx * ty],
  ] as const;
  let alpha = 0, red = 0, green = 0, blue = 0;
  for (const [pixel, weight] of samples) {
    const index = pixel * 4, a = region.data[index + 3] / 255;
    alpha += a * weight;
    red += region.data[index] * a * weight;
    green += region.data[index + 1] * a * weight;
    blue += region.data[index + 2] * a * weight;
  }
  if (alpha <= 0) return [0, 0, 0, 0];
  return [red / alpha, green / alpha, blue / alpha, alpha * 255];
}

export function getLiquifyRegionBounds(center: LiquifyPoint, radius: number, margin: number, width: number, height: number): LiquifyRect {
  const padding = Math.max(0, margin) + 2;
  const left = Math.max(0, Math.floor(center.x - radius - padding));
  const top = Math.max(0, Math.floor(center.y - radius - padding));
  const right = Math.min(width, Math.ceil(center.x + radius + padding));
  const bottom = Math.min(height, Math.ceil(center.y + radius + padding));
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export function captureLiquifyBaselineTiles(
  context: CanvasRenderingContext2D,
  center: LiquifyPoint,
  radius: number,
  tiles: LiquifyBaselineTiles,
  tileSize = 128,
) {
  const left = Math.max(0, Math.floor(center.x - radius));
  const top = Math.max(0, Math.floor(center.y - radius));
  const right = Math.min(context.canvas.width, Math.ceil(center.x + radius));
  const bottom = Math.min(context.canvas.height, Math.ceil(center.y + radius));
  if (right <= left || bottom <= top) return;
  const firstTileX = Math.floor(left / tileSize), lastTileX = Math.floor((right - 1) / tileSize);
  const firstTileY = Math.floor(top / tileSize), lastTileY = Math.floor((bottom - 1) / tileSize);
  for (let tileY = firstTileY; tileY <= lastTileY; tileY += 1) {
    for (let tileX = firstTileX; tileX <= lastTileX; tileX += 1) {
      const key = `${tileX}:${tileY}`;
      if (tiles.has(key)) continue;
      const x = tileX * tileSize, y = tileY * tileSize;
      const width = Math.min(tileSize, context.canvas.width - x);
      const height = Math.min(tileSize, context.canvas.height - y);
      const image = context.getImageData(x, y, width, height);
      tiles.set(key, { data: image.data, width, height, left: x, top: y });
    }
  }
}

export function composeLiquifyBaseline(region: LiquifyRect, tiles: LiquifyBaselineTiles, tileSize = 128): LiquifyPixelRegion {
  const data = new Uint8ClampedArray(region.width * region.height * 4);
  for (let y = region.top; y < region.top + region.height; y += 1) {
    const tileY = Math.floor(y / tileSize);
    for (let tileX = Math.floor(region.left / tileSize); tileX <= Math.floor((region.left + region.width - 1) / tileSize); tileX += 1) {
      const tile = tiles.get(`${tileX}:${tileY}`);
      if (!tile) continue;
      const left = Math.max(region.left, tile.left);
      const right = Math.min(region.left + region.width, tile.left + tile.width);
      if (right <= left) continue;
      const sourceStart = ((y - tile.top) * tile.width + left - tile.left) * 4;
      const targetStart = ((y - region.top) * region.width + left - region.left) * 4;
      const byteLength = (right - left) * 4;
      data.set(tile.data.subarray(sourceStart, sourceStart + byteLength), targetStart);
    }
  }
  return { ...region, data };
}

export function liquifySourceMargin(radius: number, dragDistance: number, settings: LiquifySettings) {
  if (settings.mode === "push") return dragDistance * clamp(settings.strength, 0, 100) / 100;
  if (settings.mode === "pinch") return radius * 1.5;
  return 0;
}

export function applyLiquifyWarp(
  source: LiquifyPixelRegion,
  center: LiquifyPoint,
  drag: LiquifyPoint,
  settings: LiquifySettings,
  baseline?: LiquifyPixelRegion,
  isPointAllowed?: (x: number, y: number) => boolean,
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(source.data);
  const radius = Math.max(1, settings.size / 2);
  const strength = clamp(settings.strength, 0, 100) / 100;
  const softness = clamp(settings.softness, 0, 100);
  const direction = settings.twirlDirection === "clockwise" ? 1 : -1;

  if (strength === 0 || (settings.mode === "restore" && !baseline)) return result;

  for (let y = 0; y < source.height; y += 1) {
    const globalY = source.top + y + 0.5;
    for (let x = 0; x < source.width; x += 1) {
      const globalX = source.left + x + 0.5;
      const dx = globalX - center.x, dy = globalY - center.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) continue;
      if (isPointAllowed && !isPointAllowed(globalX, globalY)) continue;
      const weight = falloff(distance, radius, softness);
      if (!weight) continue;

      const index = (y * source.width + x) * 4;
      if (settings.mode === "restore") {
        const amount = strength * weight;
        const original = baseline!.data.subarray(index, index + 4);
        const currentAlpha = source.data[index + 3] / 255;
        const originalAlpha = original[3] / 255;
        const alpha = currentAlpha * (1 - amount) + originalAlpha * amount;
        if (alpha <= 0) {
          result.fill(0, index, index + 4);
        } else {
          result[index] = (source.data[index] * currentAlpha * (1 - amount) + original[0] * originalAlpha * amount) / alpha;
          result[index + 1] = (source.data[index + 1] * currentAlpha * (1 - amount) + original[1] * originalAlpha * amount) / alpha;
          result[index + 2] = (source.data[index + 2] * currentAlpha * (1 - amount) + original[2] * originalAlpha * amount) / alpha;
          result[index + 3] = alpha * 255;
        }
        continue;
      }

      let sampleX = globalX, sampleY = globalY;
      if (settings.mode === "push") {
        sampleX -= drag.x * strength * weight;
        sampleY -= drag.y * strength * weight;
      } else if (settings.mode === "pinch" || settings.mode === "expand") {
        const gain = 0.6 * strength * weight;
        const scale = settings.mode === "pinch" ? 1 / (1 - gain) : 1 / (1 + gain);
        sampleX = center.x + dx * scale;
        sampleY = center.y + dy * scale;
      } else {
        const angle = direction * strength * weight * Math.PI * 0.75;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        sampleX = center.x + dx * cos + dy * sin;
        sampleY = center.y - dx * sin + dy * cos;
      }
      if (isPointAllowed && !isPointAllowed(sampleX, sampleY)) {
        result.set(source.data.subarray(index, index + 4), index);
        continue;
      }
      const color = samplePremultiplied(source, sampleX, sampleY);
      result[index] = color[0];
      result[index + 1] = color[1];
      result[index + 2] = color[2];
      result[index + 3] = color[3];
    }
  }
  return result;
}
