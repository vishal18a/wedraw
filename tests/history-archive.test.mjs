import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const modules = {};
for (const [moduleId, file] of [
  ["./drawingHistory", "history/drawingHistory"],
  ["./historyArchive", "history/historyArchive"],
]) {
  const source = ts.transpileModule(fs.readFileSync(new URL(`../app/lib/${file}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", source)(exports, (id) => modules[id]);
  modules[moduleId] = exports;
}
const { HistoryArchive } = modules["./historyArchive"];
class MemoryStorage {
  records = new Map();
  async put(key, value) { this.records.set(key, structuredClone(value)); }
  async get(key) { return structuredClone(this.records.get(key)); }
  async delete(key) { this.records.delete(key); }
}
const snapshot = (value) => ({
  activeLayerId: 1, background: { mode: "white", color: "#ffffff" }, selection: null,
  layers: [{ id: 1, name: `Step ${value}`, opacity: 1, blendMode: "normal", alphaLock: false, clipping: false,
    image: { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(value % 256) } }],
});

test("retains 250 actions across cache eviction and restores the oldest stored pixels", async () => {
  const storage = new MemoryStorage(), archive = new HistoryArchive(storage), undo = [];
  for (let i = 0; i < 250; i++) {
    const entry = snapshot(i); undo.push(entry);
    await archive.persist(entry); archive.trim(undo, 800);
  }
  assert.equal(undo.length, 250);
  assert.equal(undo[0].archived, true);
  assert.equal(undo.reduce((bytes, entry) => bytes + entry.layers.reduce((n, layer) => n + layer.image.data.byteLength, 0), 0), 800);
  for (let i = 249; i >= 0; i--) {
    const restored = await archive.read(undo[i]);
    assert.equal(restored.layers[0].name, `Step ${i}`);
    assert.ok(restored.layers[0].image.data.every((byte) => byte === i % 256));
  }
});

test("editable manga objects survive the same archived history step as drawing pixels", async () => {
  const archive = new HistoryArchive(new MemoryStorage()), entry = snapshot(29);
  entry.mangaObjects = { panels: [], tones: [], bubbles: [{ id: "bubble", text: "Editable dialogue", x: 12, y: 24, width: 100, height: 60 }], ruler: { kind: "perspective", origin: { x: 50, y: 50 }, angle: 0, visible: true }, clipPanelId: null };
  const expected = structuredClone(entry.mangaObjects);
  await archive.persist(entry); archive.trim([entry], 0);
  assert.equal(entry.archived, true);
  const restored = await archive.read(entry);
  assert.deepEqual(restored.mangaObjects, expected);
  assert.ok(restored.layers[0].image.data.every((value) => value === 29));
  restored.mangaObjects.bubbles[0].text = "Changed after restore";
  assert.deepEqual((await archive.read(entry)).mangaObjects, expected);
});

test("pending and failed writes never release the only copy of artwork", async () => {
  const storage = new MemoryStorage();
  let finish;
  storage.put = () => new Promise((resolve) => { finish = resolve; });
  const archive = new HistoryArchive(storage), entry = snapshot(42);
  const pending = archive.persist(entry);
  assert.equal(archive.trim([entry], 0), 400);
  assert.equal(entry.layers.length, 1);
  finish(); await pending;
  const failedStorage = new MemoryStorage();
  failedStorage.put = async () => { throw Error("Quota exceeded"); };
  const failed = new HistoryArchive(failedStorage), intact = snapshot(43);
  await assert.rejects(failed.persist(intact), /Quota/);
  assert.equal(failed.trim([intact], 0), 400);
  assert.equal((await failed.read(intact)).layers[0].image.data[0], 43);
});

test("a read in flight keeps its pixels even if the resident wrapper is evicted", async () => {
  const archive = new HistoryArchive(new MemoryStorage()), entry = snapshot(77);
  await archive.persist(entry);
  const reading = archive.read(entry);
  archive.trim([entry], 0);
  assert.equal(entry.layers.length, 0);
  assert.equal((await reading).layers[0].image.data[0], 77);
});

test("storage read failures leave the source history handle available for retry", async () => {
  const storage = new MemoryStorage(), archive = new HistoryArchive(storage), entry = snapshot(99), undo = [entry];
  await archive.persist(entry); archive.trim(undo, 0);
  const originalGet = storage.get.bind(storage);
  storage.get = async () => { throw Error("Read unavailable"); };
  await assert.rejects(archive.read(undo.at(-1)), /Read unavailable/);
  assert.equal(undo.length, 1);
  storage.get = originalGet;
  assert.equal((await archive.read(undo.at(-1))).layers[0].image.data[0], 99);
});

test("discarding a redo branch deletes only its own archive records", async () => {
  const storage = new MemoryStorage(), archive = new HistoryArchive(storage);
  const retained = snapshot(1), abandoned = snapshot(2);
  await Promise.all([archive.persist(retained), archive.persist(abandoned)]);
  await archive.discard(abandoned);
  assert.equal(storage.records.size, 1);
  archive.trim([retained], 0);
  assert.equal((await archive.read(retained)).layers[0].image.data[0], 1);
});
