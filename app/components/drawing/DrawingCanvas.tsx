"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject, type PointerEvent as ReactPointerEvent } from "react";
import type { CanvasDimensions } from "../../lib/canvas/canvasDocument";
import type { PrintSettings } from "../../lib/settings/printPresets";
import { isPenEraser } from "../../lib/input/tabletInput";
import BrushCursor from "./BrushCursor";
import type { Tool } from "../types";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";

type DrawingCanvasProps = {
  artistLevel?: ArtistLevel;
  overlay?: ReactNode;
  drawingDisabled?: boolean;
  cursorSize: number;
  cursorTool: Tool;
  cursorEnabled: boolean;
  controlsBottom?: number;
  onionPrevious?: HTMLCanvasElement;
  onionNext?: HTMLCanvasElement;
  printSettings?: PrintSettings;
  selectionOverlayRef: RefObject<HTMLDivElement | null>;
  dimensions: CanvasDimensions;
  drawingAreaRef: RefObject<HTMLDivElement | null>;
  displayCanvasRef: RefObject<HTMLCanvasElement | null>;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event?: ReactPointerEvent<HTMLDivElement>) => void;
};

function OnionPreview({ source, label }: { source: HTMLCanvasElement; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const canvas = ref.current; if (!canvas) return; canvas.width = source.width; canvas.height = source.height; canvas.getContext("2d")?.drawImage(source, 0, 0); }, [source]);
  return <canvas ref={ref} aria-label={label} className="pointer-events-none absolute inset-0 h-full w-full opacity-25" />;
}

