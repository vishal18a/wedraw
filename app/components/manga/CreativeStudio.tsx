"use client";

import Image from "next/image";
import { faDownload, faTrash } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useRef, useState } from "react";
import DrawingEditor from "../drawing/DrawingEditor";
import HomeScreen from "../project/HomeScreen";
import NewProjectModal from "../project/NewProjectModal";
import StudioDialog from "../project/StudioDialog";
import GalleryModal from "../project/GalleryModal";
import MangaOverlay, { type MangaMode, type ObjectSelection } from "./MangaOverlay";
import MangaInspector, { mangaControl as baseControl } from "./MangaInspector";
import { useArtistLevel } from "../artist/ArtistLevelContext";
import { artistFeatures, canUseMangaMode } from "../../lib/settings/artistLevels";
import type { EditorAPI, EditorDocument } from "../../lib/canvas/editorDocument";
import { blankMangaDocument, cloneMangaDocument, MANGA_MEMORY_LIMIT, newMangaPage, type BubbleKind, type MangaObjects, type MangaPage, type MangaProject } from "../../lib/manga/manga";
import { drawMangaObjects } from "../../lib/manga/mangaRender";
import { downloadBlob, exportFinishedManga, exportMangaPNG, exportMangaImages, exportMangaPDF } from "../../lib/manga/mangaExport";
import { deleteMangaProject, generateMangaProjectThumbnail, listMangaProjects, openMangaProject, saveMangaProject, updateMangaProjectRecentColors, type MangaProjectEntry } from "../../lib/manga/mangaStorage";
import { renderFrame } from "../../lib/animation/animation";
import { projectForSave, wrapLegacyArtwork } from "../../lib/storage/creativeProject";
import { normalizeRecentColors } from "../../lib/storage/recentColors";

type ProjectEntry = MangaProjectEntry;
const message = (error: unknown) => error instanceof Error ? error.message : "The operation could not be completed.";
function retainedBytes(projects: MangaProject[], live?: EditorDocument) {
  const canvases = new Set<HTMLCanvasElement>(), documents = new Set<EditorDocument>();
  for (const p of projects) for (const page of p.pages) if (page.document) documents.add(page.document);
  if (live) documents.add(live);
  let history = 0;
  const snapshots = new Set<EditorDocument["undo"][number]>();
  for (const doc of documents) {
    for (const c of doc.canvases.values()) canvases.add(c);
    for (const entry of [...doc.undo, ...doc.redo]) if (!snapshots.has(entry)) { snapshots.add(entry); history += entry.layers.reduce((n, l) => n + l.image.data.byteLength, 0); }
  }
  return [...canvases].reduce((n, c) => n + c.width * c.height * 4, history);
}
function PageThumbnail({ page, project, api, live }: { page: MangaPage; project: MangaProject; api: React.RefObject<EditorAPI | null>; live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const update = () => {
      const canvas = ref.current; if (!canvas) return;
      const doc = live ? api.current?.peek() : page.document;
      renderFrame({ id: 1, hold: 1, document: doc }, project.size, canvas);
      const ctx = canvas.getContext("2d");
      if (ctx) { ctx.save(); ctx.scale(canvas.width / project.size.width, canvas.height / project.size.height); drawMangaObjects(ctx, page.objects, project.size, false); ctx.restore(); }
    };
    update(); const timer = live ? window.setInterval(update, 600) : undefined;
    return () => { if (timer !== undefined) clearInterval(timer); };
  }, [page, project.size, api, live]);
  const scale = Math.min(64 / project.size.width, 64 / project.size.height);
  return <canvas ref={ref} width={Math.max(1, Math.round(project.size.width * scale))} height={Math.max(1, Math.round(project.size.height * scale))} className="mx-auto h-16 max-w-16 object-contain" aria-hidden="true" />;
}

function SavedProjectThumbnail({ entry, unavailable }: { entry: ProjectEntry; unavailable?: string }) {
  const [dataUrl, setDataUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!entry.thumbnail) return;
    let cancelled = false;
    const reader = new FileReader();
    reader.onload = () => {
      if (cancelled || typeof reader.result !== "string") return;
      setDataUrl(reader.result);
      setFailed(false);
    };
    reader.onerror = () => { if (!cancelled) setFailed(true); };
    reader.readAsDataURL(entry.thumbnail);
    return () => { cancelled = true; reader.abort(); };
  }, [entry.thumbnail]);
  return <div className="mb-3 flex h-36 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-900/80 [background-image:conic-gradient(#ffffff0a_25%,transparent_0_50%,#ffffff0a_0_75%,transparent_0)] [background-size:16px_16px]">
    {dataUrl && !failed
      ? <Image src={dataUrl} width={320} height={320} unoptimized alt={`Preview of ${entry.title}`} className="h-full w-full object-contain" />
      : <span className="px-3 text-center text-xs text-zinc-500" title={unavailable}>{unavailable ? "Preview unavailable" : "Artwork preview"}</span>}
  </div>;
}

