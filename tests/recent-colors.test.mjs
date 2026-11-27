import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/storage/recentColors.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("exports", source)(exports);
const { addRecentColor, normalizeRecentColors, removeRecentColor, MAX_RECENT_COLORS } = exports;

test("recent colors normalize valid hex values, deduplicate, and keep newest first", () => {
  assert.deepEqual(normalizeRecentColors(["#aabbcc", "#AABBCC", "blue", "#112233"]), ["#AABBCC", "#112233"]);
  assert.deepEqual(addRecentColor(["#112233", "#AABBCC"], "#112233"), ["#112233", "#AABBCC"]);
});

test("recent colors retain only the latest 101 unique hex values", () => {
  const colors = Array.from({ length: 110 }, (_, index) => `#${index.toString(16).padStart(6, "0")}`);
  const result = addRecentColor(colors.slice(1), colors[0]);
  assert.equal(result.length, MAX_RECENT_COLORS);
  assert.equal(result[0], colors[0].toUpperCase());
  assert.equal(result.at(-1), colors[100].toUpperCase());
  assert.equal(result.includes(colors[101].toUpperCase()), false);
});

test("deleting one recent color preserves the rest and does not change order", () => {
  const colors = ["#AABBCC", "#112233", "#445566"];
  assert.deepEqual(removeRecentColor(colors, "#112233"), ["#AABBCC", "#445566"]);
  assert.deepEqual(removeRecentColor(colors, "#FFFFFF"), colors);
  assert.deepEqual(removeRecentColor(colors, "#aabbcc"), ["#112233", "#445566"]);
});
