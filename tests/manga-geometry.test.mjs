import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/manga/manga.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
new Function("exports", source)(exports);
const { panelVertices, pointInPolygon, rulerPoint, reflectPoint, transformMangaObject, cloneMangaDocument } = exports;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} should equal ${b}`);

test("inset polygon clips actual vertices, not the bounding rectangle", () => {
  const panel = { x: 10, y: 20, width: 200, height: 100, inset: 5, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] };
  const vertices = panelVertices(panel);
  assert.deepEqual(vertices, [{ x: 15, y: 25 }, { x: 205, y: 25 }, { x: 15, y: 115 }]);
  assert.equal(pointInPolygon({ x: 30, y: 35 }, vertices), true);
  assert.equal(pointInPolygon({ x: 190, y: 100 }, vertices), false);
  assert.equal(pointInPolygon({ x: 12, y: 50 }, vertices), false);
});
test("rulers constrain straight, parallel and perspective using the right anchors", () => {
  const ruler = { kind: "straight", angle: 0, origin: { x: 100, y: 200 } };
  assert.deepEqual(rulerPoint({ x: 40, y: 77 }, { x: 10, y: 20 }, ruler), { x: 40, y: 200 });
  assert.deepEqual(rulerPoint({ x: 40, y: 77 }, { x: 10, y: 20 }, { ...ruler, kind: "parallel" }), { x: 40, y: 20 });
  const p = rulerPoint({ x: 100, y: 0 }, { x: 10, y: 10 }, { ...ruler, kind: "perspective", origin: { x: 0, y: 0 } });
  near(p.x, 50); near(p.y, 50);
  assert.deepEqual(rulerPoint({ x: 3, y: 7 }, { x: 0, y: 0 }, { ...ruler, kind: "none" }), { x: 3, y: 7 });
});
test("symmetry is an involution around offset and rotated axes", () => {
  const point = { x: 20, y: 70 };
  for (const angle of [0, 45, 90, -30]) {
    const ruler = { angle, origin: { x: 30, y: 40 } };
    const restored = reflectPoint(reflectPoint(point, ruler), ruler);
    near(restored.x, point.x); near(restored.y, point.y);
  }
  const vertical = reflectPoint(point, { angle: 90, origin: { x: 30, y: 40 } });
  near(vertical.x, 40); near(vertical.y, 70);
});
test("bubble transform moves and scales the native-pixel tail without mutating its source", () => {
  const bubble = { x: 10, y: 20, width: 100, height: 50, text: "Still editable", tail: { x: 80, y: 100 } };
  const next = transformMangaObject(bubble, { x: 30, y: 40, width: 200, height: 100 });
  assert.deepEqual(next.tail, { x: 170, y: 200 });
  assert.deepEqual(bubble.tail, { x: 80, y: 100 });
  assert.equal(next.text, bubble.text);
  const panel = transformMangaObject({ x: 0, y: 0, width: 100, height: 100, inset: 40 }, { x: 0, y: 0, width: 20, height: 10 });
  assert.equal(panel.inset, 4.5);
});
test("page duplication owns independent pixel canvases, layers and fresh drawing history", () => {
  const old = globalThis.document;
  globalThis.document = { createElement: () => { const c = { width: 0, height: 0, pixel: 0 }; c.getContext = () => ({ drawImage: (source) => { c.pixel = source.pixel; } }); return c; } };
  try {
    const canvas = { width: 20, height: 30, pixel: 42 };
    const doc = { size: { width: 20, height: 30 }, canvases: new Map([[1, canvas]]), layers: [{ id: 1, name: "Ink" }], background: { mode: "white" }, selection: null, undo: [1], redo: [2] };
    const copy = cloneMangaDocument(doc);
    assert.notEqual(copy.canvases.get(1), canvas); assert.equal(copy.canvases.get(1).pixel, 42);
    copy.canvases.get(1).pixel = 99; copy.layers[0].name = "Copy";
    assert.equal(canvas.pixel, 42); assert.equal(doc.layers[0].name, "Ink");
    assert.deepEqual(copy.undo, []); assert.deepEqual(copy.redo, []);
  } finally { globalThis.document = old; }
});
