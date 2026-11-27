"use client";

import { useEffect, useRef, useState } from "react";
import type { EditorDocument } from "../../lib/canvas/editorDocument";
import { galleryError, listGallery, openGalleryArtwork, saveToGallery, type GalleryEntry } from "../../lib/storage/galleryStorage";

type Props = {
  mode: "save" | "browse" | "import";
  canSave: boolean;
  currentId?: string;
  currentName: string;
  getDocument: () => EditorDocument | undefined;
  onSaved: (entry: GalleryEntry) => void;
  onOpen: (document: EditorDocument, entry: GalleryEntry) => void | Promise<void>;
  onImportFile?: (file: File) => Promise<void>;
  onClose: () => void;
};

function Thumbnail({ entry }: { entry: GalleryEntry }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    void createImageBitmap(entry.preview).then((bitmap) => {
      try {
        const canvas = ref.current;
        if (!cancelled && canvas) {
          canvas.width = bitmap.width; canvas.height = bitmap.height;
          canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
        }
      } finally { bitmap.close(); }
    }).catch(() => { /* The artwork can still be opened if its preview is damaged. */ });
    return () => { cancelled = true; };
  }, [entry.preview]);
  return <div className="flex h-36 items-center justify-center overflow-hidden rounded-xl bg-zinc-800 [background-image:conic-gradient(#ffffff0a_25%,transparent_0_50%,#ffffff0a_0_75%,transparent_0)] [background-size:16px_16px]">
    <canvas ref={ref} role="img" aria-label={`Preview of ${entry.name}`} className="max-h-full max-w-full object-contain" />
  </div>;
}

