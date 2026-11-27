"use client";

import type { ReactNode } from "react";
import { transformMangaObject, type MangaObjects, type MangaProject, type MangaBubble, type MangaPanel, type MangaTone, type BubbleKind } from "../../lib/manga/manga";
import type { ObjectSelection } from "./MangaOverlay";
import { artistFeatures, canUseRuler, type ArtistLevel } from "../../lib/settings/artistLevels";

export const mangaControl = "rounded-lg border border-white/15 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 transition hover:border-violet-400/60 focus-visible:outline-2 focus-visible:outline-violet-400 disabled:cursor-not-allowed disabled:opacity-35";
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="flex flex-col gap-1 text-[11px] text-zinc-400">{label}{children}</label>; }
function NumberField({ label, value, onChange, min = 0, max = 8192, step = 1 }: { label: string; value: number; onChange: (n: number) => void; min?: number; max?: number; step?: number }) {
  return <Field label={label}><input className={`${mangaControl} min-w-0 w-full`} aria-label={label} type="number" min={min} max={max} step={step} value={value} onChange={(e) => { if (e.target.value !== "" && Number.isFinite(e.target.valueAsNumber)) onChange(Math.max(min, Math.min(max, e.target.valueAsNumber))); }} /></Field>;
}
export default function MangaInspector({ artistLevel, onClose, project, objects, selected: storedSelection, onObjects, onMetadata, onSelect, onDuplicate, onDelete }: {
  artistLevel: ArtistLevel; onClose: () => void;
  project: MangaProject; objects: MangaObjects; selected: ObjectSelection;
  onObjects: (objects: MangaObjects) => void; onMetadata: (patch: Partial<Pick<MangaProject, "title" | "chapter" | "direction">>) => void;
  onSelect: (selection: ObjectSelection) => void; onDuplicate: () => void; onDelete: () => void;
}) {
  const features = artistFeatures[artistLevel];
  const selected = storedSelection && (storedSelection.kind !== "panels" || features.advancedPanels)
    && (features.objectEditing || storedSelection.kind === "bubbles") ? storedSelection : null;
  const object = selected ? objects[selected.kind].find((o) => o.id === selected.id) : undefined;
  const patch = (values: object) => {
    if (!selected) return;
    const next = structuredClone(objects);
    const target = next[selected.kind].find((o) => o.id === selected.id);
    if (target) {
      const bounds = { ...target, ...values };
      Object.assign(target, transformMangaObject(target, bounds), values);
    }
    onObjects(next);
  };
  const ruler = (values: Partial<MangaObjects["ruler"]>) => onObjects({ ...objects, ruler: { ...objects.ruler, ...values } });
  return <aside aria-label="Manga inspector" className={`fixed right-3 sm:right-20 top-36 bottom-52 z-30 w-72 max-w-[calc(100vw-1.5rem)] space-y-4 overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950/95 p-4 text-zinc-200 shadow-2xl backdrop-blur-xl ${!features.objectEditing ? "[&_button]:min-h-11 [&_button]:text-sm [&_input]:min-h-11 [&_input]:text-sm [&_select]:min-h-11 [&_select]:text-sm [&_textarea]:text-sm [&_label]:text-sm" : ""}`}>
    <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-violet-200">Project Settings</h2><button type="button" className={mangaControl} aria-label="Collapse manga inspector" onClick={onClose}>Collapse</button></div>
    <Field label="Manga title"><input className={mangaControl} maxLength={100} value={project.title} onChange={(e) => onMetadata({ title: e.target.value })} /></Field>
    <Field label="Chapter name"><input className={mangaControl} maxLength={100} value={project.chapter} onChange={(e) => onMetadata({ chapter: e.target.value })} /></Field>
    <Field label="Reading direction"><select className={mangaControl} value={project.direction} onChange={(e) => onMetadata({ direction: e.target.value as "rtl" | "ltr" })}><option value="rtl">Right to left</option><option value="ltr">Left to right</option></select></Field>
    {features.objectEditing && <p className="text-[11px] text-zinc-500">{project.size.width} × {project.size.height} px per page. Page 1 is always first in exports.</p>}
    <hr className="border-white/10" />
    {features.advancedPanels && <Field label="Panel clipping"><select className={mangaControl} value={objects.clipPanelId ?? ""} onChange={(e) => onObjects({ ...objects, clipPanelId: e.target.value || null })}><option value="">Off — entire page</option>{objects.panels.map((p, i) => <option key={p.id} value={p.id}>Panel {i + 1}</option>)}</select></Field>}
    <Field label={features.objectEditing ? "Select object" : "Choose speech bubble"}><select className={mangaControl} value={selected ? `${selected.kind}:${selected.id}` : ""} onChange={(e) => { const [kind, id] = e.target.value.split(":"); onSelect(id ? { kind: kind as NonNullable<ObjectSelection>["kind"], id } : null); }}><option value="">None</option>{(features.objectEditing ? features.advancedPanels ? ["panels", "bubbles", "tones"] as const : ["bubbles", "tones"] as const : ["bubbles"] as const).flatMap((kind) => objects[kind].map((o, i) => <option key={o.id} value={`${kind}:${o.id}`}>{kind.slice(0, -1)} {i + 1}</option>))}</select></Field>
    {!features.objectEditing && <p className="text-sm text-zinc-400">Use Speech bubbles to drag an existing bubble or its corner to resize. Drag empty space to add a bubble.</p>}
    {object && selected && <div className="space-y-3 rounded-xl border border-violet-400/25 p-3">
      <h3 className="text-xs font-medium capitalize">{selected.kind.slice(0, -1)} properties</h3>
      {features.objectEditing && <div className="grid grid-cols-2 gap-2"><NumberField label="Object X" value={object.x} max={project.size.width - object.width} onChange={(x) => patch({ x })} /><NumberField label="Object Y" value={object.y} max={project.size.height - object.height} onChange={(y) => patch({ y })} /><NumberField label="Object width" value={object.width} min={8} max={project.size.width - object.x} onChange={(width) => patch({ width })} /><NumberField label="Object height" value={object.height} min={8} max={project.size.height - object.y} onChange={(height) => patch({ height })} /></div>}
      {features.advancedPanels && selected.kind !== "tones" && <NumberField label="Border thickness" min={0} max={100} value={(object as MangaPanel | MangaBubble).border} onChange={(border) => patch({ border })} />}
      {features.advancedPanels && selected.kind === "panels" && <NumberField label="Panel spacing (inset px)" value={(object as MangaPanel).inset} max={Math.floor(Math.min(object.width, object.height) / 2) - 1} onChange={(inset) => patch({ inset })} />}
      {selected.kind === "bubbles" && <>
        <Field label="Bubble style"><select className={mangaControl} value={(object as MangaBubble).kind} onChange={(e) => patch({ kind: e.target.value as BubbleKind })}>{["round", "oval", "thought", "shout", "narration"].map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select></Field>
        <Field label="Dialogue (editable)"><textarea rows={4} className={mangaControl} value={(object as MangaBubble).text} maxLength={4000} onChange={(e) => patch({ text: e.target.value })} /></Field>
        <NumberField label="Font size" min={6} max={300} value={(object as MangaBubble).fontSize} onChange={(fontSize) => patch({ fontSize })} />
        <Field label="Text alignment"><select className={mangaControl} value={(object as MangaBubble).align} onChange={(e) => patch({ align: e.target.value })}>{["left", "center", "right"].map((align) => <option key={align}>{align}</option>)}</select></Field>
        <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={(object as MangaBubble).hasTail} onChange={(e) => patch({ hasTail: e.target.checked })} />Show tail</label>
        {features.objectEditing && <div className="grid grid-cols-2 gap-2"><NumberField label="Tail X (px)" min={-project.size.width} max={project.size.width * 2} value={Math.round((object as MangaBubble).tail.x)} onChange={(x) => patch({ tail: { ...(object as MangaBubble).tail, x } })} /><NumberField label="Tail Y (px)" min={-project.size.height} max={project.size.height * 2} value={Math.round((object as MangaBubble).tail.y)} onChange={(y) => patch({ tail: { ...(object as MangaBubble).tail, y } })} /></div>}
      </>}
      {selected.kind === "tones" && <>
        <Field label="Tone pattern"><select className={mangaControl} value={(object as MangaTone).pattern} onChange={(e) => patch({ pattern: e.target.value })}>{["dots", "lines", "crosshatch"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <NumberField label="Dot density (%)" min={1} max={95} value={(object as MangaTone).density} onChange={(density) => patch({ density })} />
        {features.advancedTones && <>
        <NumberField label="Pattern scale (px)" min={4} max={120} value={(object as MangaTone).scale} onChange={(scale) => patch({ scale })} />
        <NumberField label="Pattern rotation" min={-180} max={180} value={(object as MangaTone).rotation} onChange={(rotation) => patch({ rotation })} />
        <NumberField label="Tone opacity (%)" max={100} value={(object as MangaTone).opacity} onChange={(opacity) => patch({ opacity })} />
        <Field label="Tone clipping panel"><select className={mangaControl} value={(object as MangaTone).panelId ?? ""} onChange={(e) => patch({ panelId: e.target.value || undefined })}><option value="">Entire rectangle</option>{objects.panels.map((p, i) => <option key={p.id} value={p.id}>Panel {i + 1}</option>)}</select></Field>
        </>}
      </>}
      <div className="flex gap-2"><button type="button" className={mangaControl} onClick={onDuplicate}>Duplicate</button><button type="button" className={`${mangaControl} text-rose-300`} onClick={onDelete}>Delete</button></div>
    </div>}
    {features.rulers && <><hr className="border-white/10" /><h3 className="text-xs font-medium">Rulers & guides</h3>
    <Field label="Ruler"><select className={mangaControl} value={canUseRuler(artistLevel, objects.ruler.kind) ? objects.ruler.kind : "none"} onChange={(e) => ruler({ kind: e.target.value as MangaObjects["ruler"]["kind"] })}>{(["none", "straight", "parallel", "symmetry", "perspective"] as const).filter((kind) => canUseRuler(artistLevel, kind)).map((kind) => <option key={kind}>{kind}</option>)}</select></Field>
    <NumberField label="Ruler angle (degrees)" min={-180} max={180} value={objects.ruler.angle} onChange={(angle) => ruler({ angle })} />
    <div className="grid grid-cols-2 gap-2"><NumberField label="Origin X" max={project.size.width} value={objects.ruler.origin.x} onChange={(x) => ruler({ origin: { ...objects.ruler.origin, x } })} /><NumberField label="Origin Y" max={project.size.height} value={objects.ruler.origin.y} onChange={(y) => ruler({ origin: { ...objects.ruler.origin, y } })} /></div>
    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={objects.ruler.visible} onChange={(e) => ruler({ visible: e.target.checked })} />Show guides</label>
    <p className="text-[11px] leading-relaxed text-zinc-500">Straight: snap to the guide. Parallel: draw through your starting point. Perspective: draw toward the origin.{canUseRuler(artistLevel, "symmetry") && " Symmetry: mirror across the angle through the origin."}</p></>}
  </aside>;
}
