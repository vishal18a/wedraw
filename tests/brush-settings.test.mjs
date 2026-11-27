import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded);
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("require", "module", "exports", source)((id) => load(path.resolve(path.dirname(file), `${id}.ts`)), loaded, loaded.exports);
  return loaded.exports;
}

const { brushSettingsStorageKey, brushSizePresets, createDefaultBrushSettings, sanitizeBrushSettings, sanitizeBrushSize } = load("app/lib/brushes/brushSettings.ts");

test("brush sizes use the requested Small, Medium, and Large presets", () => {
  assert.equal(brushSettingsStorageKey, "trade-brush-settings-v1");
  assert.deepEqual(brushSizePresets, [
    { label: "SM", size: 5 },
    { label: "MD", size: 10 },
    { label: "LG", size: 20 },
  ]);
});

test("each brush ID has independent default settings and unsupported fields are omitted", () => {
  const defaults = createDefaultBrushSettings();
  assert.equal(defaults.pencil.size, 3);
  assert.equal(defaults.eraser.size, 14);
  assert.equal(defaults.blend.size, 32);
  assert.equal(defaults.airbrush.flow, 30);
  assert.equal(defaults.airbrush.softness, 100);
  assert.equal(defaults.pencil.flow, undefined);
  assert.equal(defaults.eraser.opacity, undefined);
  assert.equal(defaults.blend.opacity, undefined);
});

test("custom sizes and independent values survive validation and persistence round trips", () => {
  const first = createDefaultBrushSettings();
  first.pencil.size = sanitizeBrushSize(15, "pencil");
  first.eraser.size = sanitizeBrushSize(25, "eraser");
  first.blend.size = sanitizeBrushSize(117, "blend");
  first.airbrush.flow = 73;
  first.blend.wetness = 84;
  first.blend.colorPickup = 31;
  const restored = sanitizeBrushSettings(JSON.parse(JSON.stringify(first)));
  assert.equal(restored.pencil.size, 15);
  assert.equal(restored.eraser.size, 25);
  assert.equal(restored.blend.size, 117);
  assert.equal(restored.airbrush.flow, 73);
  assert.equal(restored.blend.wetness, 84);
  assert.equal(restored.blend.colorPickup, 31);
});

test("invalid saved values fall back or clamp to the supported brush range", () => {
  const restored = sanitizeBrushSettings({
    pencil: { size: "15", opacity: 140, smoothness: -10, spacing: 0, flow: 90 },
    eraser: { size: 25, opacity: 80 },
    airbrush: { size: 201, flow: 110, softness: -1 },
    blend: { size: 250, blendStrength: 140, softness: -5, wetPaint: true, wetness: 45, colorPickup: 180, opacity: 70 },
  });
  assert.equal(restored.pencil.size, 3);
  assert.equal(restored.pencil.opacity, 100);
  assert.equal(restored.pencil.smoothness, 0);
  assert.equal(restored.pencil.spacing, 1);
  assert.equal(restored.pencil.flow, undefined);
  assert.equal(restored.eraser.size, 25);
  assert.equal(restored.eraser.opacity, undefined);
  assert.equal(restored.airbrush.size, 100);
  assert.equal(restored.airbrush.flow, 100);
  assert.equal(restored.airbrush.softness, 0);
  assert.equal(restored.blend.size, 200);
  assert.equal(restored.blend.blendStrength, 100);
  assert.equal(restored.blend.softness, 0);
  assert.equal(restored.blend.wetPaint, true);
  assert.equal(restored.blend.wetness, 45);
  assert.equal(restored.blend.colorPickup, 100);
  assert.equal(restored.blend.opacity, undefined);
});

test("size validation rejects non-numeric inputs and keeps custom sizes within each tool's limits", () => {
  assert.equal(sanitizeBrushSize(13, "pencil"), 13);
  assert.equal(sanitizeBrushSize(Number.NaN, "pencil", 15), 15);
  assert.equal(sanitizeBrushSize(150, "pencil"), 100);
  assert.equal(sanitizeBrushSize(150, "blend"), 150);
});
