/** Lossless RGBA snapshots. Run packets compress empty canvas and flat paint;
 * noisy images fall back to raw pixels, never a larger encoded allocation. */
export type HistoryImage = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  encoding?: "runs";
};

const RUN = 0x80000000;
/** RAM-only fallback when browser storage fails. The normal archive-backed
 * editor path does not use this action cap or evict stored Undo handles. */
export const MAX_DRAWING_HISTORY = 100;

export function encodeHistoryImage(image: HistoryImage): HistoryImage {
  const pixels = new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.byteLength / 4);
  const packets = (emit: (start: number, length: number, repeated: boolean) => void) => {
    let cursor = 0, literal = 0;
    while (cursor < pixels.length) {
      let end = cursor + 1;
      while (end < pixels.length && pixels[end] === pixels[cursor]) end++;
      if (end - cursor >= 3) {
        if (cursor > literal) emit(literal, cursor - literal, false);
        emit(cursor, end - cursor, true);
        cursor = end; literal = cursor;
      } else cursor = end;
    }
    if (cursor > literal) emit(literal, cursor - literal, false);
  };
  let words = 0;
  packets((_, length, repeated) => { words += repeated ? 2 : length + 1; });
  if (words >= pixels.length) return image;
  const packed = new Uint32Array(words);
  let offset = 0;
  packets((start, length, repeated) => {
    packed[offset++] = repeated ? (RUN | length) >>> 0 : length;
    if (repeated) packed[offset++] = pixels[start];
    else { packed.set(pixels.subarray(start, start + length), offset); offset += length; }
  });
  return { width: image.width, height: image.height, data: new Uint8ClampedArray(packed.buffer), encoding: "runs" };
}

export function decodeHistoryImage(image: HistoryImage): Uint8ClampedArray<ArrayBuffer> {
  if (image.encoding !== "runs") return new Uint8ClampedArray(image.data);
  const packed = new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.byteLength / 4);
  const pixels = new Uint32Array(image.width * image.height);
  let input = 0, output = 0;
  while (input < packed.length) {
    const header = packed[input++], length = header & 0x7fffffff;
    if (!length || output + length > pixels.length) throw new Error("Invalid drawing history packet.");
    if (header & RUN) {
      if (input >= packed.length) throw new Error("Incomplete drawing history packet.");
      pixels.fill(packed[input++], output, output + length);
    } else {
      if (input + length > packed.length) throw new Error("Incomplete drawing history packet.");
      pixels.set(packed.subarray(input, input + length), output); input += length;
    }
    output += length;
  }
  if (output !== pixels.length) throw new Error("Incomplete drawing history image.");
  return new Uint8ClampedArray(pixels.buffer);
}

type SnapshotPixels = { layers: { image: HistoryImage }[] };
export const snapshotBytes = (snapshot: SnapshotPixels) =>
  snapshot.layers.reduce((sum, layer) => sum + layer.image.data.byteLength, 0);

/** Evict from the destination first. Traversing Undo must not preferentially
 * discard the still-unvisited undo stack to make room for Redo (and vice versa). */
export function pushHistorySnapshot<T extends SnapshotPixels>(
  undo: T[], redo: T[], destination: T[], next: T, budget: number,
): { stored: boolean; evicted: boolean } {
  if (snapshotBytes(next) > budget) return { stored: false, evicted: false };
  let bytes = [...undo, ...redo].reduce((sum, snapshot) => sum + snapshotBytes(snapshot), 0);
  const other = destination === undo ? redo : undo;
  let evicted = false;
  while (bytes + snapshotBytes(next) > budget) {
    const removed = destination.shift() ?? other.shift();
    if (!removed) break;
    bytes -= snapshotBytes(removed); evicted = true;
  }
  destination.push(next);
  if (destination.length > MAX_DRAWING_HISTORY) { destination.shift(); evicted = true; }
  return { stored: true, evicted };
}
