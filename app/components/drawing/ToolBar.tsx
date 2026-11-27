"use client";
import { faPaintBrush, faEraser, faFillDrip, faPen, faRotateLeft, faRotateRight, faLayerGroup, faChevronDown, faDroplet } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState, type ReactNode } from "react";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";
import type { Tool } from "../types";

type ToolBarProps = {
  artistLevel?: ArtistLevel; bottomInset?: number; animationMode?: boolean;
  activeTool: Tool; onSelectTool: (tool: Tool) => void;
  onUndo: () => void; onRedo: () => void; undoCount: number; redoCount: number;
  isBrushLibraryOpen: boolean; onToggleBrushLibrary: () => void; onOpenBrushSettings?: () => void;
  mangaTools?: ReactNode; advancedTools?: ReactNode;
  isColorBlendingOpen?: boolean; onToggleColorBlending?: () => void;
  onToggleLayers?: () => void;
  isLayersOpen?: boolean;
  isLiquifyOpen?: boolean; onToggleLiquify?: () => void;
};

function ToolCategory({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group/category border-t border-white/10 pt-1 first:border-0">
    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-violet-200 hover:bg-violet-400/10 focus-visible:outline-2 focus-visible:outline-violet-400 [&::-webkit-details-marker]:hidden">
      <span>{title}</span><FontAwesomeIcon icon={faChevronDown} className="text-[10px] transition-transform motion-reduce:transition-none group-open/category:rotate-180" />
    </summary>
    <div className="flex min-w-0 flex-col gap-1 pb-2">{children}</div>
  </details>;
}

export default function ToolBar({ artistLevel = "expert", bottomInset = 0, activeTool, onSelectTool, onUndo, onRedo, undoCount, redoCount, isBrushLibraryOpen, onToggleBrushLibrary, onOpenBrushSettings, mangaTools, advancedTools, isColorBlendingOpen = false, onToggleColorBlending, onToggleLayers, isLayersOpen = false, isLiquifyOpen = false, onToggleLiquify }: ToolBarProps) {
  const features = artistFeatures[artistLevel], easy = artistLevel === "easy";
  const studio = mangaTools !== undefined && mangaTools !== null;
  const button = `flex items-center gap-2 rounded-xl border border-transparent px-2 transition-all duration-200 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-violet-400 ${studio ? `w-full justify-start text-xs ${easy ? "min-h-11 py-2" : "min-h-10 py-1.5"}` : `justify-center ${easy ? "min-h-12 w-24 flex-col py-2 text-xs" : "h-10 w-10 text-sm"}`}`;
  const selected = "border-violet-400/50 bg-violet-400/20 text-violet-100";
  const brushLibrary = features.brushLibrary && <button type="button" aria-label="Brush Library" title="Choose a brush for your drawing" aria-controls="brush-library" aria-expanded={isBrushLibraryOpen} onClick={onToggleBrushLibrary} className={`${button} ${isBrushLibraryOpen ? selected : "hover:bg-white/10"}`}><FontAwesomeIcon icon={faPaintBrush} />{studio && <span>Brush Library</span>}</button>;
  const colorBlending = onToggleColorBlending && <button type="button" aria-label="Color Blending" title="Open implemented color blending tools" aria-controls="color-blending-panel" aria-expanded={isColorBlendingOpen} onClick={onToggleColorBlending} className={`${button} ${isColorBlendingOpen ? selected : "hover:bg-white/10"}`}><FontAwesomeIcon icon={faDroplet} />{(easy || studio) && <span>Color Blending</span>}</button>;
  const liquify = features.liquify && onToggleLiquify && <button type="button" aria-label="Liquify" title="Deform pixels on the active layer" aria-expanded={isLiquifyOpen} aria-pressed={activeTool === "liquify"} onClick={onToggleLiquify} className={`${button} ${activeTool === "liquify" ? selected : "hover:bg-white/10"}`}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5 shrink-0"><circle cx="12" cy="12" r="8" /><path d="M12 4v4m0 8v4M4 12h4m8 0h4M9 9l2 2m4 4 1 1m0-7-2 2" /><path d="m15 6 1 3-3-1" /></svg>
    {(easy || studio) && <span>Liquify</span>}
  </button>;
  const drawingTools = ([
    { tool: "pen", label: easy ? "Pencil" : "Pen", icon: faPen, help: "Draw a line by dragging on the page (B)" },
    { tool: "eraser", label: "Eraser", icon: faEraser, help: "Rub out marks on your drawing (E)" },
    { tool: "bucket", label: "Paint Bucket", icon: faFillDrip, help: "Tap a closed area to fill it with your color (G)" },
  ] as const).map(({ tool, label, icon, help }) => <button key={tool} type="button" aria-label={label} title={help} aria-pressed={activeTool === tool} onClick={() => onSelectTool(tool)} className={`${button} ${activeTool === tool ? selected : "hover:bg-white/10"}`}><FontAwesomeIcon icon={icon} className={easy ? "text-lg" : ""} />{(easy || studio) && <span>{label}</span>}</button>);
  const selection = features.selection && <button type="button" aria-label="Rectangular selection" aria-pressed={activeTool === "select"} title="Choose a rectangular area to draw inside" onClick={() => onSelectTool("select")} className={`${button} ${activeTool === "select" ? selected : "hover:bg-white/10"}`}><span aria-hidden="true" className="text-xl">▧</span>{studio && <span>Selection</span>}</button>;
  const settings = features.brushSize && onOpenBrushSettings && <button type="button" aria-label="Brush settings" title={features.advancedBrush ? "Brush size, opacity, taper and advanced settings" : "Change brush size and opacity"} onClick={onOpenBrushSettings} className={`${button} hover:bg-white/10`}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5 shrink-0"><path d="M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M10 15v6" /></svg>{studio && <span>Brush settings</span>}</button>;
  return <>
    <nav aria-label={studio ? "Creative Studio tools" : "Drawing tools"} style={{ maxHeight: `calc(100dvh - ${264 + bottomInset}px)` }} className={`fixed top-24 left-3 z-20 overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-zinc-950/95 p-2 text-zinc-300 shadow-lg backdrop-blur-xl ${studio ? `max-w-[calc(100vw-1.5rem)] ${easy ? "w-40 [&_button]:min-h-11 [&_button]:min-w-11" : "w-36"}` : ""}`}>
      {studio ? <>
        <h2 className="px-2 pb-2 text-xs font-semibold text-violet-100">Creative Studio</h2>
        <ToolCategory title="Drawing" defaultOpen>
          {drawingTools}
          {brushLibrary}
          {colorBlending}
          {liquify}
        </ToolCategory>
        <ToolCategory title="Manga" defaultOpen>{mangaTools}</ToolCategory>
        <ToolCategory title="Advanced">
          {features.layers && onToggleLayers && <button type="button" aria-label="Layers" title="Layers (Alt+J; Fn+J where supported)" aria-expanded={isLayersOpen} onClick={onToggleLayers} className={`${button} ${isLayersOpen ? selected : "hover:bg-white/10"}`}><FontAwesomeIcon icon={faLayerGroup} /><span>Layers</span></button>}
          {selection}{settings}{advancedTools}
        </ToolCategory>
      </> :
      <div className={`flex flex-col transition-[gap] duration-200 motion-reduce:transition-none ${easy ? "gap-2" : "gap-1"}`}>
        {brushLibrary}{colorBlending}{drawingTools}{selection}{settings}{liquify}
      </div>}
    </nav>
    <div aria-label="Drawing history" className="fixed top-20 right-3 z-20 flex gap-1 rounded-xl border border-white/15 bg-zinc-950/95 p-1.5 text-violet-100 shadow-xl">
      {([{ label: "Undo", count: undoCount, icon: faRotateLeft, onClick: onUndo, help: "Take back your last change (Ctrl/Command+Z)" }, { label: "Redo", count: redoCount, icon: faRotateRight, onClick: onRedo, help: "Bring back an undone change (Ctrl+Y)" }]).map(({ label, count, icon, onClick, help }) => <button type="button" key={label} aria-label={`${label} (${count} available)`} title={help} disabled={!count} onClick={onClick} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-xs transition-colors hover:bg-white/10 disabled:opacity-35 ${easy ? "font-medium" : "w-11"}`}><FontAwesomeIcon icon={icon} />{easy && <span>{label}</span>}</button>)}
    </div>
  </>;
}
