"use client";

import type { LiquifyMode, LiquifySettings, LiquifyTwirlDirection } from "../../lib/canvas/liquify";

type Props = {
  isOpen: boolean;
  settings: LiquifySettings;
  bottomInset?: number;
  onChange: (changes: Partial<LiquifySettings>) => void;
  onClose: () => void;
};

const modes: { value: LiquifyMode; label: string }[] = [
  { value: "push", label: "Push" },
  { value: "pinch", label: "Pinch" },
  { value: "expand", label: "Expand" },
  { value: "twirl", label: "Twirl" },
  { value: "restore", label: "Restore" },
];

export default function LiquifyPanel({ isOpen, settings, bottomInset = 0, onChange, onClose }: Props) {
  if (!isOpen) return null;
  const range = (name: string, value: number, min: number, max: number, update: (next: number) => void, unit: string) => (
    <label className="mt-4 block text-xs text-zinc-300">
      <span className="mb-2 flex justify-between"><span>{name}</span><span className="tabular-nums text-violet-200">{value}{unit}</span></span>
      <input type="range" aria-label={name} min={min} max={max} step="1" value={value} onChange={(event) => update(Number(event.target.value))} className="w-full accent-violet-400" />
    </label>
  );
  return (
    <section
      role="region"
      aria-label="Liquify Settings"
      style={{ maxHeight: `calc(100dvh - ${112 + bottomInset}px)` }}
      className="fixed top-24 left-[5.5rem] z-20 w-[min(19rem,calc(100vw-7rem))] overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950/95 p-4 text-zinc-200 shadow-xl backdrop-blur-xl"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-violet-100">Liquify Settings</h2>
        <button type="button" onClick={onClose} aria-label="Close Liquify settings" className="min-h-9 rounded-lg border border-white/10 px-2 text-xs text-violet-200 hover:bg-white/10">Close</button>
      </div>
      {range("Thickness", settings.size, 1, 500, (size) => onChange({ size }), "px")}
      {range("Strength", settings.strength, 0, 100, (strength) => onChange({ strength }), "%")}
      {range("Softness", settings.softness, 0, 100, (softness) => onChange({ softness }), "%")}
      <fieldset className="mt-4">
        <legend className="mb-2 text-xs font-medium text-zinc-300">Mode</legend>
        <div className="grid grid-cols-3 gap-1">
          {modes.map(({ value, label }) => <button
            key={value}
            type="button"
            aria-pressed={settings.mode === value}
            onClick={() => onChange({ mode: value })}
            className={`min-h-9 rounded-lg border px-2 text-xs capitalize transition focus-visible:outline-2 focus-visible:outline-violet-400 ${
              settings.mode === value ? "border-violet-400/50 bg-violet-400/20 text-violet-100" : "border-white/10 text-zinc-300 hover:bg-white/10"
            }`}
          >{label}</button>)}
        </div>
      </fieldset>
      {settings.mode === "twirl" && <fieldset className="mt-4">
        <legend className="mb-2 text-xs font-medium text-zinc-300">Direction</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["clockwise", "counterclockwise"] as const satisfies readonly LiquifyTwirlDirection[]).map((direction) => <button
            key={direction}
            type="button"
            aria-pressed={settings.twirlDirection === direction}
            onClick={() => onChange({ twirlDirection: direction })}
            className={`min-h-9 rounded-lg border px-2 text-xs capitalize ${
              settings.twirlDirection === direction ? "border-violet-400/50 bg-violet-400/20 text-violet-100" : "border-white/10 text-zinc-300 hover:bg-white/10"
            }`}
          >{direction}</button>)}
        </div>
      </fieldset>}
      <p className="mt-3 text-[11px] leading-relaxed text-zinc-400">Liquify reshapes pixels only on the active layer. Each drag is one Undo step.</p>
    </section>
  );
}
