"use client";

import type { Tool } from "../types";
import { useEffect, useRef } from "react";
import type { BrushEngine, BrushRenderSettings, BrushTaper } from "../../lib/brushes/types";
import { renderCompatibility } from "../../lib/brushes/renderMode";
import { drawTaperedStroke } from "../../lib/brushes/brushStroke";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";
import { brushSizePresets } from "../../lib/brushes/brushSettings";

type PenSettingsProps = {
  onClose?: () => void;
  artistLevel?: ArtistLevel;
  renderSettings: Readonly<BrushRenderSettings>;
  onChangeRenderSettings: (value: BrushRenderSettings) => void;
  renderStorageError: string;
  brushSettingsStorageError: string;
  brush: BrushEngine;
  taper: BrushTaper;
  onChangeTaper: (taper: BrushTaper) => void;
  bottomInset?: number;
  spacing: number;
  onChangeSpacing: (value: number) => void;
  activeTool: Tool;
  penSize: number;
  customSize: string;
  smoothness: number;
  penOpacity: number;
  selectedColor: string;
  onChangePenSize: (size: number) => void;
  onChangeCustomSize: (value: string) => void;
  onCustomSizeBlur: () => void;
  onChangeSmoothness: (value: number) => void;
  onChangePenOpacity: (value: number) => void;
};

