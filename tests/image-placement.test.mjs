import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/canvas/imagePlacement.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function("module", "exports", source)(mod, mod.exports);
const { fitImagePlacement, placementPoint, resizeImagePlacement, validImagePlacement, rotateImagePlacement, paintTransformedImage } = mod.exports;

test("import fits and centers without stretching or unnecessary upscaling", () => {
  assert.deepEqual(fitImagePlacement({ width: 800, height: 400 }, { width: 400, height: 300 }), { x: 0, y: 50, width: 400, height: 200 });
  assert.deepEqual(fitImagePlacement({ width: 100, height: 50 }, { width: 400, height: 300 }), { x: 150, y: 125, width: 100, height: 50 });
});

test("placement coordinates respect zoom and viewport panning", () => {
  assert.deepEqual(placementPoint(150, 200, { left: 50, top: 150, width: 200, height: 150 }, { width: 400, height: 300 }), { x: 200, y: 100 });
  assert.deepEqual(placementPoint(150, 200, { left: -250, top: 0, width: 800, height: 600 }, { width: 400, height: 300 }), { x: 200, y: 100 });
});

test("all resize corners preserve aspect ratio and the opposite anchor", () => {
  const start = { x: 20, y: 30, width: 100, height: 50 };
  for (const corner of ["nw", "ne", "sw", "se"]) {
    const west = corner.includes("w"), north = corner.includes("n");
    const x = west ? 120 : 20, y = north ? 80 : 30;
    const result = resizeImagePlacement(start, corner, { x: x + (west ? -200 : 200), y: y + (north ? -100 : 100) });
    assert.equal(result.width / result.height, 2);
    assert.equal(west ? result.x + result.width : result.x, x);
    assert.equal(north ? result.y + result.height : result.y, y);
    assert.equal(result.width, 200);
    assert.equal(validImagePlacement(result), true);
  }
});

test("crossing the anchor never flips an image and oversized transforms are bounded", () => {
  const start = { x: 0, y: 0, width: 100, height: 50 };
  for (const point of [{ x: -100, y: -100 }, { x: 1e10, y: 1e10 }]) {
    const result = resizeImagePlacement(start, "se", point);
    assert.equal(validImagePlacement(result), true);
    assert.equal(result.width / result.height, 2);
  }
  assert.equal(validImagePlacement({ ...start, x: NaN }), false);
  assert.equal(validImagePlacement({ ...start, width: 0 }), false);
});

test("quarter turns preserve center and mirrors, and four turns restore bounds", () => {
  const start = { x: 10, y: 20, width: 100, height: 50, mirrorX: true, mirrorY: false, quarterTurns: 0 };
  let rotated = start;
  for (let i = 0; i < 4; i++) {
    rotated = rotateImagePlacement(rotated, 1);
    assert.equal(rotated.x + rotated.width / 2, 60);
    assert.equal(rotated.y + rotated.height / 2, 45);
  }
  assert.deepEqual(rotated, start);
  assert.equal(rotateImagePlacement(start, -1).quarterTurns, 3);
  const resized = resizeImagePlacement(rotateImagePlacement(start, 1), "se", { x: 150, y: 150 });
  assert.equal(resized.quarterTurns, 1);
  assert.equal(resized.mirrorX, true);
  assert.equal(resized.width / resized.height, 0.5);
  assert.equal(validImagePlacement(resized), true);
});

test("preview and commit painter mirrors document axes and rotates original aspect", () => {
  const calls = [], source = {};
  const ctx = Object.fromEntries(["save", "translate", "scale", "rotate", "drawImage", "restore"].map((method) => [method, (...args) => calls.push([method, ...args])]));
  paintTransformedImage(ctx, source, { x: 10, y: 20, width: 50, height: 100, quarterTurns: 1, mirrorX: true, mirrorY: true });
  assert.deepEqual(calls, [["save"], ["translate", 35, 70], ["scale", -1, -1], ["rotate", Math.PI / 2], ["drawImage", source, -50, -25, 100, 50], ["restore"]]);
  assert.equal(validImagePlacement({ x: 0, y: 0, width: 10, height: 10, quarterTurns: 0.5 }), false);
});
