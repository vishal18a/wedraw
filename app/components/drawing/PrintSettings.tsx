"use client";
import { printPixels, printPresets, validatePrint, type PrintSettings as Settings } from "../../lib/settings/printPresets";

export default function PrintSettings({ value, onChange }: { value: Settings; onChange: (next: Settings) => void }) {
  const update = (changes: Partial<Settings>) => onChange({ ...value, ...changes });
  const pixels = printPixels(value), error = validatePrint(value);
  const field = "mt-1 w-full rounded-xl border border-white/15 bg-zinc-900 px-3 py-2 text-sm text-white";
  return <section aria-label="Print settings" className="space-y-4 rounded-2xl border border-violet-400/20 bg-violet-400/5 p-4 sm:col-span-2">
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <label className="text-xs text-zinc-400">Print preset<select aria-label="Print preset" className={field} value={value.preset} onChange={(e) => { const p = printPresets.find((item) => item.name === e.target.value); update(p ? { preset: p.name, widthMm: p.width, heightMm: p.height } : { preset: "Custom Print Size" }); }}>{printPresets.map((p) => <option key={p.name}>{p.name}</option>)}<option>Custom Print Size</option></select></label>
      <label className="text-xs text-zinc-400">Units<select aria-label="Print units" className={field} value={value.unit} onChange={(e) => update({ unit: e.target.value as Settings["unit"] })}><option value="mm">Millimeters</option><option value="in">Inches</option></select></label>
      <label className="text-xs text-zinc-400">DPI<select aria-label="Print DPI" className={field} value={value.dpi} onChange={(e) => update({ dpi: Number(e.target.value) })}>{[72, 150, 300, 350, 600].map((dpi) => <option key={dpi} value={dpi}>{dpi} DPI</option>)}</select></label>
      {(["width", "height"] as const).map((axis) => <label key={axis} className="text-xs capitalize text-zinc-400">{value.preset === "Manga Manuscript" ? "Trim " : ""}{axis} ({value.unit})<input aria-label={`Print ${axis}`} type="number" min="0.001" step="any" className={field} value={Number(((axis === "width" ? value.widthMm : value.heightMm) / (value.unit === "in" ? 25.4 : 1)).toFixed(6))} onChange={(e) => update({ [axis === "width" ? "widthMm" : "heightMm"]: Number(e.target.value) * (value.unit === "in" ? 25.4 : 1), preset: value.preset === "Manga Manuscript" ? value.preset : "Custom Print Size" })} /></label>)}
      <label className="text-xs text-zinc-400">Orientation<select aria-label="Print orientation" value={value.widthMm <= value.heightMm ? "portrait" : "landscape"} className={field} onChange={(e) => { const min = Math.min(value.widthMm, value.heightMm), max = Math.max(value.widthMm, value.heightMm); update(e.target.value === "portrait" ? { widthMm: min, heightMm: max } : { widthMm: max, heightMm: min }); }}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
    </div>
    {value.preset === "Manga Manuscript" && <div className="space-y-2 border-t border-white/10 pt-3"><p className="text-xs leading-relaxed text-zinc-400">148 × 210 mm is a starting trim, not a printer specification. Configure trim and bleed for your printer. The canvas includes bleed on all edges; guides never become artwork pixels.</p><label className="block text-xs text-zinc-400">Bleed on each edge (mm)<input aria-label="Bleed in millimeters" type="number" min="0" max="25" step="0.1" className={field} value={value.bleedMm} onChange={(e) => update({ bleedMm: Number(e.target.value) })} /></label><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={value.showGuides} onChange={(e) => update({ showGuides: e.target.checked })} className="accent-violet-400" />Show trim and bleed guides</label></div>}
    <p aria-live="polite" data-testid="print-pixels" className="text-sm font-medium text-violet-200">{pixels.width || "—"} × {pixels.height || "—"} pixels at {value.dpi} DPI</p>
    <p className="text-[11px] text-zinc-400">Rounded to whole pixels. B4/B5 are ISO sizes; Postcard starts at 100 × 148 mm. High DPI can exceed the canvas memory limit.</p>
    {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
  </section>;
}
