"use client";

import {
  faArrowDown,
  faArrowUp,
  faChevronDown,
  faGripVertical,
  faLayerGroup,
  faPlus,
  faImage,
  faTrash,
  faEye,
  faEyeSlash,
  faLock,
  faLockOpen,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import LayerThumbnail from "./LayerThumbnail";
import type { LayerTransform } from "../../lib/canvas/imagePlacement";
import type { BlendMode, CanvasBackground, Layer, SelectionRect } from "../types";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";

type LayersPanelProps = {
  artistLevel?: ArtistLevel;
  bottomInset?: number;
  hideToggle?: boolean;
  background: CanvasBackground;
  selection: SelectionRect | null;
  isSelecting: boolean;
  onEndPropertyEdit: () => void;
  onChangeLayer: (id: number, changes: Partial<Pick<Layer, "blendMode" | "alphaLock" | "clipping" | "visible" | "locked">>) => void;
  onDuplicateLayer: (id: number) => void;
  onMergeDown: (id: number) => void;
  onClearLayer: (id: number) => void;
  onTransformLayer: (id: number, transform: LayerTransform) => void;
  onChangeBackground: (background: CanvasBackground) => void;
  onStartSelection: () => void;
  onClearSelection: () => void;
  isOpen: boolean;
  layers: Layer[];
  getLayerCanvas: (id: number) => HTMLCanvasElement | undefined;
  activeLayerId: number;
  onToggle: () => void;
  onAddLayer: () => void;
  onImportImage: () => void;
  onSelectLayer: (id: number) => void;
  onRenameLayer: (id: number, name: string) => void;
  onChangeOpacity: (id: number, opacity: number) => void;
  onMoveLayer: (id: number, direction: number) => void;
  onReorderLayers: (draggedId: number, targetId: number) => void;
  onDeleteLayer: (id: number) => void;
};

export default function LayersPanel({
  artistLevel = "expert",
  isOpen,
  layers,
  getLayerCanvas,
  activeLayerId,
  onToggle,
  onAddLayer,
  onImportImage,
  onSelectLayer,
  onRenameLayer,
  onChangeOpacity,
  onMoveLayer,
  onReorderLayers,
  onDeleteLayer,
  bottomInset = 0,
  hideToggle = false,
  ...advanced
}: LayersPanelProps) {
  const [draggedLayerId, setDraggedLayerId] = useState<number | null>(null);
  const features = artistFeatures[artistLevel];
  if (!features.layers) return null;

  return (
    <>
      {!hideToggle && <button
        type="button"
        onClick={onToggle}
        className="fixed right-5 bottom-20 z-20 rounded-xl border border-white/15 bg-zinc-950/95 p-3 text-violet-200 shadow-lg"
        title="Layers"
        aria-label={isOpen ? "Collapse Layers panel" : "Show Layers panel"}
        aria-expanded={isOpen}
        style={{ bottom: 80 + bottomInset }}
      >
        <FontAwesomeIcon icon={faLayerGroup} />
      </button>}
      {isOpen && (
        <div role="region" aria-label="Layers panel" style={{ bottom: 144 + bottomInset, maxHeight: `calc(100dvh - var(--layers-top) - ${144 + bottomInset}px)` }} className="fixed right-5 z-20 w-[min(20rem,calc(100vw-2.5rem))] overflow-y-auto rounded-2xl border border-white/15 bg-zinc-950/95 p-3 text-zinc-200 shadow-xl backdrop-blur-md [--layers-top:136px] sm:[--layers-top:88px]">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">Layers</h2>
            <button type="button" onClick={onToggle} aria-label="Collapse Layers panel" className="min-h-11 rounded-lg border border-white/10 px-3 text-xs text-violet-200 hover:bg-violet-400/10 focus-visible:outline-2 focus-visible:outline-violet-400">Collapse</button>
            <div className="flex items-center gap-2">
            <button type="button" onClick={onImportImage} aria-label="Import Image" title="Import Image" className="rounded-lg bg-violet-400/20 px-3 py-2 text-sm text-violet-200 transition hover:bg-violet-400/30"><FontAwesomeIcon icon={faImage} /></button>
            <button
              type="button"
              onClick={onAddLayer}
              aria-label="Add Layer"
              className="rounded-lg bg-violet-400/20 px-3 py-2 text-sm text-violet-200"
              title="Add Layer"
            >
              <FontAwesomeIcon icon={faPlus} />
            </button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {[...layers].reverse().map((layer) => (
              <div
                key={layer.id}
                role="group"
                aria-label={layer.name}
                onDragOver={(event) => {
                  if (draggedLayerId !== null && draggedLayerId !== layer.id) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (draggedLayerId !== null && draggedLayerId !== layer.id) {
                    onReorderLayers(draggedLayerId, layer.id);
                  }
                  setDraggedLayerId(null);
                }}
                className={`rounded-xl border p-2 transition-opacity ${
                  activeLayerId === layer.id
                    ? "border-violet-400/60 bg-violet-400/10"
                    : "border-white/10"
                } ${draggedLayerId === layer.id ? "opacity-40" : ""}`}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <LayerThumbnail
                    layerId={layer.id}
                    getLayerCanvas={getLayerCanvas}
                  />
                  <button
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      setDraggedLayerId(layer.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", String(layer.id));
                    }}
                    onDragEnd={() => setDraggedLayerId(null)}
                    aria-label={`Drag ${layer.name} to reorder`}
                    title="Drag to reorder"
                    className="cursor-grab touch-none text-gray-400 active:cursor-grabbing"
                  >
                    <FontAwesomeIcon icon={faGripVertical} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectLayer(layer.id)}
                    className={`h-4 w-4 shrink-0 rounded-full border-2 ${
                      activeLayerId === layer.id
                        ? "border-black bg-black"
                        : "border-gray-400"
                    }`}
                    title="Select Layer"
                    aria-label={`Select ${layer.name}`}
                    aria-pressed={activeLayerId === layer.id}
                  />
                  <button
                    type="button"
                    aria-label={layer.visible === false ? `Show ${layer.name}` : `Hide ${layer.name}`}
                    title={layer.visible === false ? "Show layer" : "Hide layer"}
                    aria-pressed={layer.visible !== false}
                    onClick={() => advanced.onChangeLayer(layer.id, { visible: layer.visible === false })}
                    className={`min-h-9 min-w-9 rounded-lg border border-white/10 hover:bg-white/10 ${layer.visible === false ? "text-zinc-500" : "text-violet-200"}`}
                  ><FontAwesomeIcon icon={layer.visible === false ? faEyeSlash : faEye} /></button>
                  <button
                    type="button"
                    aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                    title={layer.locked ? "Unlock layer" : "Lock layer"}
                    aria-pressed={!!layer.locked}
                    onClick={() => advanced.onChangeLayer(layer.id, { locked: !layer.locked })}
                    className={`min-h-9 min-w-9 rounded-lg border border-white/10 hover:bg-white/10 ${layer.locked ? "bg-violet-400/20 text-violet-200" : "text-zinc-400"}`}
                  ><FontAwesomeIcon icon={layer.locked ? faLock : faLockOpen} /></button>
                  <input
                    key={layer.name}
                    aria-label={`Rename ${layer.name}`}
                    type="text"
                    defaultValue={layer.name}
                    onBlur={(event) => {
                      event.target.value = event.target.value.trim().slice(0, 80) || layer.name;
                      onRenameLayer(layer.id, event.target.value);
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className={`min-w-[6rem] flex-1 bg-transparent text-sm outline-none ${layer.visible === false ? "opacity-50" : ""}`}
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      aria-label={`Opacity percentage for ${layer.name}`}
                      min="0"
                      max="100"
                      value={layer.opacity}
                      onChange={(event) =>
                        onChangeOpacity(layer.id, Number(event.target.value))
                      }
                      onBlur={advanced.onEndPropertyEdit}
                      className="w-12 shrink-0 rounded-md border border-gray-300 p-1 text-center text-sm outline-none"
                    />
                    <span className="text-xs text-gray-500">%</span>
                  </div>
                </div>
                {activeLayerId === layer.id && <details className="group/options mt-2">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between rounded-lg border border-white/10 px-2 text-xs text-violet-200 hover:bg-violet-400/10 focus-visible:outline-2 focus-visible:outline-violet-400 [&::-webkit-details-marker]:hidden">
                    <span>Options</span>
                    <FontAwesomeIcon icon={faChevronDown} className="transition-transform group-open/options:rotate-180" />
                  </summary>
                  <div className="mt-3 space-y-2 text-xs">
                  {features.advancedLayers && <div role="group" aria-label={`Transform ${layer.name}`} className="grid grid-cols-2 gap-1">
                    <button type="button" aria-label="Rotate layer left 90 degrees" title="Rotate around the canvas center; edges outside the canvas are cropped" onClick={() => advanced.onTransformLayer(layer.id, "rotate-left")} className="min-h-10 rounded-lg border border-white/10 px-2 py-1.5 text-center leading-tight hover:bg-violet-400/10">Rotate left 90°</button>
                    <button type="button" aria-label="Rotate layer right 90 degrees" title="Rotate around the canvas center; edges outside the canvas are cropped" onClick={() => advanced.onTransformLayer(layer.id, "rotate-right")} className="min-h-10 rounded-lg border border-white/10 px-2 py-1.5 text-center leading-tight hover:bg-violet-400/10">Rotate right 90°</button>
                    <button type="button" onClick={() => advanced.onTransformLayer(layer.id, "mirror-horizontal")} className="min-h-10 rounded-lg border border-white/10 px-2 py-1.5 text-center leading-tight hover:bg-violet-400/10">Mirror layer horizontally</button>
                    <button type="button" onClick={() => advanced.onTransformLayer(layer.id, "mirror-vertical")} className="min-h-10 rounded-lg border border-white/10 px-2 py-1.5 text-center leading-tight hover:bg-violet-400/10">Mirror layer vertically</button>
                  </div>}
                  <input aria-label={`Opacity slider for ${layer.name}`} type="range" min="0" max="100" value={layer.opacity} onChange={(e) => onChangeOpacity(layer.id, Number(e.target.value))} onPointerUp={advanced.onEndPropertyEdit} onPointerCancel={advanced.onEndPropertyEdit} onKeyUp={advanced.onEndPropertyEdit} onBlur={advanced.onEndPropertyEdit} className="w-full accent-violet-400" />
                  {features.advancedLayers && <>
                  <label className="flex items-center gap-2 text-zinc-400">Blend mode<select aria-label={`Blend mode for ${layer.name}`} value={layer.blendMode} onChange={(e) => advanced.onChangeLayer(layer.id, { blendMode: e.target.value as BlendMode })} className="min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-900 p-1.5 text-xs text-zinc-200">{["normal", "multiply", "screen", "overlay", "darken", "lighten"].map((mode) => <option key={mode} value={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}</select></label>
                  <div className="grid grid-cols-2 gap-2"><button type="button" aria-pressed={layer.alphaLock} title="Preserve existing pixel alpha; erasing is disabled while locked" onClick={() => advanced.onChangeLayer(layer.id, { alphaLock: !layer.alphaLock })} className={`min-h-10 rounded-lg border border-white/10 p-2 leading-tight hover:bg-white/5 ${layer.alphaLock ? "bg-violet-400/20 text-violet-200" : ""}`}>Alpha Lock</button><button type="button" aria-pressed={layer.clipping} disabled={layers[0].id === layer.id && !layer.clipping} title="Clip to the effective alpha of the layer immediately beneath" onClick={() => advanced.onChangeLayer(layer.id, { clipping: !layer.clipping })} className={`min-h-10 rounded-lg border border-white/10 p-2 leading-tight hover:bg-white/5 disabled:opacity-30 ${layer.clipping ? "bg-violet-400/20 text-violet-200" : ""}`}>Clip Below</button></div>
                  <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => advanced.onDuplicateLayer(layer.id)} className="min-h-10 rounded-lg border border-white/10 p-2 leading-tight hover:bg-white/5">Duplicate</button><button type="button" disabled={layers[0].id === layer.id} title="Bake the current pair appearance; blend modes are flattened and clipped layers above retain their masks" onClick={() => advanced.onMergeDown(layer.id)} className="min-h-10 rounded-lg border border-white/10 p-2 leading-tight hover:bg-white/5 disabled:opacity-30">Merge Down</button><button type="button" onClick={() => advanced.onClearLayer(layer.id)} className="col-span-2 min-h-10 rounded-lg border border-white/10 p-2 leading-tight hover:bg-white/5">Clear Layer</button></div>
                  </>}
                  </div>
                <div className="mt-2 flex justify-end gap-3 text-gray-500">
                  <button
                    type="button"
                    onClick={() => onMoveLayer(layer.id, 1)}
                    title="Move Up"
                    disabled={layers[layers.length - 1].id === layer.id}
                    className="disabled:opacity-30"
                  >
                    <FontAwesomeIcon icon={faArrowUp} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveLayer(layer.id, -1)}
                    title="Move Down"
                    disabled={layers[0].id === layer.id}
                    className="disabled:opacity-30"
                  >
                    <FontAwesomeIcon icon={faArrowDown} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteLayer(layer.id)}
                    title="Delete Layer"
                    disabled={layers.length === 1}
                    className="text-red-500 disabled:opacity-30"
                  >
                    <FontAwesomeIcon icon={faTrash} />
                  </button>
                </div>
                </details>}
              </div>
            ))}
          </div>
          {features.advancedLayers && <details className="mt-3 space-y-3 border-t border-white/10 pt-3 text-xs">
            <summary className="cursor-pointer text-violet-200">Canvas options</summary>
            <label className="flex items-center justify-between">Background<select aria-label="Canvas background" value={advanced.background.mode} onChange={(e) => advanced.onChangeBackground({ ...advanced.background, mode: e.target.value as CanvasBackground["mode"] })} className="rounded-lg border border-white/10 bg-zinc-900 p-1.5"><option value="white">White</option><option value="transparent">Transparent</option><option value="custom">Custom color</option></select></label>
            {advanced.background.mode === "custom" && <input aria-label="Custom background color" type="color" value={advanced.background.color} onChange={(e) => advanced.onChangeBackground({ ...advanced.background, color: e.target.value })} onBlur={advanced.onEndPropertyEdit} className="h-8 w-full rounded-lg bg-transparent" />}
          </details>}
          {features.selection && <div role="group" aria-label="Selection mask controls" className="mt-3 space-y-3 border-t border-white/10 pt-3 text-xs">
            <p className="text-zinc-400">Selection mask · {advanced.selection ? `${advanced.selection.width} × ${advanced.selection.height}` : "none"}</p>
            <div className="flex gap-2"><button type="button" aria-pressed={advanced.isSelecting} onClick={advanced.onStartSelection} className="min-h-11 flex-1 rounded-lg border border-white/10 p-2 hover:bg-violet-400/10">Rectangle</button><button type="button" disabled={!advanced.selection} onClick={advanced.onClearSelection} className="min-h-11 flex-1 rounded-lg border border-white/10 p-2 hover:bg-white/5 disabled:opacity-30">Deselect</button></div>
          </div>}
          <p className="mt-3 text-xs text-gray-400">
            Select a layer to draw on it. Opacity: 0–100%.
          </p>
        </div>
      )}
    </>
  );
}
