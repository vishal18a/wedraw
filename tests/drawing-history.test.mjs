import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/history/drawingHistory.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = { exports: {} };
new Function("module", "exports", source)(loaded, loaded.exports);
const { encodeHistoryImage, decodeHistoryImage, pushHistorySnapshot, snapshotBytes, MAX_DRAWING_HISTORY } = loaded.exports;
const image = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

test("losslessly restores RGBA, including transparent colors and mixed run/literal packets", () => {
  const original = image(100, 100);
  for (let i = 40; i < 800; i++) original.data[i] = (i * 97) % 256;
  original.data.fill(127, 1200, 1600);
  const packed = encodeHistoryImage(original);
  assert.equal(packed.encoding, "runs");
  assert.deepEqual(decodeHistoryImage(packed), original.data);
  assert.ok(packed.data.byteLength < original.data.byteLength);
});

test("incompressible images stay raw without enlarging the stored allocation", () => {
  const original = image(200, 100);
  const words = new Uint32Array(original.data.buffer);
  for (let i = 0; i < words.length; i++) words[i] = (i * 2654435761) >>> 0;
  assert.equal(encodeHistoryImage(original), original);
  assert.deepEqual(decodeHistoryImage(original), original.data);
});

test("2000 × 2000 drawing retains 100 actions and survives complete Undo/Redo cycles", () => {
  const undo = [], redo = [], budget = 128 * 1024 * 1024;
  const pixels = image(2000, 2000);
  const capture = (step) => ({ step, layers: [{ image: encodeHistoryImage(pixels) }], activeLayerId: 1 });
  let current;
  for (let step = 0; step < 100; step++) {
    pixels.data.fill(255, step * 400, step * 400 + 200);
    current = capture(step);
    assert.equal(pushHistorySnapshot(undo, redo, undo, current, budget).stored, true);
  }
  assert.equal(undo.length, 100);
  current = capture(100);
  for (let step = 99; step >= 0; step--) {
    const previous = undo.pop();
    pushHistorySnapshot(undo, redo, redo, current, budget);
    assert.equal(previous.step, step);
    current = previous;
  }
  assert.equal(redo.length, 100);
  for (let step = 1; step <= 100; step++) {
    const next = redo.pop();
    pushHistorySnapshot(undo, redo, undo, current, budget);
    current = next;
    assert.equal(current.step, step);
  }
  assert.ok(undo.reduce((bytes, snapshot) => bytes + snapshotBytes(snapshot), 0) < budget);
});

test("traversal evicts older destination entries before unvisited source history", () => {
  const snapshot = (step, bytes) => ({ step, layers: [{ image: image(bytes / 4, 1) }] });
  const undo = [snapshot(1, 16), snapshot(2, 16)], redo = [snapshot(4, 16)];
  pushHistorySnapshot(undo, redo, redo, snapshot(3, 32), 64);
  assert.deepEqual(undo.map((s) => s.step), [1, 2]);
  assert.deepEqual(redo.map((s) => s.step), [3]);
});

test("step and memory limits evict oldest history, not the newest action", () => {
  const undo = [], redo = [];
  for (let step = 0; step <= MAX_DRAWING_HISTORY; step++) {
    pushHistorySnapshot(undo, redo, undo, { step, layers: [{ image: image(1, 1) }] }, 10000);
  }
  assert.equal(undo.length, MAX_DRAWING_HISTORY);
  assert.equal(undo[0].step, 1);
  assert.equal(undo.at(-1).step, MAX_DRAWING_HISTORY);
  const result = pushHistorySnapshot(undo, redo, undo, { layers: [{ image: image(100, 100) }] }, 8);
  assert.equal(result.stored, false);
});
