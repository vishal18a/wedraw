export type CanvasDimensions = { width: number; height: number };
export type ImportedPicture = CanvasDimensions & { bitmap: ImageBitmap; name: string };
export type NewCanvasRequest = CanvasDimensions & { image?: ImportedPicture; insertAsLayer?: boolean; printSettings?: import("../settings/printPresets").PrintSettings };

export const MAX_CANVAS_SIDE = 8192;
export const MAX_CANVAS_PIXELS = 16_000_000;
export const LAYER_MEMORY_LIMIT = 128 * 1024 * 1024;
export const HISTORY_MEMORY_LIMIT = 128 * 1024 * 1024;

export const canvasPresets = [
  { name: "Square", width: 1000, height: 1000 },
  { name: "Square HD", width: 2000, height: 2000 },
  { name: "3:4 Portrait", width: 768, height: 1024 },
  { name: "9:16 Portrait", width: 720, height: 1280 },
  { name: "16:9 Landscape", width: 1920, height: 1080 },
  { name: "X Header", width: 1500, height: 500 },
  { name: "Chat Stamp", width: 370, height: 320 },
  { name: "Vertical", width: 690, height: 4096 },
] as const;

export function validateDimensions(width: number, height: number): string | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    return "Width and height must be whole numbers greater than zero.";
  }
  if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE) return `Each edge must be ${MAX_CANVAS_SIDE}px or less.`;
  if (width * height > MAX_CANVAS_PIXELS) return "Use 16 million pixels or fewer to limit memory usage.";
  return null;
}

export function aspectRatio(width: number, height: number): string {
  if (!width || !height || !Number.isInteger(width) || !Number.isInteger(height)) return "—";
  const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
}

export async function readPicture(file: File): Promise<ImportedPicture> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Choose a PNG, JPEG, or WebP image.");
  if (file.size > 32 * 1024 * 1024) throw new Error("Choose an image smaller than 32 MB.");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const error = validateDimensions(bitmap.width, bitmap.height);
  if (error) { bitmap.close(); throw new Error(error); }
  return { bitmap, width: bitmap.width, height: bitmap.height, name: file.name };
}

/** Contain and center; never stretch or crop imported artwork. */
export function paintPicture(ctx: CanvasRenderingContext2D, image: ImportedPicture, size: CanvasDimensions) {
  const scale = Math.min(size.width / image.width, size.height / image.height, 1);
  const width = image.width * scale;
  const height = image.height * scale;
  ctx.drawImage(image.bitmap, (size.width - width) / 2, (size.height - height) / 2, width, height);
}
