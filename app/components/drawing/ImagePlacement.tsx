"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { CanvasDimensions, ImportedPicture } from "../../lib/canvas/canvasDocument";
import { fitImagePlacement, paintTransformedImage, placementPoint, resizeImagePlacement, rotateImagePlacement, type ImagePlacementRect, type ResizeCorner } from "../../lib/canvas/imagePlacement";

type Props = {
  image: ImportedPicture;
  dimensions: CanvasDimensions;
  areaRef: RefObject<HTMLDivElement | null>;
  controlsBottom: number;
  onApply: (placement: ImagePlacementRect) => void;
  onCancel: () => void;
};

export default function ImagePlacement({ image, dimensions, areaRef, controlsBottom, onApply, onCancel }: Props) {
  const [box, setBox] = useState(() => fitImagePlacement(image, dimensions));
  const [error, setError] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; start: ImagePlacementRect; point: { x: number; y: number }; corner?: ResizeCorner } | null>(null);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    const odd = Math.abs((box.quarterTurns ?? 0) % 2) === 1;
    const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round((odd ? image.height : image.width) * scale));
    canvas.height = Math.max(1, Math.round((odd ? image.width : image.height) * scale));
    const ctx = canvas.getContext("2d");
    if (ctx) paintTransformedImage(ctx, image.bitmap, { x: 0, y: 0, width: canvas.width, height: canvas.height, quarterTurns: box.quarterTurns, mirrorX: box.mirrorX, mirrorY: box.mirrorY });
  }, [image, box.quarterTurns, box.mirrorX, box.mirrorY]);

  const apply = () => {
    try { onApply(box); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not place this image."); }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("input,textarea,select,[contenteditable]")) return;
      if (event.key === "Escape") { event.preventDefault(); onCancel(); }
      else if (event.key === "Enter") { event.preventDefault(); apply(); }
      else if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        setBox((previous) => ({ ...previous,
          x: previous.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0),
          y: previous.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0) }));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const point = (event: ReactPointerEvent<HTMLDivElement>) => {
    const area = areaRef.current;
    return area ? placementPoint(event.clientX, event.clientY, area.getBoundingClientRect(), dimensions) : { x: 0, y: 0 };
  };
  const start = (event: ReactPointerEvent<HTMLDivElement>, corner?: ResizeCorner) => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault(); event.stopPropagation();
    drag.current = { id: event.pointerId, start: { ...box }, point: point(event), corner };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    const position = point(event);
    setBox(current.corner ? resizeImagePlacement(current.start, current.corner, position)
      : { ...current.start, x: current.start.x + position.x - current.point.x, y: current.start.y + position.y - current.point.y });
  };
  const finish = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    // Include a final coordinate even when the browser skips the last move event.
    if (event.type === "pointerup") move(event);
    drag.current = null; event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const controls = <div data-canvas-controls role="region" aria-label="Image placement controls" style={{ bottom: controlsBottom + 62 }}
    className="fixed left-1/2 z-40 flex max-h-[calc(100dvh-7rem)] w-[min(46rem,calc(100vw-2rem))] -translate-x-1/2 flex-wrap items-center justify-center gap-2 overflow-y-auto rounded-2xl border border-violet-400/30 bg-zinc-950/95 p-3 text-xs text-zinc-200 shadow-2xl backdrop-blur-xl">
    <div className="basis-full text-center"><strong className="text-violet-200">Position image</strong><span className="ml-2">Drag to move · corners resize</span><p className="mt-1 text-[10px] text-zinc-400">Arrow keys nudge · Enter applies · Esc cancels. Outside edges are cropped on Apply.</p></div>
    <span aria-label="Placed image dimensions" className="tabular-nums text-zinc-400">{Math.round(box.width)} × {Math.round(box.height)} px</span>
    <button type="button" onClick={() => setBox((previous) => ({ ...previous, x: (dimensions.width - previous.width) / 2, y: (dimensions.height - previous.height) / 2 }))} className="rounded-lg px-3 py-2 hover:bg-white/10">Center image</button>
    <button type="button" onClick={() => setBox((previous) => ({ ...previous, ...fitImagePlacement((previous.quarterTurns ?? 0) % 2 ? { width: image.height, height: image.width } : image, dimensions) }))} className="rounded-lg px-3 py-2 hover:bg-white/10">Fit image</button>
    <div role="group" aria-label="Image rotation and mirror" className="flex basis-full flex-wrap justify-center gap-1">
      <button type="button" aria-label="Rotate image left 90 degrees" onClick={() => setBox((previous) => rotateImagePlacement(previous, -1))} className="rounded-lg border border-white/15 px-3 py-2 hover:bg-violet-400/15">Rotate left 90°</button>
      <button type="button" aria-label="Rotate image right 90 degrees" onClick={() => setBox((previous) => rotateImagePlacement(previous, 1))} className="rounded-lg border border-white/15 px-3 py-2 hover:bg-violet-400/15">Rotate right 90°</button>
      <button type="button" aria-pressed={!!box.mirrorX} onClick={() => setBox((previous) => ({ ...previous, mirrorX: !previous.mirrorX }))} className={`rounded-lg border border-white/15 px-3 py-2 hover:bg-violet-400/15 ${box.mirrorX ? "bg-violet-400/20 text-violet-200" : ""}`}>Mirror image horizontally</button>
      <button type="button" aria-pressed={!!box.mirrorY} onClick={() => setBox((previous) => ({ ...previous, mirrorY: !previous.mirrorY }))} className={`rounded-lg border border-white/15 px-3 py-2 hover:bg-violet-400/15 ${box.mirrorY ? "bg-violet-400/20 text-violet-200" : ""}`}>Mirror image vertically</button>
    </div>
    <button type="button" onClick={onCancel} className="rounded-lg border border-white/15 px-3 py-2 hover:bg-white/10">Cancel import</button>
    <button type="button" onClick={apply} className="rounded-lg bg-violet-500 px-3 py-2 font-medium text-white hover:bg-violet-400">Apply image</button>
    {error && <p role="alert" className="basis-full text-center text-rose-300">{error}</p>}
  </div>;

  return <>
    <div role="group" aria-label="Move imported image" data-image-placement
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      className="absolute z-[6] cursor-move touch-none outline outline-1 outline-violet-400 shadow-[0_0_0_2px_#0008]"
      onPointerDown={(event) => start(event)} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
      <canvas ref={previewRef} aria-label={`Placement preview of ${image.name}`} className="pointer-events-none h-full w-full" />
      {(["nw", "ne", "sw", "se"] as const).map((corner) => <div key={corner} role="button" aria-label={`Resize image ${corner}`} tabIndex={-1}
        onPointerDown={(event) => start(event, corner)} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        style={{ left: corner.includes("w") ? 0 : "100%", top: corner.includes("n") ? 0 : "100%" }}
        className={`absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded border-2 border-zinc-950 bg-violet-300 shadow ${corner === "nw" || corner === "se" ? "cursor-nwse-resize" : "cursor-nesw-resize"}`} />)}
    </div>
    {typeof document !== "undefined" && createPortal(controls, document.body)}
  </>;
}