export default function PenSettings({
  onClose,
  artistLevel = "expert",
  renderSettings,
  onChangeRenderSettings,
  renderStorageError,
  brushSettingsStorageError,
  brush,
  taper,
  onChangeTaper,
  bottomInset = 0,
  spacing,
  onChangeSpacing,
  activeTool,
  penSize,
  customSize,
  smoothness,
  penOpacity,
  selectedColor,
  onChangePenSize,
  onChangeCustomSize,
  onCustomSizeBlur,
  onChangeSmoothness,
  onChangePenOpacity,
}: PenSettingsProps) {
  const features = artistFeatures[artistLevel];
  const previewRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = previewRef.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || activeTool !== "pen") return;
    canvas.width = 480; canvas.height = 144;
    ctx.scale(2, 2);
    const points = Array.from({ length: 101 }, (_, i) => ({ point: { x: 20 + i * 2, y: 36 + Math.sin(i / 100 * Math.PI * 2) * 10 } }));
    drawTaperedStroke(ctx, brush, points, selectedColor, taper);
  }, [brush, taper, selectedColor, activeTool, features.advancedBrush]);
  if (!features.brushSize || activeTool === "bucket" || activeTool === "select" || activeTool === "liquify") return null;

  return (
    <div style={{ maxHeight: `max(88px, calc(100dvh - ${320 + bottomInset}px))` }} className="fixed top-36 left-20 z-20 w-[min(18rem,calc(100vw-6rem))] overflow-y-auto rounded-2xl border border-gray-200 bg-white p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-semibold text-black">
        {activeTool === "eraser" ? "Eraser Settings" : "Pen Settings"}
      </h2>{onClose && <button type="button" aria-label="Close brush settings" onClick={onClose} className="min-h-11 rounded-lg border border-violet-200 px-3 text-xs text-violet-900 hover:bg-violet-50">Close</button>}</div>
      {features.advancedBrush && activeTool === "pen" && <details className="mb-4 rounded-xl border border-violet-400/25 bg-[#1b1428] p-3 text-xs text-zinc-200">
        <summary className="cursor-pointer font-semibold text-violet-200">Advanced Brush Options</summary>
        <label className="mt-3 flex items-center justify-between gap-2">Enable Render Mode
          <input aria-label="Enable Render Mode" type="checkbox" role="switch" checked={!renderCompatibility(brush.preset.type) && renderSettings.enabled} disabled={!!renderCompatibility(brush.preset.type)} onChange={(event) => onChangeRenderSettings({ ...renderSettings, enabled: event.target.checked })} className="h-4 w-4 accent-violet-500" />
        </label>
        {renderCompatibility(brush.preset.type) ? <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">{renderCompatibility(brush.preset.type)}</p> : <>
          {renderSettings.enabled && ([ ["strength", "Render Strength"], ["edgeSoftness", "Edge Softness"], ["taperStrength", "Taper Strength"] ] as const).map(([key, label]) => <label key={key} className="mt-3 block">
            <span className="mb-1 flex justify-between"><span>{label}</span><span>{renderSettings[key]}%</span></span>
            <input aria-label={label} type="range" min="0" max="100" value={renderSettings[key]} onChange={(event) => onChangeRenderSettings({ ...renderSettings, [key]: Number(event.target.value) })} className="w-full accent-violet-400" />
          </label>)}
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">Saved per brush on this device. Curves and end taper finish on pen lift. Edge Softness feathers the outer edge, not the texture. Turn off for normal drawing.</p>
        </>}
        {renderStorageError && <p role="status" className="mt-2 text-[11px] text-amber-200">{renderStorageError}</p>}
      </details>}
      <div className="flex items-center gap-2">
        {brushSizePresets.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={penSize === option.size}
            onClick={() => onChangePenSize(option.size)}
            className={`rounded-lg px-3 py-2 text-sm ${
              penSize === option.size
                ? "bg-black text-white"
                : "bg-gray-100 text-black"
            }`}
          >
            {option.label}
          </button>
        ))}
        <div className="flex items-center gap-1 rounded-lg border px-2">
          <input
            type="number"
            aria-label="Custom brush size"
            min="1"
            max="100"
            step="1"
            value={customSize}
            onChange={(event) => onChangeCustomSize(event.target.value)}
            onBlur={onCustomSizeBlur}
            className="w-12 py-2 text-sm text-black outline-none"
          />
          <span className="text-xs text-gray-500">px</span>
        </div>
      </div>
      {brushSettingsStorageError && <p role="status" className="mt-2 text-[11px] text-amber-700">{brushSettingsStorageError}</p>}

      <div className="mt-4 flex items-center gap-3">
        <span className="text-xs text-gray-500">Preview</span>
        <div className="flex h-12 w-16 items-center justify-center overflow-hidden">
          <div
            style={{
              width: penSize,
              height: penSize,
              backgroundColor: activeTool === "eraser" ? "#CCCCCC" : selectedColor,
            }}
            className="shrink-0 rounded-full"
          />
        </div>
        <span className="text-xs text-gray-600">{penSize}px</span>
      </div>

      <div className="mt-4 border-t border-gray-200 pt-4">
        {(activeTool === "pen" || activeTool === "eraser") && (
          <label className="mb-4 block">
            <span className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-black">{activeTool === "eraser" ? "Eraser Smoothness" : "Pen Smoothness"}</span>
              <span className="text-sm text-gray-500">{smoothness}%</span>
            </span>
            <input
              type="range"
              aria-label={activeTool === "eraser" ? "Eraser Smoothness" : "Pen Smoothness"}
              min="0"
              max="100"
              value={smoothness}
              onChange={(event) => onChangeSmoothness(Number(event.target.value))}
              className="w-full cursor-pointer accent-black"
            />
            <span className="mt-1 flex justify-between text-xs text-gray-400">
              <span>0% Raw</span>
              <span>100% Smooth</span>
            </span>
          </label>
        )}
        {features.advancedBrush && <details>
        <summary className="mb-3 cursor-pointer text-sm font-semibold text-black">Advanced Stroke Settings</summary>
        {activeTool === "pen" && (
          <label className="mt-4 block text-xs text-gray-500">
            <span className="mb-2 flex justify-between"><span>Spacing</span><span>{spacing}% of size</span></span>
            <input aria-label="Brush spacing" type="range" min="1" max="100" value={spacing} onChange={(event) => onChangeSpacing(Number(event.target.value))} className="w-full cursor-pointer accent-black" />
          </label>
        )}
        {activeTool === "pen" && (
          <section aria-label="Stroke taper" className="mt-4 rounded-xl border border-violet-200 bg-violet-50/70 p-3">
            <h3 className="text-sm font-semibold text-violet-950">Stroke taper</h3>
            <canvas ref={previewRef} aria-label="Stroke taper preview" className="mt-2 h-[72px] w-full rounded-lg bg-white" />
            {(["startThickness", "endThickness"] as const).map((key) => {
              const label = key === "startThickness" ? "Thickness of Start" : "Thickness of End";
              return <label key={key} className="mt-3 block text-xs text-violet-950">
                <span className="mb-2 flex justify-between"><span>{label}</span><span>{taper[key]}%</span></span>
                <input type="range" aria-label={label} min="0" max="100" step="1" value={taper[key]} onChange={(event) => onChangeTaper({ ...taper, [key]: Number(event.target.value) })} className="w-full cursor-pointer accent-violet-600" />
              </label>;
            })}
            <p className="mt-2 text-[11px] leading-relaxed text-violet-800">0% pointed · 100% full width. End taper finishes on pen lift; dots stay round.</p>
            <button type="button" onClick={() => onChangeTaper({ startThickness: 100, endThickness: 100 })} className="mt-2 text-xs text-violet-700 underline underline-offset-2">Reset taper</button>
          </section>
        )}
        </details>}
        {features.brushOpacity && activeTool === "pen" && (
          <div className="mt-4 border-t border-gray-200 pt-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-black">Pen Opacity</h3>
              <span className="text-sm text-gray-500">{penOpacity}%</span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                aria-label="Brush opacity"
                min="0"
                max="100"
                value={penOpacity}
                onChange={(event) =>
                  onChangePenOpacity(Number(event.target.value))
                }
                className="min-w-0 flex-1 cursor-pointer accent-black"
              />
              <input
                type="number"
                aria-label="Brush opacity percentage"
                min="0"
                max="100"
                value={penOpacity}
                onChange={(event) =>
                  onChangePenOpacity(
                    Math.min(100, Math.max(0, Number(event.target.value))),
                  )
                }
                className="w-14 rounded-lg border border-gray-300 p-1 text-center text-sm text-black outline-none"
              />
              <span className="text-xs text-gray-500">%</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
