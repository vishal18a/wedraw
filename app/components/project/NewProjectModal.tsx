"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MAX_CANVAS_SIDE } from "../../lib/canvas/canvasDocument";
import { createCreativeProject, projectPresets, type CreativeProjectType } from "../../lib/storage/creativeProject";
import type { MangaProject } from "../../lib/manga/manga";

type NewProjectModalProps = {
  onClose: () => void;
  onCreate: (project: MangaProject) => void;
};

const inputClass = "mt-2 w-full rounded-xl border border-white/15 bg-zinc-900 px-3 py-2.5 text-sm text-white focus-visible:outline-2 focus-visible:outline-violet-400";
const buttonClass = "rounded-xl border border-white/15 px-4 py-2.5 text-sm text-zinc-200 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-violet-400";

const recommendedSizes = [
  { name: "Square", width: 1000, height: 1000 },
  { name: "Full HD", width: 1920, height: 1080 },
  { name: "A4", width: 2480, height: 3508 },
  { name: "A5", width: 1748, height: 2480 },
  { name: "B4", width: 2953, height: 4170 },
  { name: "B5", width: 2079, height: 2953 },
  { name: "Postcard", width: 1181, height: 1748 },
  { name: "Manga", width: 1600, height: 2400 },
];

export default function NewProjectModal({ onClose, onCreate }: NewProjectModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const id = useId();
  const [type, setType] = useState<CreativeProjectType>("drawing");
  const [title, setTitle] = useState("");
  const [chapter, setChapter] = useState("");
  const [direction, setDirection] = useState<MangaProject["direction"]>("ltr");
  const [width, setWidth] = useState("1000");
  const [height, setHeight] = useState("1000");
  const [selectedSize, setSelectedSize] = useState("Square");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [pageCount, setPageCount] = useState("3");
  const [error, setError] = useState("");
  const numericWidth = Number(width);
  const numericHeight = Number(height);
  const previewWidth = Number.isFinite(numericWidth) && numericWidth > 0 ? numericWidth : 0;
  const previewHeight = Number.isFinite(numericHeight) && numericHeight > 0 ? numericHeight : 0;
  const previewScale = previewWidth && previewHeight ? Math.min(220 / previewWidth, 116 / previewHeight) : 0;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { dialog?.close(); };
  }, []);

  function changeType(next: CreativeProjectType) {
    const preset = projectPresets.find((item) => item.type === next)!;
    setType(next);
    setWidth(String(preset.width));
    setHeight(String(preset.height));
    setSelectedSize(preset.type === "drawing" ? "Square" : preset.type === "manga-page" || preset.type === "manga-chapter" ? "Manga" : preset.type === "custom" ? "Custom" : "Custom");
    setDirection(preset.direction);
    setPageCount("3");
    setError("");
  }

  function changeDimension(axis: "width" | "height", value: string) {
    if (axis === "width") setWidth(value);
    else setHeight(value);
    setSelectedSize("Custom");
  }

  function chooseSize(name: string, nextWidth: number, nextHeight: number) {
    setSelectedSize(name);
    setWidth(String(nextWidth));
    setHeight(String(nextHeight));
    setError("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setError("");
    try {
      const project = createCreativeProject({ type, title, chapter, direction, width: Number(width), height: Number(height), pageCount: Number(pageCount) });
      onCreate(project);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create the project. Try smaller dimensions.");
    } finally {
      submitting.current = false;
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={(event) => { event.preventDefault(); onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,600px)] overflow-hidden rounded-3xl border border-violet-400/25 bg-zinc-950 p-0 text-white shadow-[0_0_70px_rgba(139,92,246,0.2)] backdrop:bg-black/75 backdrop:backdrop-blur-sm">
      <div className="hide-scrollbar box-border max-h-[calc(90dvh-2px)] overflow-y-auto overscroll-contain p-6">
      <div className="mb-2 flex items-center justify-between gap-4">
        <h2 id={`${id}-title`} className="text-xl font-semibold">New Project</h2>
        <button type="button" onClick={onClose} aria-label="Close new project" className={buttonClass}>✕</button>
      </div>
      <p id={`${id}-description`} className="mb-6 text-sm text-zinc-400">Start with a blank canvas. Every project stays editable in your studio.</p>
      <form onSubmit={submit} className="space-y-5">
        <label className="block text-sm  text-zinc-300">Project type
          <select autoFocus value={type} onChange={(event) => changeType(event.target.value as CreativeProjectType)} className={inputClass}>
            {projectPresets.map((preset) => <option key={preset.type} value={preset.type}>{preset.label}</option>)}
          </select>
        </label>
        <div>
          <button
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={`${id}-project-details`}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") {
                event.preventDefault();
                setDetailsOpen(true);
              } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                setDetailsOpen(false);
              }
            }}
            onClick={() => setDetailsOpen((open) => !open)}
            className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left text-xs font-medium text-zinc-200 transition hover:border-violet-400/40 hover:bg-violet-400/10 focus-visible:outline-2 focus-visible:outline-violet-400"
          >
            <span>Project details</span>
            <span aria-hidden="true" className={`text-base text-violet-300 transition-transform ${detailsOpen ? "rotate-90" : ""}`}>›</span>
          </button>
          {detailsOpen && <div id={`${id}-project-details`} className="mt-3 space-y-4">
            <label className="block text-sm text-zinc-300">Title
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={1000} placeholder="Untitled Project" className={inputClass} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm text-zinc-300">Chapter
                <input value={chapter} onChange={(event) => setChapter(event.target.value)} maxLength={1000} placeholder="Optional chapter name" className={inputClass} />
              </label>
              <label className="block text-sm text-zinc-300">Reading direction
                <select value={direction} onChange={(event) => setDirection(event.target.value as MangaProject["direction"])} className={inputClass}>
                  <option value="ltr">Left to right</option><option value="rtl">Right to left</option>
                </select>
              </label>
            </div>
          </div>}
        </div>
        <fieldset>
          <legend className="text-sm font-medium text-violet-200">Canvas size</legend>
          <p id={`${id}-size`} className="mt-1 text-xs text-zinc-400">32–8192 px per edge, up to 16 million pixels. Dimensions are editable for every type.</p>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <label className="block text-sm text-zinc-300">Width (px)
              <input type="number" min={32} max={MAX_CANVAS_SIDE} step={1} required value={width} onChange={(event) => changeDimension("width", event.target.value)} aria-describedby={`${id}-size`} className={inputClass} />
            </label>
            <label className="block text-sm text-zinc-300">Height (px)
              <input type="number" min={32} max={MAX_CANVAS_SIDE} step={1} required value={height} onChange={(event) => changeDimension("height", event.target.value)} aria-describedby={`${id}-size`} className={inputClass} />
            </label>
          </div>
          <div id={`${id}-canvas-settings`} className="mt-4 grid items-stretch gap-3 rounded-2xl border border-white/10 bg-black/20 p-3 sm:grid-cols-[minmax(0,1fr)_220px]" aria-label="Canvas size preview">
            <div className="flex min-h-32 flex-col justify-center">
              <p className="text-xs font-medium uppercase tracking-wider text-violet-300">Canvas preview</p>
              <p className="mt-2 text-lg font-semibold tabular-nums text-white">{previewWidth && previewHeight ? `${previewWidth} × ${previewHeight}` : "— × —"} <span className="text-sm font-normal text-zinc-400">px</span></p>
              <p className="mt-1 text-xs text-zinc-400">{selectedSize === "Custom" ? "Custom size" : selectedSize}</p>
            </div>
            <div className="flex h-32 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-zinc-950/70">
              {previewWidth && previewHeight && previewScale > 0 ? (
                <div
                  aria-hidden="true"
                  className="rounded-[2px] border border-violet-300 bg-[linear-gradient(135deg,rgba(139,92,246,0.28),rgba(63,63,70,0.9))] shadow-[0_8px_24px_rgba(139,92,246,0.18)]"
                  style={{ width: Math.max(1, previewWidth * previewScale), height: Math.max(1, previewHeight * previewScale) }}
                />
              ) : (
                <span className="text-xs text-zinc-500">Enter valid dimensions</span>
              )}
            </div>
          </div>
          <div id={`${id}-canvas-presets`} className="mt-4">
            <p className="mb-2 text-xs font-medium text-zinc-300">Recommended sizes <span className="font-normal text-zinc-500">· digital and print presets</span></p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {recommendedSizes.map((size) => (
                <button
                  key={size.name}
                  type="button"
                  aria-pressed={selectedSize === size.name}
                  onClick={() => chooseSize(size.name, size.width, size.height)}
                  className={`rounded-xl border px-3 py-2 text-left transition ${selectedSize === size.name ? "border-violet-400/70 bg-violet-400/15" : "border-white/10 bg-white/[0.03] hover:border-violet-400/40"}`}
                >
                  <span className="block text-xs font-medium text-zinc-100">{size.name}</span>
                  <span className="mt-1 block text-[10px] tabular-nums text-zinc-400">{size.width} × {size.height}</span>
                </button>
              ))}
            </div>
          </div>
        </fieldset>
        {type === "manga-chapter" && <label className="block text-sm text-zinc-300">Page count
          <input type="number" min={1} max={1000} step={1} required value={pageCount} onChange={(event) => setPageCount(event.target.value)} aria-describedby={`${id}-pages`} className={inputClass} />
          <span id={`${id}-pages`} className="mt-2 block text-xs text-zinc-400">Only the first page is allocated now. Other pages start blank when opened. Page count and size must fit the 256 MiB project budget.</span>
        </label>}
        {error && <p role="alert" className="rounded-xl border border-red-400/30 bg-red-950/40 p-3 text-sm text-red-200">{error}</p>}
        <div className="flex justify-end gap-3 border-t border-white/10 pt-5">
          <button type="button" onClick={onClose} className={buttonClass}>Cancel</button>
          <button type="submit" className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-400">Create Project</button>
        </div>
      </form>
      </div>
    </dialog>
  );
}
