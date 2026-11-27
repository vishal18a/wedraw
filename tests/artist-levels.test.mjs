import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/settings/artistLevels.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
new Function("exports", source)(exports);
const { artistLevels, artistLevelAt, artistFeatures, canUseFeature, canUseTool, canUseBrush, canUseMangaMode, canUseRuler, readArtistLevel, writeArtistLevel, artistLevelStorageKey } = exports;

test("three discrete levels accept slider endpoints and reject invalid stored preferences", () => {
  assert.deepEqual([0, 1, 2].map(artistLevelAt), ["easy", "medium", "expert"]);
  assert.equal(artistLevelAt(-3), "easy"); assert.equal(artistLevelAt(20), "expert"); assert.equal(artistLevelAt(NaN), "easy");
  for (const value of [null, "", "EXPERT", "2", '{"level":"expert"}', "unknown"]) assert.equal(readArtistLevel({ getItem: () => value }), "easy");
  for (const level of artistLevels) assert.equal(readArtistLevel({ getItem: () => level }), level);
});
test("blocked storage remains usable and writes only the preference key", () => {
  assert.equal(readArtistLevel({ getItem() { throw new Error("blocked"); } }), "easy");
  assert.equal(writeArtistLevel({ setItem() { throw new Error("full"); } }, "expert"), false);
  const calls = [];
  assert.equal(writeArtistLevel({ setItem: (...args) => calls.push(args) }, "medium"), true);
  assert.deepEqual(calls, [[artistLevelStorageKey, "medium"]]);
});
test("permissions progressively reveal implemented capabilities without disabling basic drawing", () => {
  for (const feature of Object.keys(artistFeatures.easy)) {
    if (canUseFeature("easy", feature)) assert.equal(canUseFeature("medium", feature), true);
    if (canUseFeature("medium", feature)) assert.equal(canUseFeature("expert", feature), true);
  }
  for (const level of artistLevels) {
    for (const tool of ["pen", "eraser", "bucket"]) assert.equal(canUseTool(level, tool), true);
    assert.equal(canUseTool(level, "liquify"), level !== "easy");
    for (const mode of ["ink", "bubble"]) assert.equal(canUseMangaMode(level, mode), true);
    assert.equal(canUseMangaMode(level, "rectangle"), level === "expert");
    assert.equal(canUseMangaMode(level, "unimplemented-vector-tool"), false);
  }
  assert.equal(canUseTool("easy", "select"), false); assert.equal(canUseTool("medium", "select"), true);
  assert.equal(canUseFeature("easy", "advancedPanels"), false);
  assert.equal(canUseFeature("medium", "advancedPanels"), false);
  assert.equal(canUseFeature("expert", "advancedPanels"), true);
  assert.equal(canUseMangaMode("easy", "tone"), false); assert.equal(canUseMangaMode("medium", "tone"), true);
  assert.equal(canUseMangaMode("easy", "polygon"), false); assert.equal(canUseMangaMode("medium", "polygon"), false); assert.equal(canUseMangaMode("expert", "polygon"), true);
});
test("input guards forbid hidden brushes, rulers and advanced controls", () => {
  for (const type of ["g-pen", "texture", "screentone"]) assert.equal(canUseBrush("easy", type), false);
  assert.equal(canUseBrush("easy", "pencil"), true); assert.equal(canUseBrush("easy", "airbrush"), true); assert.equal(canUseBrush("medium", "g-pen"), true);
  for (const kind of ["straight", "parallel", "symmetry", "perspective"]) assert.equal(canUseRuler("easy", kind), false);
  assert.equal(canUseRuler("medium", "perspective"), true);
  assert.equal(canUseRuler("medium", "symmetry"), false); assert.equal(canUseRuler("expert", "symmetry"), true);
  for (const capability of ["advancedBrush", "advancedLayers", "advancedTones", "professionalExport"]) {
    assert.equal(canUseFeature("medium", capability), false); assert.equal(canUseFeature("expert", capability), true);
  }
});
