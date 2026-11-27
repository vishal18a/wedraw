export const FAVORITE_COLORS_STORAGE_KEY = "manga-studio-favorite-colors";

export type FavoriteColorsSnapshot = { colors: string[]; error: string };
const emptySnapshot: FavoriteColorsSnapshot = { colors: [], error: "" };
let snapshot: FavoriteColorsSnapshot | null = null;
const listeners = new Set<() => void>();

const isHexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

export function normalizeFavoriteColors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const colors: string[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!isHexColor(candidate)) continue;
    const color = candidate.toUpperCase();
    if (seen.has(color)) continue;
    seen.add(color);
    colors.push(color);
  }
  return colors;
}

export function addFavoriteColor(colors: readonly string[], color: string): string[] {
  return normalizeFavoriteColors([color, ...colors]);
}

export function removeFavoriteColor(colors: readonly string[], color: string): string[] {
  const removed = color.toUpperCase();
  return normalizeFavoriteColors(colors).filter((candidate) => candidate !== removed);
}

function readFavoriteColors(): FavoriteColorsSnapshot {
  try {
    const saved = window.localStorage.getItem(FAVORITE_COLORS_STORAGE_KEY);
    return { colors: saved ? normalizeFavoriteColors(JSON.parse(saved)) : [], error: "" };
  } catch {
    return { colors: [], error: "Favorite colors could not be loaded from this browser." };
  }
}

export function getFavoriteColorsSnapshot(): FavoriteColorsSnapshot {
  if (typeof window === "undefined") return emptySnapshot;
  snapshot ??= readFavoriteColors();
  return snapshot;
}

export function getServerFavoriteColorsSnapshot(): FavoriteColorsSnapshot {
  return emptySnapshot;
}

export function subscribeFavoriteColors(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== FAVORITE_COLORS_STORAGE_KEY && event.key !== null) return;
    snapshot = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  snapshot = null;
  listener();
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveFavoriteColors(colors: readonly string[]): void {
  const normalized = normalizeFavoriteColors(colors);
  let error = "";
  try {
    window.localStorage.setItem(FAVORITE_COLORS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    error = "Favorite colors could not be saved in this browser.";
  }
  snapshot = { colors: normalized, error };
  listeners.forEach((listener) => listener());
}
