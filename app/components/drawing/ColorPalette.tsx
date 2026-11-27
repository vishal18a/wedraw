"use client";

import { faCaretLeft, faEyeDropper, faStar } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { artistFeatures, type ArtistLevel } from "../../lib/settings/artistLevels";
import { addFavoriteColor, getFavoriteColorsSnapshot, getServerFavoriteColorsSnapshot, removeFavoriteColor, saveFavoriteColors, subscribeFavoriteColors } from "../../lib/storage/favoriteColors";

const namedColors = [
  ["#000000", "Black"], ["#ffffff", "White"], ["#808080", "Gray"],
  ["#ef4444", "Red"], ["#f97316", "Orange"], ["#facc15", "Yellow"],
  ["#22c55e", "Green"], ["#3b82f6", "Blue"], ["#a855f7", "Purple"],
  ["#ec4899", "Pink"], ["#92400e", "Brown"],
] as const;

function colorName(color: string) {
  return namedColors.find(([hex]) => hex.toLowerCase() === color.toLowerCase())?.[1] ?? "My color";
}

type ColorPaletteProps = {
  artistLevel?: ArtistLevel;
  bottomInset?: number;
  alwaysOpen?: boolean;
  isOpen: boolean;
  selectedColor: string;
  hexInput: string;
  colorHistory: string[];
  onToggle: () => void;
  onChangeColor: (color: string) => void;
  onDeleteColor: (color: string) => void;
  onClearColors: () => void;
  onHexChange: (value: string) => void;
  isPickingColor: boolean;
  colorPickMessage: string;
  onPickColor: () => void;
};

