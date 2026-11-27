"use client";

import { faBrush, faDroplet } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { FunctionalBrushType } from "../../lib/brushes/types";
import type { Tool } from "../types";

type ColorBlendingPanelProps = {
  isOpen: boolean;
  activeBrush: FunctionalBrushType;
  activeTool: Tool;
  blendAvailable: boolean;
  blendBrushActive: boolean;
  blendSize: number;
  blendStrength: number;
  blendSoftness: number;
  wetPaint: boolean;
  colorPickup: number;
  wetness: number;
  sampleAllLayers: boolean;
  brushSettingsStorageError: string;
  size: number;
  strength: number;
  softness: number;
  opacity: number;
  onClose: () => void;
  onSelectAirbrush: () => void;
  onSelectBlendBrush: () => void;
  onChangeBlendSize: (value: number) => void;
  onChangeBlendStrength: (value: number) => void;
  onChangeBlendSoftness: (value: number) => void;
  onChangeWetPaint: (value: boolean) => void;
  onChangeColorPickup: (value: number) => void;
  onChangeWetness: (value: number) => void;
  onChangeSampleAllLayers: (value: boolean) => void;
  onChangeSize: (value: number) => void;
  onChangeStrength: (value: number) => void;
  onChangeSoftness: (value: number) => void;
  onChangeOpacity: (value: number) => void;
};

