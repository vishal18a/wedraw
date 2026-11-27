"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Native modal focus trapping, Escape handling and focus return. */
export default function StudioDialog({ title, onClose, busy = false, children }: { title: string; onClose: () => void; busy?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current, previous = document.activeElement;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(52rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl border border-violet-400/25 bg-zinc-950 p-5 text-zinc-200 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm">
    <header className="mb-4 flex items-center justify-between gap-4"><h2 className="font-semibold text-violet-200">{title}</h2><button type="button" disabled={busy} onClick={onClose} aria-label={`Close ${title}`} className="min-h-11 rounded-xl border border-white/15 px-3 text-sm hover:bg-violet-400/10 disabled:opacity-40">Close</button></header>
    {children}
  </dialog>;
}