export default function DrawingCanvas({
  artistLevel = "expert",
  overlay,
  drawingDisabled = false,
  cursorSize,
  cursorTool,
  cursorEnabled,
  controlsBottom = 20,
  onionPrevious,
  onionNext,
  printSettings,
  selectionOverlayRef,
  dimensions,
  drawingAreaRef,
  displayCanvasRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
}: DrawingCanvasProps) {
  const zoomAllowed = artistFeatures[artistLevel].zoom;
  const zoomAllowedRef = useRef(zoomAllowed);
  const viewportRef = useRef<HTMLDivElement>(null);
  const spacePressed = useRef(false);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);
  const drawingPointer = useRef<number | null>(null);
  const lastPenSeen = useRef(-Infinity);
  const [handModeRequested, setHandMode] = useState(false);
  const handMode = zoomAllowed && handModeRequested;
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  // Update input permissions without reconnecting the resize observer or fitting.
  useEffect(() => {
    zoomAllowedRef.current = zoomAllowed;
    if (zoomAllowed) return;
    spacePressed.current = false;
    const pointer = pan.current?.id;
    pan.current = null;
    const viewport = viewportRef.current;
    if (pointer !== undefined && viewport?.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
  }, [zoomAllowed]);
  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const scale = Math.max(0.02, Math.min(1, (viewport.clientWidth - 64) / dimensions.width, (viewport.clientHeight - 124 - controlsBottom) / dimensions.height));
    setView({ scale, x: (viewport.clientWidth - dimensions.width * scale) / 2, y: (viewport.clientHeight - dimensions.height * scale) / 2 });
  }, [dimensions.width, dimensions.height, controlsBottom]);

  const zoom = useCallback((factor: number, x?: number, y?: number) => {
    const viewport = viewportRef.current;
    if (!zoomAllowedRef.current || !viewport || drawingPointer.current !== null || pan.current) return;
    const px = x ?? viewport.clientWidth / 2;
    const py = y ?? viewport.clientHeight / 2;
    setView((previous) => {
      const scale = Math.max(0.02, Math.min(8, previous.scale * factor));
      const ratio = scale / previous.scale;
      return { scale, x: px - (px - previous.x) * ratio, y: py - (py - previous.y) * ratio };
    });
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(fit);
    observer.observe(viewport);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (!zoomAllowedRef.current) { event.stopPropagation(); return; }
      if (event.ctrlKey || event.metaKey) {
        const rect = viewport.getBoundingClientRect();
        zoom(Math.exp(-event.deltaY * 0.005), event.clientX - rect.left, event.clientY - rect.top);
      } else if (drawingPointer.current === null && !pan.current) {
        setView((previous) => ({ ...previous, x: previous.x - event.deltaX, y: previous.y - event.deltaY }));
      }
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    const onKeyDown = (event: KeyboardEvent) => {
      if (!zoomAllowedRef.current) return;
      if (event.code !== "Space" || document.querySelector("dialog[open]") || (event.target instanceof Element && event.target.closest("input,textarea,select,button,[contenteditable]"))) return;
      event.preventDefault(); spacePressed.current = true;
    };
    const clearSpace = () => { spacePressed.current = false; };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", clearSpace);
    window.addEventListener("blur", clearSpace);
    return () => {
      observer.disconnect(); viewport.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown); window.removeEventListener("keyup", clearSpace); window.removeEventListener("blur", clearSpace);
    };
  }, [fit, zoom]);

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pan.current?.id === event.pointerId) { pan.current = null; event.stopPropagation(); }
    if (drawingPointer.current === event.pointerId) {
      drawingPointer.current = null; onPointerUp(event);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      const area = drawingAreaRef.current;
      if (area?.hasPointerCapture(event.pointerId)) area.releasePointerCapture(event.pointerId);
    }
  };

  useEffect(() => {
    const finish = () => {
      spacePressed.current = false;
      const panPointer = pan.current?.id;
      pan.current = null;
      const viewport = viewportRef.current;
      if (panPointer !== undefined && viewport?.hasPointerCapture(panPointer)) viewport.releasePointerCapture(panPointer);
      const pointer = drawingPointer.current;
      drawingPointer.current = null;
      if (pointer !== null) {
        onPointerUp();
        const area = drawingAreaRef.current;
        if (area?.hasPointerCapture(pointer)) area.releasePointerCapture(pointer);
      }
    };
    const onVisibility = () => { if (document.hidden) finish(); };
    window.addEventListener("blur", finish);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.removeEventListener("blur", finish); document.removeEventListener("visibilitychange", onVisibility); };
  }, [onPointerUp, drawingAreaRef]);

  return (
    <div ref={viewportRef} className="absolute inset-0 z-0 overflow-hidden bg-[#15121c] touch-none" onContextMenu={(e) => e.preventDefault()}
      onKeyDownCapture={(event) => {
        if (artistFeatures[artistLevel].brushSize || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
        if (event.key === "[" || event.key === "]") {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onPointerDownCapture={(e) => {
        if (e.target instanceof Element && e.target.closest("[data-canvas-controls]")) return;
        if (e.pointerType === "pen") lastPenSeen.current = performance.now();
        // Best-effort palm rejection; ordinary touch remains available without a pen nearby.
        if (e.pointerType === "touch" && performance.now() - lastPenSeen.current < 700) { e.preventDefault(); e.stopPropagation(); return; }
        if (drawingPointer.current !== null || pan.current) { e.stopPropagation(); return; }
        if (zoomAllowed && (handMode || spacePressed.current || e.button === 1)) {
          e.preventDefault(); e.stopPropagation();
          pan.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMoveCapture={(e) => {
        if (e.pointerType === "pen") lastPenSeen.current = performance.now();
        const current = pan.current;
        if (current?.id !== e.pointerId) return;
        e.stopPropagation();
        if (!zoomAllowed) return;
        const dx = e.clientX - current.x, dy = e.clientY - current.y;
        current.x = e.clientX; current.y = e.clientY;
        setView((previous) => ({ ...previous, x: previous.x + dx, y: previous.y + dy }));
      }}
      onPointerUpCapture={finishPointer} onPointerCancelCapture={finishPointer} onLostPointerCapture={finishPointer}
    >
      <div
        ref={drawingAreaRef}
        tabIndex={0}
        role="region"
        aria-label="Drawing surface"
        onPointerDown={(e) => {
          if (drawingDisabled) return;
          if ((e.button !== 0 && !isPenEraser(e)) || drawingPointer.current !== null) return;
          e.preventDefault();
          // Return keyboard shortcuts to the canvas after editing palette/settings inputs.
          e.currentTarget.focus({ preventScroll: true });
          drawingPointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          onPointerDown(e);
        }}
        onPointerMove={(e) => {
          if (drawingPointer.current !== e.pointerId) return;
          if (e.buttons === 0) { finishPointer(e); return; }
          e.preventDefault(); onPointerMove(e);
        }}
        className={`absolute top-0 left-0 origin-top-left touch-none shadow-2xl shadow-black/50 ${handMode ? "cursor-grab" : "cursor-crosshair"}`}
        style={{ width: dimensions.width, height: dimensions.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, backgroundColor: "#e4e4e7", backgroundImage: "conic-gradient(#b8b8c2 25%, transparent 0 50%, #b8b8c2 0 75%, transparent 0)", backgroundSize: "16px 16px" }}
      >
        <canvas
          ref={displayCanvasRef}
          width={dimensions.width}
          height={dimensions.height}
          className="absolute inset-0 h-full w-full pointer-events-none"
        />
        {printSettings?.preset === "Manga Manuscript" && printSettings.showGuides && <div aria-label="Bleed boundary" className="pointer-events-none absolute inset-0 border border-dashed border-rose-400"><div aria-label="Trim guide" className="absolute border border-dashed border-cyan-500" style={{ inset: printSettings.bleedMm / 25.4 * printSettings.dpi }} /></div>}
        {onionPrevious && <OnionPreview source={onionPrevious} label="Previous frame onion skin" />}
        {onionNext && <OnionPreview source={onionNext} label="Next frame onion skin" />}
        <div ref={selectionOverlayRef} aria-label="Rectangular selection mask" className="pointer-events-none absolute border border-dashed border-white shadow-[0_0_0_1px_#8b5cf6]" style={{ display: "none" }} />
        {overlay}
      </div>
      <BrushCursor areaRef={drawingAreaRef} viewportRef={viewportRef} panRef={pan} spaceRef={spacePressed} size={cursorSize} tool={cursorTool} enabled={cursorEnabled && !handMode} view={view} />
      {zoomAllowed && <div data-canvas-controls style={{ bottom: `calc(${controlsBottom}px + var(--canvas-controls-offset))` }} onPointerDownCapture={(e) => e.stopPropagation()} className="fixed left-1/2 z-10 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-2xl border border-white/15 bg-zinc-950/90 p-1.5 text-xs text-zinc-200 shadow-xl backdrop-blur-xl [--canvas-controls-offset:128px] sm:[--canvas-controls-offset:0px]">
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.25)} className="rounded-lg px-3 py-2 hover:bg-white/10">−</button>
        <span aria-label="Canvas zoom" className="min-w-12 text-center tabular-nums">{Math.round(view.scale * 100)}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => zoom(1.25)} className="rounded-lg px-3 py-2 hover:bg-white/10">+</button>
        <button type="button" onClick={fit} className="rounded-lg px-3 py-2 hover:bg-white/10">Fit</button>
        <button type="button" aria-pressed={handMode} title="Pan mode for mouse or touch. Also hold Space or drag with the middle mouse button." onClick={() => setHandMode(!handMode)} className={`rounded-lg px-3 py-2 ${handMode ? "bg-violet-400/20 text-violet-200" : "hover:bg-white/10"}`}>Pan</button>
      </div>}
    </div>
  );
}
