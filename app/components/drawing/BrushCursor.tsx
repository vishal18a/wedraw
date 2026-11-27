"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Tool } from "../types";
import { isPenEraser } from "../../lib/input/tabletInput";

type Props = {
  areaRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLDivElement | null>;
  panRef: RefObject<{ id: number } | null>;
  spaceRef: RefObject<boolean>;
  size: number;
  tool: Tool;
  enabled: boolean;
  view: { scale: number; x: number; y: number };
};

/** A DOM overlay stays visible even when a tablet hides the system cursor. */
export default function BrushCursor({ areaRef, viewportRef, panRef, spaceRef, size, tool, enabled, view }: Props) {
  const cursorRef = useRef<HTMLDivElement>(null);
  const lastPoint = useRef<{ x: number; y: number; eraser: boolean; pointerId: number; pen: boolean } | null>(null);

  useEffect(() => {
    const cursor = cursorRef.current, area = areaRef.current, viewport = viewportRef.current;
    if (!cursor || !area || !viewport) return;
    const hide = () => { cursor.style.display = "none"; cursor.dataset.visible = "false"; };
    if (!enabled) { hide(); lastPoint.current = null; return; }
    const paint = () => {
      if (panRef.current || spaceRef.current) { hide(); return; }
      const point = lastPoint.current;
      if (!point) { hide(); return; }
      const bounds = area.getBoundingClientRect(), clip = viewport.getBoundingClientRect();
      if (point.x < Math.max(bounds.left, clip.left) || point.x > Math.min(bounds.right, clip.right)
        || point.y < Math.max(bounds.top, clip.top) || point.y > Math.min(bounds.bottom, clip.bottom)) { hide(); return; }
      const brush = tool === "pen" || tool === "eraser" || tool === "liquify" || point.eraser;
      const diameter = tool === "liquify" ? Math.max(1, size * view.scale) : brush ? Math.max(8, size * view.scale) : 12;
      cursor.style.width = `${diameter}px`; cursor.style.height = `${diameter}px`;
      cursor.style.borderStyle = tool === "eraser" || point.eraser ? "dashed" : "solid";
      cursor.style.borderColor = tool === "liquify" ? "#c4b5fd" : "white";
      cursor.style.transform = `translate3d(${point.x - clip.left}px, ${point.y - clip.top}px, 0) translate(-50%, -50%)`;
      cursor.style.display = "block"; cursor.dataset.visible = "true";
    };
    const update = (event: PointerEvent) => {
      const tracked = lastPoint.current;
      if (tracked?.pen && tracked.pointerId !== event.pointerId && area.hasPointerCapture(tracked.pointerId)) return;
      if (event.pointerType === "touch" || event.button === 1 || panRef.current || spaceRef.current
        || !(event.target instanceof Node) || !area.contains(event.target)) {
        hide(); lastPoint.current = null; return;
      }
      lastPoint.current = { x: event.clientX, y: event.clientY, eraser: isPenEraser(event), pointerId: event.pointerId, pen: event.pointerType === "pen" };
      paint();
    };
    const clear = () => { hide(); lastPoint.current = null; };
    const cancel = (event: PointerEvent) => { if (lastPoint.current?.pointerId === event.pointerId) clear(); };
    const leave = (event: PointerEvent) => {
      // Keep tracking captured pen contact; move events check the canvas bounds.
      if (!area.hasPointerCapture(event.pointerId)) clear();
    };
    const visibility = () => { if (document.hidden) clear(); };
    const onKey = (event: KeyboardEvent) => { if (event.code === "Space") hide(); };
    document.addEventListener("pointermove", update, true);
    document.addEventListener("pointerdown", update, true);
    document.addEventListener("pointerup", update, true);
    document.addEventListener("pointercancel", cancel, true);
    area.addEventListener("pointerenter", update); area.addEventListener("pointerleave", leave);
    window.addEventListener("blur", clear); document.addEventListener("visibilitychange", visibility);
    window.addEventListener("keydown", onKey);
    paint();
    return () => {
      document.removeEventListener("pointermove", update, true);
      document.removeEventListener("pointerdown", update, true);
      document.removeEventListener("pointerup", update, true);
      document.removeEventListener("pointercancel", cancel, true);
      area.removeEventListener("pointerenter", update); area.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", clear); document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("keydown", onKey);
      hide();
    };
  }, [areaRef, viewportRef, panRef, spaceRef, size, tool, enabled, view]);

  return <div ref={cursorRef} aria-hidden="true" data-brush-cursor data-visible="false"
    className="pointer-events-none absolute top-0 left-0 z-[5] hidden rounded-full border"
    style={{ boxShadow: "0 0 0 1px #000, inset 0 0 0 1px #000", willChange: "transform" }}>
    <span className="absolute top-1/2 left-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-white" />
  </div>;
}
