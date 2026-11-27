export const MAX_RECENT_COLORS = 101;

const isHexColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

export function normalizeRecentColors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const colors: string[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!isHexColor(candidate)) continue;
    const color = candidate.toUpperCase();
    if (seen.has(color)) continue;
    seen.add(color);
    colors.push(color);
    if (colors.length === MAX_RECENT_COLORS) break;
  }
  return colors;
}

export function addRecentColor(colors: readonly string[], color: string): string[] {
  return normalizeRecentColors([color, ...colors]);
}

export function removeRecentColor(colors: readonly string[], color: string): string[] {
  const removed = color.toUpperCase();
  return normalizeRecentColors(colors).filter((candidate) => candidate !== removed);
}
