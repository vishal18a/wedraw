import { validateDimensions } from "../canvas/canvasDocument";

// ISO B (not JIS B); postcard is editable Hagaki. Canon paper-size reference:
// https://files.lfpp.csa.canon.com/media/Assets/PDFs/TSS/external/VL9522/Documentation/VarioLink9522_PostScript3_V2.pdf
export const printPresets = [
  { name: "A4", width: 210, height: 297 }, { name: "A5", width: 148, height: 210 },
  { name: "B4 (ISO)", width: 250, height: 353 }, { name: "B5 (ISO)", width: 176, height: 250 },
  { name: "Postcard", width: 100, height: 148 }, { name: "Manga Manuscript", width: 148, height: 210 },
];
export type PrintSettings = { preset: string; unit: "mm" | "in"; widthMm: number; heightMm: number; dpi: number; bleedMm: number; showGuides: boolean };
export const defaultPrintSettings: PrintSettings = { preset: "A4", unit: "mm", widthMm: 210, heightMm: 297, dpi: 300, bleedMm: 3, showGuides: true };
export const printPixels = (settings: PrintSettings) => {
  const bleed = settings.preset === "Manga Manuscript" ? settings.bleedMm * 2 : 0;
  return { width: Math.round((settings.widthMm + bleed) / 25.4 * settings.dpi), height: Math.round((settings.heightMm + bleed) / 25.4 * settings.dpi) };
};
export function validatePrint(settings: PrintSettings) {
  if (![72, 150, 300, 350, 600].includes(settings.dpi)) return "Choose a supported DPI.";
  if (![settings.widthMm, settings.heightMm].every((n) => Number.isFinite(n) && n > 0)) return "Print width and height must be greater than zero.";
  if (!Number.isFinite(settings.bleedMm) || settings.bleedMm < 0 || settings.bleedMm > 25) return "Bleed must be between 0 and 25 mm.";
  const pixels = printPixels(settings);
  return validateDimensions(pixels.width, pixels.height);
}
