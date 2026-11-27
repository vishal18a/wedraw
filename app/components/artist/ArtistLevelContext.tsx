"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { artistLevelStorageKey, isArtistLevel, readArtistLevel, writeArtistLevel, type ArtistLevel } from "../../lib/settings/artistLevels";

type ArtistLevelState = { level: ArtistLevel; setLevel: (level: ArtistLevel) => void; beforeChange: (listener: (next: ArtistLevel) => void) => () => void };
const ArtistLevelContext = createContext<ArtistLevelState>({ level: "easy", setLevel: () => {}, beforeChange: () => () => {} });

export function ArtistLevelProvider({ children }: { children: ReactNode }) {
  const [level, updateLevel] = useState<ArtistLevel>("easy");
  const listeners = useRef(new Set<(next: ArtistLevel) => void>());
  const interacted = useRef(false);
  const apply = useCallback((next: ArtistLevel) => {
    // Finish the current contact with its original brush before changing UI.
    for (const listener of listeners.current) listener(next);
    updateLevel(next);
  }, []);
  const beforeChange = useCallback((listener: (next: ArtistLevel) => void) => {
    listeners.current.add(listener);
    return () => { listeners.current.delete(listener); };
  }, []);
  const setLevel = useCallback((next: ArtistLevel) => {
    if (!isArtistLevel(next)) return;
    interacted.current = true;
    apply(next);
    try { writeArtistLevel(window.localStorage, next); } catch { /* Storage can be blocked before even obtaining localStorage. */ }
  }, [apply]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (interacted.current) return;
      try { apply(readArtistLevel(window.localStorage)); } catch { /* Easy remains usable without storage. */ }
    });
    const onStorage = (event: StorageEvent) => {
      if (event.key !== artistLevelStorageKey && event.key !== null) return;
      apply(isArtistLevel(event.newValue) ? event.newValue : "easy");
    };
    window.addEventListener("storage", onStorage);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("storage", onStorage); };
  }, [apply]);
  const value = useMemo(() => ({ level, setLevel, beforeChange }), [level, setLevel, beforeChange]);
  return <ArtistLevelContext.Provider value={value}>{children}</ArtistLevelContext.Provider>;
}

export const useArtistLevel = () => useContext(ArtistLevelContext);
