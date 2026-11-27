"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { panelVertices, transformMangaObject, type MangaObjects, type MangaPoint, type MangaRect, type MangaPanel, type MangaBubble, type MangaTone, type BubbleKind } from "../../lib/manga/manga";
import type { CanvasDimensions } from "../../lib/canvas/canvasDocument";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";

export type MangaMode = "ink" | "select" | "rectangle" | "polygon" | "bubble" | "tone";
export type ObjectSelection = { kind: "panels" | "bubbles" | "tones"; id: string } | null;
type Props = {
  artistLevel: ArtistLevel;
  active: boolean;
  size: CanvasDimensions; objects: MangaObjects; mode: MangaMode; bubbleKind: BubbleKind;
  selected: ObjectSelection; onSelect: (selection: ObjectSelection) => void;
  onCommit: (next: MangaObjects) => void;
};
type Gesture = { id: number; start: MangaPoint; rect?: MangaRect; selection?: ObjectSelection; resize?: boolean };

export default function MangaOverlay({ artistLevel, active, size, objects, mode, bubbleKind, selected, onSelect, onCommit }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<(MangaRect & { transforming: boolean }) | null>(null);
  const [vertices, setVertices] = useState<MangaPoint[]>([]);
  const features = artistFeatures[artistLevel];
  const editingObjects = mode === "select" && features.objectEditing;
  const editingBubbles = editingObjects || mode === "bubble";
  // A cancelled gesture never commits a draft to the project or its history.
  useLayoutEffect(() => {
    const g = gesture.current;
    gesture.current = null;
    if (g && svgRef.current?.hasPointerCapture(g.id)) svgRef.current.releasePointerCapture(g.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- discard transient gesture UI when tool availability changes
    setDraft(null);
    setVertices([]);
  }, [mode, artistLevel, active]);
  const point = (e: PointerEvent<SVGSVGElement | SVGElement>): MangaPoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(size.width, (e.clientX - rect.left) / rect.width * size.width)), y: Math.max(0, Math.min(size.height, (e.clientY - rect.top) / rect.height * size.height)) };
  };
  const editableSelection = selected && (selected.kind !== "panels" || features.advancedPanels)
    && (editingObjects || (editingBubbles && selected.kind === "bubbles")) ? selected : null;
  const selectedObject = editableSelection ? objects[editableSelection.kind].find((o) => o.id === editableSelection.id) : undefined;
  const rect = draft?.transforming ? draft : selectedObject;
  const handle = Math.max(8, size.width / (features.objectEditing ? 120 : 12));
  const beginTransform = (e: PointerEvent<SVGElement>, selection: ObjectSelection, resize = false) => {
    if (!active || e.button !== 0 || !selection || (selection.kind === "panels" && !features.advancedPanels)
      || !(editingObjects || (editingBubbles && selection.kind === "bubbles"))) return;
    e.preventDefault(); e.stopPropagation();
    const object = selection && objects[selection.kind].find((o) => o.id === selection.id);
    if (!object) return;
    onSelect(selection);
    gesture.current = { id: e.pointerId, start: point(e), rect: { x: object.x, y: object.y, width: object.width, height: object.height }, selection, resize };
    svgRef.current!.setPointerCapture(e.pointerId);
  };
  const finishPolygon = () => {
    if (!active || mode !== "polygon" || !features.polygonPanels || vertices.length < 3) return;
    const x = Math.min(...vertices.map((p) => p.x)), y = Math.min(...vertices.map((p) => p.y));
    const width = Math.max(...vertices.map((p) => p.x)) - x, height = Math.max(...vertices.map((p) => p.y)) - y;
    if (width < 8 || height < 8) return;
    const panel: MangaPanel = { id: crypto.randomUUID(), x, y, width, height, points: vertices.map((p) => ({ x: (p.x - x) / width, y: (p.y - y) / height })), border: 4, inset: 0 };
    onCommit({ ...objects, panels: [...objects.panels, panel] }); onSelect({ kind: "panels", id: panel.id }); setVertices([]);
  };
  const end = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current;
    if (!active || !g || g.id !== e.pointerId) return;
    e.stopPropagation();
    const p = point(e);
    const bounds: MangaRect = draft ? { x: draft.x, y: draft.y, width: draft.width, height: draft.height } : { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), width: Math.abs(p.x - g.start.x), height: Math.abs(p.y - g.start.y) };
    gesture.current = null; setDraft(null);
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    if (g.selection) {
      if (!draft) return;
      const next = structuredClone(objects);
      const object = next[g.selection.kind].find((o) => o.id === g.selection!.id);
      if (object) {
        Object.assign(object, transformMangaObject(object, bounds)); onCommit(next);
      }
      return;
    }
    if (bounds.width < 8 || bounds.height < 8) return;
    const id = crypto.randomUUID();
    if (mode === "rectangle" && features.advancedPanels) {
      const panel: MangaPanel = { ...bounds, id, border: 4, inset: 0, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] };
      onCommit({ ...objects, panels: [...objects.panels, panel] }); onSelect({ kind: "panels", id });
    } else if (mode === "bubble") {
      const bubble: MangaBubble = { ...bounds, id, kind: bubbleKind, text: "Dialogue", fontSize: Math.max(12, Math.round(size.width / 40)), align: "center", border: 3, tail: { x: bounds.x + bounds.width * 0.7, y: bounds.y + bounds.height * 1.35 }, hasTail: bubbleKind !== "narration" };
      onCommit({ ...objects, bubbles: [...objects.bubbles, bubble] }); onSelect({ kind: "bubbles", id });
    } else if (mode === "tone") {
      const tone: MangaTone = { ...bounds, id, pattern: "dots", density: 35, scale: 12, rotation: 0, opacity: 65, panelId: objects.clipPanelId ?? undefined };
      onCommit({ ...objects, tones: [...objects.tones, tone] }); onSelect({ kind: "tones", id });
    }
  };
  return <>
    <svg ref={svgRef} aria-label="Manga object editing surface" viewBox={`0 0 ${size.width} ${size.height}`} className={`absolute inset-0 z-[5] h-full w-full touch-none ${!active || mode === "ink" ? "pointer-events-none" : "cursor-crosshair"}`}
      onPointerDown={(e) => {
        if (!active || mode === "ink" || e.button !== 0
          || (mode === "rectangle" && !features.advancedPanels)
          || (mode === "polygon" && !features.polygonPanels)) return;
        e.stopPropagation(); e.preventDefault();
        if (mode === "select") { onSelect(null); return; }
        const p = point(e);
        if (mode === "polygon") { setVertices((old) => old.length < 256 ? [...old, p] : old); return; }
        gesture.current = { id: e.pointerId, start: p }; e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const g = gesture.current; if (!g || g.id !== e.pointerId) return;
        e.stopPropagation(); const p = point(e);
        if (g.rect) {
          setDraft(g.resize ? { ...g.rect, transforming: true, width: Math.max(8, Math.min(size.width - g.rect.x, p.x - g.rect.x)), height: Math.max(8, Math.min(size.height - g.rect.y, p.y - g.rect.y)) }
            : { ...g.rect, transforming: true, x: Math.max(0, Math.min(size.width - g.rect.width, g.rect.x + p.x - g.start.x)), y: Math.max(0, Math.min(size.height - g.rect.height, g.rect.y + p.y - g.start.y)) });
        } else setDraft({ transforming: false, x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), width: Math.abs(p.x - g.start.x), height: Math.abs(p.y - g.start.y) });
      }} onPointerUp={end} onPointerCancel={() => { gesture.current = null; setDraft(null); }}
      onLostPointerCapture={() => { gesture.current = null; setDraft(null); }}>
      {editingObjects && <>
        {features.advancedPanels && objects.panels.map((o) => <polygon key={o.id} points={panelVertices(o).map((p) => `${p.x},${p.y}`).join(" ")} fill="transparent" stroke={selected?.id === o.id ? "#a78bfa" : "transparent"} strokeWidth={2} onPointerDown={(e) => beginTransform(e, { kind: "panels", id: o.id })} />)}
        {objects.tones.map((o) => <rect key={o.id} {...{ x: o.x, y: o.y, width: o.width, height: o.height }} fill="transparent" stroke={selected?.id === o.id ? "#a78bfa" : "transparent"} onPointerDown={(e) => beginTransform(e, { kind: "tones", id: o.id })} />)}
      </>}
      {editingBubbles && objects.bubbles.map((o) => <rect key={o.id} {...{ x: o.x, y: o.y, width: o.width, height: o.height }} fill="transparent" stroke={selected?.id === o.id ? "#a78bfa" : "transparent"} className="cursor-move" onPointerDown={(e) => beginTransform(e, { kind: "bubbles", id: o.id })} />)}
      {draft && !draft.transforming && <rect x={draft.x} y={draft.y} width={draft.width} height={draft.height} fill="#a78bfa22" stroke="#8b5cf6" strokeWidth={2} pointerEvents="none" />}
      {rect && editableSelection && <g fill="none" stroke="#8b5cf6" strokeWidth={2}><rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} strokeDasharray="6 4" pointerEvents="none" /><rect x={rect.x + rect.width - handle / 2} y={rect.y + rect.height - handle / 2} width={handle} height={handle} fill="#8b5cf6" className="cursor-se-resize" onPointerDown={(e) => beginTransform(e, editableSelection, true)} /></g>}
      {mode === "polygon" && vertices.length > 0 && <polyline points={vertices.map((p) => `${p.x},${p.y}`).join(" ")} fill="#a78bfa22" stroke="#8b5cf6" strokeWidth={3} />}
    </svg>
    {active && mode === "polygon" && vertices.length > 0 && createPortal(<div data-canvas-controls className="fixed top-20 left-28 z-40 flex gap-3 rounded-xl border border-violet-400/40 bg-zinc-950 p-3 text-xs text-violet-100 shadow-xl" onPointerDown={(e) => e.stopPropagation()}><button type="button" disabled={vertices.length < 3} className="disabled:opacity-40" onClick={finishPolygon}>Finish polygon ({vertices.length})</button><button type="button" onClick={() => setVertices([])}>Cancel polygon</button></div>, document.body)}
  </>;
}