export default function CreativeStudio() {
  const { level, beforeChange } = useArtistLevel();
  const features = artistFeatures[level];
  const control = `${baseControl} ${!features.objectEditing ? "min-h-11 text-sm" : ""}`;
  const api = useRef<EditorAPI | null>(null);
  const current = useRef<MangaProject | null>(null);
  const [project, setProject] = useState<MangaProject | null>(null);
  const past = useRef<MangaProject[]>([]), future = useRef<MangaProject[]>([]);
  const [revision, setRevision] = useState(0);
  const [layoutHistory, setLayoutHistory] = useState({ undo: 0, redo: 0 });
  const [home, setHome] = useState(true);
  const [creating, setCreating] = useState(false), [projectsOpen, setProjectsOpen] = useState(false), [legacyGallery, setLegacyGallery] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false), [exportsOpen, setExportsOpen] = useState(false);
  const [navigationError, setNavigationError] = useState("");
  const operation = useRef(false);
  const active = !home && !creating && !projectsOpen && !legacyGallery && !pagesOpen && !exportsOpen && !navigationError;
  const [error, setError] = useState(""), [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false), [inspector, setInspector] = useState(false);
  const [mode, setMode] = useState<MangaMode>("ink");
  const effectiveMode = canUseMangaMode(level, mode) ? mode : "ink";
  const [bubbleKind, setBubbleKind] = useState<BubbleKind>("oval");
  const [selected, setSelected] = useState<ObjectSelection>(null);
  const [includeGuides, setIncludeGuides] = useState(false);
  const [entries, setEntries] = useState<ProjectEntry[]>([]);
  const previewRequests = useRef(new Set<string>());
  const [previewUnavailable, setPreviewUnavailable] = useState<Record<string, string>>({});
  const [dragged, setDragged] = useState<string | null>(null);
  const [pageName, setPageName] = useState("");
  const [selectedExports, setSelectedExports] = useState<string[]>([]);
  const effectiveGuides = features.professionalExport && includeGuides;
  const effectiveExports = features.professionalExport ? selectedExports : [];
  const effectiveSelection = selected && (selected.kind === "panels" ? features.advancedPanels : features.objectEditing || selected.kind === "bubbles") ? selected : null;

  useEffect(() => beforeChange((next) => {
    const panelSelectionWillBeLocked = !artistFeatures[next].advancedPanels && selected?.kind === "panels";
    if (!canUseMangaMode(next, mode) || panelSelectionWillBeLocked) {
      setMode("ink");
      setInspector(false);
    }
    if (!artistFeatures[next].advancedPanels && selected?.kind === "panels") setSelected(null);
  }), [beforeChange, mode, selected?.kind]);

  const apply = (p: MangaProject) => { current.current = p; setProject(p); setPageName(p.pages.find((page) => page.id === p.activeId)!.name); setRevision((n) => n + 1); setLayoutHistory({ undo: past.current.length, redo: future.current.length }); setSelectedExports((ids) => ids.filter((id) => p.pages.some((page) => page.id === id))); };
  const capture = (): MangaProject | null => {
    const p = current.current; if (!p) return null;
    if (api.current?.busy?.()) throw new Error("Wait for drawing history to finish restoring.");
    const doc = api.current?.capture();
    if (doc) for (const state of [p, ...past.current, ...future.current]) for (const page of state.pages) if (page.id === p.activeId) page.document = doc;
    return p;
  };
  const updateRecentColors = (projectId: string, colors: string[]) => {
    const p = current.current;
    if (!p || p.id !== projectId) return;
    const recentColors = normalizeRecentColors(colors);
    if (p.recentColors?.length === recentColors.length && p.recentColors.every((color, index) => color === recentColors[index])) return;
    const next = { ...p, recentColors };
    current.current = next;
    setProject(next);
    setStatus("Unsaved changes");
    void updateMangaProjectRecentColors(projectId, recentColors).catch((cause: unknown) => {
      setError(`Recent colors for "${p.title}" could not be saved: ${message(cause)}`);
    });
  };
  const canAllocate = (bytes: number) => {
    const p = current.current; if (!p) return true;
    return retainedBytes([p, ...past.current, ...future.current], api.current?.peek()) + bytes <= MANGA_MEMORY_LIMIT;
  };
  const change = (transform: (p: MangaProject) => MangaProject) => {
    try {
      const p = capture(); if (!p || busy) return;
      const next = transform(p); if (next === p) return;
      const page = next.pages.find((item) => item.id === next.activeId)!;
      if (!page.document) {
        if (!canAllocate(next.size.width * next.size.height * 4)) throw new Error("Project memory limit reached. Save and reopen to release undo history, or use smaller pages.");
        page.document = blankMangaDocument(next.size);
      }
      if (retainedBytes([p, next, ...past.current, ...future.current]) > MANGA_MEMORY_LIMIT) throw new Error("Project memory limit reached. Save and reopen to release undo history.");
      past.current.push({ ...p, pages: p.pages.map((item) => ({ ...item })) });
      if (past.current.length > 40) past.current.shift(); future.current = [];
      if (next.activeId !== p.activeId) { api.current?.load(page.document); setSelected(null); }
      apply(next); setStatus("Unsaved changes"); setError("");
    } catch (e) { setError(message(e)); }
  };
  const switchPage = (id: string) => {
    try {
      const p = capture(); if (!p || id === p.activeId || busy) return;
      const page = p.pages.find((item) => item.id === id)!;
      if (!page.document) {
        if (!canAllocate(p.size.width * p.size.height * 4)) throw new Error("Not enough project memory to open this page. Save and reopen to release history.");
        page.document = blankMangaDocument(p.size);
      }
      api.current?.load(page.document); apply({ ...p, activeId: id }); setSelected(null); setMode("ink"); setError("");
    } catch (e) { setError(message(e)); }
  };
  const undoLayout = (redo = false) => {
    try {
      const p = capture(); if (!p) return;
      const source = redo ? future.current : past.current, destination = redo ? past.current : future.current;
      const next = source.at(-1); if (!next) return;
      const page = next.pages.find((item) => item.id === next.activeId)!;
      api.current?.load(page.document!); source.pop(); destination.push({ ...p, pages: p.pages.map((item) => ({ ...item })) });
      apply({ ...next, recentColors: p.recentColors ?? [] }); setSelected(null); setStatus("Unsaved changes"); setError("");
    } catch (e) { setError(message(e)); }
  };
  // Objects and ink use the SAME page Undo/Redo stack, without flattening text.
  const restoreObjects = (objects: MangaObjects) => {
    const p = current.current; if (!p) return;
    apply({ ...p, pages: p.pages.map((page) => page.id === p.activeId ? { ...page, objects } : page) });
    setSelected(null); setStatus("Unsaved changes");
  };
  const updateObjects = (objects: MangaObjects) => {
    try {
      if (busy || !current.current) return;
      api.current?.recordHistory?.();
      restoreObjects(objects);
    } catch (e) { setError(message(e)); }
  };
  const openInspector = () => { api.current?.dismissPanels?.(); setInspector(true); };
  const refreshEntries = async () => { try { setEntries(await listMangaProjects()); } catch (e) { setError(message(e)); } };
  const deleteProject = async (entry: ProjectEntry) => {
    if (operation.current || !window.confirm(`Permanently delete "${entry.title}" from this browser?`)) return;
    operation.current = true; setBusy(true); setError("");
    try {
      await deleteMangaProject(entry.id);
      setEntries((items) => items.filter((item) => item.id !== entry.id));
      setPreviewUnavailable((items) => {
        const next = { ...items };
        delete next[entry.id];
        return next;
      });
      previewRequests.current.delete(entry.id);
      if (current.current?.id === entry.id) setStatus("Saved project deleted. The open copy remains available in this tab.");
    } catch (e) { setError(message(e)); } finally { operation.current = false; setBusy(false); }
  };
  const downloadArtwork = async (entry: ProjectEntry) => {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError("");
    try {
      const project = await openMangaProject(entry.id);
      const name = `${entry.title}-${entry.chapter}`.replace(/[^\p{L}\p{N}_-]/gu, "_").slice(0, 100) || "manga-project";
      try {
        const artwork = await exportFinishedManga(project);
        downloadBlob(artwork, `${name}${project.pages.length === 1 ? ".png" : "-pages.zip"}`);
      } finally {
        for (const page of project.pages) {
          for (const canvas of page.document?.canvases.values() ?? []) canvas.width = canvas.height = 0;
        }
      }
    } catch (e) { setError(message(e)); } finally { operation.current = false; setBusy(false); }
  };
  const openProject = async (id: string) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    try {
      const p = await openMangaProject(id);
      const page = p.pages.find((item) => item.id === p.activeId)!;
      page.document ??= blankMangaDocument(p.size);
      past.current = []; future.current = []; setMode("ink"); apply(p); setError(""); setStatus("Project opened"); setProjectsOpen(false); setHome(false);
    } catch (e) { setError(message(e)); } finally { operation.current = false; setBusy(false); }
  };
  useEffect(() => { let cancelled = false; listMangaProjects().then((list) => { if (!cancelled) setEntries(list); }).catch((e: unknown) => { if (!cancelled) setError(message(e)); }); return () => { cancelled = true; }; }, []);
  useEffect(() => {
    for (const entry of entries) {
      if (entry.thumbnail || previewRequests.current.has(entry.id)) continue;
      previewRequests.current.add(entry.id);
      void generateMangaProjectThumbnail(entry.id).then((thumbnail) => {
        if (thumbnail) setEntries((currentEntries) => currentEntries.map((currentEntry) => currentEntry.id === entry.id ? { ...currentEntry, thumbnail } : currentEntry));
        else setPreviewUnavailable((current) => ({ ...current, [entry.id]: "This saved project has no allocated cover artwork." }));
      }).catch((cause: unknown) => {
        setPreviewUnavailable((current) => ({ ...current, [entry.id]: message(cause) }));
      });
    }
  }, [entries]);
  const projectId = project?.id;
  useEffect(() => { const p = current.current; if (p) { const page = p.pages.find((item) => item.id === p.activeId)!; if (page.document) api.current?.load(page.document); } }, [projectId]);
  useEffect(() => {
    if (!projectId) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [projectId]);

  const saveProject = async () => {
    const p = capture();
    if (!p) throw new Error("The project is not ready to save yet.");
    if (!api.current?.peek()) throw new Error("Wait for your canvas to finish loading.");
    // Commit the page name even if Home was pressed before an input blur.
    const next = projectForSave(p, pageName);
    await saveMangaProject(next);
    // Saving never reloads the editor or replaces its live history/canvases.
    apply(next); setStatus("Saved locally"); setError("");
  };
  const save = async (goHome = false) => {
    if (operation.current) return;
    operation.current = true; setBusy(true); setError("");
    try {
      await saveProject();
      if (goHome) { api.current?.dismissPanels?.(); setInspector(false); setHome(true); }
    } catch (e) {
      if (goHome) setNavigationError(message(e)); else setError(message(e));
    } finally { operation.current = false; setBusy(false); }
  };
  const openHomePanel = async (panel: "new" | "projects" | "gallery") => {
    if (operation.current) return;
    // Also protects a retained, unsaved document after choosing Leave on a
    // failed Home save. It cannot be replaced by a new/opened project silently.
    operation.current = true; setBusy(true);
    try {
      if (current.current) await saveProject();
      setError("");
      if (panel === "new") setCreating(true);
      if (panel === "projects") { await refreshEntries(); setProjectsOpen(true); }
      if (panel === "gallery") setLegacyGallery(true);
    } catch (e) { setError(`Your retained project could not be saved: ${message(e)} Resume it before opening another project.`); }
    finally { operation.current = false; setBusy(false); }
  };

  const download = async (kind: "png" | "images" | "pdf") => {
    try {
      const p = capture(); if (!p) return;
      setBusy(true); setError(""); setStatus("Preparing export…");
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const subset = { ...p, pages: effectiveExports.length ? p.pages.filter((page) => effectiveExports.includes(page.id)) : p.pages };
      const blob = kind === "png" ? await exportMangaPNG(p.pages.find((page) => page.id === p.activeId)!, p.size, effectiveGuides) : kind === "images" ? await exportMangaImages(subset, effectiveGuides) : await exportMangaPDF(subset, effectiveGuides);
      const name = `${p.title}-${p.chapter}`.replace(/[^\p{L}\p{N}_-]/gu, "_").slice(0, 100);
      downloadBlob(blob, `${name}${kind === "png" ? `-page-${p.pages.findIndex((page) => page.id === p.activeId) + 1}.png` : kind === "pdf" ? ".pdf" : ".zip"}`);
      setStatus("Export ready");
    } catch (e) { setError(message(e)); setStatus(""); } finally { setBusy(false); }
  };

  const page = project?.pages.find((item) => item.id === project.activeId);
  const index = project && page ? project.pages.indexOf(page) : 0;
  const duplicateObject = () => {
    if (!selected || !page || !project) return;
    const objects = structuredClone(page.objects), source = objects[selected.kind].find((item) => item.id === selected.id); if (!source) return;
    const copy = { ...source, id: crypto.randomUUID(), x: Math.min(project.size.width - source.width, source.x + 12), y: Math.min(project.size.height - source.height, source.y + 12) };
    if (selected.kind === "panels") objects.panels.push(copy as MangaObjects["panels"][number]);
    else if (selected.kind === "bubbles") objects.bubbles.push(copy as MangaObjects["bubbles"][number]);
    else objects.tones.push(copy as MangaObjects["tones"][number]);
    updateObjects(objects); setSelected({ ...selected, id: copy.id });
  };
  return <>
    {home && <HomeScreen onNewProject={() => void openHomePanel("new")} onOpenProjects={() => void openHomePanel("projects")} onOpenGallery={() => void openHomePanel("gallery")} onResume={project ? () => { setHome(false); setError(""); } : undefined} />}
    {creating && <NewProjectModal onClose={() => setCreating(false)} onCreate={(p) => { past.current = []; future.current = []; setSelected(null); setSelectedExports([]); setMode("ink"); setInspector(false); apply(p); setCreating(false); setHome(false); setStatus("New project — not saved yet"); setError(""); }} />}
    {projectsOpen && <StudioDialog title="Saved Projects" busy={busy} onClose={() => setProjectsOpen(false)}>
      <p className="mb-4 text-sm text-zinc-400">Drawing and manga projects saved in this browser. Older manga projects open here unchanged.</p>
      <button type="button" className={control} disabled={busy} onClick={() => void refreshEntries()}>Refresh</button>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {!entries.length && <p>No saved projects yet.</p>}
        {entries.map((entry) => <article key={entry.id} className="relative rounded-2xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-violet-400/40 hover:bg-violet-400/5">
          <button type="button" aria-label={`Open ${entry.title}`} disabled={busy} className="block w-full text-left focus-visible:outline-2 focus-visible:outline-violet-400 disabled:opacity-50" onClick={() => void openProject(entry.id)}>
            <SavedProjectThumbnail entry={entry} unavailable={previewUnavailable[entry.id]} />
            <span className="block truncate pr-12 font-semibold text-violet-200">{entry.title}</span>
            {entry.chapter && <span className="block truncate pr-12 text-xs text-zinc-400">{entry.chapter}</span>}
            <span className="mt-1 block pr-12 text-xs text-zinc-300">{entry.pageCount} {entry.pageCount === 1 ? "page" : "pages"}</span>
            {entry.updatedAt > 0 && <span className="mt-1 block pr-12 text-[10px] text-zinc-500">Updated {new Date(entry.updatedAt).toLocaleDateString()}</span>}
          </button>
          <button type="button" aria-label={`Delete saved project ${entry.title}`} title={`Delete ${entry.title}`} disabled={busy} onClick={() => void deleteProject(entry)} className="absolute right-5 top-5 flex h-10 w-10 items-center justify-center rounded-xl border border-rose-400/40 bg-zinc-950/90 text-rose-300 shadow-lg transition hover:bg-rose-500/20 hover:text-rose-200 focus-visible:outline-2 focus-visible:outline-rose-300 disabled:opacity-50">
            <FontAwesomeIcon icon={faTrash} aria-hidden="true" className="text-xs" />
          </button>
          <button type="button" aria-label={`Download finished artwork ${entry.title}`} title="Download finished image(s)" disabled={busy} onClick={() => void downloadArtwork(entry)} className="absolute bottom-5 right-5 flex h-10 w-10 items-center justify-center rounded-xl border border-violet-400/40 bg-zinc-950/90 text-violet-200 shadow-lg transition hover:bg-violet-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-300 disabled:opacity-50">
            <FontAwesomeIcon icon={faDownload} aria-hidden="true" className="text-xs" />
          </button>
        </article>)}
      </div>
      {error && <p role="alert" className="mt-4 text-rose-300">{error}</p>}
    </StudioDialog>}
    {legacyGallery && <GalleryModal mode="browse" canSave={false} currentName="" getDocument={() => undefined} onSaved={() => {}} onClose={() => setLegacyGallery(false)} onOpen={(doc, entry) => {
      const opened = wrapLegacyArtwork(doc, entry.name);
      past.current = []; future.current = []; setSelected(null); setSelectedExports([]); setMode("ink"); setInspector(false);
      apply(opened);
      setLegacyGallery(false); setHome(false); setStatus("Gallery artwork opened with editable layers. Original gallery save is unchanged."); setError("");
    }} />}
    {navigationError && <StudioDialog title="Project could not be saved" onClose={() => setNavigationError("")}><p role="alert" className="text-sm text-rose-200">{navigationError}</p><p className="mt-3 text-sm text-zinc-300">Your latest changes have not been saved. Leaving keeps your project in this tab, but refreshing or closing it may lose those changes. You can return with Resume Project.</p><div className="mt-5 flex flex-wrap gap-3"><button type="button" className={control} onClick={() => setNavigationError("")}>Cancel</button><button type="button" className={control} onClick={() => { setNavigationError(""); void save(true); }}>Retry Save</button><button type="button" className={control} onClick={() => { setNavigationError(""); api.current?.dismissPanels?.(); setInspector(false); setHome(true); setError("Latest changes are not saved. Resume your project to keep working."); }}>Leave</button></div></StudioDialog>}
    {home && error && !projectsOpen && <p role="alert" className="fixed top-4 left-4 right-4 z-40 rounded-2xl border border-rose-400/30 bg-zinc-950/95 p-4 text-sm text-rose-200">{error}<button type="button" className="ml-3" aria-label="Dismiss message" onClick={() => setError("")}>×</button></p>}
    {project && page && <div inert={home} aria-hidden={home} className={home ? "invisible pointer-events-none" : ""}>
    <DrawingEditor artistLevel={level} apiRef={api} active={active} readOnly={busy} controlsBottom={20} historyBudget={8 * 1024 * 1024} canAllocateLayer={canAllocate} onDocumentChange={() => setStatus("Unsaved changes")}
      projectId={project.id}
      recentColors={project.recentColors ?? []} onRecentColorsChange={(colors) => updateRecentColors(project.id, colors)}
      studioTools={{ manga: <>
        {([ ["ink", "Draw"], ["select", "Edit objects"], ["rectangle", "Rectangle panel"], ["polygon", "Polygon panel"], ["bubble", "Speech bubbles"], ["tone", "Screentone"] ] as const).filter(([value]) => canUseMangaMode(level, value)).map(([value, label]) => <button type="button" key={value} disabled={busy} aria-pressed={effectiveMode === value} className={`${control} w-full ${effectiveMode === value ? "border-violet-400 bg-violet-400/20" : ""}`} onClick={() => { api.current?.dismissPanels?.(); setMode(value); setInspector(false); }}>{label}</button>)}
        {effectiveMode === "bubble" && <select aria-label="New bubble style" className={control} value={bubbleKind} onChange={(e) => setBubbleKind(e.target.value as BubbleKind)}>{["round", "oval", "thought", "shout", "narration"].map((kind) => <option key={kind}>{kind}</option>)}</select>}
        <button type="button" className={control} onClick={() => { try { capture(); api.current?.dismissPanels?.(); setPagesOpen(true); } catch (e) { setError(message(e)); } }}>Page Manager</button>
      </>, advanced: <>
        {features.rulers && <button type="button" className={control} onClick={openInspector}>Perspective Guides</button>}
        <button type="button" className={control} aria-pressed={inspector} onClick={() => { if (inspector) setInspector(false); else openInspector(); }}>Project Settings</button>
        <button type="button" className={control} onClick={() => { api.current?.dismissPanels?.(); setExportsOpen(true); }}>Export Settings</button>
      </> }}
      manga={{ objects: page.objects, editing: effectiveMode !== "ink", onRestoreObjects: restoreObjects, onUseDrawingTools: () => { setInspector(false); setMode("ink"); }, overlay: <MangaOverlay artistLevel={level} active={active && !busy} key={page.id} size={project.size} objects={page.objects} mode={effectiveMode} bubbleKind={bubbleKind} selected={effectiveSelection} onSelect={(s) => { setSelected(s); if (s && (features.objectEditing || s.kind === "bubbles")) openInspector(); }} onCommit={updateObjects} /> }} />
    <nav aria-label="Creative Studio navigation" className="fixed top-3 left-3 right-3 z-40 flex items-center gap-2 rounded-2xl border border-white/15 bg-zinc-950/95 p-2 text-zinc-200 shadow-xl">
      <button type="button" disabled={busy} className={`${control} min-h-11 shrink-0 text-violet-200`} onClick={() => void save(true)}>← Home</button>
      <div className="min-w-0 flex-1 px-1"><h1 className="truncate text-sm font-semibold text-violet-200">Creative Studio</h1><p className="hidden truncate text-xs text-zinc-400 sm:block">{project.title} · {page.name}</p></div>
      <button type="button" disabled={busy} className={`${control} min-h-11 shrink-0 bg-violet-600`} onClick={() => void save()}>Save Project</button>
    </nav>
    {!busy && inspector && <MangaInspector artistLevel={level} onClose={() => setInspector(false)} project={project} objects={page.objects} selected={effectiveSelection} onObjects={updateObjects} onMetadata={(patch) => change((p) => ({ ...p, ...patch }))} onSelect={(s) => { setSelected(s); setMode(features.objectEditing ? "select" : "bubble"); }} onDuplicate={duplicateObject} onDelete={() => {
      if (!selected) return;
      const objects = structuredClone(page.objects);
      if (selected.kind === "panels") { objects.panels = objects.panels.filter((o) => o.id !== selected.id); if (objects.clipPanelId === selected.id) objects.clipPanelId = null; objects.tones.forEach((tone) => { if (tone.panelId === selected.id) delete tone.panelId; }); }
      else if (selected.kind === "bubbles") objects.bubbles = objects.bubbles.filter((o) => o.id !== selected.id);
      else objects.tones = objects.tones.filter((o) => o.id !== selected.id);
      updateObjects(objects); setSelected(null);
    }} />}
    {exportsOpen && <StudioDialog title="Export Settings" busy={busy} onClose={() => setExportsOpen(false)}><fieldset disabled={busy} className="flex flex-wrap items-center gap-3">
        <button type="button" className={`${control} shrink-0`} onClick={() => void download("png")}>Page PNG</button><button type="button" className={`${control} shrink-0`} onClick={() => void download("images")}>Pages ZIP</button><button type="button" className={`${control} shrink-0`} onClick={() => void download("pdf")}>Chapter PDF</button>
        {features.professionalExport && <label className="flex shrink-0 items-center gap-1 text-xs"><input type="checkbox" checked={includeGuides} onChange={(e) => setIncludeGuides(e.target.checked)} />Export guides</label>}
      </fieldset><p className="mt-4 text-xs text-zinc-400">Exports preserve native canvas resolution and include editable manga objects in the finished images. Pages follow project reading order.</p>{error && <p role="alert" className="mt-3 text-rose-300">{error}</p>}</StudioDialog>}
    {pagesOpen && <StudioDialog title="Page Manager" busy={busy} onClose={() => setPagesOpen(false)}><section aria-label="Project pages" data-revision={revision}>
      <fieldset disabled={busy} className="flex flex-wrap items-center gap-2 pb-3">
        <button type="button" disabled={!layoutHistory.undo} className={control} onClick={() => undoLayout()}>Undo Page Change</button><button type="button" disabled={!layoutHistory.redo} className={control} onClick={() => undoLayout(true)}>Redo Page Change</button>
        <button type="button" className={`${control} shrink-0`} disabled={project.pages.length >= 100} onClick={() => change((p) => { const added = newMangaPage(p.size, `Page ${p.pages.length + 1}`), pages = [...p.pages]; pages.splice(index + 1, 0, added); return { ...p, pages, activeId: added.id }; })}>Add page</button>
        <button type="button" className={`${control} shrink-0`} disabled={project.pages.length >= 100} onClick={() => change((p) => { const source = p.pages.find((item) => item.id === p.activeId)!; if (source.document && !canAllocate([...source.document.canvases.values()].reduce((n, c) => n + c.width * c.height * 4, 0))) throw new Error("Not enough memory to duplicate this page."); const copy: MangaPage = { ...source, id: crypto.randomUUID(), name: `${source.name} copy`, document: source.document ? cloneMangaDocument(source.document) : undefined, objects: structuredClone(source.objects) }; const pages = [...p.pages]; pages.splice(index + 1, 0, copy); return { ...p, pages, activeId: copy.id }; })}>Duplicate page</button>
        <button type="button" className={`${control} shrink-0`} disabled={project.pages.length === 1} onClick={() => { if (window.confirm(`Delete ${page.name}? Undo Page Change can restore it during this session.`)) change((p) => { const pages = p.pages.filter((item) => item.id !== page.id); return { ...p, pages, activeId: pages[Math.max(0, index - 1)].id }; }); }}>Delete page</button>
        {[-1, 1].map((offset) => <button type="button" key={offset} aria-label={offset < 0 ? "Move page earlier" : "Move page later"} className={control} disabled={index + offset < 0 || index + offset >= project.pages.length} onClick={() => change((p) => { const pages = [...p.pages]; [pages[index], pages[index + offset]] = [pages[index + offset], pages[index]]; return { ...p, pages }; })}>{offset < 0 ? "Earlier" : "Later"}</button>)}
        <input aria-label="Page name" maxLength={100} className={`${control} w-32 shrink-0`} value={pageName} onChange={(e) => setPageName(e.target.value)} onBlur={() => { const name = pageName.trim(); if (name && name !== page.name) change((p) => ({ ...p, pages: p.pages.map((item) => item.id === page.id ? { ...item, name } : item) })); else setPageName(page.name); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        <span className="shrink-0 text-[11px] text-zinc-400">{effectiveMode === "ink" ? "Drawing undo stays per page." : effectiveMode === "select" ? "Drag an object or its corner to resize." : effectiveMode === "polygon" ? "Click vertices, then Finish polygon." : effectiveMode === "bubble" ? "Drag empty space to add a bubble; drag a bubble or its corner to edit." : "Drag on the page to create an object."} · {effectiveExports.length ? `${effectiveExports.length} pages selected for export` : "Exports include all pages"}</span>
      </fieldset>
      <div className="flex gap-2 overflow-x-auto" style={{ direction: project.direction }} aria-label="Pages in reading order">
        {project.pages.map((item, i) => <div key={item.id} dir="ltr" className="relative shrink-0"><button type="button" disabled={busy} draggable={!busy} className={`w-24 rounded-xl border p-1 text-[10px] ${item.id === project.activeId ? "border-violet-400 bg-violet-400/15" : "border-white/10 bg-white/5"}`} aria-label={`Open page ${i + 1}: ${item.name}`} aria-pressed={item.id === project.activeId} onClick={() => switchPage(item.id)} onDragStart={(e) => { setDragged(item.id); e.dataTransfer.setData("text/plain", item.id); }} onDragOver={(e) => e.preventDefault()} onDragEnd={() => setDragged(null)} onDrop={(e) => { e.preventDefault(); if (!dragged || dragged === item.id) return; change((p) => { const pages = [...p.pages], from = pages.findIndex((v) => v.id === dragged), to = pages.findIndex((v) => v.id === item.id); if (from < 0 || to < 0) return p; pages.splice(to, 0, pages.splice(from, 1)[0]); return { ...p, pages }; }); setDragged(null); }}><PageThumbnail page={item} project={project} api={api} live={active && item.id === project.activeId && !busy} /><span className="block truncate">{i + 1}. {item.name}</span></button>{features.professionalExport && <input type="checkbox" aria-label={`Include page ${i + 1} in selected export`} className="absolute top-1 left-1 accent-violet-500" disabled={busy} checked={selectedExports.includes(item.id)} onChange={(e) => setSelectedExports((ids) => e.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id))} />}</div>)}
      </div>
    </section>{error && <p role="alert" className="mt-3 text-rose-300">{error}</p>}</StudioDialog>}
    <div aria-live="polite" className="pointer-events-none fixed top-20 left-36 right-40 z-10 hidden truncate text-center text-[11px] text-zinc-400 md:block">{error ? <span role="alert" className="text-rose-300">{error}</span> : status} {busy && " · Please wait…"}</div>
    {!home && error && <p role="alert" className="fixed top-36 right-3 z-40 max-w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-rose-400/30 bg-zinc-950 p-4 text-xs text-rose-200">{error}<button aria-label="Dismiss error" className="ml-2" onClick={() => setError("")}>×</button></p>}
    </div>}
  </>;
}
