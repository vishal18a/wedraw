import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = new Map();
function load(relative) {
  const file = path.resolve(root, relative);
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
const { createBrushEngine, drawBrushSegment, drawBrushDot, resetBrushStroke } = load("app/lib/brushes/brushEngine.ts");
const { getBrushPreset } = load("app/lib/brushes/brushPresets.ts");
const manga = ["g-pen", "mapping-pen", "turnip-pen", "fine-liner", "hatching", "screentone"];

// Record actual Canvas path commands and paint state, rather than testing only
// resolved stamps. Browser rasterization/antialiasing is outside this test's scope.
function canvas() {
  let current = [];
  const stack = [];
  const ctx = {
    paints: [], clips: [],
    state: { globalAlpha: 0.37, globalCompositeOperation: "source-atop", fillStyle: "#abcdef",
      strokeStyle: "#fedcba", lineWidth: 3, lineCap: "square", selection: true },
    save() { stack.push({ ...this.state }); },
    restore() { assert.ok(stack.length); this.state = stack.pop(); },
    beginPath() { current = []; },
    moveTo(x, y) { current.push(["move", x, y]); },
    lineTo(x, y) { current.push(["line", x, y]); },
    closePath() { current.push(["close"]); },
    arc(x, y, radius, start, end) { current.push(["arc", x, y, radius, start, end]); },
    clip() { this.clips.push(structuredClone(current)); this.state.brushClip = true; },
    fill() { this.paints.push({ kind: "fill", path: structuredClone(current), ...this.state }); },
    stroke() { this.paints.push({ kind: "stroke", path: structuredClone(current), ...this.state }); },
    get stackDepth() { return stack.length; },
  };
  for (const key of Object.keys(ctx.state)) Object.defineProperty(ctx, key, {
    get() { return this.state[key]; }, set(value) { this.state[key] = value; },
  });
  return ctx;
}
const options = (pressure, from = { x: 0, y: 0 }, to = { x: 64, y: 0 }) => ({
  color: "#123456", pressure, from, to,
});
const arcs = (paint) => paint.path.filter(([kind]) => kind === "arc");
function render(type, pressure, overrides = {}) {
  const ctx = canvas(), engine = createBrushEngine({ ...getBrushPreset(type), ...overrides });
  drawBrushSegment(ctx, engine, options(pressure));
  return { ctx, engine, paint: ctx.paints[0] };
}
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

for (const [type, lowRatio, highRatio] of [
  ["g-pen", 0.05, 0.2], ["mapping-pen", 0.2, 0.4], ["turnip-pen", 0.65, 0.85],
]) {
  test(`${type}: actual filled ribbon has its distinct pressure contrast and continuous round caps`, () => {
    const { ctx, engine } = render(type, 0.25, { size: 8 });
    const light = ctx.paints[0], lightCaps = arcs(light);
    assert.equal(ctx.paints.length, 1, "one fill per segment, without overlapping stamp deposition");
    assert.equal(light.kind, "fill");
    assert.equal(light.globalAlpha, 1, "light nib pressure keeps opaque ink");
    assert.equal(lightCaps.length, 2);
    const ratio = lightCaps[0][3] / 4;
    assert.ok(ratio > lowRatio && ratio < highRatio, `${type} pressure contrast: ${ratio}`);
    drawBrushSegment(ctx, engine, options(1, { x: 64, y: 0 }, { x: 128, y: 0 }));
    const heavy = ctx.paints[1], heavyCaps = arcs(heavy);
    near(heavyCaps[0][3], lightCaps[1][3]);
    near(heavyCaps[1][3], 4);
    const [move, bottomRight, topRight, topLeft] = heavy.path;
    assert.deepEqual(move, ["move", 64, -heavyCaps[0][3]]);
    assert.deepEqual(bottomRight, ["line", 128, -4]);
    assert.deepEqual(topRight, ["line", 128, 4]);
    assert.deepEqual(topLeft, ["line", 64, heavyCaps[0][3]]);
    assert.ok(heavy.path.some(([kind]) => kind === "close"));
    for (const cap of heavyCaps) { near(cap[4], 0); near(cap[5], Math.PI * 2); }
    drawBrushSegment(ctx, engine, options(0.25, { x: 128, y: 0 }, { x: 160, y: 0 }));
    resetBrushStroke(ctx);
    drawBrushSegment(ctx, engine, options(1, { x: 160, y: 0 }, { x: 192, y: 0 }));
    near(arcs(ctx.paints[3])[0][3], 4);
  });
}

test("three nibs share round ribbon construction; equal-size light-pressure geometries differ", () => {
  const types = ["g-pen", "mapping-pen", "turnip-pen"];
  const full = types.map((type) => render(type, 1, { size: 8 }).paint.path);
  assert.deepEqual(full[0], full[1]);
  assert.deepEqual(full[1], full[2]);
  const light = types.map((type) => render(type, 0.25, { size: 8 }).paint.path);
  assert.notDeepEqual(light[0], light[1]);
  assert.notDeepEqual(light[1], light[2]);
  const widths = types.map((type) => arcs(render(type, 1).paint)[0][3] * 2);
  assert.ok(widths[1] < widths[2] && widths[2] < widths[0], "mapping is finest; G-Pen is broadest");
});

test("Fine Liner actual geometry stays almost uniform while retaining subtle pressure weight", () => {
  const radii = [0, 0.25, 0.5, 1].map((pressure) => {
    const { paint } = render("fine-liner", pressure, { size: 8 });
    assert.equal(paint.kind, "fill");
    assert.equal(paint.globalAlpha, 1);
    return arcs(paint)[0][3];
  });
  assert.ok(radii[0] / radii.at(-1) > 0.9);
  assert.ok(radii.every((radius, index) => index === 0 || radius > radii[index - 1]));
});

test("Hatching renderer emits clipped parallel diagonal lines with stable phase and pressure width", () => {
  const light = render("hatching", 0.2), heavy = render("hatching", 1);
  assert.equal(light.paint.kind, "stroke");
  assert.equal(light.ctx.clips.length, 1);
  assert.equal(light.paint.brushClip, true);
  assert.ok(light.paint.lineWidth < heavy.paint.lineWidth);
  assert.ok(arcs({ path: light.ctx.clips[0] })[0][3]
    < arcs({ path: heavy.ctx.clips[0] })[0][3], "pressure also broadens the painted swath");
  const pitch = 6 * Math.SQRT2;
  for (const { paint } of [light, heavy]) {
    assert.equal(arcs(paint).length, 0, "hatches are lines, not halftone dots");
    assert.ok(paint.path.length >= 4);
    const offsets = [];
    for (let i = 0; i < paint.path.length; i += 2) {
      const a = paint.path[i], b = paint.path[i + 1];
      assert.equal(a[0], "move"); assert.equal(b[0], "line");
      near(a[1] + a[2], b[1] + b[2]);
      near((a[1] + a[2]) / pitch, Math.round((a[1] + a[2]) / pitch));
      offsets.push(a[1] + a[2]);
    }
    for (let i = 1; i < offsets.length; i++) near(offsets[i] - offsets[i - 1], pitch);
  }
});

test("Screentone renderer paints a clipped world-aligned dot grid and darkens through dot size", () => {
  const preset = getBrushPreset("screentone");
  // Hold footprint constant so the density check cannot pass merely because the
  // brush got wider; pressure must change the actual rendered dots.
  const overrides = { pressure: { ...preset.pressure, size: 0 } };
  const light = render("screentone", 0.2, overrides), heavy = render("screentone", 1, overrides);
  assert.equal(light.paint.kind, "fill");
  assert.equal(light.paint.brushClip, true);
  assert.deepEqual(light.ctx.clips, heavy.ctx.clips);
  const small = arcs(light.paint), large = arcs(heavy.paint);
  assert.ok(small.length > 4);
  assert.equal(small.length, large.length);
  for (let i = 0; i < small.length; i++) {
    const [, x, y, radius] = small[i];
    near(x / 8, Math.round(x / 8)); near(y / 8, Math.round(y / 8));
    assert.deepEqual(small[i].slice(1, 3), large[i].slice(1, 3));
    assert.ok(radius > 0 && radius < large[i][3] && large[i][3] < 4);
  }
  const shifted = canvas(), engine = createBrushEngine({ ...preset, ...overrides });
  drawBrushSegment(shifted, engine, options(1, { x: -37, y: -11 }, { x: 29, y: 13 }));
  for (const [, x, y] of arcs(shifted.paints[0])) {
    near(x / 8, Math.round(x / 8)); near(y / 8, Math.round(y / 8));
  }
  const spaced = arcs(render("screentone", 1, { ...overrides, spacing: 24 }).paint);
  assert.ok(spaced.length < large.length, "spacing control changes grid pitch");
});

test("all six actual renderers support mouse/disabled pressure and restore caller canvas state", () => {
  for (const type of manga) {
    const preset = getBrushPreset(type);
    const full = render(type, 1), mouse = render(type, undefined);
    const disabled = render(type, 0, { pressure: { ...preset.pressure, enabled: false } });
    assert.deepEqual(mouse.ctx.paints, full.ctx.paints, `${type}: mouse fallback`);
    assert.deepEqual(disabled.ctx.paints, full.ctx.paints, `${type}: disabled pressure`);
    for (const { ctx } of [full, mouse, disabled]) {
      assert.deepEqual(ctx.state, canvas().state, `${type}: caller state restored`);
      assert.equal(ctx.stackDepth, 0);
      assert.ok(ctx.paints.every((paint) => paint.globalCompositeOperation === "source-atop"));
    }
    const ctx = canvas(), engine = createBrushEngine(preset);
    drawBrushDot(ctx, engine, { x: 0, y: 0 }, "#123456", 0);
    assert.ok(ctx.paints.length > 0, `${type}: zero-pressure tap stays usable`);
    for (const paint of ctx.paints) for (const command of paint.path) {
      assert.ok(command.slice(1).every(Number.isFinite), `${type}: finite canvas geometry`);
    }
  }
});
