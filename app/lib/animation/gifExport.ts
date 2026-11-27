import { renderFrame, type AnimationProject } from "./animation";

/** GIF89a with a fixed 3/3/2 RGB palette and bounded, reset-based LZW codes. */
export async function exportGIF(project: AnimationProject, signal: AbortSignal, progress: (fraction: number) => void) {
  const { width, height } = project.size;
  if (width * height * project.frames.length > 16_000_000) throw new Error("GIF export is limited to 16 million total frame pixels. Use fewer frames or a smaller animation canvas.");
  const parts: BlobPart[] = [];
  const word = (value: number) => [value & 255, value >> 8 & 255];
  parts.push(new Uint8Array([71, 73, 70, 56, 57, 97, ...word(width), ...word(height), 0xf7, 255, 0]));
  const palette = new Uint8Array(768);
  for (let i = 0; i < 256; i++) { palette[i * 3] = Math.round((i >> 5) / 7 * 255); palette[i * 3 + 1] = Math.round((i >> 2 & 7) / 7 * 255); palette[i * 3 + 2] = Math.round((i & 3) / 3 * 255); }
  parts.push(palette, new Uint8Array([0x21, 0xff, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, 0, 0, 0]));
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  let idealTicks = 0, writtenTicks = 0;
  try {
    for (let frame = 0; frame < project.frames.length; frame++) {
      signal.throwIfAborted();
      renderFrame(project.frames[frame], project.size, canvas);
      const pixels = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
      idealTicks += project.frames[frame].hold * 100 / project.fps;
      const delay = Math.max(2, Math.min(65535, Math.round(idealTicks - writtenTicks))); writtenTicks += delay;
      parts.push(new Uint8Array([0x21, 0xf9, 4, 4, ...word(delay), 0, 0, 0x2c, 0, 0, 0, 0, ...word(width), ...word(height), 0, 8]));
      const count = width * height;
      const output = new Uint8Array(Math.ceil((count + Math.ceil(count / 100) + 1) * 9 / 8) + 4);
      let buffer = 0, bits = 0, offset = 0;
      const code = (value: number) => {
        buffer |= value << bits; bits += 9;
        while (bits >= 8) { output[offset++] = buffer & 255; buffer >>>= 8; bits -= 8; }
      };
      // Clear at most every 100 literal pixels: the decoder dictionary stays in
      // the 9-bit range. This intentionally trades compression for bounded work.
      for (let i = 0; i < count; i++) {
        if (i % 100 === 0) code(256);
        const p = i * 4, alpha = pixels[p + 3] / 255;
        const r = Math.round((pixels[p] * alpha + 255 * (1 - alpha)) / 255 * 7);
        const g = Math.round((pixels[p + 1] * alpha + 255 * (1 - alpha)) / 255 * 7);
        const b = Math.round((pixels[p + 2] * alpha + 255 * (1 - alpha)) / 255 * 3);
        code(r << 5 | g << 2 | b);
      }
      code(257); if (bits) output[offset++] = buffer & 255;
      for (let start = 0; start < offset; start += 255) { const block = output.slice(start, Math.min(start + 255, offset)); parts.push(new Uint8Array([block.length]), block); }
      parts.push(new Uint8Array([0]));
      progress((frame + 1) / project.frames.length);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    parts.push(new Uint8Array([0x3b]));
    return new Blob(parts, { type: "image/gif" });
  } finally { canvas.width = canvas.height = 1; }
}
