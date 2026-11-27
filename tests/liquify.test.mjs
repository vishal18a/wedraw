import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/canvas/liquify.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("exports", source)(exports);
const { applyLiquifyWarp, liquifySourceMargin } = exports;

function region(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) paint(data, (y * width + x) * 4, x, y);
  }
  return { data, width, height, left: 0, top: 0 };
}
const settings = (overrides = {}) => ({ size: 8, strength: 100, softness: 0, mode: "push", twirlDirection: "clockwise", ...overrides });

test("push moves opaque pixels in the drag direction without painting or blurring", () => {
  const source = region(12, 12, (data, i, x, y) => {
    if (x === 5 && y === 5) { data[i] = 220; data[i + 1] = 40; data[i + 3] = 255; }
  });
  const output = applyLiquifyWarp(source, { x: 5.5, y: 5.5 }, { x: 1, y: 0 }, settings());
  const before = (5 * 12 + 5) * 4, moved = (5 * 12 + 6) * 4;
  assert.equal(output[before + 3], 0);
  assert.deepEqual([...output.slice(moved, moved + 4)], [220, 40, 0, 255]);
  assert.equal(output.filter((value, index) => index % 4 === 3 && value > 0).length, 1);
});

test("pinch, expand, and both twirl directions produce different pixel maps", () => {
  const source = region(15, 15, (data, i, x, y) => {
    if (x === 10 && y === 7) { data[i] = 255; data[i + 3] = 255; }
  });
  const center = { x: 7.5, y: 7.5 }, noDrag = { x: 0, y: 0 };
  const warp = (mode, twirlDirection = "clockwise") =>
    applyLiquifyWarp(source, center, noDrag, settings({ mode, softness: 100, twirlDirection }));
  const pinch = warp("pinch"), expand = warp("expand");
  assert.notDeepEqual([...pinch], [...source.data]);
  assert.notDeepEqual([...expand], [...source.data]);
  assert.notDeepEqual([...pinch], [...expand]);
  assert.notDeepEqual([...warp("twirl", "clockwise")], [...warp("twirl", "counterclockwise")]);
});

test("restore blends affected pixels toward the operation baseline only", () => {
  const current = region(10, 10, (data, i, x, y) => {
    if (x === 5 && y === 5) { data[i] = 255; data[i + 3] = 255; }
  });
  const baseline = region(10, 10, () => {});
  const output = applyLiquifyWarp(current, { x: 5.5, y: 5.5 }, { x: 0, y: 0 }, settings({ mode: "restore", strength: 50 }), baseline);
  const center = (5 * 10 + 5) * 4, outside = (0 * 10 + 0) * 4;
  assert.equal(output[center + 3], 128);
  assert.equal(output[outside + 3], 0);
});

test("premultiplied bilinear sampling avoids dark transparent-edge halos", () => {
  const source = region(10, 10, (data, i, x, y) => {
    if (x === 4 && y === 4) { data[i] = 255; data[i + 3] = 255; }
  });
  const output = applyLiquifyWarp(source, { x: 4.5, y: 4.5 }, { x: 0.5, y: 0 }, settings());
  const sample = (4 * 10 + 4) * 4;
  assert.equal(output[sample], 255);
  assert.equal(output[sample + 3], 128);
});

test("source bounds include displaced pixels without scanning the full layer", () => {
  assert.equal(liquifySourceMargin(40, 8, settings({ mode: "push", strength: 50 })), 4);
  assert.equal(liquifySourceMargin(40, 8, settings({ mode: "pinch" })), 60);
});