export default function ColorBlendingPanel({
  isOpen,
  activeBrush,
  activeTool,
  blendAvailable,
  blendBrushActive,
  blendSize,
  blendStrength,
  blendSoftness,
  wetPaint,
  colorPickup,
  wetness,
  sampleAllLayers,
  brushSettingsStorageError,
  size,
  strength,
  softness,
  opacity,
  onClose,
  onSelectAirbrush,
  onSelectBlendBrush,
  onChangeBlendSize,
  onChangeBlendStrength,
  onChangeBlendSoftness,
  onChangeWetPaint,
  onChangeColorPickup,
  onChangeWetness,
  onChangeSampleAllLayers,
  onChangeSize,
  onChangeStrength,
  onChangeSoftness,
  onChangeOpacity,
}: ColorBlendingPanelProps) {
  const airbrushActive = activeBrush === "airbrush" && activeTool === "pen";
  const blendControls = [
    { label: "Size", value: blendSize, min: 1, max: 200, suffix: "px", onChange: onChangeBlendSize },
    { label: "Strength", value: blendStrength, min: 0, max: 100, suffix: "%", onChange: onChangeBlendStrength },
    { label: "Softness", value: blendSoftness, min: 0, max: 100, suffix: "%", onChange: onChangeBlendSoftness },
  ];
  const controls = [
    { label: "Brush Size", value: size, min: 1, max: 100, suffix: "px", onChange: onChangeSize },
    { label: "Strength", value: strength, min: 0, max: 100, suffix: "%", onChange: onChangeStrength },
    { label: "Softness", value: softness, min: 0, max: 100, suffix: "%", onChange: onChangeSoftness },
    { label: "Opacity", value: opacity, min: 0, max: 100, suffix: "%", onChange: onChangeOpacity },
  ];

  return (
    <section
      id="color-blending-panel"
      aria-label="Color Blending"
      aria-hidden={!isOpen}
      inert={!isOpen}
      style={{ maxHeight: "calc(100dvh - 2.5rem)" }}
      className={`fixed top-20 left-28 z-30 flex w-[min(22rem,calc(100vw-8rem))] flex-col overflow-y-auto rounded-3xl border border-white/15 bg-zinc-950/95 text-zinc-100 shadow-2xl shadow-black/30 backdrop-blur-xl transition-[opacity,transform,visibility] duration-200 motion-reduce:transition-none ${
        isOpen ? "visible scale-100 opacity-100" : "pointer-events-none invisible scale-95 opacity-0"
      }`}
    >
      <header className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-violet-200">COLOR BLENDING</h2>
          <p className="mt-1 text-xs text-zinc-400">Implemented tools only</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close Color Blending" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xl text-zinc-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-violet-400">×</button>
      </header>
      <div className="space-y-4 overflow-y-auto p-4">
        <button
          type="button"
          aria-pressed={airbrushActive}
          onClick={onSelectAirbrush}
          className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-violet-400 ${
            airbrushActive ? "border-violet-400/80 bg-violet-400/15 text-violet-100" : "border-white/10 bg-white/5 hover:bg-white/10"
          }`}
        >
          <FontAwesomeIcon icon={faDroplet} className="text-violet-300" />
          <span>
            <span className="block text-sm font-medium">Soft Airbrush</span>
            <span className="mt-1 block text-[11px] leading-relaxed text-zinc-400">Paints a feathered gradient; it does not mix existing pixels.</span>
          </span>
        </button>
        {blendAvailable && <>
          <button
            type="button"
            aria-label="Blend Brush"
            aria-pressed={blendBrushActive}
            onClick={onSelectBlendBrush}
            className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-violet-400 ${
              blendBrushActive ? "border-violet-400/80 bg-violet-400/15 text-violet-100" : "border-white/10 bg-white/5 hover:bg-white/10"
            }`}
          >
            <FontAwesomeIcon icon={faBrush} className="text-violet-300" />
            <span>
              <span className="block text-sm font-medium">Blend Brush</span>
              <span className="mt-1 block text-[11px] leading-relaxed text-zinc-400">Mixes nearby pixels on the active layer.</span>
            </span>
          </button>
          <fieldset disabled={!blendBrushActive} className="space-y-3 disabled:opacity-45">
            {blendControls.map(({ label, value, min, max, suffix, onChange }) => (
              <label key={label} className="block text-xs text-zinc-300">
                <span className="mb-1 flex justify-between"><span>Blend {label}</span><span>{value}{suffix}</span></span>
                <input
                  type="range"
                  aria-label={`Blend Brush ${label}`}
                  min={min}
                  max={max}
                  step="1"
                  value={value}
                  onChange={(event) => onChange(Number(event.target.value))}
                  className="w-full cursor-pointer accent-violet-400"
                />
              </label>
            ))}
            <label className="flex items-center justify-between gap-3 text-xs text-zinc-300">
              <span>Wet Paint</span>
              <input type="checkbox" checked={wetPaint} onChange={(event) => onChangeWetPaint(event.target.checked)} className="accent-violet-400" />
            </label>
            {wetPaint && <>
              {[
                { label: "Color Pickup", value: colorPickup, onChange: onChangeColorPickup },
                { label: "Wetness", value: wetness, onChange: onChangeWetness },
              ].map(({ label, value, onChange }) => (
                <label key={label} className="block text-xs text-zinc-300">
                  <span className="mb-1 flex justify-between"><span>{label}</span><span>{value}%</span></span>
                  <input type="range" aria-label={`Blend Brush ${label}`} min="0" max="100" step="1" value={value} onChange={(event) => onChange(Number(event.target.value))} className="w-full cursor-pointer accent-violet-400" />
                </label>
              ))}
            </>}
            <label className="flex items-center justify-between gap-3 text-xs text-zinc-300">
              <span>Sample All Layers</span>
              <input type="checkbox" checked={sampleAllLayers} onChange={(event) => onChangeSampleAllLayers(event.target.checked)} className="accent-violet-400" />
            </label>
          </fieldset>
        </>}
        <fieldset disabled={!airbrushActive} className="space-y-3 disabled:opacity-45">
          {controls.map(({ label, value, min, max, suffix, onChange }) => (
            <label key={label} className="block text-xs text-zinc-300">
              <span className="mb-1 flex justify-between"><span>{label}</span><span>{value}{suffix}</span></span>
              <input
                type="range"
                aria-label={`Soft Airbrush ${label}`}
                min={min}
                max={max}
                step="1"
                value={value}
                onChange={(event) => onChange(Number(event.target.value))}
                className="w-full cursor-pointer accent-violet-400"
              />
            </label>
          ))}
        </fieldset>
        <p role="status" className="rounded-xl border border-amber-300/15 bg-amber-300/5 p-3 text-[11px] leading-relaxed text-amber-100/80">
          Smudge Tool and Blur Brush are not implemented in this app yet.
        </p>
        {brushSettingsStorageError && <p role="status" className="text-[11px] text-amber-200">{brushSettingsStorageError}</p>}
      </div>
    </section>
  );
}
