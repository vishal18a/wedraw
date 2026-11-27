import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

function load(name, dependencies = {}) {
  const source = ts.transpileModule(fs.readFileSync(new URL(`../app/lib/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", source)((id) => {
    assert.ok(id in dependencies, `Unexpected dependency ${id}`);
    return dependencies[id];
  }, mod, mod.exports);
  return mod.exports;
}

const allocations = [], guideCalls = [];
let pending = 0, maxPending = 0, failEncoding = false;
const documentMock = {
  createElement(tag) {
    assert.equal(tag, "canvas");
    const canvas = { width: 300, height: 150, marker: 0 };
    const ctx = { canvas, save() {}, restore() {}, fillRect() {} };
    canvas.getContext = () => ctx;
    canvas.toBlob = (callback, type) => {
      pending++; maxPending = Math.max(maxPending, pending);
      const payload = new Uint8Array([0xff, 0xd8, canvas.marker, 0, 0x80, 0xff, 0xd9]);
      queueMicrotask(() => { pending--; callback(failEncoding ? null : new Blob([payload], { type })); });
    };
    allocations.push(canvas);
    return canvas;
  },
};
const api = load("manga/mangaExport", {
  "../canvas/layerCompositor": { compositeLayers(ctx, layers, getCanvas, pool) {
    ctx.canvas.marker = layers[0]?.id ?? 0;
    if (layers.length) assert.equal(getCanvas(layers[0].id).original, true);
    const scratch = documentMock.createElement("canvas"); pool.push(scratch);
  } },
  "./mangaRender": { drawMangaObjects(ctx, objects, size, guides) { guideCalls.push({ objects, size, guides }); } },
});
const objects = { panels: [], bubbles: [], tones: [], ruler: { kind: "none", visible: true } };
function project(direction = "rtl") {
  return { direction, size: { width: 1600, height: 2400 }, pages: [7, 2, 9].map((id) => ({
    id: `id-${id}`, name: `Page ${id}`, objects,
    document: { layers: [{ id }], canvases: new Map([[id, { original: true }]]), background: { mode: "white" } },
  })) };
}
async function browser(run) {
  const original = globalThis.document;
  globalThis.document = documentMock;
  allocations.length = guideCalls.length = 0; pending = maxPending = 0;
  try { await run(); } finally { globalThis.document = original; failEncoding = false; }
}
function crc32(data) {
  let crc = 0xffffffff;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

test("ZIP stores canonical PNG order, CRCs, central offsets, and a valid end record for either direction", async () => browser(async () => {
  for (const direction of ["rtl", "ltr"]) {
    const blob = await api.exportMangaImages(project(direction), true);
    assert.equal(blob.type, "application/zip");
    const data = Buffer.from(await blob.arrayBuffer());
    const localOffsets = []; let cursor = 0;
    for (const [index, marker] of [7, 2, 9].entries()) {
      localOffsets.push(cursor);
      assert.equal(data.readUInt32LE(cursor), 0x04034b50);
      assert.equal(data.readUInt16LE(cursor + 8), 0, "stored compression");
      const length = data.readUInt32LE(cursor + 18), nameLength = data.readUInt16LE(cursor + 26);
      assert.equal(data.readUInt32LE(cursor + 22), length);
      assert.equal(data.subarray(cursor + 30, cursor + 30 + nameLength).toString(), `page-00${index + 1}.png`);
      const payload = data.subarray(cursor + 30 + nameLength, cursor + 30 + nameLength + length);
      assert.equal(payload[2], marker);
      assert.equal(data.readUInt32LE(cursor + 14), crc32(payload));
      cursor += 30 + nameLength + length;
    }
    const directoryOffset = cursor;
    for (const [index, offset] of localOffsets.entries()) {
      assert.equal(data.readUInt32LE(cursor), 0x02014b50);
      assert.equal(data.readUInt32LE(cursor + 42), offset);
      assert.equal(data.readUInt32LE(cursor + 16), data.readUInt32LE(offset + 14));
      const length = data.readUInt16LE(cursor + 28);
      assert.equal(data.subarray(cursor + 46, cursor + 46 + length).toString(), `page-00${index + 1}.png`);
      cursor += 46 + length;
    }
    assert.equal(data.readUInt32LE(cursor), 0x06054b50);
    assert.equal(data.readUInt16LE(cursor + 8), 3);
    assert.equal(data.readUInt16LE(cursor + 10), 3);
    assert.equal(data.readUInt32LE(cursor + 12), cursor - directoryOffset);
    assert.equal(data.readUInt32LE(cursor + 16), directoryOffset);
    assert.equal(cursor + 22, data.length);
  }
  assert.equal(maxPending, 1, "page encoders must be sequential");
  assert.ok(allocations.every((canvas) => canvas.width === 1 && canvas.height === 1));
  assert.ok(guideCalls.every((call) => call.guides === true));
}));

test("PDF xref points to byte offsets, image stream lengths include binary bytes, and Kids retain canonical order", async () => browser(async () => {
  const blob = await api.exportMangaPDF(project(), false);
  assert.equal(blob.type, "application/pdf");
  const data = Buffer.from(await blob.arrayBuffer()), text = data.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  const xrefOffset = Number(/startxref\n(\d+)\n%%EOF/.exec(text)[1]);
  assert.equal(text.slice(xrefOffset, xrefOffset + 4), "xref");
  const xref = text.slice(xrefOffset).split("\n");
  assert.equal(xref[1], "0 12");
  for (let id = 1; id < 12; id++) {
    const offset = Number(xref[id + 2].slice(0, 10));
    assert.ok(text.slice(offset).startsWith(`${id} 0 obj\n`));
  }
  assert.match(text, /\/Count 3 \/Kids \[3 0 R 6 0 R 9 0 R\]/);
  assert.match(text, /\/ViewerPreferences << \/Direction \/R2L >>/);
  assert.match(text, /\/MediaBox \[0 0 1600 2400\]/);
  for (const [i, marker] of [7, 2, 9].entries()) {
    const id = 4 + i * 3;
    const offset = Number(xref[id + 2].slice(0, 10));
    const start = text.indexOf("stream\n", offset) + 7;
    const dictionary = text.slice(offset, start);
    assert.match(dictionary, /\/Width 1600 \/Height 2400/);
    assert.match(dictionary, /\/Filter \/DCTDecode/);
    const length = Number(/\/Length (\d+)/.exec(dictionary)[1]);
    assert.equal(data[start + 2], marker);
    assert.equal(text.slice(start + length, start + length + 10), "\nendstream");
  }
  assert.ok(allocations.every((canvas) => canvas.width === 1 && canvas.height === 1));
  assert.equal(maxPending, 1);
  assert.ok(guideCalls.every((call) => call.guides === false));
  const ltr = Buffer.from(await (await api.exportMangaPDF(project("ltr"))).arrayBuffer()).toString("latin1");
  assert.match(ltr, /\/ViewerPreferences << \/Direction \/L2R >>/);
  assert.match(ltr, /\/Count 3 \/Kids \[3 0 R 6 0 R 9 0 R\]/);
}));

test("PNG returns a Blob and releases its canvas; renderMangaPage transfers full-size canvas ownership", async () => browser(async () => {
  const p = project();
  const canvas = api.renderMangaPage(p.pages[0], p.size);
  assert.equal(canvas.width, 1600); assert.equal(canvas.height, 2400);
  const blob = await api.exportMangaPNG(p.pages[1], p.size, true);
  assert.equal(blob.type, "image/png");
  assert.equal(new Uint8Array(await blob.arrayBuffer())[2], 2);
  assert.ok(allocations.slice(1).every((c) => c.width === 1 && c.height === 1));
  canvas.width = canvas.height = 1;
}));

test("finished artwork downloads one flattened page as PNG and multiple flattened pages as an image ZIP", async () => browser(async () => {
  const p = project();
  const singlePage = await api.exportFinishedManga({ ...p, pages: [p.pages[0]] });
  assert.equal(singlePage.type, "image/png");
  assert.equal(new Uint8Array(await singlePage.arrayBuffer())[2], 7);

  const multiplePages = await api.exportFinishedManga(p);
  assert.equal(multiplePages.type, "application/zip");
  const data = Buffer.from(await multiplePages.arrayBuffer());
  assert.equal(data.readUInt32LE(0), 0x04034b50);
  const nameLength = data.readUInt16LE(26);
  assert.equal(data.subarray(30, 30 + nameLength).toString(), "page-001.png");
  assert.ok(!data.includes(Buffer.from("layers/")), "finished exports must not contain separate layer files");
  await assert.rejects(api.exportFinishedManga({ ...p, pages: [] }), /Add a page/);
}));

test("encoding failures release canvases and reject without producing a partial archive", async () => browser(async () => {
  failEncoding = true;
  for (const method of [api.exportMangaImages, api.exportMangaPDF]) await assert.rejects(method(project()), /Unable to encode/);
  await assert.rejects(api.exportMangaPNG(project().pages[0], project().size), /Unable to encode/);
  assert.ok(allocations.every((canvas) => canvas.width === 1 && canvas.height === 1));
}));

test("renderer uses a real circle, separate oval, inset polygon clipping, and opt-in visible guides", () => {
  const render = load("manga/mangaRender", { "./manga": load("manga/manga") }).drawMangaObjects;
  const originalDocument = globalThis.document, originalMatrix = globalThis.DOMMatrix;
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 1400 }, measureText: (s) => ({ width: s.length * 7 }),
    createPattern: () => ({ setTransform() {} }),
  }, { get(target, key) { return key in target ? target[key] : (...args) => calls.push([key, ...args]); } });
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  globalThis.DOMMatrix = class { translate() { return this; } rotate() { return this; } scale() { return this; } };
  const panel = { id: "p", x: 10, y: 20, width: 200, height: 100, inset: 5, border: 2, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] };
  const bubble = { x: 10, y: 20, width: 200, height: 100, text: "longwordwithoutspaces\nHello world", fontSize: 12, align: "center", border: 2, hasTail: false, tail: { x: 280, y: 230 } };
  const data = { ...objects, panels: [panel], bubbles: [{ ...bubble, kind: "round" }, { ...bubble, kind: "oval" }],
    tones: [{ x: 0, y: 0, width: 400, height: 500, density: 30, scale: 1, rotation: 30, opacity: 50, pattern: "dots", panelId: "p" }],
    ruler: { visible: true, kind: "straight", angle: 0, origin: { x: 100, y: 200 } } };
  const before = JSON.stringify(data);
  try {
    render(ctx, data, false);
    assert.ok(calls.some((c) => c[0] === "arc" && c[1] === 110 && c[2] === 70 && c[3] === 50));
    assert.ok(calls.some((c) => c[0] === "ellipse" && c[3] === 100 && c[4] === 50));
    assert.ok(calls.some((c) => c[0] === "moveTo" && c[1] === 15 && c[2] === 25));
    assert.ok(calls.some((c) => c[0] === "clip"));
    assert.equal(calls.filter((c) => c[0] === "setLineDash" && c[1].length).length, 0);
    // Every kind supports the same editable native-pixel tail tip. Thought tails
    // terminate at a small circle; other tails are part of the bubble perimeter.
    for (const kind of ["round", "oval", "thought", "shout", "narration"]) {
      calls.length = 0;
      render(ctx, { ...data, tones: [], panels: [], bubbles: [{ ...bubble, kind, hasTail: true }] }, false);
      const endpoint = calls.find((c) => kind === "thought"
        ? c[0] === "arc" && c[1] === 280 && c[2] === 230
        : c[0] === "lineTo" && c[1] === 280 && c[2] === 230);
      assert.ok(endpoint, `${kind} must reach the editable tail tip`);
      assert.ok(calls.some((c) => c[0] === "fillText"));
      assert.equal(ctx.font, "12px sans-serif");
      assert.equal(ctx.textAlign, "center");
    }
    calls.length = 0; render(ctx, data, true);
    assert.equal(calls.filter((c) => c[0] === "setLineDash" && c[1].length).length, 1);
    data.ruler.visible = false; calls.length = 0; render(ctx, data, true);
    assert.equal(calls.filter((c) => c[0] === "setLineDash" && c[1].length).length, 0);
    data.ruler.visible = true;
    assert.equal(JSON.stringify(data), before, "renderer must preserve editable objects");
  } finally { globalThis.document = originalDocument; globalThis.DOMMatrix = originalMatrix; }
});

test("screentone patterns reuse snapshots across frames and edits with a 64-entry per-context LRU", () => {
  const render = load("manga/mangaRender", { "./manga": load("manga/manga") }).drawMangaObjects;
  const originalDocument = globalThis.document, originalMatrix = globalThis.DOMMatrix;
  const tiles = []; let transforms = 0, patterns = 0;
  const ink = { fillRect() {}, beginPath() {}, arc() {}, fill() {} };
  const makeContext = () => ({ canvas: { width: 1000, height: 1400 },
    save() {}, restore() {}, setLineDash() {}, fillRect() {},
    createPattern(tile) {
      assert.equal(tile.width, 64); assert.equal(tile.height, 64);
      patterns++;
      return { setTransform() { transforms++; } };
    },
  });
  globalThis.document = { createElement: () => {
    const tile = { width: 0, height: 0, getContext: () => ink }; tiles.push(tile); return tile;
  } };
  globalThis.DOMMatrix = class { translate() { return this; } rotate() { return this; } scale() { return this; } };
  const tone = { x: 0, y: 0, width: 400, height: 500, density: 0, scale: 12, rotation: 30, opacity: 50, pattern: "dots" };
  const ctx = makeContext();
  const draw = (changes = {}, context = ctx) => render(context, { ...objects, tones: [{ ...tone, ...changes }] }, false);
  try {
    for (let i = 0; i < 120; i++) draw();
    assert.equal(tiles.length, 1, "animation frames reuse the tile snapshot");
    assert.equal(transforms, 1, "unchanged transforms reuse their matrix");
    draw({ width: 700, height: 900, opacity: 25, panelId: "new-panel" });
    assert.equal(tiles.length, 1, "geometry, opacity and clipping do not invalidate pixel tiles");
    draw({ x: 12, y: 34, rotation: 45, scale: 20 });
    assert.equal(tiles.length, 1); assert.equal(transforms, 2);
    for (let density = 1; density <= 63; density++) draw({ density });
    assert.equal(tiles.length, 64);
    draw(); // Refresh density 0, making density 1 the least-recently-used entry.
    draw({ density: 64 }); assert.equal(tiles.length, 65);
    draw(); assert.equal(tiles.length, 65, "recently used pattern survives eviction");
    draw({ density: 1 }); assert.equal(tiles.length, 66, "65th key evicts the oldest of 64 entries");
    draw({}, makeContext()); assert.equal(tiles.length, 67, "patterns belong to their rendering context");
    draw({ pattern: "lines" }); assert.equal(tiles.length, 68, "pattern kind invalidates tile pixels");
    assert.equal(patterns, tiles.length);
    assert.ok(tiles.every((tile) => tile.width === 1 && tile.height === 1), "source canvases are released after snapshotting");
  } finally { globalThis.document = originalDocument; globalThis.DOMMatrix = originalMatrix; }
});
