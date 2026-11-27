import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const modules = {};
for (const [moduleId, file] of [
  ["../canvas/canvasDocument", "canvas/canvasDocument"],
  ["../settings/printPresets", "settings/printPresets"],
  ["./manga", "manga/manga"],
  ["../storage/recentColors", "storage/recentColors"],
]) {
  const source = ts.transpileModule(fs.readFileSync(new URL(`../app/lib/${file}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", source)(exports, (id) => modules[id]);
  modules[moduleId] = exports;
}
const previewCalls = [];
modules["../storage/documentPreview"] = {
  MAX_DOCUMENT_PREVIEW_BYTES: 512 * 1024,
  async createDocumentPreview(options) {
    previewCalls.push(options);
    for (const layer of options.layers) {
      const source = await options.getSource(layer.id);
      if (source) options.releaseSource?.(source);
    }
    return image(10, 10, 99);
  },
};
modules["./mangaRender"] = { drawMangaObjects() {} };
const archiveCalls = [];
modules["./mangaExport"] = {
  async createStoredZip(entries) {
    archiveCalls.push(entries);
    return new Blob([], { type: "application/zip" });
  },
};
{
  const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/manga/mangaStorage.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", source)(exports, (id) => modules[id]);
  modules["./mangaStorage"] = exports;
}
const { saveMangaProject, openMangaProject, loadMangaProject, listMangaProjects, generateMangaProjectThumbnail, updateMangaProjectRecentColors, deleteMangaProject, exportMangaProjectArchive } = modules["./mangaStorage"];
const { emptyObjects } = modules["./manga"];
let stores, opened, failWrite, throwWrite, writeError, failDecode, failContext, canvases, bitmaps, decodes;

// Transactional IndexedDB double: publish writes only at transaction completion.
globalThis.indexedDB = {
  open(name) {
    opened.push(name);
    const request = {};
    setImmediate(() => {
      const fresh = !stores;
      stores ??= new Map();
      request.result = {
        close() {},
        createObjectStore(name) { stores.set(name, new Map()); },
        transaction(names, mode) {
          const draft = structuredClone(stores), jobs = [];
          const tx = {
            objectStore(name) {
              assert.ok([names].flat().includes(name));
              return {
                get(key) { const r = {}; jobs.push(() => { r.result = structuredClone(draft.get(name).get(key)); r.onsuccess?.(); }); return r; },
                getAll() { const r = {}; jobs.push(() => { r.result = structuredClone([...draft.get(name).values()]); }); return r; },
                put(value) {
                  if (throwWrite === name) throw Error("Write could not be queued");
                  const copy = structuredClone(value);
                  jobs.push(() => {
                    if (failWrite === name) throw writeError ?? Error("Quota exceeded");
                    draft.get(name).set(copy.id, copy);
                  });
                },
                delete(key) { jobs.push(() => draft.get(name).delete(key)); },
              };
            },
            abort() { tx.aborted = true; },
          };
          setImmediate(() => {
            try {
              for (const job of jobs) job();
              if (tx.aborted) { tx.onabort?.(); return; }
              if (mode === "readwrite") stores = draft;
              tx.oncomplete?.();
            } catch (error) { tx.error = error; tx.onabort?.(); }
          });
          return tx;
        },
      };
      if (fresh) request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  },
};

function image(width, height, pixel) {
  const bytes = new Uint8Array(34);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13); view.setUint32(12, 0x49484452); view.setUint32(16, width); view.setUint32(20, height);
  bytes[33] = pixel;
  return new Blob([bytes], { type: "image/png" });
}
function canvas(pixel = 123) {
  const c = { width: 10, height: 20, pixel,
    toBlob(callback, type) { assert.equal(type, "image/png"); callback(c.fail ? null : image(c.width, c.height, c.pixel)); },
    getContext() { return { drawImage(bitmap) { c.pixel = bitmap.pixel; } }; },
  };
  return c;
}
globalThis.document = { createElement(tag) {
  assert.equal(tag, "canvas"); const c = canvas(); canvases.push(c);
  if (canvases.length === failContext) c.getContext = () => null;
  return c;
} };
globalThis.createImageBitmap = async (blob) => {
  decodes++;
  if (decodes === failDecode) throw Error("Decode failed");
  const bytes = new Uint8Array(await blob.arrayBuffer()), view = new DataView(bytes.buffer);
  const bitmap = { width: view.getUint32(16), height: view.getUint32(20), pixel: bytes[33], close() { bitmap.closed = true; } };
  bitmaps.push(bitmap); return bitmap;
};

function project() {
  const size = { width: 10, height: 20 };
  const doc = { size, layers: [
    { id: 9, name: "Pencils", opacity: 37, blendMode: "multiply", alphaLock: true, clipping: true },
    { id: 2, name: "Ink", opacity: 82, blendMode: "overlay", alphaLock: false, clipping: false },
  ], canvases: new Map([[9, canvas(42)], [2, canvas(77)]]), activeLayerId: 9, nextLayerId: 12,
  background: { mode: "custom", color: "#abc123" }, selection: { x: 1, y: 2, width: 3, height: 4 }, undo: [{ secret: "history" }], redo: [{}] };
  return { id: "chapter", title: "Story", chapter: "One", size, direction: "rtl", updatedAt: 42, activeId: "blank",
    pages: [{ id: "drawn", name: "Page 2", document: doc, objects: emptyObjects(size) }, { id: "blank", name: "Page 1", objects: emptyObjects(size) }] };
}
beforeEach(() => { stores = undefined; opened = []; failWrite = undefined; throwWrite = undefined; writeError = undefined; failDecode = undefined; failContext = undefined; canvases = []; bitmaps = []; decodes = 0; previewCalls.length = 0; archiveCalls.length = 0; });

// Large dimensions use canvas/PNG stubs, so budget tests allocate no real pixels.
function sizedProject(layerCounts, size = { width: 2048, height: 4096 }) {
  const p = project(), template = p.pages[0].document;
  p.size = size;
  p.pages = layerCounts.map((count, pageIndex) => {
    const layers = Array.from({ length: count }, (_, index) => ({ ...template.layers[0], id: index + 1 }));
    return { id: `page${pageIndex}`, name: `Page ${pageIndex}`, objects: emptyObjects(size), document: {
      ...template, size, layers, activeLayerId: 1, nextLayerId: count + 1, selection: null,
      canvases: new Map(layers.map(layer => [layer.id, Object.assign(canvas(layer.id), size)])),
    } };
  });
  p.activeId = p.pages[0].id;
  return p;
}

test("round trip preserves page order, pixels, objects, editable settings and unallocated pages; omits histories", async () => {
  const p = project();
  p.pages[0].objects.panels.push({ id: "panel", x: 0, y: 0, width: 8, height: 18, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], border: 2, inset: 1 });
  p.pages[0].objects.bubbles.push({ id: "bubble", x: 1, y: 2, width: 8, height: 9, kind: "thought", text: "Hello", fontSize: 12, align: "center", border: 1, tail: { x: 3, y: 4 }, hasTail: true });
  p.pages[0].objects.tones.push({ id: "tone", x: 0, y: 0, width: 10, height: 20, pattern: "crosshatch", density: 0.5, scale: 8, rotation: 45, opacity: 60, panelId: "panel" });
  p.pages[0].objects.clipPanelId = "panel";
  p.pages[0].document.layers[0].visible = false;
  p.pages[0].document.layers[0].locked = true;
  p.pages[0].document.printSettings = { preset: "A4", unit: "mm", widthMm: 210, heightMm: 297, dpi: 150, bleedMm: 3, showGuides: false };
  await saveMangaProject(p);
  const stored = stores.get("projects").get(p.id);
  assert.equal("undo" in stored.pages[0].document, false);
  assert.equal("redo" in stored.pages[0].document, false);
  const restored = await loadMangaProject(p.id);
  assert.deepEqual(restored.pages.map((p) => p.id), ["drawn", "blank"]);
  assert.equal("document" in restored.pages[1], false);
  const doc = restored.pages[0].document;
  assert.deepEqual(doc.layers, p.pages[0].document.layers);
  assert.deepEqual(doc.background, p.pages[0].document.background);
  assert.deepEqual(doc.selection, p.pages[0].document.selection);
  assert.deepEqual(doc.printSettings, p.pages[0].document.printSettings);
  assert.equal(doc.activeLayerId, 9); assert.equal(doc.nextLayerId, 12);
  assert.deepEqual([...doc.canvases.values()].map((c) => c.pixel), [42, 77]);
  assert.deepEqual(doc.undo, []); assert.deepEqual(doc.redo, []);
  assert.deepEqual(restored.pages[0].objects, p.pages[0].objects);
  assert.equal(restored.activeId, "blank"); assert.equal(restored.direction, "rtl");
  const entries = await listMangaProjects();
  assert.deepEqual(entries.map(({ id, title, chapter, updatedAt, pageCount }) => ({ id, title, chapter, updatedAt, pageCount })), [{ id: p.id, title: p.title, chapter: p.chapter, updatedAt: 42, pageCount: 2 }]);
  assert.equal(stores.get("entries").get(p.id).thumbnail instanceof Blob, true);
  assert.ok(entries[0].thumbnail instanceof Blob);
  assert.equal(previewCalls.at(-1).size, p.size);
  assert.ok(opened.every((name) => name === "trade-manga-projects"));
  assert.ok(bitmaps.every((b) => b.closed));
});

test("recent colors round trip per project ID, including same-name projects and legacy saves", async () => {
  const first = project(), second = project();
  first.id = "same-name-a"; second.id = "same-name-b";
  first.title = second.title = "Untitled Project";
  first.recentColors = ["#ff0000", "#0000ff", "#ffff00"];
  second.recentColors = ["#00ff00", "#a855f7"];
  await saveMangaProject(first);
  await saveMangaProject(second);
  assert.deepEqual((await openMangaProject(first.id)).recentColors, ["#FF0000", "#0000FF", "#FFFF00"]);
  assert.deepEqual((await openMangaProject(second.id)).recentColors, ["#00FF00", "#A855F7"]);
  assert.deepEqual(stores.get("projects").get(first.id).recentColors, ["#FF0000", "#0000FF", "#FFFF00"]);

  const legacy = stores.get("projects").get(first.id);
  delete legacy.recentColors;
  assert.deepEqual((await openMangaProject(first.id)).recentColors, []);
});

test("deleting a saved project removes both its entry and stored artwork after queued writes", async () => {
  const p = project();
  const saving = saveMangaProject(p);
  const deleting = deleteMangaProject(p.id);
  await Promise.all([saving, deleting]);
  assert.equal(stores.get("projects").has(p.id), false);
  assert.equal(stores.get("entries").has(p.id), false);
  assert.deepEqual(await listMangaProjects(), []);
  await assert.rejects(openMangaProject(p.id), /could not be found/);
});

test("project download archive preserves editable metadata and exports every layer image", async () => {
  const p = project();
  await saveMangaProject(p);
  const archive = await exportMangaProjectArchive(p.id);
  assert.equal(archive.type, "application/zip");
  const files = archiveCalls[0];
  assert.deepEqual(files.map(({ name }) => name), [
    "project.json",
    "layers/page-001-layer-9.png",
    "layers/page-001-layer-2.png",
  ]);
  const manifest = JSON.parse(await files[0].data.text());
  assert.equal(manifest.format, "manga-studio-project");
  assert.equal(manifest.project.id, p.id);
  assert.equal(manifest.project.pages[0].document.layers[0].name, "Pencils");
  assert.equal(manifest.project.pages[0].document.layers[0].image, files[1].name);
  assert.equal(manifest.project.pages[1].document, undefined);
  assert.equal(files[1].data.type, "image/png");
  assert.equal(files[2].data.type, "image/png");
});

test("recent color deletion persists only to the addressed saved project", async () => {
  const first = project(), second = project();
  first.id = "project-a"; second.id = "project-b";
  first.recentColors = ["#FF0000", "#0000FF"];
  second.recentColors = ["#00FF00", "#A855F7"];
  await saveMangaProject(first);
  await saveMangaProject(second);

  const updates = await Promise.all([
    updateMangaProjectRecentColors(first.id, ["#FF0000"]),
    updateMangaProjectRecentColors(first.id, ["#0000FF", "#FF0000"]),
    updateMangaProjectRecentColors(first.id, ["#0000FF"]),
  ]);
  assert.deepEqual(updates, [true, true, true]);
  const restored = await openMangaProject(first.id);
  assert.deepEqual(restored.recentColors, ["#0000FF"]);
  assert.equal(restored.pages[0].document.canvases.get(9).pixel, 42);
  assert.equal(restored.pages[0].document.canvases.get(2).pixel, 77);
  assert.deepEqual((await openMangaProject(second.id)).recentColors, ["#00FF00", "#A855F7"]);
  assert.equal(await updateMangaProjectRecentColors(first.id, []), true);
  assert.deepEqual((await openMangaProject(first.id)).recentColors, []);
  assert.deepEqual((await openMangaProject(second.id)).recentColors, ["#00FF00", "#A855F7"]);
});

test("a recent-color edit queued during a full save is not overwritten by that save", async () => {
  const p = project();
  p.recentColors = ["#FF0000"];
  await saveMangaProject(p);
  const save = saveMangaProject({ ...p, recentColors: ["#FF0000"] });
  const colorEdit = updateMangaProjectRecentColors(p.id, ["#00FF00", "#FF0000"]);
  await Promise.all([save, colorEdit]);
  assert.deepEqual((await openMangaProject(p.id)).recentColors, ["#00FF00", "#FF0000"]);
});

test("failed encoding and failed transaction retain the previous successful project and list entry", async () => {
  const p = project(); await saveMangaProject(p);
  p.title = "Changed"; p.pages[0].document.canvases.get(2).fail = true;
  await assert.rejects(saveMangaProject(p), /encode/);
  p.pages[0].document.canvases.get(2).fail = false;
  failWrite = "entries";
  await assert.rejects(saveMangaProject(p), /Quota/);
  failWrite = undefined;
  throwWrite = "entries";
  await assert.rejects(saveMangaProject(p), /queued/);
  throwWrite = undefined;
  assert.equal((await loadMangaProject(p.id)).title, "Story");
  assert.equal((await listMangaProjects())[0].title, "Story");
});

test("list sorts by update time without decoding pages", async () => {
  const p = project(); await saveMangaProject(p);
  p.id = "newer"; p.updatedAt = 100; await saveMangaProject(p);
  assert.deepEqual((await listMangaProjects()).map((e) => e.id), ["newer", "chapter"]);
  assert.equal(decodes, 0);
});

test("legacy projects can generate a separate cover preview without changing saved artwork", async () => {
  const p = project();
  await saveMangaProject(p);
  const storedProject = stores.get("projects").get(p.id);
  const original = structuredClone(storedProject);
  delete stores.get("entries").get(p.id).thumbnail;
  const preview = await generateMangaProjectThumbnail(p.id);
  assert.ok(preview instanceof Blob);
  assert.deepEqual(storedProject, original);
  assert.ok(bitmaps.every((bitmap) => bitmap.closed));
  assert.equal(previewCalls.at(-1).layers.length, p.pages[0].document.layers.length);
});

test("corrupt metadata and total chapter memory are rejected before allocation", async () => {
  await saveMangaProject(project());
  const original = structuredClone(stores.get("projects").get("chapter"));
  const corruptions = [
    (p) => { p.size.width = 9000; },
    (p) => { p.pages.push(structuredClone(p.pages[0])); },
    (p) => { p.activeId = "missing"; },
    (p) => { p.pages[0].document.layers[0].opacity = NaN; },
    (p) => { p.pages[0].document.layers[1].id = 9; },
    (p) => { p.pages[0].document.layers[0].blendMode = "unsupported"; },
    (p) => { p.pages[0].objects.ruler.origin.x = Infinity; },
    (p) => { p.pages[0].objects.clipPanelId = "missing"; },
    (p) => { p.pages[0].document.nextLayerId = 9; },
    (p) => { p.pages[0].document.selection.width = 100; },
    (p) => { p.pages = Array.from({ length: 3 }, (_, i) => ({ ...structuredClone(p.pages[0]), id: `p${i}` })); p.activeId = "p0"; p.size = { width: 4000, height: 4000 }; p.pages.forEach((page) => { page.document.size = p.size; }); },
  ];
  for (const corrupt of corruptions) {
    const p = structuredClone(original); corrupt(p); stores.get("projects").set("chapter", p);
    await assert.rejects(loadMangaProject("chapter"), /invalid/);
  }
  assert.equal(decodes, 0); assert.equal(canvases.length, 0);
});

test("PNG dimensions are checked before decoding; partial canvases and bitmaps are freed on failure", async () => {
  await saveMangaProject(project());
  const stored = stores.get("projects").get("chapter");
  const original = stored.pages[0].document.layers[1].image;
  stored.pages[0].document.layers[1].image = image(999, 20, 1);
  await assert.rejects(loadMangaProject("chapter"), /invalid/);
  assert.equal(decodes, 0);
  stored.pages[0].document.layers[1].image = original;
  failDecode = 2;
  await assert.rejects(loadMangaProject("chapter"), /Decode failed/);
  assert.ok(canvases.length > 0 && canvases.every((c) => c.width === 0 && c.height === 0));
  assert.ok(bitmaps.every((b) => b.closed));
});

test("canvas allocation failure frees earlier pages and closes the current decoded bitmap", async () => {
  const p = project();
  p.pages[1].document = p.pages[0].document;
  await saveMangaProject(p);
  failContext = 3;
  await assert.rejects(loadMangaProject(p.id), /allocate/);
  assert.equal(canvases.length, 3);
  assert.ok(canvases.every((c) => c.width === 0 && c.height === 0));
  assert.equal(bitmaps.length, 3);
  assert.ok(bitmaps.every((b) => b.closed));
});

test("sequential encoding freezes metadata and starts no transaction until every layer is encoded", async () => {
  const p = project(), started = [], callbacks = [];
  for (const [id, c] of p.pages[0].document.canvases) {
    c.toBlob = callback => {
      started.push(id);
      callbacks.push(() => callback(image(c.width, c.height, c.pixel)));
    };
  }
  const saving = saveMangaProject(p);
  assert.deepEqual(started, [9]);
  assert.deepEqual(opened, []);
  // The caller freezes pixels, but metadata must be independent of live state.
  p.title = "Changed"; p.pages[0].objects.ruler.origin.x = 99;
  p.pages[0].document.layers[1].name = "Changed layer";
  callbacks.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [9, 2]);
  assert.deepEqual(opened, []);
  callbacks.shift()();
  await saving;
  const restored = await openMangaProject(p.id);
  assert.equal(restored.title, "Story");
  assert.equal(restored.pages[0].objects.ruler.origin.x, 5);
  assert.equal(restored.pages[0].document.layers[1].name, "Ink");
  assert.deepEqual([...restored.pages[0].document.canvases.values()].map(c => c.pixel), [42, 77]);
  assert.equal(restored.pages[1].document, undefined);
  assert.equal(restored.activeId, "blank");
});

test("192 MiB chapter saves with one 32 MiB layer reserve instead of a full-project snapshot", async () => {
  const p = sizedProject([3, 3]);
  await saveMangaProject(p);
  const restored = await openMangaProject(p.id);
  assert.deepEqual(restored.pages.map(page => page.document.layers.length), [3, 3]);
  assert.ok(bitmaps.every(bitmap => bitmap.closed));
});

test("page layer limit and chapter snapshot reserve are validated before save or decode", async () => {
  await assert.rejects(saveMangaProject(sizedProject([5])), /128 MiB/);
  // 224 MiB pixels + 32 MiB snapshot leave no room for metadata.
  await assert.rejects(saveMangaProject(sizedProject([4, 3])), /invalid|memory limit/);
  assert.deepEqual(opened, []);
  await saveMangaProject(sizedProject([3, 3]));
  const stored = stores.get("projects").get("chapter"), doc = stored.pages[0].document;
  doc.layers.push({ ...doc.layers[0], id: 4 }, { ...doc.layers[0], id: 5 });
  doc.nextLayerId = 6;
  await assert.rejects(openMangaProject("chapter"), /128 MiB/);
  assert.equal(decodes, 0);
  assert.equal(canvases.length, 0);
});

test("encoded blob growth exceeding the working budget stops save before a transaction", async () => {
  await saveMangaProject(project());
  const previous = structuredClone(stores), p = sizedProject([4, 3], { width: 2048, height: 4000 });
  let encoded = 0;
  for (const page of p.pages) for (const c of page.document.canvases.values()) {
    c.toBlob = callback => {
      encoded++;
      callback(new Blob([image(c.width, c.height, c.pixel), new Uint8Array(7 * 1024 * 1024)], { type: "image/png" }));
    };
  }
  const priorOpenCount = opened.length;
  await assert.rejects(saveMangaProject(p), /256 MiB.*encoded images/);
  assert.equal(encoded, 1);
  assert.equal(opened.length, priorOpenCount);
  assert.deepEqual(stores, previous);
});

test("invalid active layer, canvas dimensions and metadata size leave previous storage intact", async () => {
  const p = project(); await saveMangaProject(p);
  const previous = structuredClone(stores);
  p.pages[0].document.activeLayerId = 77;
  await assert.rejects(saveMangaProject(p), /invalid/);
  p.pages[0].document.activeLayerId = 9;
  p.pages[0].document.canvases.get(2).width = 11;
  await assert.rejects(saveMangaProject(p), /invalid/);
  p.pages[0].document.canvases.get(2).width = 10;
  p.pages[0].objects.extra = "x".repeat(5 * 1024 * 1024);
  await assert.rejects(saveMangaProject(p), /size limit/);
  assert.deepEqual(stores, previous);
});

test("either store failing atomically rolls back replacements and first saves, including quota errors", async () => {
  const p = project(); await saveMangaProject(p);
  const previous = structuredClone(stores);
  for (const store of ["projects", "entries"]) {
    for (const firstSave of [false, true]) {
      p.id = firstSave ? "new-project" : "chapter";
      p.title = "Changed";
      failWrite = store;
      writeError = new DOMException("No storage left", "QuotaExceededError");
      await assert.rejects(saveMangaProject(p), /storage is full.*previous save is unchanged/);
      assert.deepEqual(stores, previous);
      failWrite = undefined;
      throwWrite = store;
      await assert.rejects(saveMangaProject(p), /queued/);
      // Synchronous put failure aborts a transaction whose completion is deferred.
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(stores, previous);
      throwWrite = undefined;
    }
  }
  assert.deepEqual((await listMangaProjects()).map(entry => entry.id), ["chapter"]);
  assert.equal((await openMangaProject("chapter")).title, "Story");
});
