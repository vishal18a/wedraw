import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const testDirectory = path.dirname(fileURLToPath(import.meta.url));

// Load the actual TypeScript modules without adding a test runner dependency.
const cache = new Map();
function load(file) {
  file = path.resolve(testDirectory, "..", file);
  if (cache.has(file)) return cache.get(file).exports;
  const loadedModule = { exports: {} };
  cache.set(file, loadedModule);
  const source = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("require", "module", "exports", source)((id) => {
    if (!id.startsWith(".")) throw new Error(`Unexpected test dependency: ${id}`);
    return load(path.resolve(path.dirname(file), id + ".ts"));
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
const { tabletPressure, isPenEraser, drawingSamples } = load("app/lib/input/tabletInput.ts");
const { resolveBrushStamp, createBrushEngine, drawBrushSegment, smoothBrushPoint } = load("app/lib/brushes/brushEngine.ts");
const { brushPresets, defaultBrushPresets, getBrushPreset } = load("app/lib/brushes/brushPresets.ts");
const { taperScale, drawTaperedStroke, beginTaperStroke } = load("app/lib/brushes/brushStroke.ts");
const { defaultRenderSettings, sanitizeRenderSettings, renderModeEnabled, renderCompatibility, renderCurvePoints, renderTaper, renderEdgeCoverage } = load("app/lib/brushes/renderMode.ts");

test("pen pressure preserves fractional resolution and zero; mouse/touch use defaults", () => {
  for (const pressure of [0, 1 / 8191, 0.23654, 1]) assert.equal(tabletPressure({ pointerType: "pen", pressure }), pressure);
  assert.equal(tabletPressure({ pointerType: "mouse", pressure: 0.5 }), undefined);
  assert.equal(tabletPressure({ pointerType: "touch", pressure: 0.5 }), undefined);
  assert.equal(tabletPressure({ pointerType: "pen", pressure: NaN }), undefined);
});
test("driver eraser flag does not misinterpret ordinary barrel right-clicks", () => {
  assert.equal(isPenEraser({ pointerType: "pen", button: 5, buttons: 32 }), true);
  assert.equal(isPenEraser({ pointerType: "pen", button: -1, buttons: 32 }), true);
  assert.equal(isPenEraser({ pointerType: "pen", button: 2, buttons: 2 }), false);
  assert.equal(isPenEraser({ pointerType: "mouse", button: 5, buttons: 32 }), false);
});
test("coalesced samples retain order with safe fallback", () => {
  const samples = [{ pressure: 0.2 }, { pressure: 0.8 }];
  assert.deepEqual(drawingSamples({ getCoalescedEvents: () => samples }), samples);
  const event = { pressure: 0.4, getCoalescedEvents: () => [] };
  assert.deepEqual(drawingSamples(event), [event]);
  const fallback = { pressure: 0.5 };
  assert.deepEqual(drawingSamples(fallback), [fallback]);
});
test("pen smoothness controls follow raw input at zero and filter more at higher values", () => {
  const previous = { x: 0, y: 0 }, point = { x: 100, y: 50 };
  assert.deepEqual(smoothBrushPoint(previous, point, 0), point);
  const medium = smoothBrushPoint(previous, point, 50);
  const high = smoothBrushPoint(previous, point, 100);
  assert.ok(medium.x > high.x && high.x > 0);
  assert.ok(medium.y > high.y && high.y > 0);
});
test("original ten and six manga presets retain library mappings, finite pressure and tilt", () => {
  const original = {
    pencil: "pencil", inkPen: "ink-pen", marker: "marker", airbrush: "airbrush",
    watercolor: "watercolor", oilPaint: "oil-paint", crayon: "crayon", charcoal: "charcoal",
    calligraphy: "calligraphy", texture: "texture",
  };
  const manga = {
    gPen: "g-pen", mappingPen: "mapping-pen", turnipPen: "turnip-pen",
    fineLiner: "fine-liner", hatching: "hatching", screentone: "screentone",
  };
  assert.equal(Object.keys(original).length, 10);
  assert.equal(Object.keys(manga).length, 6);
  assert.deepEqual(Object.keys(brushPresets).sort(), [...Object.keys(original), ...Object.keys(manga)].sort());
  assert.equal(defaultBrushPresets.length, 16);
  assert.equal(new Set(defaultBrushPresets.map((preset) => preset.id)).size, 16);
  assert.equal(new Set(defaultBrushPresets.map((preset) => preset.type)).size, 16);
  for (const [key, type] of Object.entries({ ...original, ...manga })) {
    const preset = brushPresets[key];
    assert.equal(preset.type, type, key);
    assert.equal(getBrushPreset(type), preset, key);
    assert.ok(defaultBrushPresets.includes(preset), key);
  }
  for (const preset of Object.values(brushPresets)) {
    const low = resolveBrushStamp(preset, { point: { x: 1, y: 1 }, pressure: 0 });
    const high = resolveBrushStamp(preset, { point: { x: 1, y: 1 }, pressure: 1, tiltX: 60, tiltY: 0 });
    assert.ok(low.size < high.size, preset.name);
    assert.ok(high.tilt > 0 && Number.isFinite(high.tiltAngle));
    const invalid = resolveBrushStamp(preset, { point: { x: 0, y: 0 }, tiltX: NaN, tiltY: Infinity });
    assert.equal(invalid.tilt, 0);
  }
});
test("actual pencil renderer widens the shading footprint when tilted", () => {
  const radii = [];
  const ctx = { save() {}, restore() {}, beginPath() {}, fill() {}, arc() {},
    ellipse(x, y, rx) { radii.push(rx); } };
  const engine = createBrushEngine(brushPresets.pencil);
  const options = { color: "#000000", from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, pressure: 1 };
  drawBrushSegment(ctx, engine, options);
  drawBrushSegment(ctx, engine, { ...options, tiltX: 60 });
  assert.ok(radii[1] > radii[0]);
});
test("soft airbrush flow and softness affect its rendered gradient", () => {
  const gradients = [];
  const context = {
    save() {}, restore() {}, beginPath() {}, arc() {}, fill() {},
    createRadialGradient(_x0, _y0, _r0, _x1, _y1, radius) {
      const gradient = { radius, stops: [], addColorStop(offset, color) { this.stops.push({ offset, color }); } };
      gradients.push(gradient);
      return gradient;
    },
  };
  const options = { color: "#000000", from: { x: 0, y: 0 }, to: { x: 0, y: 0 } };
  drawBrushSegment(context, createBrushEngine({ ...brushPresets.airbrush, flow: 25, hardness: 100, size: 20, opacity: 20 }), options);
  drawBrushSegment(context, createBrushEngine({ ...brushPresets.airbrush, flow: 75, hardness: 0, size: 80, opacity: 60 }), options);
  assert.equal(gradients[0].radius, 10);
  assert.equal(gradients[1].radius, 40);
  assert.equal(gradients[0].stops[1].offset, 0.35);
  assert.equal(gradients[1].stops[1].offset, 0.6);
  const centerAlpha = Number(gradients[1].stops[0].color.match(/, ([\d.]+)\)$/)?.[1]);
  assert.ok(Math.abs(centerAlpha - 0.45) < 1e-8);
});

test("start and end thickness are independent with full-width short-stroke bodies", () => {
  const startOnly = { startThickness: 0, endThickness: 100 };
  assert.equal(taperScale(0, 200, 20, startOnly), 0);
  assert.equal(taperScale(200, 200, 20, startOnly), 1);
  const endOnly = { startThickness: 100, endThickness: 25 };
  assert.equal(taperScale(0, 200, 20, endOnly), 1);
  assert.equal(taperScale(200, 200, 20, endOnly), 0.25);
  const both = { startThickness: 0, endThickness: 0 };
  assert.equal(taperScale(5, 10, 100, both), 1);
  assert.equal(taperScale(0, 0, 100, both), 1);
});

test("taper multiplies thickness after pressure and defaults do not allocate a stroke buffer", () => {
  const engine = createBrushEngine(brushPresets.inkPen);
  const input = { point: { x: 0, y: 0 }, pressure: 0.3 };
  assert.equal(engine.getStamp({ ...input, sizeScale: 0.25 }).size, engine.getStamp(input).size / 4);
  assert.equal(beginTaperStroke({ getImageData() { throw Error("Unexpected default buffer"); } }, engine, "#000000", input), null);
  for (const preset of Object.values(brushPresets)) assert.deepEqual(preset.taper, { startThickness: 100, endThickness: 100 });
});

test("solid taper reaches pointed tips and renders marker opacity with one fill", () => {
  const radii = [], alphas = [];
  const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    arc(x, y, radius) { radii.push(radius); }, fill() { alphas.push(this.globalAlpha); } };
  const engine = createBrushEngine({ ...brushPresets.marker, size: 40 });
  drawTaperedStroke(ctx, engine, [{ point: { x: 0, y: 0 }, pressure: 1 }, { point: { x: 400, y: 0 }, pressure: 1 }], "#000000", { startThickness: 0, endThickness: 0 });
  assert.ok(radii[0] < 0.01 && radii.at(-1) < 0.01);
  assert.equal(Math.max(...radii), 20);
  assert.equal(alphas.length, 1);
  assert.equal(alphas[0], 0.78 * 0.88);
});

test("fine taper samples preserve pencil stamp spacing instead of over-depositing", () => {
  const context = () => ({ count: 0, save() {}, restore() {}, beginPath() {}, fill() {}, arc() {}, ellipse() { this.count++; } });
  const one = context(), many = context();
  const engine = createBrushEngine({ ...brushPresets.pencil, size: 40 });
  drawBrushSegment(one, engine, { color: "#000000", from: { x: 0, y: 0 }, to: { x: 100, y: 0 }, sizeScale: 1 });
  for (let x = 1; x <= 100; x++) drawBrushSegment(many, engine, {
    color: "#000000", from: { x: x - 1, y: 0 }, to: { x, y: 0 }, sizeScale: 1,
  });
  assert.equal(one.count, many.count);
  assert.ok(many.count < 20);
});

test("Render Mode defaults off, validates persisted values and gates custom texture tips", () => {
  assert.equal(defaultRenderSettings.enabled, false);
  assert.deepEqual(sanitizeRenderSettings({ enabled: "true", strength: 200, edgeSoftness: NaN, taperStrength: -10 }),
    { enabled: false, strength: 100, edgeSoftness: 0, taperStrength: 0 });
  for (const preset of Object.values(brushPresets)) {
    assert.equal(renderModeEnabled(preset), false);
    assert.equal(renderModeEnabled({ ...preset, render: { ...defaultRenderSettings, enabled: true } }), preset.type !== "texture");
  }
  assert.match(renderCompatibility("texture"), /shape-aware/);
});

test("render curves preserve endpoints, bounded geometry, pressure and tilt", () => {
  const points = [{ point: { x: 0, y: 0 }, pressure: 0.1, tiltX: -30 }, { point: { x: 50, y: 100 }, pressure: 0.9, tiltX: 60 }, { point: { x: 100, y: 0 }, pressure: 0.3, tiltX: 20 }];
  assert.equal(renderCurvePoints(points, 0), points);
  const curve = renderCurvePoints(points, 100);
  assert.equal(curve[0], points[0]); assert.equal(curve.at(-1), points.at(-1));
  assert.ok(curve.length > 3);
  for (const sample of curve) {
    assert.ok(sample.point.x >= 0 && sample.point.x <= 100);
    assert.ok(sample.point.y >= 0 && sample.point.y <= 100);
    assert.ok(sample.pressure >= 0.1 && sample.pressure <= 0.9);
    assert.ok(sample.tiltX >= -30 && sample.tiltX <= 60);
  }
  assert.ok(Math.max(...curve.map((p) => p.point.y)) < 100, "round the corner without overshooting");
  const noPressure = renderCurvePoints(points.map(({ point }) => ({ point })), 50);
  assert.ok(noPressure.every((p) => p.pressure === undefined));
});

test("render taper remains independent from pressure and preserves manual pointed tips", () => {
  const preset = { ...brushPresets.inkPen, render: { ...defaultRenderSettings, enabled: true, taperStrength: 60 } };
  assert.deepEqual(renderTaper(preset, { startThickness: 20, endThickness: 100 }), { startThickness: 20, endThickness: 40 });
  assert.deepEqual(renderTaper({ ...preset, render: { ...preset.render, enabled: false } }, { startThickness: 100, endThickness: 100 }), { startThickness: 100, endThickness: 100 });
  assert.equal(renderEdgeCoverage(0.2, 100), 1, "interior grain remains untouched");
  assert.ok(renderEdgeCoverage(0.9, 100) < 1);
  assert.equal(renderEdgeCoverage(1, 100), 0);
  assert.equal(renderEdgeCoverage(0.99, 0), 1);
});

test("soft marker ribbons retain center opacity without repeated-join buildup", () => {
  const alphas = [];
  const ctx = { save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, arc() {}, fill() { alphas.push(this.globalAlpha); } };
  const engine = createBrushEngine({ ...brushPresets.marker, opacity: 40, render: { ...defaultRenderSettings, enabled: true, taperStrength: 0, edgeSoftness: 100 } });
  drawTaperedStroke(ctx, engine, [{ point: { x: 0, y: 0 } }, { point: { x: 100, y: 0 } }], "#000000");
  assert.equal(alphas.length, 8);
  const combined = 1 - alphas.reduce((remaining, alpha) => remaining * (1 - alpha), 1);
  assert.ok(Math.abs(combined - 0.4 * 0.88) < 1e-10);
});

test("disabled Render Mode uses identical normal stamps and needs no replay buffer", () => {
  const normal = createBrushEngine(brushPresets.pencil);
  const disabled = createBrushEngine({ ...brushPresets.pencil, render: { enabled: false, strength: 100, edgeSoftness: 100, taperStrength: 100 } });
  assert.deepEqual(normal.getStamp({ point: { x: 5, y: 10 }, pressure: 0.4 }), disabled.getStamp({ point: { x: 5, y: 10 }, pressure: 0.4 }));
  assert.equal(beginTaperStroke({ getImageData() { throw Error("Disabled render must not read pixels"); } }, disabled, "#000000", { point: { x: 1, y: 1 } }), null);
});

test("soft Pencil paints its gradient and tip in the same coordinate space", () => {
  let transform = { x: 0, y: 0 };
  const stack = [], fills = [];
  const ctx = {
    save() { stack.push({ ...transform }); }, restore() { transform = stack.pop(); },
    translate(x, y) { transform.x += x; transform.y += y; }, rotate() {}, scale() {},
    createRadialGradient() { return { createdAt: { ...transform }, addColorStop() {} }; },
    beginPath() {}, arc() {}, fill() { fills.push({ transform: { ...transform }, style: this.fillStyle }); },
  };
  const engine = createBrushEngine({ ...brushPresets.pencil, render: { ...defaultRenderSettings, enabled: true, edgeSoftness: 60 } });
  drawBrushSegment(ctx, engine, { color: "#000000", from: { x: 100, y: 50 }, to: { x: 100, y: 50 } });
  assert.deepEqual(fills[0].transform, { x: 100, y: 50 });
  assert.deepEqual(fills[0].style.createdAt, fills[0].transform);
  assert.ok(fills.length > 1, "grain is still painted separately");
});
