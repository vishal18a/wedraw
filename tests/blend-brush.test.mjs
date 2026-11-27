import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/brushes/blendBrush.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("exports", source)(mod.exports);
const { blendBrushPixels, interpolateBlendPath } = mod.exports;

function pixels(width, height, colorAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set(colorAt(x, y), (y * width + x) * 4);
  }
  return data;
}

const purpleBlue = (x) => x < 2 ? [128, 24, 180, 255] : [24, 56, 240, 255];
const baseOptions = (data, overrides = {}) => ({
  destination: data,
  sample: data,
  width: 5,
  height: 3,
  origin: { x: 0, y: 0 },
  center: { x: 2.5, y: 1.5 },
  radius: 2,
  strength: 100,
  softness: 0,
  ...overrides,
});

test("Blend Brush creates intermediate neighboring colors instead of painting a tint", () => {
  const source = pixels(5, 3, (x) => purpleBlue(x));
  const result = blendBrushPixels(baseOptions(source)).pixels;
  const index = (1 * 5 + 2) * 4;
  assert.notDeepEqual(Array.from(result.slice(index, index + 3)), purpleBlue(2).slice(0, 3));
  assert.ok(result[index] > 24 && result[index] < 128, "red should mix between purple and blue");
  assert.ok(result[index + 2] > 180 && result[index + 2] < 240, "blue should mix between purple and blue");
});

test("strength controls the amount of mixing and zero strength leaves pixels untouched", () => {
  const source = pixels(5, 3, (x) => purpleBlue(x));
  const untouched = blendBrushPixels(baseOptions(source, { strength: 0 })).pixels;
  const partial = blendBrushPixels(baseOptions(source, { strength: 40 })).pixels;
  const full = blendBrushPixels(baseOptions(source)).pixels;
  assert.deepEqual(untouched, source);
  const index = (1 * 5 + 2) * 4;
  assert.ok(Math.abs(partial[index] - source[index]) < Math.abs(full[index] - source[index]));
});

test("premultiplied-alpha mixing prevents colored transparent pixels from creating halos", () => {
  const source = pixels(5, 3, (x) => x < 2 ? [255, 255, 255, 0] : [220, 30, 40, 255]);
  const result = blendBrushPixels(baseOptions(source, { center: { x: 1.5, y: 1.5 }, radius: 1.5 })).pixels;
  const index = (1 * 5 + 1) * 4;
  assert.ok(result[index + 3] > 0 && result[index + 3] < 255, "edge alpha should transition gradually");
  assert.ok(result[index] > 200 && result[index + 1] < 60 && result[index + 2] < 70, "transparent white RGB must not contaminate the red edge");
});

test("alpha lock preserves each destination alpha and never paints transparent pixels", () => {
  const destination = pixels(5, 3, (x) => x === 0 ? [0, 0, 0, 0] : [128, 24, 180, 180]);
  const sample = pixels(5, 3, (x) => x < 2 ? [128, 24, 180, 255] : [24, 56, 240, 255]);
  const result = blendBrushPixels(baseOptions(destination, { sample, alphaLock: true })).pixels;
  assert.equal(result[3], 0);
  assert.equal(result[(1 * 5 + 1) * 4 + 3], 180);
  assert.notDeepEqual(Array.from(result.slice((1 * 5 + 2) * 4, (1 * 5 + 2) * 4 + 3)), [128, 24, 180]);
});

test("wet paint carries picked pigment into later colors and decays with travel", () => {
  const source = pixels(5, 3, (x) => x < 2 ? [220, 20, 30, 255] : [20, 40, 230, 255]);
  const first = blendBrushPixels(baseOptions(source, {
    center: { x: 1.5, y: 1.5 }, wetPaint: true, colorPickup: 100, wetness: 100,
  }));
  const wet = blendBrushPixels(baseOptions(source, {
    center: { x: 3.5, y: 1.5 }, wetPaint: true, colorPickup: 0, wetness: 100,
    carriedPigment: first.carriedPigment, travelDistance: 1,
  })).pixels;
  const dry = blendBrushPixels(baseOptions(source, { center: { x: 3.5, y: 1.5 } })).pixels;
  const index = (1 * 5 + 3) * 4;
  assert.ok(wet[index] > dry[index], "carried red should be deposited into the blue area");
  assert.ok(first.carriedPigment.load > 0);
});

test("selection masks and brush softness limit affected pixels", () => {
  const source = pixels(5, 3, (x) => purpleBlue(x));
  const hard = blendBrushPixels(baseOptions(source, {
    softness: 100,
    isPointAllowed: () => false,
  })).pixels;
  assert.deepEqual(hard, source, "the selection mask should exclude every sampled pixel in this layout");
  const softened = blendBrushPixels(baseOptions(source, { softness: 100 })).pixels;
  const interior = (1 * 5 + 1) * 4;
  assert.ok(Math.abs(softened[interior] - source[interior]) < Math.abs(blendBrushPixels(baseOptions(source)).pixels[interior] - source[interior]));
});

test("stroke interpolation limits gaps and reaches the requested endpoint", () => {
  const points = interpolateBlendPath({ x: 0, y: 0 }, { x: 100, y: 25 }, 20);
  assert.ok(points.length > 1);
  assert.deepEqual(points.at(-1), { x: 100, y: 25 });
  assert.ok(points.every((point, index) => index === 0 || Math.hypot(point.x - points[index - 1].x, point.y - points[index - 1].y) <= 5.01));
  assert.deepEqual(interpolateBlendPath({ x: 2, y: 3 }, { x: 2, y: 3 }, 20), []);
});
