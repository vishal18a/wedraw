import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Exercise the real TypeScript modules using the repository's existing test convention.
const directory = path.dirname(fileURLToPath(import.meta.url));
const cache = new Map();
function load(relative) {
  const file = path.resolve(directory, relative);
  if (cache.has(file)) return cache.get(file).exports;
  const loadedModule = { exports: {} };
  cache.set(file, loadedModule);
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("require", "module", "exports", source)((id) => {
    assert.ok(id.startsWith("."), `Unexpected dependency: ${id}`);
    return load(path.resolve(path.dirname(file), `${id}.ts`));
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
const { brushPresets, defaultBrushPresets, getBrushPreset } = load("brushPresets.ts");
const { isFunctionalBrush } = load("types.ts");
const { createBrushEngine, drawBrushSegment, drawBrushDot, resetBrushStroke } = load("brushEngine.ts");
const { drawTaperedStroke } = load("brushStroke.ts");
const manga = ["g-pen", "mapping-pen", "turnip-pen", "fine-liner", "hatching", "screentone"];

function context() {
  const stack = [];
  return {
    paths: [], clips: [], current: [], globalAlpha: 1, globalCompositeOperation: "source-atop",
    save() { stack.push({ globalAlpha: this.globalAlpha, globalCompositeOperation: this.globalCompositeOperation }); },
    restore() { Object.assign(this, stack.pop()); },
    beginPath() { this.current = []; },
    moveTo(x, y) { this.current.push(["move", x, y]); },
    lineTo(x, y) { this.current.push(["line", x, y]); },
    closePath() {},
    arc(x, y, r) { this.current.push(["arc", x, y, r]); },
    clip() { this.clips.push(this.current); },
    fill() { this.paths.push({ kind: "fill", path: this.current, alpha: this.globalAlpha }); },
    stroke() { this.paths.push({ kind: "stroke", path: this.current, width: this.lineWidth }); },
  };
}
const options = (from = 0, to = 60, pressure = 1) => ({
  from: { x: from, y: 0 }, to: { x: to, y: 0 }, pressure, color: "#123456",
});
const arcs = (ctx) => ctx.paths.flatMap((p) => p.path.filter(([kind]) => kind === "arc"));

test("all library presets have unique IDs, functional selection and type lookup", () => {
  assert.equal(defaultBrushPresets.length, 16);
  assert.equal(new Set(defaultBrushPresets.map((p) => p.id)).size, 16);
  for (const preset of defaultBrushPresets) {
    assert.equal(getBrushPreset(preset.type), preset);
    assert.equal(isFunctionalBrush(preset.type), true);
    assert.deepEqual(preset.taper, { startThickness: 100, endThickness: 100 });
  }
  for (const type of manga) assert.ok(defaultBrushPresets.some((p) => p.type === type));
  assert.equal(isFunctionalBrush("missing"), false);
});

test("six brushes respond to pressure and support full-width mouse and disabled pressure", () => {
  for (const type of manga) {
    const preset = getBrushPreset(type), engine = createBrushEngine(preset);
    const stamp = (pressure) => engine.getStamp({ point: { x: 0, y: 0 }, pressure });
    const sizes = [0, 0.2, 0.5, 1].map((p) => stamp(p).size);
    assert.ok(sizes.every((s) => Number.isFinite(s) && s > 0));
    assert.ok(sizes.every((s, i) => i === 0 || s > sizes[i - 1]), type);
    assert.equal(stamp(undefined).size, preset.size);
    assert.equal(stamp(-10).size, stamp(0).size);
    assert.equal(stamp(10).size, stamp(1).size);
    const disabled = createBrushEngine({ ...preset, pressure: { ...preset.pressure, enabled: false } });
    assert.equal(disabled.getStamp({ point: { x: 0, y: 0 }, pressure: 0 }).size, preset.size);
    assert.equal(stamp(0.5).opacity, 1);
  }
});

test("nib flex separates dramatic G-Pen, detail mapping, rounded turnip and technical liner", () => {
  const ratio = (type) => {
    const engine = createBrushEngine(getBrushPreset(type));
    return engine.getStamp({ point: { x: 0, y: 0 }, pressure: 0.25 }).size / engine.preset.size;
  };
  assert.ok(ratio("g-pen") < ratio("mapping-pen"));
  assert.ok(ratio("mapping-pen") < ratio("turnip-pen"));
  assert.ok(ratio("turnip-pen") < ratio("fine-liner"));
  assert.ok(ratio("fine-liner") > 0.9);
  assert.ok(getBrushPreset("mapping-pen").size < getBrushPreset("g-pen").size);
});

test("nibs join previous pressure continuously, reset between strokes and paint taps", () => {
  const ctx = context(), engine = createBrushEngine(brushPresets.gPen);
  drawBrushSegment(ctx, engine, options(0, 10, 0.2));
  drawBrushSegment(ctx, engine, options(10, 30, 1));
  const first = arcs({ paths: [ctx.paths[0]] }), second = arcs({ paths: [ctx.paths[1]] });
  assert.equal(first.at(-1)[3], second[0][3]);
  assert.ok(second.at(-1)[3] > second[0][3]);
  resetBrushStroke(ctx);
  drawBrushDot(ctx, engine, { x: 30, y: 0 }, "#123456", 1);
  assert.equal(arcs(ctx).at(-1)[3], engine.preset.size / 2);
  assert.equal(ctx.globalCompositeOperation, "source-atop");
  assert.equal(ctx.globalAlpha, 1);
});

test("screentone grid is aligned across event boundaries and negative coordinates", () => {
  const one = context(), split = context(), engine = createBrushEngine(brushPresets.screentone);
  drawBrushSegment(one, engine, options(-40, 60));
  for (let x = -40; x < 60; x += 10) drawBrushSegment(split, engine, options(x, x + 10));
  for (const ctx of [one, split]) {
    assert.ok(ctx.clips.length > 0);
    for (const [, x, y, r] of arcs(ctx)) {
      assert.ok(Math.abs(x / 8 - Math.round(x / 8)) < 1e-9);
      assert.ok(Math.abs(y / 8 - Math.round(y / 8)) < 1e-9);
      assert.ok(r > 0 && r < 4);
    }
  }
  const keys = (ctx) => new Set(arcs(ctx).filter(([, x]) => x >= -24 && x <= 40).map((a) => a.join(",")));
  assert.deepEqual(keys(one), keys(split));
});

test("tone pressure grows dots, while hatching draws parallel pressure-sensitive lines", () => {
  const low = context(), high = context();
  const tone = createBrushEngine(brushPresets.screentone);
  drawBrushSegment(low, tone, options(0, 30, 0.2));
  drawBrushSegment(high, tone, options(0, 30, 1));
  assert.ok(arcs(low)[0][3] < arcs(high)[0][3]);
  const hatch = createBrushEngine(brushPresets.hatching), light = context(), heavy = context();
  drawBrushSegment(light, hatch, options(0, 30, 0.2));
  drawBrushSegment(heavy, hatch, options(0, 30, 1));
  assert.ok(light.paths[0].width < heavy.paths[0].width);
  const lines = heavy.paths[0].path;
  for (let i = 0; i < lines.length; i += 2) {
    assert.ok(Math.abs(lines[i][1] + lines[i][2] - lines[i + 1][1] - lines[i + 1][2]) < 1e-9);
  }
  assert.equal(heavy.clips.length, 1);
});

test("all manga renderers accept taper and Render Mode without DOM tip dependencies", () => {
  for (const type of manga) {
    const preset = getBrushPreset(type), ctx = context();
    const engine = createBrushEngine({ ...preset, render: { enabled: true, strength: 50, edgeSoftness: 30, taperStrength: 50 } });
    drawTaperedStroke(ctx, engine, [
      { point: { x: 0, y: 0 }, pressure: 0.2 }, { point: { x: 20, y: 10 }, pressure: 1 },
      { point: { x: 40, y: 0 }, pressure: 0.3 },
    ], "#123456", { startThickness: 0, endThickness: 0 });
    assert.ok(ctx.paths.length > 0, type);
    assert.ok(ctx.paths.every((p) => p.path.every((command) => command.slice(1).every(Number.isFinite))));
    assert.equal(ctx.globalCompositeOperation, "source-atop");
  }
});

test("legacy ink and marker retain line rendering and pressure defaults", () => {
  for (const preset of [brushPresets.inkPen, brushPresets.marker]) {
    const ctx = context(), engine = createBrushEngine(preset);
    drawBrushSegment(ctx, engine, options());
    assert.equal(ctx.paths.length, 1);
    assert.equal(ctx.paths[0].kind, "stroke");
    assert.equal(ctx.paths[0].width, preset.size);
  }
});
