"use client";

import { useId, useState } from "react";
import { artistLevelAt, artistLevelDetails, artistLevels, type ArtistLevel } from "../../lib/settings/artistLevels";

export default function ArtistLevelSlider({ level, onChange, bottom = 20, manga = false }: { level: ArtistLevel; onChange: (level: ArtistLevel) => void; bottom?: number; manga?: boolean }) {
  const id = useId();
  const [help, setHelp] = useState(false);
  const details = artistLevelDetails[level];
  return <section aria-label="Artist level controls" style={{ bottom }} className="fixed left-3 z-40 w-[248px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-violet-400/30 bg-zinc-950/95 p-3 text-zinc-200 shadow-xl backdrop-blur-xl transition-[background-color,border-color] duration-200 motion-reduce:transition-none">
    <div className="flex items-center justify-between gap-2"><label htmlFor={id} className="text-xs font-semibold">Artist level <span className="ml-1 uppercase text-violet-200">{details.label}</span></label>{level === "easy" && <button type="button" aria-expanded={help} aria-controls={`${id}-help`} onClick={() => setHelp(!help)} className="min-h-11 rounded-lg px-2 text-[11px] text-violet-200 hover:bg-violet-400/15 focus-visible:outline-2 focus-visible:outline-violet-400">Show me how</button>}</div>
    <input id={id} type="range" min={0} max={2} step={1} value={artistLevels.indexOf(level)} aria-label="Artist level" aria-valuetext={`${details.label}: ${details.description}`} aria-describedby={`${id}-description`} onChange={(e) => onChange(artistLevelAt(Number(e.target.value)))} className="my-1 h-11 w-full cursor-pointer accent-violet-400 focus-visible:outline-2 focus-visible:outline-violet-400" />
    <div className="flex justify-between text-[10px] font-medium uppercase">{artistLevels.map((item) => <span key={item} style={{ color: artistLevelDetails[item].color }} className={level === item ? "opacity-100" : "opacity-65"}><span aria-hidden="true">● </span>{artistLevelDetails[item].label}</span>)}</div>
    <p id={`${id}-description`} aria-live="polite" className="mt-1 text-[11px] text-zinc-400">{details.description}</p>
    {level === "easy" && help && <div id={`${id}-help`} className="mt-3 border-t border-white/10 pt-2 text-xs leading-relaxed text-zinc-300">Choose Pencil and drag to draw. Choose Colors to pick a color. Eraser removes marks; Paint Bucket fills a closed area. Undo takes back your last change.{manga ? " Use Speech bubbles, then drag on the page. Manga panel tools are available in Expert mode; existing panels stay visible." : " Open Creative Studio to add manga panels and speech bubbles. Panel tools are available in Expert mode."} More tools are always a slide away. Your drawing stays the same.</div>}
  </section>;
}
