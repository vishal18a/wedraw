"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createBrushEngine, drawBrushSegment } from "../../lib/brushes/brushEngine";
import { defaultBrushPresets } from "../../lib/brushes/brushPresets";
import { loadPNGBrushTip } from "../../lib/brushes/brushTips";
import { drawTaperedStroke } from "../../lib/brushes/brushStroke";
import { renderModeEnabled } from "../../lib/brushes/renderMode";
import { isMangaBrush } from "../../lib/brushes/mangaBrushes";
import type { BrushInput, BrushPreset, BrushTip, FunctionalBrushType } from "../../lib/brushes/types";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";

type BrushLibraryProps = {
  artistLevel?: ArtistLevel;
  activePreset: BrushPreset;
  bottomInset?: number;
  textureTip?: BrushTip;
  onTextureTipChange: (tip: BrushTip | undefined) => void;
  isOpen: boolean;
  activeBrush: FunctionalBrushType;
  onSelectBrush: (type: FunctionalBrushType) => void;
  onClose: () => void;
};

function BrushPreview({ preset }: { preset: BrushPreset }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const width = 240;
    const height = 64;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.scale(ratio, ratio);
    const engine = createBrushEngine(preset);
    let previous = { x: 24, y: 32 };
    const manga = isMangaBrush(preset.type);
    const points: BrushInput[] = [{ point: previous, pressure: manga ? 0.15 : undefined }];
    const tapered = renderModeEnabled(preset) || (preset.taper && (preset.taper.startThickness !== 100 || preset.taper.endThickness !== 100));

    for (let x = 26; x <= width - 24; x += 2) {
      const point = { x, y: 32 + Math.sin((x - 24) / 192 * Math.PI * 2) * 9 };
      const pressure = manga ? 0.15 + 0.85 * Math.sin((x - 24) / 192 * Math.PI) : undefined;
      if (tapered) points.push({ point, pressure });
      else drawBrushSegment(context, engine, {
        from: previous,
        to: point,
        color: "#ddd6fe",
        pressure,
      });
      previous = point;
    }
    if (tapered) drawTaperedStroke(context, engine, points, "#ddd6fe");
  }, [preset]);

  return <canvas ref={canvasRef} aria-hidden="true" className="h-16 w-full" />;
}

export default function BrushLibrary({ artistLevel = "expert", isOpen, activeBrush, activePreset, onSelectBrush, onClose, textureTip, onTextureTipChange, bottomInset = 0 }: BrushLibraryProps) {
  const customTipsAllowed = artistFeatures[artistLevel].advancedBrush;
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const uploadRef = useRef(0);
  const [tipError, setTipError] = useState("");
  const presets = useMemo(() => defaultBrushPresets.map((preset) => preset.type === activeBrush ? activePreset : preset.type === "texture"
    ? { ...preset, texture: { ...preset.texture, tip: customTipsAllowed ? textureTip : undefined } } : preset), [textureTip, activeBrush, activePreset, customTipsAllowed]);

  useEffect(() => {
    if (!isOpen) return;
    const panel = panelRef.current;
    const previousFocus = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!panel?.contains(event.target) && !event.target.closest('[aria-controls="brush-library"]')) {
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      if (panel?.contains(document.activeElement) && previousFocus instanceof HTMLElement) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [isOpen, onClose]);

  return (
    <section
      ref={panelRef}
      id="brush-library"
      style={{ maxHeight: `calc(100dvh - ${40 + bottomInset}px)` }}
      aria-labelledby="brush-library-title"
      aria-hidden={!isOpen}
      inert={!isOpen}
      className={`fixed top-5 left-28 z-30 flex max-h-[calc(100dvh-2.5rem)] w-[min(22rem,calc(100vw-8rem))] origin-top-left flex-col overflow-hidden rounded-3xl border border-white/15 bg-zinc-950/95 text-zinc-100 shadow-2xl shadow-black/30 backdrop-blur-xl transition-[opacity,transform,visibility] duration-200 motion-reduce:transition-none ${isOpen ? "visible scale-100 opacity-100" : "pointer-events-none invisible scale-95 opacity-0"}`}
    >
      <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <h2 id="brush-library-title" className="text-base font-semibold tracking-tight">Brush Library</h2>
          <p className="mt-1 text-xs text-zinc-400">Choose your next mark</p>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close Brush Library" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xl text-zinc-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400">×</button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-3">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="group" aria-label="Available brushes">
          {presets.map((preset) => {
            const selected = activeBrush === preset.type;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectBrush(preset.type)}
                title={preset.description}
                className={`min-w-0 overflow-hidden rounded-2xl border text-left transition-[background-color,border-color,transform] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 motion-reduce:transition-none ${selected ? "border-violet-400/80 bg-violet-400/15 text-violet-100" : "border-white/10 bg-white/5 hover:-translate-y-0.5 hover:border-white/30 hover:bg-white/10"}`}
              >
                <BrushPreview preset={preset} />
                <div className="flex items-center justify-between gap-1 px-3 pb-3 text-xs font-medium">
                  <span>{preset.name}</span>
                  {selected && <span aria-hidden="true" className="text-violet-300">✓</span>}
                </div>
              </button>
            );
          })}
        </div>
        {customTipsAllowed && activeBrush === "texture" && (
          <div className="mt-3 rounded-2xl border border-violet-400/20 bg-violet-400/5 p-3 text-xs text-zinc-300">
            <label className="block">
              <span className="font-medium text-violet-200">PNG brush tip</span>
              <input aria-label="Import PNG brush tip" type="file" accept="image/png,.png" className="mt-2 block w-full text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-violet-400/20 file:px-3 file:py-2 file:text-violet-200" onChange={async (event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (!file || !customTipsAllowed) return;
                const request = ++uploadRef.current;
                setTipError("");
                try {
                  const tip = await loadPNGBrushTip(file);
                  if (request === uploadRef.current) onTextureTipChange(tip);
                } catch (error) {
                  if (request === uploadRef.current) setTipError(error instanceof Error ? error.message : "Unable to load PNG tip.");
                }
              }} />
            </label>
            <p className="mt-2 break-words text-zinc-400">{textureTip ? textureTip.name : "Procedural sponge texture"}. Transparent PNG or dark tip on white.</p>
            {textureTip && <button type="button" onClick={() => { uploadRef.current++; onTextureTipChange(undefined); setTipError(""); }} className="mt-2 text-violet-300 underline underline-offset-4">Use procedural texture</button>}
            {tipError && <p role="alert" className="mt-2 text-rose-300">{tipError}</p>}
          </div>
        )}
      </div>
      <p className="border-t border-white/10 px-5 py-3 text-[11px] text-zinc-400">Live renderer previews · Each brush restores its saved settings</p>
    </section>
  );
}