export default function ColorPalette({
  artistLevel = "expert",
  bottomInset = 0,
  alwaysOpen = false,
  isOpen,
  selectedColor,
  hexInput,
  colorHistory,
  onToggle,
  onChangeColor,
  onDeleteColor,
  onClearColors,
  onHexChange,
  isPickingColor,
  colorPickMessage,
  onPickColor,
}: ColorPaletteProps) {
  const panelId = useId();
  const [contextMenu, setContextMenu] = useState<{ color: string; source: "recent" | "favorite"; left: number; top: number } | null>(null);
  const favoriteSnapshot = useSyncExternalStore(subscribeFavoriteColors, getFavoriteColorsSnapshot, getServerFavoriteColorsSnapshot);
  const favoriteColors = favoriteSnapshot.colors;
  const menuRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const paletteOpen = alwaysOpen || isOpen;
  const showDetails = artistFeatures[artistLevel].colorDetails;
  const swatches = showDetails ? colorHistory : [...new Set([...colorHistory, ...namedColors.map(([color]) => color.toUpperCase())])];
  const isFavorite = (color: string) => favoriteColors.includes(color.toUpperCase());
  const isSelectedColor = (color: string) => selectedColor.toUpperCase() === color.toUpperCase();
  useEffect(() => {
    if (!contextMenu) return;
    const dismissOutside = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setContextMenu(null);
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("keydown", dismissEscape);
    return () => {
      window.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("keydown", dismissEscape);
    };
  }, [contextMenu]);
  useEffect(() => () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  }, []);
  const openColorMenu = (color: string, source: "recent" | "favorite", clientX: number, clientY: number) => {
    setContextMenu({
      color,
      source,
      left: Math.max(8, Math.min(clientX, window.innerWidth - 176)),
      top: Math.max(8, Math.min(clientY, window.innerHeight - 150)),
    });
  };
  const cancelLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
  };
  const panel = (
    <div
      id={panelId}
      role="region"
      aria-label="Color Palette"
      aria-hidden={!paletteOpen}
      inert={!paletteOpen}
      style={{ maxHeight: `calc(100dvh - var(--palette-top) - ${32 + bottomInset}px)` }}
      className={`fixed top-[var(--palette-top)] right-0 z-20 w-[min(16rem,calc(100vw-9rem))] overflow-y-auto overscroll-contain rounded-l-2xl border border-gray-200 bg-white/70 p-4 shadow-lg backdrop-blur-sm transition-transform duration-300 ease-in-out [--palette-top:160px] ${
        paletteOpen ? "translate-x-0" : "translate-x-full"
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-black">{showDetails ? "Color Palette" : "Colors"}</h2>
        {!alwaysOpen && <button type="button" onClick={onToggle} aria-label="Close color palette" className="min-h-11 min-w-11 rounded-lg px-2 text-xs text-violet-800 hover:bg-violet-100 focus-visible:outline-2 focus-visible:outline-violet-500">Close</button>}
      </div>
      <div className="mb-4 flex items-center gap-2">
        <input
          type="color"
          value={selectedColor}
          onChange={(event) => onChangeColor(event.target.value)}
          aria-label="Brush color"
          className={showDetails ? "h-10 w-8 shrink-0 cursor-pointer rounded-xl sm:w-10" : "h-11 w-11 shrink-0 cursor-pointer rounded-xl"}
        />
        {!showDetails && <span className="text-sm font-medium text-gray-800">{colorName(selectedColor)}</span>}
        {showDetails && <>
        <input
          type="text"
          value={hexInput}
          maxLength={7}
          onChange={(event) => onHexChange(event.target.value)}
          placeholder="#000000"
          aria-label="Hex color"
          className="min-w-0 flex-1 rounded-lg border border-gray-300 p-2 text-xs text-black outline-none focus:border-violet-500 sm:text-sm"
        />
        <button
          type="button"
          aria-label={isFavorite(selectedColor) ? "Remove selected color from favorites" : "Add selected color to favorites"}
          aria-pressed={isFavorite(selectedColor)}
          title={isFavorite(selectedColor) ? "Remove from Favorites" : "Add to Favorites"}
          onClick={() => saveFavoriteColors(isFavorite(selectedColor)
            ? removeFavoriteColor(favoriteColors, selectedColor)
            : addFavoriteColor(favoriteColors, selectedColor))}
          className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg border transition focus-visible:outline-2 focus-visible:outline-violet-500 sm:w-9 ${
            isFavorite(selectedColor) ? "border-amber-400 bg-amber-100 text-amber-600" : "border-gray-300 bg-white text-gray-500 hover:bg-amber-50"
          }`}
        >
          {isFavorite(selectedColor) ? <FontAwesomeIcon icon={faStar} /> : <span aria-hidden="true" className="text-xl leading-none">☆</span>}
        </button>
        <button type="button" aria-label={isPickingColor ? "Cancel color picker" : "Pick color from canvas"} title={isPickingColor ? "Cancel color picker (Esc)" : "Pick color from canvas"} aria-pressed={isPickingColor} onClick={onPickColor} className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-lg border transition focus-visible:outline-2 focus-visible:outline-violet-500 sm:w-9 ${isPickingColor ? "border-violet-500 bg-violet-500 text-white" : "border-violet-300 bg-violet-100 text-violet-800 hover:bg-violet-200"}`}>
          <FontAwesomeIcon icon={faEyeDropper} />
        </button>
        </>}
      </div>
      {showDetails && isPickingColor && <p role="status" className="mb-3 text-xs text-violet-800">{colorPickMessage || "Tap the canvas to pick a color. Esc cancels."}</p>}
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-gray-600">
          {showDetails ? "Recent Used Colors" : "Choose a color"}
        </h3>
        {showDetails && colorHistory.length > 0 && <button
          type="button"
          onClick={() => {
            if (window.confirm("Clear all recent colors for this project?")) onClearColors();
          }}
          className="shrink-0 rounded px-1.5 py-1 text-[10px] text-gray-500 hover:bg-gray-100 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-violet-500"
        >Clear All</button>}
      </div>
      <div className={showDetails ? "flex flex-wrap items-center justify-start gap-1" : "grid grid-cols-2 gap-2"}>
        {swatches.map((color) => (
          <button
            key={color}
            type="button"
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              onChangeColor(color);
            }}
            onPointerDown={(event) => {
              suppressClick.current = false;
              if ((!showDetails && !colorHistory.includes(color)) || event.pointerType !== "touch") return;
              const { clientX, clientY } = event;
              cancelLongPress();
              longPressTimer.current = setTimeout(() => {
                suppressClick.current = true;
                openColorMenu(color, "recent", clientX, clientY);
              }, 550);
            }}
            onPointerUp={cancelLongPress}
            onPointerLeave={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onContextMenu={showDetails || colorHistory.includes(color) ? (event) => {
              event.preventDefault();
              openColorMenu(color, "recent", event.clientX, event.clientY);
            } : undefined}
            title={showDetails ? color : colorName(color)}
            aria-label={showDetails || colorHistory.includes(color) ? `${color}, right-click or long-press for options` : colorName(color)}
            aria-pressed={isSelectedColor(color)}
            style={showDetails ? { backgroundColor: color } : undefined}
            className={`${showDetails ? "h-8 w-8 shrink-0 rounded-md" : "flex min-h-11 flex-col items-center gap-1 rounded-lg bg-white p-2 text-xs text-gray-900"} cursor-pointer border ${
              isSelectedColor(color)
                ? "border-white/70 ring-1 ring-gray-500 ring-offset-1"
                : showDetails ? "border-white/70" : "border-gray-200"
            }`}
          >
            {!showDetails && <><span aria-hidden="true" style={{ backgroundColor: color }} className="h-6 w-6 rounded-full border border-gray-300" /><span>{colorName(color)}</span></>}
          </button>
        ))}
      </div>
      {showDetails && colorHistory.length === 0 && (
        <p className="mt-2 text-xs text-gray-400">No colors selected yet.</p>
      )}
      <div className="mb-2 mt-4">
        <h3 className="text-sm font-medium text-gray-600">Favorite Colors</h3>
      </div>
      <div className="flex flex-wrap items-center justify-start gap-2">
        {favoriteColors.map((color) => (
          <button
            key={color}
            type="button"
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              onChangeColor(color);
            }}
            onPointerDown={(event) => {
              suppressClick.current = false;
              if (event.pointerType !== "touch") return;
              const { clientX, clientY } = event;
              cancelLongPress();
              longPressTimer.current = setTimeout(() => {
                suppressClick.current = true;
                openColorMenu(color, "favorite", clientX, clientY);
              }, 550);
            }}
            onPointerUp={cancelLongPress}
            onPointerLeave={cancelLongPress}
            onPointerCancel={cancelLongPress}
            onContextMenu={(event) => {
              event.preventDefault();
              openColorMenu(color, "favorite", event.clientX, event.clientY);
            }}
            title={color}
            aria-label={`${color}, favorite${selectedColor.toUpperCase() === color ? ", selected" : ""}; right-click or long-press for options`}
            aria-pressed={selectedColor.toUpperCase() === color}
            style={{ backgroundColor: color }}
            className={`relative h-8 w-8 shrink-0 cursor-pointer rounded-md border border-white/70 ${
              selectedColor.toUpperCase() === color ? "ring-1 ring-gray-500 ring-offset-1" : ""
            }`}
          >
            <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-white">
              <FontAwesomeIcon icon={faStar} className="text-amber-500" style={{ width: 8, height: 8, fontSize: 5 }} />
            </span>
          </button>
        ))}
      </div>
      {favoriteColors.length === 0 && <p className="mt-2 text-xs text-gray-400">No favorite colors yet.</p>}
      {favoriteSnapshot.error && <p role="alert" className="mt-2 text-xs text-rose-700">{favoriteSnapshot.error}</p>}
    </div>
  );
  return (
    <>
      {!alwaysOpen && <button
        type="button"
        onClick={onToggle}
        aria-label={paletteOpen ? "Hide color palette" : "Show color palette"}
        aria-controls={panelId}
        aria-expanded={paletteOpen}
        style={{ right: paletteOpen && showDetails ? "min(16rem, calc(100vw - 9rem))" : 0 }}
        className={`sideToggle fixed top-[152px] z-20 flex h-12 ${showDetails ? "w-8" : "w-16 px-1 text-sm"} items-center justify-center rounded-l-xl border border-gray-200 bg-white text-black shadow-md transition-[right] duration-300 ease-in-out`}
      >
        {!showDetails && <span className="font-semibold">Colors</span>}
        {showDetails && <FontAwesomeIcon
          icon={faCaretLeft}
          className={`transition-transform duration-300 ${
            paletteOpen ? "rotate-180" : "rotate-0"
          }`}
        />}
      </button>}
      {panel}
      {contextMenu && <div
        ref={menuRef}
        role="menu"
        aria-label={`${contextMenu.source === "recent" ? "Recent" : "Favorite"} color options for ${contextMenu.color}`}
        className="fixed z-50 min-w-40 rounded-lg border border-gray-200 bg-white p-1 shadow-xl"
        style={{ left: contextMenu.left, top: contextMenu.top }}
      >
        <button
          type="button"
          role="menuitem"
          onClick={() => { onChangeColor(contextMenu.color); setContextMenu(null); }}
          className="block w-full rounded px-3 py-2 text-left text-xs text-gray-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500"
        >Select Color</button>
        {contextMenu.source === "recent" ? <>
          <button
            type="button"
            role="menuitem"
            disabled={isFavorite(contextMenu.color)}
            onClick={() => {
              saveFavoriteColors(addFavoriteColor(favoriteColors, contextMenu.color));
              setContextMenu(null);
            }}
            className="block w-full rounded px-3 py-2 text-left text-xs text-gray-800 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-violet-500 disabled:cursor-default disabled:text-gray-400"
          >Add to Favorites</button>
          <button
            type="button"
            role="menuitem"
            onClick={() => { onDeleteColor(contextMenu.color); setContextMenu(null); }}
            className="block w-full rounded px-3 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-violet-500"
          >Delete from Recent</button>
        </> : <button
          type="button"
          role="menuitem"
          onClick={() => {
            saveFavoriteColors(removeFavoriteColor(favoriteColors, contextMenu.color));
            setContextMenu(null);
          }}
          className="block w-full rounded px-3 py-2 text-left text-xs text-rose-700 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-violet-500"
        >Remove from Favorites</button>}
      </div>}
    </>
  );
}
