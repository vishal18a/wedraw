import { validateDimensions } from "../canvas/canvasDocument";
import type { EditorDocument } from "../canvas/editorDocument";
import { blankMangaDocument, mangaBytes, MANGA_MEMORY_LIMIT, newMangaPage, type MangaProject } from "../manga/manga";

export const projectPresets = [
  { type: "drawing", label: "Blank Drawing", width: 1000, height: 1000, direction: "ltr", pageCount: 1 },
  { type: "manga-page", label: "Manga Page", width: 1600, height: 2400, direction: "rtl", pageCount: 1 },
  { type: "manga-chapter", label: "Manga Chapter", width: 1600, height: 2400, direction: "rtl", pageCount: 3 },
  { type: "webtoon", label: "Webtoon", width: 800, height: 4096, direction: "ltr", pageCount: 1 },
  { type: "custom", label: "Custom Canvas", width: 1920, height: 1080, direction: "ltr", pageCount: 1 },
] as const;

export type CreativeProjectType = typeof projectPresets[number]["type"];
export type CreativeProjectInput = {
  type: CreativeProjectType;
  title?: string;
  chapter?: string;
  direction?: MangaProject["direction"];
  width?: number;
  height?: number;
  pageCount?: number;
};

/** Called only by an explicit save/navigation event, never during rendering. */
export function projectForSave(project: MangaProject, pageName: string): MangaProject {
  const name = pageName.trim();
  return { ...project, updatedAt: Date.now(), pages: project.pages.map((page) => page.id === project.activeId && name ? { ...page, name } : page) };
}

export function createCreativeProject(input: CreativeProjectInput): MangaProject {
  const preset = projectPresets.find((item) => item.type === input.type);
  if (!preset) throw new Error("Choose a supported project type.");
  const size = { width: input.width ?? preset.width, height: input.height ?? preset.height };
  const dimensionError = validateDimensions(size.width, size.height);
  if (dimensionError) throw new Error(dimensionError);
  if (size.width < 32 || size.height < 32) throw new Error("Each edge must be at least 32px.");
  const pageCount = input.type === "manga-chapter" ? input.pageCount ?? preset.pageCount : 1;
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 1000) {
    throw new Error("Page count must be a whole number from 1 to 1000.");
  }
  // Lazy pages allocate nothing now. Reserve their eventual first layers and one
  // extra page for editing/decoding so the chapter can fit the project budget.
  if (size.width * size.height * 4 * (pageCount + 1) > MANGA_MEMORY_LIMIT) {
    throw new Error("These pages exceed the 256 MiB project memory budget. Use fewer pages or smaller dimensions.");
  }
  const title = input.title?.trim() || "Untitled Project";
  const chapter = input.chapter?.trim() || "";
  if (title.length > 1000 || chapter.length > 1000) throw new Error("Title and chapter must be 1000 characters or fewer.");
  const direction = input.direction ?? preset.direction;
  if (direction !== "rtl" && direction !== "ltr") throw new Error("Choose a supported reading direction.");

  const pages = Array.from({ length: pageCount }, (_, index) => newMangaPage(size, `Page ${index + 1}`));
  pages[0].document = blankMangaDocument(size);
  return { id: crypto.randomUUID(), title, chapter, size, direction, pages, activeId: pages[0].id, updatedAt: Date.now(), recentColors: [] };
}

/** Keep the original editable document, including its layers and artwork. */
export function wrapLegacyArtwork(doc: EditorDocument, name: string): MangaProject {
  const error = validateDimensions(doc.size.width, doc.size.height);
  if (error) throw new Error(error);
  const page = newMangaPage(doc.size, "Page 1");
  page.document = doc;
  const project: MangaProject = {
    id: crypto.randomUUID(), title: name.trim().slice(0, 1000) || "Untitled Project", chapter: "",
    size: { ...doc.size }, direction: "ltr", pages: [page], activeId: page.id, updatedAt: Date.now(), recentColors: [],
  };
  if (mangaBytes(project) + doc.size.width * doc.size.height * 4 > MANGA_MEMORY_LIMIT) {
    throw new Error("This artwork exceeds the project memory budget.");
  }
  return project;
}
