"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DrawingEditor from "../drawing/DrawingEditor";
import { exportWebM, supportedWebM } from "../../lib/animation/animationExport";
import { exportGIF } from "../../lib/animation/gifExport";
import type { EditorAPI } from "../../lib/canvas/editorDocument";
import { validateDimensions } from "../../lib/canvas/canvasDocument";
import { animationBytes, animationPresets, ANIMATION_MEMORY_LIMIT, cloneFrameDocument, framePreview, renderFrame, trimAnimationHistory, type AnimationFrame, type AnimationProject } from "../../lib/animation/animation";

const control = "rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 transition hover:border-violet-400/60 disabled:cursor-not-allowed disabled:opacity-35";

function FrameThumbnail({ frame, project, api, live }: { frame: AnimationFrame; project: AnimationProject; api: React.RefObject<EditorAPI | null>; live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  
  useEffect(() => {
    const update = () => {
      const canvas = ref.current;
      if (!canvas) return;
      const doc = live ? api.current?.peek() : frame.document;
      renderFrame({ ...frame, document: doc }, project.size, canvas);
    };
    update();
    const timer = live ? window.setInterval(update, 200) : undefined;
    return () => { if (timer !== undefined) window.clearInterval(timer); };
  }, [frame, project.size, api, live]);
  const scale = Math.min(80 / project.size.width, 45 / project.size.height);
  return <canvas ref={ref} width={Math.max(1, Math.round(project.size.width * scale))} height={Math.max(1, Math.round(project.size.height * scale))} className="mx-auto h-11 max-w-20 object-contain" aria-hidden="true" />;
}

export default function AnimationWorkspace({ active }: { active: boolean }) {
  const api = useRef<EditorAPI | null>(null);
  const [project, setProject] = useState<AnimationProject | null>(null);
  const current = useRef<AnimationProject | null>(null);
  const past = useRef<AnimationProject[]>([]), future = useRef<AnimationProject[]>([]);
  const [timelineHistory, setTimelineHistory] = useState({ undo: 0, redo: 0 });
  const [width, setWidth] = useState(640), [height, setHeight] = useState(360);
  const [setupFps, setSetupFps] = useState(12);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [previewId, setPreviewId] = useState(1);
  const [onion, setOnion] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [webm, setWebm] = useState("");
  const exportJob = useRef<{ controller: AbortController | null }>({ controller: null });
  const size = project?.size;
  const apply = (next: AnimationProject) => { current.current = next; setProject(next); setTimelineHistory({ undo: past.current.length, redo: future.current.length }); };

  const capture = useCallback(() => {
    const p = current.current;
    if (!p) return null;
    const doc = api.current?.capture();
    if (doc) {
      // Keep artwork current across timeline-history entries. Timeline undo changes
      // frame structure/timing, never silently rolls back later layer edits.
      [p, ...past.current, ...future.current].forEach((state) => state.frames.forEach((frame) => { if (frame.id === p.activeId) frame.document = doc; }));
      trimAnimationHistory(p, [...past.current, ...future.current]);
    }
    while (animationBytes([p, ...past.current, ...future.current]) > ANIMATION_MEMORY_LIMIT && (past.current.length || future.current.length)) {
      if (past.current.length) past.current.shift(); else future.current.shift();
    }
    const updated = { ...p, frames: p.frames.map((frame) => ({ ...frame })) };
    current.current = updated; setProject(updated);
    setTimelineHistory({ undo: past.current.length, redo: future.current.length });
    return updated;
  }, []);

  const budget = useCallback((bytes: number) => {
    const p = capture();
    if (!p) return true;
    const doc = p.frames.find((frame) => frame.id === p.activeId)?.document;
    const liveBytes = doc ? [...doc.canvases.values()].reduce((total, canvas) => total + canvas.width * canvas.height * 4, 0) : 0;
    return liveBytes + bytes <= 32 * 1024 * 1024 && animationBytes([p, ...past.current, ...future.current]) + bytes <= ANIMATION_MEMORY_LIMIT;
  }, [capture]);

  useEffect(() => { if (size) api.current?.create(size); }, [size]);
  useEffect(() => { const timer = window.setTimeout(() => setWebm(supportedWebM()), 0); return () => clearTimeout(timer); }, []);
  useEffect(() => {
    const job = exportJob.current;
    if (!active) job.controller?.abort();
    return () => job.controller?.abort();
  }, [active]);
  useEffect(() => {
    if (!active) { const timer = window.setTimeout(() => setPlaying(false), 0); return () => clearTimeout(timer); }
    const visibility = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [active]);

  useEffect(() => {
    if (!playing || !active || !project) return;
    let id = 0, elapsed = 0, last = performance.now();
    let index = project.frames.findIndex((frame) => frame.id === project.activeId);
    const tick = (now: number) => {
      elapsed += now - last; last = now;
      let changed = false;
      while (elapsed >= project.frames[index].hold * 1000 / project.fps) {
        elapsed -= project.frames[index].hold * 1000 / project.fps;
        index = (index + 1) % project.frames.length; changed = true;
      }
      if (changed) setPreviewId(project.frames[index].id);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, active, project]);

  const previews = useMemo(() => {
    if (!project || !active) return {};
    const index = project.frames.findIndex((frame) => frame.id === project.activeId);
    if (playing) return { playback: framePreview(project.frames.find((frame) => frame.id === previewId) ?? project.frames[index], project.size, 1280) };
    if (!onion) return {};
    return {
      previous: index > 0 ? framePreview(project.frames[index - 1], project.size, 512, "#fb7185") : undefined,
      next: index < project.frames.length - 1 ? framePreview(project.frames[index + 1], project.size, 512, "#38bdf8") : undefined,
    };
  // Capture refreshes project references after artwork changes.
  }, [project, playing, active, previewId, onion]);
  useEffect(() => () => { Object.values(previews).forEach((canvas) => { if (canvas) canvas.width = canvas.height = 1; }); }, [previews]);

  const load = (next: AnimationProject) => {
    const frame = next.frames.find((item) => item.id === next.activeId)!;
    if (!frame.document && animationBytes([next, current.current!, ...past.current, ...future.current]) + next.size.width * next.size.height * 4 > ANIMATION_MEMORY_LIMIT) {
      setError("Animation memory limit reached. Remove frames/layers or use timeline undo to free retained changes."); return false;
    }
    if (frame.document) api.current?.load(frame.document); else api.current?.create(next.size);
    apply(next);
    return true;
  };
  const edit = (transform: (p: AnimationProject) => AnimationProject) => {
    const p = capture();
    if (!p) return;
    const next = transform(p);
    if (next === p) return;
    const opening = next.frames.find((frame) => frame.id === next.activeId)!;
    if (!opening.document && animationBytes([p, next, ...past.current, ...future.current]) + next.size.width * next.size.height * 4 > ANIMATION_MEMORY_LIMIT) {
      setError("Animation memory limit reached. Remove frames or layers before adding more artwork."); return;
    }
    past.current.push({ ...p, frames: p.frames.map((frame) => ({ ...frame })) });
    if (past.current.length > 20) past.current.shift();
    future.current = [];
    load(next); setError("");
  };
  const undoTimeline = (redo = false) => {
    const p = capture(); if (!p) return;
    const from = redo ? future.current : past.current, to = redo ? past.current : future.current;
    const target = from.pop(); if (!target) return;
    to.push({ ...p, frames: p.frames.map((frame) => ({ ...frame })) });
    load(target);
  };

  if (!project) {
    const validation = validateDimensions(width, height) ?? (width * height > 2_073_600 ? "Animation is limited to 2,073,600 pixels per frame (Full HD) to bound memory." : null);
    return <main className="flex h-screen items-center justify-center overflow-auto bg-[#100d18] p-5 text-zinc-200"><form className="mt-20 w-full max-w-lg space-y-5 rounded-3xl border border-white/15 bg-zinc-950 p-6 shadow-2xl" onSubmit={(e) => { e.preventDefault(); if (validation) return; apply({ size: { width, height }, fps: setupFps, frames: [{ id: 1, hold: 1 }], activeId: 1, nextId: 2 }); }}>
      <div><h1 className="text-xl font-semibold">New Animation</h1><p className="mt-2 text-xs text-zinc-400">A separate project. Your illustration stays untouched in its workspace.</p></div>
      <label className="block text-xs text-zinc-400">Canvas preset<select aria-label="Animation preset" className={`${control} mt-2 w-full`} defaultValue="Widescreen" onChange={(e) => { const p = animationPresets.find((preset) => preset.name === e.target.value); if (p) { setWidth(p.width); setHeight(p.height); } }}>{animationPresets.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.width} × {p.height}</option>)}<option value="custom">Custom</option></select></label>
      <div className="grid grid-cols-3 gap-3"><label className="text-xs text-zinc-400">Width<input aria-label="Animation width" type="number" min="1" max="8192" value={width} onChange={(e) => setWidth(Number(e.target.value))} className={`${control} mt-2 w-full`} /></label><label className="text-xs text-zinc-400">Height<input aria-label="Animation height" type="number" min="1" max="8192" value={height} onChange={(e) => setHeight(Number(e.target.value))} className={`${control} mt-2 w-full`} /></label><label className="text-xs text-zinc-400">FPS<input aria-label="Initial FPS" type="number" min="1" max="60" value={setupFps} onChange={(e) => setSetupFps(Math.max(1, Math.min(60, Number(e.target.value))))} className={`${control} mt-2 w-full`} /></label></div>
      <p className="text-xs leading-relaxed text-zinc-400">Blank frames allocate artwork canvases only when opened. Each frame keeps its own layers and drawing undo history. Projects remain in this tab.</p>
      {validation && <p role="alert" className="text-xs text-rose-300">{validation}</p>}
      <button type="submit" disabled={!!validation} className={`${control} w-full bg-violet-500 text-white`}>Create Animation Project</button>
    </form></main>;
  }

  const selected = project.frames.find((frame) => frame.id === project.activeId)!;
  return <>
    <DrawingEditor apiRef={api} active={active} animationMode readOnly={playing || exporting} previewCanvas={previews.playback} onionPrevious={previews.previous} onionNext={previews.next} canAllocateLayer={budget} historyBudget={32 * 1024 * 1024} />
    <section aria-label="Animation timeline" className="fixed right-0 bottom-0 left-0 z-30 h-44 border-t border-white/15 bg-zinc-950/95 px-4 py-3 text-zinc-200 shadow-2xl backdrop-blur-xl">
      <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1">
        <button type="button" disabled={exporting} className={`${control} bg-violet-400/20 text-violet-200`} onClick={() => { capture(); setPreviewId(project.activeId); setPlaying(!playing); }}>{playing ? "Pause" : "Play"}</button>
        <fieldset disabled={playing || exporting} className="flex items-center gap-2">
          <button type="button" className={control} disabled={project.frames.length >= 120} onClick={() => edit((p) => ({ ...p, frames: [...p.frames.slice(0, p.frames.findIndex((f) => f.id === p.activeId) + 1), { id: p.nextId, hold: 1 }, ...p.frames.slice(p.frames.findIndex((f) => f.id === p.activeId) + 1)], activeId: p.nextId, nextId: p.nextId + 1 }))}>Add Frame</button>
          <button type="button" className={control} disabled={project.frames.length >= 120} onClick={() => { try { const p = capture(); if (!p) return; const source = p.frames.find((frame) => frame.id === p.activeId)!; const bytes = source.document ? [...source.document.canvases.values()].reduce((sum, c) => sum + c.width * c.height * 4, 0) : 0; if (animationBytes([p, ...past.current, ...future.current]) + bytes > ANIMATION_MEMORY_LIMIT) throw new Error("Animation memory limit reached. Remove frames or reduce layers."); const duplicate = { ...source, id: p.nextId, document: source.document ? cloneFrameDocument(source.document) : undefined }; edit((old) => { const frames = [...old.frames]; frames.splice(frames.findIndex((f) => f.id === old.activeId) + 1, 0, duplicate); return { ...old, frames, activeId: duplicate.id, nextId: old.nextId + 1 }; }); } catch (e) { setError(e instanceof Error ? e.message : "Unable to duplicate frame."); } }}>Duplicate Frame</button>
          <button type="button" className={control} disabled={project.frames.length === 1} onClick={() => edit((p) => { const index = p.frames.findIndex((f) => f.id === p.activeId); const frames = p.frames.filter((f) => f.id !== p.activeId); return { ...p, frames, activeId: frames[Math.max(0, index - 1)].id }; })}>Delete Frame</button>
          {[-1, 1].map((direction) => <button key={direction} type="button" className={control} aria-label={direction < 0 ? "Move frame left" : "Move frame right"} disabled={project.frames.findIndex((f) => f.id === project.activeId) + direction < 0 || project.frames.findIndex((f) => f.id === project.activeId) + direction >= project.frames.length} onClick={() => edit((p) => { const frames = [...p.frames], index = frames.findIndex((f) => f.id === p.activeId); [frames[index], frames[index + direction]] = [frames[index + direction], frames[index]]; return { ...p, frames }; })}>{direction < 0 ? "←" : "→"}</button>)}
          <label className="flex items-center gap-1 text-xs">FPS<input aria-label="Animation FPS" type="number" min="1" max="60" value={project.fps} onChange={(e) => { const fps = Number(e.target.value); if (Number.isInteger(fps) && fps >= 1 && fps <= 60) edit((p) => ({ ...p, fps })); }} className={`${control} w-16`} /></label>
          <label className="flex items-center gap-1 whitespace-nowrap text-xs">Duration (ticks)<input aria-label="Frame duration in ticks" type="number" min="1" max="120" value={selected.hold} onChange={(e) => { const hold = Number(e.target.value); if (Number.isInteger(hold) && hold >= 1 && hold <= 120) edit((p) => ({ ...p, frames: p.frames.map((f) => f.id === p.activeId ? { ...f, hold } : f) })); }} className={`${control} w-16`} /></label>
          <button type="button" className={control} aria-pressed={onion} onClick={() => { capture(); setOnion(!onion);  }}>Onion Skin</button>
          <button type="button" className={control} disabled={!timelineHistory.undo} onClick={() => undoTimeline()}>Undo Frame Change</button><button type="button" className={control} disabled={!timelineHistory.redo} onClick={() => undoTimeline(true)}>Redo Frame Change</button>
          <button type="button" className={control} disabled={!webm} onClick={async () => {
            const p = capture(); if (!p) return;
            const controller = new AbortController(); exportJob.current.controller = controller;
            setExporting(true); setExportProgress(0); setError("");
            try {
              const blob = await exportWebM(p, controller.signal, setExportProgress);
              const url = URL.createObjectURL(blob), link = document.createElement("a");
              link.href = url; link.download = "animation.webm"; link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch (e) { if (!controller.signal.aborted) { setWebm(""); setError(e instanceof Error ? e.message : "Unable to export video. Use GIF instead."); } }
            finally { exportJob.current.controller = null; setExporting(false); }
          }}>Export WebM</button>
          <button type="button" className={control} onClick={async () => {
            const p = capture(); if (!p) return;
            const controller = new AbortController(); exportJob.current.controller = controller;
            setExporting(true); setExportProgress(0); setError("");
            try {
              const blob = await exportGIF(p, controller.signal, setExportProgress);
              const url = URL.createObjectURL(blob), link = document.createElement("a");
              link.href = url; link.download = "animation.gif"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Unable to export GIF."); }
            finally { exportJob.current.controller = null; setExporting(false); }
          }}>Export GIF</button>
        </fieldset>
        {exporting && <button type="button" className={control} onClick={() => exportJob.current.controller?.abort()}>Cancel Export · {Math.round(exportProgress * 100)}%</button>}
      </div>
      <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Frames">
        {project.frames.map((frame, index) => <button key={frame.id} type="button" draggable={!playing && !exporting} data-frame-id={frame.id} disabled={playing || exporting} aria-label={`Select frame ${index + 1}`} aria-pressed={(playing ? previewId : project.activeId) === frame.id} onClick={() => { capture(); if (frame.id !== current.current?.activeId) load({ ...current.current!, activeId: frame.id }); }} onDragStart={(e) => { setDragged(frame.id); e.dataTransfer.setData("text/plain", String(frame.id)); }} onDragEnd={() => setDragged(null)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (dragged === null || dragged === frame.id) return; edit((p) => { const frames = [...p.frames], from = frames.findIndex((f) => f.id === dragged), to = frames.findIndex((f) => f.id === frame.id); const [moved] = frames.splice(from, 1); frames.splice(to, 0, moved); return { ...p, frames }; }); setDragged(null); }} className={`w-24 shrink-0 rounded-xl border p-1.5 text-[10px] ${((playing ? previewId : project.activeId) === frame.id) ? "border-violet-400 bg-violet-400/15" : "border-white/10 bg-white/5"}`}>
          <FrameThumbnail frame={frame} project={project} api={api} live={active && !playing && frame.id === project.activeId} /><span>{index + 1} · {Math.round(frame.hold * 1000 / project.fps)} ms</span>
        </button>)}
      </div>
      <p className="mt-1 truncate text-[10px] text-zinc-500" title="WebM needs browser MediaRecorder support; real-time foreground capture, opaque video, maximum 60 seconds. GIF uses 256-color quantization, opaque backgrounds, a 20 ms minimum frame delay and a 16-million-total-pixel export limit.">{project.frames.length} frames · GIF: 256 colors, opaque · WebM: browser-dependent · tick = 1/FPS · Drawing undo is per frame; frame changes use timeline undo. Onion: previous rose / next blue.{error && <span role="alert" className="ml-2 text-rose-300">{error}</span>}</p>
    </section>
  </>;
}