export default function GalleryModal({ mode, canSave, currentId, currentName, getDocument, onSaved, onOpen, onClose, onImportFile }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [entries, setEntries] = useState<GalleryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState(currentName);
  const [saveCopy, setSaveCopy] = useState(false);
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [saveMode, setSaveMode] = useState(mode === "save");

  useEffect(() => {
    const dialog = dialogRef.current, previous = document.activeElement;
    dialog?.showModal();
    let cancelled = false;
    void listGallery().then((items) => { if (!cancelled) setEntries(items); })
      .catch((reason: unknown) => { if (!cancelled) setError(galleryError(reason)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; dialog?.close(); if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  const save = async () => {
    const doc = getDocument();
    if (!doc || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const entry = await saveToGallery(doc, name, saveCopy ? undefined : currentId);
      onSaved(entry); setSaveCopy(false);
      setEntries((previous) => [entry, ...previous.filter((item) => item.id !== entry.id)]);
      setMessage(`“${entry.name}” saved to your gallery.`);
    } catch (reason) { setError(galleryError(reason)); }
    finally { setBusy(false); }
  };
  const open = async (entry: GalleryEntry) => {
    if (busy || (canSave && !replaceConfirmed)) return;
    setBusy(true); setError(""); setMessage("");
    try { await onOpen(await openGalleryArtwork(entry.id), entry); }
    catch (reason) { setError(galleryError(reason)); }
    finally { setBusy(false); }
  };
  const button = "rounded-xl border border-white/15 px-3 py-2 text-sm text-zinc-200 transition hover:border-violet-400/60 hover:bg-violet-400/10 disabled:cursor-not-allowed disabled:opacity-40";

  return <dialog ref={dialogRef} aria-labelledby="gallery-title" onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
    className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(52rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl border border-white/15 bg-[#18121f] p-5 text-zinc-100 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm sm:p-6">
    <header className="flex items-start justify-between gap-4">
      <div><h2 id="gallery-title" className="text-xl font-semibold">{mode === "import" ? "Import Image" : "Your Gallery"}</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">Illustrations saved in this browser, on this device. Clearing browser data removes these saves.</p></div>
      <button type="button" aria-label="Close gallery" disabled={busy} onClick={onClose} className={button}>×</button>
    </header>
    {mode === "import" && <section className="mt-5 rounded-2xl border border-violet-400/20 bg-violet-400/5 p-4">
      <label className="block text-sm text-violet-100">Choose from your device gallery
        <input type="file" aria-label="Import image from device" accept="image/png,image/jpeg,image/webp" disabled={busy} className="mt-3 block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-violet-500 file:px-3 file:py-2 file:text-white" onChange={async (event) => {
          const file = event.target.files?.[0]; event.target.value = "";
          if (!file || busy || !onImportFile) return;
          setBusy(true); setError("");
          try { await onImportFile(file); } catch (reason) { setError(galleryError(reason)); } finally { setBusy(false); }
        }} />
      </label>
      <p className="mt-3 text-xs text-zinc-400">PNG, JPEG or WebP. Or choose saved artwork below. Position and resize before adding a new layer; saved artwork imports as one image and the original stays unchanged.</p>
    </section>}
    {canSave && <div className="mt-5 rounded-2xl border border-violet-400/20 bg-violet-400/5 p-4">
      {!saveMode ? <button type="button" disabled={busy} onClick={() => setSaveMode(true)} className={button}>Save Current Artwork</button> : <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <label className="block text-sm text-violet-100">Artwork name
          <input autoFocus aria-label="Artwork name" value={name} maxLength={100} disabled={busy} onChange={(event) => setName(event.target.value)} className="mt-2 block w-full rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
        </label>
        {currentId && <label className="mt-3 flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" checked={saveCopy} disabled={busy} onChange={(event) => setSaveCopy(event.target.checked)} className="accent-violet-500" />Save as a new artwork</label>}
        <p className="mt-2 text-xs text-zinc-400">Editable layers, resolution, background and print settings are preserved. Undo history starts fresh when reopened.</p>
        <button type="submit" disabled={busy} className="mt-3 rounded-xl bg-violet-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-400 disabled:opacity-40">{busy ? "Working…" : currentId && !saveCopy ? "Update Saved Artwork" : "Save to Gallery"}</button>
      </form>}
    </div>}
    {message && <p role="status" className="mt-4 rounded-xl bg-emerald-400/10 p-3 text-sm text-emerald-200">{message}</p>}
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
    {canSave && entries.length > 0 && <label className="mt-5 flex items-start gap-2 rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs text-amber-100">
      <input type="checkbox" aria-label="Confirm replacing current canvas" checked={replaceConfirmed} disabled={busy} onChange={(event) => setReplaceConfirmed(event.target.checked)} className="mt-0.5 accent-violet-500" />
      Opening a saved artwork replaces the current canvas. I have saved any changes I want to keep.
    </label>}
    <section aria-label="Saved artworks" className="mt-5">
      {loading ? <p className="py-8 text-center text-sm text-zinc-400">Loading gallery…</p> : entries.length === 0 ? <p className="py-8 text-center text-sm text-zinc-400">No saved artwork yet. Draw something, then choose Save.</p> :
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{entries.map((entry) => <article key={entry.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
          <Thumbnail entry={entry} />
          <h3 className="mt-3 truncate text-sm font-medium" title={entry.name}>{entry.name}</h3>
          <p className="mt-1 text-xs text-zinc-400">{entry.width} × {entry.height} · {entry.layerCount} {entry.layerCount === 1 ? "layer" : "layers"}</p>
          <p className="mt-1 text-[11px] text-zinc-500">{new Date(entry.updatedAt).toLocaleString()}</p>
          <button type="button" aria-label={`${mode === "import" ? "Import" : "Open"} ${entry.name}`} disabled={busy || (canSave && !replaceConfirmed)} onClick={() => void open(entry)} className={`${button} mt-3 w-full`}>{mode === "import" ? "Import as image" : "Open artwork"}</button>
        </article>)}</div>}
    </section>
    {busy && <p role="status" className="mt-3 text-xs text-violet-200">Please keep this window open while your artwork is processed.</p>}
  </dialog>;
}
