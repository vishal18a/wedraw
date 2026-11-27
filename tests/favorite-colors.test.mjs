import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const exports = {};
const source = ts.transpileModule(fs.readFileSync(new URL("../app/lib/storage/favoriteColors.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function("exports", source)(exports);
const { addFavoriteColor, normalizeFavoriteColors, removeFavoriteColor, FAVORITE_COLORS_STORAGE_KEY, saveFavoriteColors, getFavoriteColorsSnapshot, subscribeFavoriteColors } = exports;

test("favorite colors validate HEX values, normalize case, and deduplicate", () => {
  assert.deepEqual(normalizeFavoriteColors(["#aabbcc", "#AABBCC", "blue", "#112233"]), ["#AABBCC", "#112233"]);
  assert.deepEqual(addFavoriteColor(["#112233", "#AABBCC"], "#112233"), ["#112233", "#AABBCC"]);
  assert.equal(FAVORITE_COLORS_STORAGE_KEY, "manga-studio-favorite-colors");
});

test("removing a favorite leaves other favorites unchanged", () => {
  const colors = ["#AABBCC", "#112233", "#445566"];
  assert.deepEqual(removeFavoriteColor(colors, "#112233"), ["#AABBCC", "#445566"]);
  assert.deepEqual(removeFavoriteColor(colors, "#FFFFFF"), colors);
  assert.deepEqual(removeFavoriteColor(colors, "#aabbcc"), ["#112233", "#445566"]);
});

test("saving favorites persists only unique valid HEX colors in global storage", () => {
  const previousWindow = globalThis.window;
  const values = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  try {
    saveFavoriteColors(["#aabbcc", "#AABBCC", "not-a-color"]);
    assert.deepEqual(getFavoriteColorsSnapshot().colors, ["#AABBCC"]);
    assert.equal(values.get(FAVORITE_COLORS_STORAGE_KEY), JSON.stringify(["#AABBCC"]));
    const unsubscribe = subscribeFavoriteColors(() => {});
    assert.deepEqual(getFavoriteColorsSnapshot().colors, ["#AABBCC"]);
    unsubscribe();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
