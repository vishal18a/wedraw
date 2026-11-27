import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const modules = {};
for (const [moduleId, file] of [
  ["../canvas/canvasDocument", "canvas/canvasDocument"],
  ["../manga/manga", "manga/manga"],
  ["./creativeProject", "storage/creativeProject"],
]) {
  const source = ts.transpileModule(fs.readFileSync(new URL(`../app/lib/${file}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", source)(exports, (id) => {
    assert.ok(modules[id], `Unexpected dependency: ${id}`);
    return modules[id];
  });
  modules[moduleId] = exports;
}
const { createCreativeProject, projectPresets, wrapLegacyArtwork, projectForSave } = modules["./creativeProject"];
const originalDocument = globalThis.document;
let allocations, failContext;

beforeEach(() => {
  allocations = [];
  failContext = false;
  globalThis.document = { createElement(tag) {
    assert.equal(tag, "canvas");
    const canvas = { width: 0, height: 0, getContext: () => failContext ? null : {} };
    allocations.push(canvas);
    return canvas;
  } };
});
afterEach(() => { globalThis.document = originalDocument; });

test("save preparation updates metadata without replacing live canvases or histories", () => {
  const project = createCreativeProject({ type: "drawing" });
  const original = project.pages[0], doc = original.document;
  project.updatedAt = 0;
  const prepared = projectForSave(project, "  Renamed page  ");
  assert.equal(project.updatedAt, 0);
  assert.equal(original.name, "Page 1");
  assert.equal(prepared.pages[0].name, "Renamed page");
  assert.ok(prepared.updatedAt > 0);
  assert.equal(prepared.pages[0].document, doc);
  assert.equal(prepared.pages[0].document.canvases, doc.canvases);
  assert.equal(prepared.pages[0].document.undo, doc.undo);
  assert.equal(prepared.pages[0].objects, original.objects);
  assert.equal(projectForSave(project, " ").pages[0].name, original.name);
});

test("all five presets create schema-compatible projects with a blank first document", () => {
  assert.deepEqual(projectPresets.map((preset) => preset.label), ["Blank Drawing", "Manga Page", "Manga Chapter", "Webtoon", "Custom Canvas"]);
  for (const preset of projectPresets) {
    const before = allocations.length;
    const project = createCreativeProject({ type: preset.type });
    assert.deepEqual(Object.keys(project).sort(), ["id", "title", "chapter", "size", "direction", "pages", "activeId", "updatedAt", "recentColors"].sort());
    assert.deepEqual(project.recentColors, []);
    assert.deepEqual(project.size, { width: preset.width, height: preset.height });
    assert.equal(project.direction, preset.direction);
    assert.equal(project.pages.length, preset.pageCount);
    assert.equal(project.activeId, project.pages[0].id);
    assert.deepEqual(project.recentColors, []);
    assert.equal(allocations.length, before + 1);
    const doc = project.pages[0].document;
    assert.equal(doc.canvases.get(1), allocations.at(-1));
    assert.deepEqual(doc.size, project.size);
    assert.deepEqual(doc.background, { mode: "white", color: "#ffffff" });
    assert.equal(doc.layers[0].name, "Ink");
    assert.deepEqual(doc.undo, []);
    assert.deepEqual(doc.redo, []);
    assert.ok(Number.isFinite(project.updatedAt));
  }
});

test("chapters default to three pages and keep later pages lazy with independent objects", () => {
  const project = createCreativeProject({ type: "manga-chapter", title: "  First story  ", chapter: "  Chapter 1  ", direction: "ltr" });
  assert.equal(project.title, "First story");
  assert.equal(project.chapter, "Chapter 1");
  assert.equal(project.direction, "ltr");
  assert.equal(project.pages.length, 3);
  assert.equal(new Set(project.pages.map((page) => page.id)).size, 3);
  assert.deepEqual(project.pages.map((page) => page.name), ["Page 1", "Page 2", "Page 3"]);
  assert.equal(allocations.length, 1);
  for (const page of project.pages.slice(1)) assert.equal(page.document, undefined);
  project.pages[0].objects.panels.push({ id: "first-page-only" });
  assert.deepEqual(project.pages[1].objects.panels, []);
  assert.notEqual(project.pages[0].objects.ruler, project.pages[1].objects.ruler);
});

test("every type supports editable dimensions; only chapters use page count", () => {
  for (const preset of projectPresets) {
    const project = createCreativeProject({ type: preset.type, width: 32, height: 8192, pageCount: 2, title: " " });
    assert.deepEqual(project.size, { width: 32, height: 8192 });
    assert.equal(project.pages.length, preset.type === "manga-chapter" ? 2 : 1);
    assert.equal(project.title, "Untitled Project");
  }
});

test("invalid dimensions are rejected before any canvas allocation", () => {
  for (const [width, height] of [[31, 100], [100, 31], [0, 100], [-1, 100], [32.5, 100], [NaN, 100], [Infinity, 100], [8193, 32], [4001, 4000]]) {
    assert.throws(() => createCreativeProject({ type: "custom", width, height }));
    assert.equal(allocations.length, 0);
  }
});

test("invalid page counts and metadata are rejected before allocation", () => {
  for (const pageCount of [0, -1, 1.5, NaN, Infinity, 1001]) {
    assert.throws(() => createCreativeProject({ type: "manga-chapter", width: 32, height: 32, pageCount }), /Page count/);
  }
  assert.throws(() => createCreativeProject({ type: "unknown" }), /supported project type/);
  assert.throws(() => createCreativeProject({ type: "drawing", direction: "down" }), /reading direction/);
  assert.throws(() => createCreativeProject({ type: "drawing", title: "x".repeat(1001) }), /1000 characters/);
  assert.throws(() => createCreativeProject({ type: "drawing", chapter: "x".repeat(1001) }), /1000 characters/);
  assert.equal(allocations.length, 0);
});

test("memory guard includes eventual lazy page layers and a spare canvas", () => {
  assert.throws(() => createCreativeProject({ type: "manga-chapter", width: 1024, height: 1024, pageCount: 64 }), /memory budget/);
  assert.equal(allocations.length, 0);
  const project = createCreativeProject({ type: "manga-chapter", width: 1024, height: 1024, pageCount: 63 });
  assert.equal(project.pages.length, 63);
  assert.equal(allocations.length, 1);
  assert.equal(project.pages.filter((page) => page.document).length, 1);
  const small = createCreativeProject({ type: "manga-chapter", width: 32, height: 32, pageCount: 1000 });
  assert.equal(small.pages.length, 1000);
  assert.equal(allocations.length, 2);
});

test("canvas allocation errors reach the caller", () => {
  failContext = true;
  assert.throws(() => createCreativeProject({ type: "drawing" }), /Unable to allocate this page/);
});

test("legacy artwork preserves print settings and its original editable document without allocating or resizing", () => {
  const printSettings = { preset: "Manga Manuscript", unit: "mm", widthMm: 148, heightMm: 210, dpi: 350, bleedMm: 3, showGuides: true };
  const doc = { size: { width: 20, height: 30 }, layers: [{ id: 5, name: "Original" }], canvases: new Map([[5, { width: 20, height: 30 }]]), undo: ["history"], printSettings };
  const project = wrapLegacyArtwork(doc, "  Saved artwork  ");
  assert.equal(project.title, "Saved artwork");
  assert.equal(project.pages.length, 1);
  assert.equal(project.pages[0].document, doc);
  assert.equal(project.pages[0].document.printSettings, printSettings);
  assert.deepEqual(project.pages[0].document.printSettings, { preset: "Manga Manuscript", unit: "mm", widthMm: 148, heightMm: 210, dpi: 350, bleedMm: 3, showGuides: true });
  assert.deepEqual(project.size, doc.size);
  assert.notEqual(project.size, doc.size);
  assert.equal(project.activeId, project.pages[0].id);
  assert.equal(allocations.length, 0);
});
