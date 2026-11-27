"use client";

import { useEffect, useRef, useState } from "react";
import { aspectRatio, canvasPresets, MAX_CANVAS_SIDE, readPicture, validateDimensions, type CanvasDimensions, type ImportedPicture, type NewCanvasRequest } from "../../lib/canvas/canvasDocument";
import PrintSettings from "../drawing/PrintSettings";
import { defaultPrintSettings, printPixels, validatePrint } from "../../lib/settings/printPresets";

type Props = {
  currentSize?: CanvasDimensions;
  onClose: () => void;
  onCreate: (request: NewCanvasRequest) => void;
};

function ImagePreview({ image }: { image: ImportedPicture }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = Math.min(320 / image.width, 160 / image.height, 1);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d")?.drawImage(image.bitmap, 0, 0, canvas.width, canvas.height);
  }, [image]);
  return <canvas ref={ref} aria-label={`Preview of ${image.name}`} role="img" className="mx-auto max-h-40 max-w-full rounded-lg bg-white/10" />;
}

export default function NewCanvasModal({ currentSize, onClose, onCreate }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ratioRef = useRef(1);
  const requestRef = useRef({ sequence: 0 });
  const [width, setWidth] = useState(String(currentSize?.width ?? 1000));
  const [height, setHeight] = useState(String(currentSize?.height ?? 1000));
  const [locked, setLocked] = useState(false);
  const [quality, setQuality] = useState("standard");
  const [preset, setPreset] = useState(currentSize ? "custom" : "Square");
  const [image, setImage] = useState<ImportedPicture>();
  const [loading, setLoading] = useState(false);
  const [imageError, setImageError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [insertAsLayer, setInsertAsLayer] = useState(false);
  const [printMode, setPrintMode] = useState(false);
  const [printSettings, setPrintSettings] = useState(defaultPrintSettings);
  const w = Number(width), h = Number(height);
  const validation = printMode ? validatePrint(printSettings) : validateDimensions(w, h);
  const dimensions = image ? (insertAsLayer && currentSize ? currentSize : image) : printMode ? printPixels(printSettings) : { width: w, height: h };
  const replacing = !!currentSize && !(image && insertAsLayer);
  const inputClass = "w-full rounded-xl border border-white/15 bg-black/25 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-400/15";
  const buttonClass = "rounded-xl border border-white/10 px-3 py-2 text-xs text-zinc-300 transition hover:border-violet-400/50 hover:bg-violet-400/10 focus-visible:outline-2 focus-visible:outline-violet-400";

  useEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    const requests = requestRef.current;
    dialog?.showModal();
    return () => {
      requests.sequence++;
      dialog?.close();
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  useEffect(() => () => image?.bitmap.close(), [image]);

  const changeDimension = (axis: "width" | "height", value: string) => {
    setPreset("custom"); setQuality("custom"); setReplaceConfirmed(false);
    if (axis === "width") {
      setWidth(value);
      if (locked && Number(value) > 0) setHeight(String(Math.max(1, Math.round(Number(value) / ratioRef.current))));
    } else {
      setHeight(value);
      if (locked && Number(value) > 0) setWidth(String(Math.max(1, Math.round(Number(value) * ratioRef.current))));
    }
  };

  return (
    <dialog ref={dialogRef} aria-labelledby="new-canvas-title" onCancel={onClose} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(44rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-white/15 bg-zinc-950 p-0 text-zinc-100 shadow-2xl shadow-black/50 transition-[opacity,transform] duration-200 starting:scale-95 starting:opacity-0 motion-reduce:transition-none backdrop:bg-black/65 backdrop:backdrop-blur-sm">
      <form onSubmit={(event) => {
        event.preventDefault();
        if (loading || (replacing && !replaceConfirmed) || (!(image && insertAsLayer) && validateDimensions(dimensions.width, dimensions.height))) return;
        if (!image && validation) return;
        try { onCreate({ ...dimensions, image, insertAsLayer: !!image && insertAsLayer, printSettings: printMode && !image ? { ...printSettings } : undefined }); }
        catch (error) { setSubmitError(error instanceof Error ? error.message : "Unable to create canvas."); }
      }}>
        <header className="flex items-center justify-between border-b border-white/10 px-6 py-5">
          <div><h2 id="new-canvas-title" className="text-xl font-semibold">New Canvas</h2><p className="mt-1 text-xs text-zinc-400">A fresh space for your next idea</p></div>
          <button type="button" aria-label="Close New Canvas" onClick={onClose} className={buttonClass}>✕</button>
        </header>
        <div className="grid gap-6 p-6 sm:grid-cols-2">
          <div className="flex gap-2 sm:col-span-2"><button type="button" disabled={!!image} aria-pressed={!printMode} onClick={() => { setPrintMode(false); setReplaceConfirmed(false); }} className={`${buttonClass} ${!printMode ? "bg-violet-400/20" : ""}`}>Pixels</button><button type="button" disabled={!!image} aria-pressed={printMode} onClick={() => { setPrintMode(true); setReplaceConfirmed(false); }} className={`${buttonClass} ${printMode ? "bg-violet-400/20" : ""}`}>Print</button></div>
          {printMode && !image && <PrintSettings value={printSettings} onChange={(next) => { setPrintSettings(next); setReplaceConfirmed(false); }} />}
          <fieldset disabled={printMode || !!image} hidden={printMode} className={printMode ? "hidden" : "contents"}>
          <section aria-label="Canvas presets">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-widest text-violet-300">Presets</h3>
            <div className="grid grid-cols-2 gap-2">
              {canvasPresets.map((item) => <button key={item.name} type="button" aria-pressed={preset === item.name} onClick={() => {
                const multiplier = quality === "high" ? 2 : 1;
                setWidth(String(item.width * multiplier)); setHeight(String(item.height * multiplier)); setPreset(item.name); setReplaceConfirmed(false);
                ratioRef.current = item.width / item.height;
              }} className={`${buttonClass} text-left ${preset === item.name ? "border-violet-400/70 bg-violet-400/15" : "bg-white/[0.03]"}`}>
                <span className="block font-medium text-zinc-100">{item.name}</span>
                <span className="mt-1 block text-[10px] text-zinc-400">{item.width} × {item.height} · {aspectRatio(item.width, item.height)}</span>
              </button>)}
              <button type="button" aria-pressed={preset === "custom"} onClick={() => { setPreset("custom"); setQuality("custom"); }} className={`${buttonClass} text-left ${preset === "custom" ? "border-violet-400/70 bg-violet-400/15" : ""}`}><span className="block">Custom Size</span><span className="text-[10px] text-zinc-400">{w || "—"} × {h || "—"} · {aspectRatio(w, h)}</span></button>
            </div>
          </section>
          <section aria-label="Custom canvas settings" className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-violet-300">Document size</h3>
            <fieldset disabled={!!image} className="space-y-4 disabled:opacity-50">
              <div className="grid grid-cols-2 gap-3">
                {(["width", "height"] as const).map((axis) => <label key={axis} className="text-xs text-zinc-400"><span className="mb-2 block capitalize">{axis} (px)</span><input aria-label={`${axis === "width" ? "Width" : "Height"} in pixels`} type="number" min="1" max={MAX_CANVAS_SIDE} step="1" value={axis === "width" ? width : height} onChange={(e) => changeDimension(axis, e.target.value)} className={inputClass} /><span className="mt-2 flex gap-2"><button type="button" aria-label={`Decrease ${axis}`} className={`${buttonClass} flex-1`} onClick={() => changeDimension(axis, String(Math.max(1, Number(axis === "width" ? width : height) - 10)))}>−</button><button type="button" aria-label={`Increase ${axis}`} className={`${buttonClass} flex-1`} onClick={() => changeDimension(axis, String(Number(axis === "width" ? width : height) + 10))}>+</button></span></label>)}
              </div>
              <button type="button" aria-pressed={locked} onClick={() => { if (!locked && !validation) ratioRef.current = w / h; setLocked(!locked); }} className={`${buttonClass} w-full ${locked ? "bg-violet-400/15 text-violet-200" : ""}`}>{locked ? "Ratio locked" : "Lock aspect ratio"} · {aspectRatio(w, h)}</button>
              <div className="flex gap-2">{["Portrait", "Landscape"].map((orientation) => <button type="button" key={orientation} className={`${buttonClass} flex-1`} onClick={() => {
                const portrait = orientation === "Portrait";
                const nextW = portrait ? Math.min(w, h) : Math.max(w, h);
                const nextH = portrait ? Math.max(w, h) : Math.min(w, h);
                setWidth(String(nextW)); setHeight(String(nextH)); ratioRef.current = nextW / nextH; setPreset("custom"); setReplaceConfirmed(false);
              }}>{orientation}</button>)}</div>
              <label className="block text-xs text-zinc-400">Canvas quality<select aria-label="Canvas quality" value={quality} className={`${inputClass} mt-2`} onChange={(e) => {
                const next = e.target.value;
                const multiplier = next === "high" && quality !== "high" ? 2 : quality === "high" && next === "standard" ? 0.5 : 1;
                setWidth(String(Math.max(1, Math.round(w * multiplier)))); setHeight(String(Math.max(1, Math.round(h * multiplier)))); setQuality(next); setReplaceConfirmed(false);
              }}><option className="bg-zinc-900" value="standard">Standard</option><option className="bg-zinc-900" value="high">High</option><option className="bg-zinc-900" value="custom">Custom Resolution</option></select></label>
            </fieldset>
            <p className="text-[11px] leading-relaxed text-zinc-400">High doubles both edges (4× the pixels). Custom uses your entered dimensions. Higher resolution and more layers consume more memory.</p>
          </section>
          </fieldset>
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:col-span-2" aria-label="Import picture">
            <label className="text-sm font-medium">Import Picture<input aria-label="Select picture" type="file" accept="image/png,image/jpeg,image/webp" className="mt-3 block w-full text-xs text-zinc-400 file:mr-3 file:rounded-xl file:border-0 file:bg-violet-400/20 file:px-4 file:py-2 file:text-violet-200" onChange={async (event) => {
              const file = event.target.files?.[0]; event.target.value = "";
              if (!file) return;
              const request = ++requestRef.current.sequence;
              setLoading(true); setImage(undefined); setImageError(""); setReplaceConfirmed(false);
              try {
                const next = await readPicture(file);
                if (request !== requestRef.current.sequence) { next.bitmap.close(); return; }
                setImage(next);
              } catch (error) { if (request === requestRef.current.sequence) setImageError(error instanceof Error ? error.message : "Unable to decode this image."); }
              finally { if (request === requestRef.current.sequence) setLoading(false); }
            }} /></label>
            {loading && <p role="status" className="mt-2 text-xs text-violet-300">Loading image…</p>}
            {imageError && <p role="alert" className="mt-2 text-xs text-rose-300">{imageError}</p>}
            {image && <div className="mt-4 space-y-3"><ImagePreview image={image} /><p className="break-words text-xs text-zinc-400">{image.name} · {image.width} × {image.height} · {aspectRatio(image.width, image.height)}</p><div className="flex flex-wrap gap-2"><button type="button" aria-pressed={!insertAsLayer} className={`${buttonClass} ${!insertAsLayer ? "bg-violet-400/15" : ""}`} onClick={() => { setInsertAsLayer(false); setReplaceConfirmed(false); }}>New canvas from image</button>{currentSize && <button type="button" aria-pressed={insertAsLayer} className={`${buttonClass} ${insertAsLayer ? "bg-violet-400/15" : ""}`} onClick={() => setInsertAsLayer(true)}>Insert as new layer</button>}<button type="button" className={buttonClass} onClick={() => { requestRef.current.sequence++; setImage(undefined); setInsertAsLayer(false); setLoading(false); }}>Remove image</button></div>{insertAsLayer && <p className="text-xs text-zinc-400">Centered and scaled down to fit the current document. Aspect ratio is preserved.</p>}</div>}
          </section>
        </div>
        <footer className="space-y-3 border-t border-white/10 px-6 py-4">
          <p className="text-xs text-zinc-400">{dimensions.width || "—"} × {dimensions.height || "—"} px · {Number.isFinite(dimensions.width * dimensions.height) ? (dimensions.width * dimensions.height * 4 / 1048576).toFixed(1) : "—"} MiB per layer, plus display, history and image memory.</p>
          {!image && validation && <p role="alert" className="text-xs text-rose-300">{validation}</p>}
          {replacing && <label className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 p-3 text-xs leading-relaxed text-amber-200"><input type="checkbox" checked={replaceConfirmed} onChange={(e) => setReplaceConfirmed(e.target.checked)} className="mt-0.5 accent-violet-400" />Replace current artwork and clear its undo history. This cannot be undone.</label>}
          {submitError && <p role="alert" className="text-xs text-rose-300">{submitError}</p>}
          <div className="flex justify-end gap-3"><button type="button" onClick={onClose} className={buttonClass}>Cancel</button><button type="submit" disabled={loading || (!image && !!validation) || (replacing && !replaceConfirmed)} className="rounded-xl bg-violet-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-400 disabled:cursor-not-allowed disabled:opacity-40">{image && insertAsLayer ? "Insert Image Layer" : "Create Canvas"}</button></div>
        </footer>
      </form>
    </dialog>
  );
}
