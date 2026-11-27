export type BlendBrushPigment = {
  red: number;
  green: number;
  blue: number;
  alpha: number;
  load: number;
};

export type BlendBrushPoint = { x: number; y: number };

export type BlendBrushPixelOptions = {
  destination: Uint8ClampedArray;
  sample: Uint8ClampedArray;
  width: number;
  height: number;
  origin: BlendBrushPoint;
  center: BlendBrushPoint;
  radius: number;
  strength: number;
  softness: number;
  alphaLock?: boolean;
  wetPaint?: boolean;
  colorPickup?: number;
  wetness?: number;
  carriedPigment?: BlendBrushPigment | null;
  travelDistance?: number;
  isPointAllowed?: (x: number, y: number) => boolean;
};

type PremultipliedColor = { red: number; green: number; blue: number; alpha: number };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const kernel = [1, 2, 1];

function averageAt(data: Uint8ClampedArray, width: number, height: number, x: number, y: number): PremultipliedColor {
  let red = 0, green = 0, blue = 0, alpha = 0, total = 0;
  for (let dy = -1; dy <= 1; dy++) {
    const py = Math.min(height - 1, Math.max(0, y + dy));
    for (let dx = -1; dx <= 1; dx++) {
      const px = Math.min(width - 1, Math.max(0, x + dx));
      const weight = kernel[dx + 1] * kernel[dy + 1];
      const index = (py * width + px) * 4;
      const pixelAlpha = data[index + 3] / 255;
      red += data[index] / 255 * pixelAlpha * weight;
      green += data[index + 1] / 255 * pixelAlpha * weight;
      blue += data[index + 2] / 255 * pixelAlpha * weight;
      alpha += pixelAlpha * weight;
      total += weight;
    }
  }
  return { red: red / total, green: green / total, blue: blue / total, alpha: alpha / total };
}

function mixColors(from: PremultipliedColor, to: PremultipliedColor, amount: number): PremultipliedColor {
  const t = clamp01(amount);
  return {
    red: from.red + (to.red - from.red) * t,
    green: from.green + (to.green - from.green) * t,
    blue: from.blue + (to.blue - from.blue) * t,
    alpha: from.alpha + (to.alpha - from.alpha) * t,
  };
}

function falloff(distance: number, radius: number, softness: number): number {
  if (distance > radius) return 0;
  const feather = clamp01(softness / 100);
  if (feather === 0) return 1;
  const innerRadius = radius * (1 - feather);
  if (distance <= innerRadius) return 1;
  const t = clamp01((radius - distance) / Math.max(Number.EPSILON, radius - innerRadius));
  return t * t * (3 - 2 * t);
}

export function blendBrushPixels(options: BlendBrushPixelOptions) {
  const {
    destination, sample, width, height, origin, center, radius, strength, softness,
    alphaLock = false, wetPaint = false, colorPickup = 50, wetness = 50,
    carriedPigment = null, travelDistance = 0, isPointAllowed,
  } = options;
  if (width <= 0 || height <= 0 || destination.length !== width * height * 4 || sample.length !== width * height * 4) {
    throw new Error("Blend Brush received an invalid pixel region.");
  }
  const output = new Uint8ClampedArray(destination);
  const localCenterX = Math.floor(center.x - origin.x);
  const localCenterY = Math.floor(center.y - origin.y);
  const pickup = averageAt(sample, width, height, localCenterX, localCenterY);
  const pickupAmount = clamp01(colorPickup / 100);
  const wetAmount = clamp01(wetness / 100);
  const carried = wetPaint && pickupAmount > 0
    ? carriedPigment ?? { ...pickup, load: pickupAmount }
    : carriedPigment;
  const mixStrength = clamp01(strength / 100);

  for (let y = 0; y < height; y++) {
    const documentY = origin.y + y + 0.5;
    for (let x = 0; x < width; x++) {
      const documentX = origin.x + x + 0.5;
      const distance = Math.hypot(documentX - center.x, documentY - center.y);
      if (distance > radius || (isPointAllowed && !isPointAllowed(documentX, documentY))) continue;
      const edge = falloff(distance, radius, softness);
      const amount = mixStrength * edge;
      if (amount <= 0) continue;

      const index = (y * width + x) * 4;
      const destinationAlpha = destination[index + 3] / 255;
      if (alphaLock && destinationAlpha === 0) continue;

      const localAverage = averageAt(sample, width, height, x, y);
      const target = wetPaint && carried
        ? mixColors(localAverage, carried, wetAmount * clamp01(carried.load))
        : localAverage;

      if (alphaLock) {
        if (target.alpha === 0) continue;
        const inverseTargetAlpha = 1 / target.alpha;
        output[index] = (destination[index] / 255 + (target.red * inverseTargetAlpha - destination[index] / 255) * amount) * 255;
        output[index + 1] = (destination[index + 1] / 255 + (target.green * inverseTargetAlpha - destination[index + 1] / 255) * amount) * 255;
        output[index + 2] = (destination[index + 2] / 255 + (target.blue * inverseTargetAlpha - destination[index + 2] / 255) * amount) * 255;
      } else {
        const mixed = mixColors({
          red: destination[index] / 255 * destinationAlpha,
          green: destination[index + 1] / 255 * destinationAlpha,
          blue: destination[index + 2] / 255 * destinationAlpha,
          alpha: destinationAlpha,
        }, target, amount);
        if (mixed.alpha === 0) {
          output[index] = output[index + 1] = output[index + 2] = output[index + 3] = 0;
        } else {
          output[index] = mixed.red / mixed.alpha * 255;
          output[index + 1] = mixed.green / mixed.alpha * 255;
          output[index + 2] = mixed.blue / mixed.alpha * 255;
          output[index + 3] = mixed.alpha * 255;
        }
      }
    }
  }

  let nextPigment: BlendBrushPigment | null = null;
  if (wetPaint && pickupAmount > 0) {
    const base = carried ?? { ...pickup, load: pickupAmount };
    const decay = Math.exp(-Math.max(0, travelDistance) / Math.max(1, radius * (0.25 + wetAmount * 2)));
    const replenishedLoad = base.load * decay;
    const updated = mixColors(base, pickup, pickupAmount);
    nextPigment = {
      ...updated,
      load: clamp01(replenishedLoad + pickupAmount * (1 - replenishedLoad)),
    };
  }
  return { pixels: output, carriedPigment: nextPigment };
}

export function interpolateBlendPath(from: BlendBrushPoint, to: BlendBrushPoint, brushSize: number): BlendBrushPoint[] {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const step = Math.max(0.5, Math.min(32, brushSize * 0.25));
  const count = Math.ceil(distance / step);
  return Array.from({ length: count }, (_, index) => {
    const t = (index + 1) / count;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  });
}
