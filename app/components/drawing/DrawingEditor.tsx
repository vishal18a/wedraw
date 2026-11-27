"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { drawingSamples, isPenEraser, tabletPressure, type TabletSample } from "../../lib/input/tabletInput";
import { blendBrushPixels, interpolateBlendPath, type BlendBrushPigment } from "../../lib/brushes/blendBrush";
import { brushSettingsStorageKey, createDefaultBrushSettings, sanitizeBrushSettings, sanitizeBrushSize, type BrushSettingsById, type BrushSettingsId } from "../../lib/brushes/brushSettings";
import { decodeHistoryImage, encodeHistoryImage, pushHistorySnapshot, snapshotBytes } from "../../lib/history/drawingHistory";
import { BrowserHistoryStorage, HistoryArchive } from "../../lib/history/historyArchive";
import { appendTaperStroke, beginTaperStroke, defaultBrushTaper, drawTaperedStroke, finishTaperStroke, type TaperStroke } from "../../lib/brushes/brushStroke";
import { panelVertices, pointInPolygon, rulerPoint, type MangaRuler } from "../../lib/manga/manga";
import { drawMangaObjects } from "../../lib/manga/mangaRender";
import { defaultRenderSettings, renderSettingsStorageKey, sanitizeRenderSettings } from "../../lib/brushes/renderMode";
import { artistFeatures, canUseBrush, canUseRuler, canUseTool } from "../../lib/settings/artistLevels";
import { useArtistLevel } from "../artist/ArtistLevelContext";
import ArtistLevelSlider from "../artist/ArtistLevelSlider";
import ColorPalette from "./ColorPalette";
import ColorBlendingPanel from "./ColorBlendingPanel";
import BrushLibrary from "./BrushLibrary";
import DrawingCanvas from "./DrawingCanvas";
import HomeScreen from "../project/HomeScreen";
import GalleryModal from "../project/GalleryModal";
import ImagePlacement from "./ImagePlacement";
import { paintTransformedImage, rotateImagePlacement, validImagePlacement, type ImagePlacementRect, type LayerTransform } from "../../lib/canvas/imagePlacement";
import NewCanvasModal from "../project/NewCanvasModal";
import type { PrintSettings } from "../../lib/settings/printPresets";
import LayersPanel from "./LayersPanel";
import PenSettings from "./PenSettings";
import ToolBar from "./ToolBar";
import LiquifyPanel from "./LiquifyPanel";
import { layerDefaults, type CanvasBackground, type Layer, type SelectionRect, type Tool } from "../types";
import { compositeLayerRegion, compositeLayers, mergeLayerPair } from "../../lib/canvas/layerCompositor";
import type { EditorDocument, EditorProps, HistorySnapshot as Snapshot, LayerSnapshot } from "../../lib/canvas/editorDocument";
import {
  createBrushEngine,
  drawBrushDot,
  drawBrushSegment,
  resetBrushStroke,
  smoothBrushPoint,
} from "../../lib/brushes/brushEngine";
import { getBrushPreset } from "../../lib/brushes/brushPresets";
import { isFunctionalBrush, type BrushTip, type BrushRenderSettings, type FunctionalBrushType } from "../../lib/brushes/types";
import { HISTORY_MEMORY_LIMIT, LAYER_MEMORY_LIMIT, paintPicture, readPicture, validateDimensions, type CanvasDimensions, type ImportedPicture, type NewCanvasRequest } from "../../lib/canvas/canvasDocument";
import { addRecentColor, normalizeRecentColors, removeRecentColor } from "../../lib/storage/recentColors";
import {
  applyLiquifyWarp,
  captureLiquifyBaselineTiles,
  composeLiquifyBaseline,
  getLiquifyRegionBounds,
  liquifySourceMargin,
  type LiquifyBaselineTiles,
  type LiquifyPixelRegion,
  type LiquifySettings,
} from "../../lib/canvas/liquify";

type Point = {
  x: number;
  y: number;
};

type BrushTestWindow = Window & {
  setDrawingBrush?: (brush: FunctionalBrushType) => void;
};

type LiquifySession = { layerId: number; canvas: HTMLCanvasElement; baseline: LiquifyBaselineTiles };
type LiquifyStroke = { session: LiquifySession; settings: LiquifySettings; previous: Point; historySaved: boolean };

function resizeCanvasSurface(canvas: HTMLCanvasElement, width: number, height: number) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}

export default function DrawingEditor({ apiRef, active = true, animationMode = false, readOnly = false, previewCanvas, onionPrevious, onionNext, canAllocateLayer, historyBudget = HISTORY_MEMORY_LIMIT, manga, controlsBottom, studioTools, projectId, recentColors: projectRecentColors, onRecentColorsChange, onDocumentChange, artistLevel: levelOverride }: EditorProps) {
  const { level: sharedLevel, setLevel, beforeChange } = useArtistLevel();
  const artistLevel = levelOverride ?? sharedLevel;
  const features = artistFeatures[artistLevel];
  const onUseDrawingTools = manga?.onUseDrawingTools;
  const managedMode = animationMode || !!manga;
  const canvasControlsBottom = controlsBottom ?? (animationMode ? 192 : 20);
  const panelBottomInset = controlsBottom === undefined ? (animationMode ? 176 : 0) : Math.max(0, controlsBottom - 16);
  const mangaObjectsRef = useRef(manga?.objects);
  const historyObjectsRef = useRef(manga?.objects);
  const restoreObjectsRef = useRef(manga?.onRestoreObjects);
  const documentChangeRef = useRef(onDocumentChange);
  useEffect(() => { documentChangeRef.current = onDocumentChange; }, [onDocumentChange]);
  useEffect(() => { historyObjectsRef.current = manga?.objects; restoreObjectsRef.current = manga?.onRestoreObjects; }, [manga?.objects, manga?.onRestoreObjects]);
  useEffect(() => {
    const objects = manga?.objects;
    mangaObjectsRef.current = objects && !canUseRuler(artistLevel, objects.ruler.kind)
      ? { ...objects, ruler: { ...objects.ruler, visible: false } } : objects;
  }, [manga?.objects, artistLevel]);
  const [documentSize, setDocumentSize] = useState<CanvasDimensions | undefined>(undefined);
  const [showNewCanvas, setShowNewCanvas] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [galleryMode, setGalleryMode] = useState<"save" | "browse" | "import">("browse");
  const [pendingImage, setPendingImage] = useState<ImportedPicture | null>(null);
  useEffect(() => () => pendingImage?.bitmap.close(), [pendingImage]);
  const [savedArtworkId, setSavedArtworkId] = useState<string | undefined>(undefined);
  const [artworkName, setArtworkName] = useState("Untitled artwork");
  const [documentError, setDocumentError] = useState("");
  const previewRef = useRef(previewCanvas);
  useEffect(() => { previewRef.current = previewCanvas; }, [previewCanvas]);
  const [printSettings, setPrintSettings] = useState<PrintSettings | undefined>(undefined);

  // REFS

  const drawingAreaRef = useRef<HTMLDivElement>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement>(null);

  const layerCanvasRefs = useRef<Map<number, HTMLCanvasElement>>(
    new Map()
  );

  const isDrawing = useRef(false);

  const previousPoint = useRef<Point>({ x: 0, y: 0 });
  const smoothPoint = useRef<Point>({ x: 0, y: 0 });

  const strokeTool = useRef<Tool | "blend">("pen");
  const carriedBlendPigment = useRef<BlendBrushPigment | null>(null);
  const blendCompositeCanvas = useRef<HTMLCanvasElement | null>(null);
  const blendScratchPool = useRef<HTMLCanvasElement[]>([]);
  const strokeTilt = useRef({ tiltX: 0, tiltY: 0 });
  const strokeMoved = useRef(false);
  const strokePressure = useRef<number | undefined>(undefined);
  const strokeContext = useRef<CanvasRenderingContext2D | null>(null);
  const taperedStroke = useRef<TaperStroke | null>(null);
  const mirroredTaperStroke = useRef<TaperStroke | null>(null);
  const mirrorContext = useRef<CanvasRenderingContext2D | null>(null);
  const strokeAnchor = useRef<Point>({ x: 0, y: 0 });
  const strokeRuler = useRef<MangaRuler | undefined>(undefined);
  const strokePanel = useRef<Point[] | undefined>(undefined);
  const liquifySessionRef = useRef<LiquifySession | null>(null);
  const liquifyStrokeRef = useRef<LiquifyStroke | null>(null);
  const liquifyFrameRef = useRef<number | null>(null);
  const pendingLiquifyPointRef = useRef<Point | null>(null);
  const eraserPathPoint = useRef<Point>({ x: 0, y: 0 });
  // The clip is established in document coordinates before reflecting any marks.
  const mirrorMark = (ctx: CanvasRenderingContext2D, paint: (mirror: CanvasRenderingContext2D) => void) => {
    const ruler = strokeRuler.current;
    if (ruler?.kind !== "symmetry") return;
    ctx.save();
    try {
      ctx.translate(ruler.origin.x, ruler.origin.y);
      ctx.rotate(ruler.angle * Math.PI / 180);
      ctx.scale(1, -1);
      ctx.rotate(-ruler.angle * Math.PI / 180);
      ctx.translate(-ruler.origin.x, -ruler.origin.y);
      paint(mirrorContext.current ?? ctx);
    } finally { ctx.restore(); }
  };
  const strokeAlphaLocked = useRef(false);
  const selectionDrag = useRef<Point | null>(null);
  const selectionOverlayRef = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<SelectionRect | null>(null);
  const selectionRef = useRef<SelectionRect | null>(null);
  const [background, setBackground] = useState<CanvasBackground>({ mode: "white", color: "#ffffff" });
  const backgroundRef = useRef(background);
  const propertyEdit = useRef<string | null>(null);

 const canvasReadyRef = useRef(false);

const canvasSizeRef = useRef({
  width: 1,
  height: 1,
});

useEffect(() => () => {
  const composite = blendCompositeCanvas.current;
  if (composite) composite.width = composite.height = 1;
  blendScratchPool.current.forEach((canvas) => { canvas.width = canvas.height = 1; });
  if (liquifyFrameRef.current !== null) cancelAnimationFrame(liquifyFrameRef.current);
  liquifyStrokeRef.current = null;
  liquifySessionRef.current = null;
}, []);

  // TOOLS

  const [requestedTool, setActiveTool] = useState<Tool>("pen");
  const activeTool = canUseTool(artistLevel, requestedTool) ? requestedTool : "pen";
  const [blendBrushActive, setBlendBrushActive] = useState(false);
  const isBlendBrushActive = blendBrushActive && artistLevel !== "easy";
  // One selection shared by the library, renderer, and testing hook.
  const [requestedBrushType, setActiveBrushType] = useState<FunctionalBrushType>("pencil");
  const activeBrushType = canUseBrush(artistLevel, requestedBrushType) ? requestedBrushType : "pencil";
  const brushPreset = getBrushPreset(activeBrushType);
  const [showBrushLibrary, setShowBrushLibrary] = useState(false);
  const closeBrushLibrary = useCallback(() => setShowBrushLibrary(false), []);
  const [showLiquifySettings, setShowLiquifySettings] = useState(false);
  const [liquifySettings, setLiquifySettings] = useState<LiquifySettings>({
    size: 100, strength: 50, softness: 70, mode: "push", twirlDirection: "clockwise",
  });

  // PEN SETTINGS

  const [brushSettings, setBrushSettings] = useState<BrushSettingsById>(createDefaultBrushSettings);
  const brushSettingsRef = useRef(brushSettings);
  const [brushSettingsLoaded, setBrushSettingsLoaded] = useState(false);
  const [brushSettingsStorageError, setBrushSettingsStorageError] = useState("");
  const [sizeDrafts, setSizeDrafts] = useState<Partial<Record<BrushSettingsId, string>>>({});
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = localStorage.getItem(brushSettingsStorageKey);
        if (saved !== null) {
          const restored = sanitizeBrushSettings(JSON.parse(saved));
          brushSettingsRef.current = restored;
          setBrushSettings(restored);
        }
      } catch {
        setBrushSettingsStorageError("Brush settings could not be loaded from browser storage. Defaults are being used.");
      }
      setBrushSettingsLoaded(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const updateBrushSettings = useCallback((id: BrushSettingsId, updates: Partial<BrushSettingsById[BrushSettingsId]>) => {
    const next = { ...brushSettingsRef.current, [id]: { ...brushSettingsRef.current[id], ...updates } };
    brushSettingsRef.current = next;
    setBrushSettings(next);
    if (!brushSettingsLoaded) return;
    try {
      localStorage.setItem(brushSettingsStorageKey, JSON.stringify(next));
      setBrushSettingsStorageError("");
    } catch {
      setBrushSettingsStorageError("Brush settings could not be saved to browser storage. They will last only for this session.");
    }
  }, [brushSettingsLoaded]);
  const activeSettingsId: BrushSettingsId = isBlendBrushActive ? "blend" : activeTool === "eraser" ? "eraser" : activeBrushType;
  const activeSettings = brushSettings[activeSettingsId];
  const penSize = activeSettings.size;
  const customSize = sizeDrafts[activeSettingsId] ?? String(penSize);
  const smoothness = activeSettings.smoothness ?? brushPreset.smoothness;
  const [showPenSettings, setShowPenSettings] = useState(false);
  const penOpacity = activeSettings.opacity ?? brushPreset.opacity;
  const airbrushSettings = brushSettings.airbrush;
  const blendSettings = brushSettings.blend;
  const airbrushStrength = airbrushSettings.flow ?? getBrushPreset("airbrush").flow;
  const airbrushSoftness = airbrushSettings.softness ?? 100 - getBrushPreset("airbrush").hardness;
  const blendSize = blendSettings.size;
  const blendStrength = blendSettings.blendStrength ?? 55;
  const blendSoftness = blendSettings.softness ?? 60;
  const wetPaint = blendSettings.wetPaint ?? false;
  const colorPickup = blendSettings.colorPickup ?? 60;
  const wetness = blendSettings.wetness ?? 55;
  const sampleAllLayers = blendSettings.sampleAllLayers ?? false;
  const spacing = brushSettings[activeBrushType].spacing ?? brushPreset.spacing;
  const brushTaper = features.advancedBrush ? brushSettings[activeBrushType].taper ?? defaultBrushTaper : defaultBrushTaper;
  const setPenSize = useCallback((value: number) => updateBrushSettings(activeSettingsId, { size: value }), [activeSettingsId, updateBrushSettings]);
  const setCustomSize = useCallback((value: string) => setSizeDrafts((current) => ({ ...current, [activeSettingsId]: value })), [activeSettingsId]);
  const setSmoothness = (value: number) => updateBrushSettings(activeSettingsId, { smoothness: value });
  const setPenOpacity = (value: number) => updateBrushSettings(activeSettingsId, { opacity: value });
  const setSpacing = (value: number) => updateBrushSettings(activeBrushType, { spacing: value });
  const setBrushTaper = (value: { startThickness: number; endThickness: number }) => updateBrushSettings(activeBrushType, { taper: value });
  const setAirbrushStrength = (value: number) => updateBrushSettings("airbrush", { flow: value });
  const setAirbrushSoftness = (value: number) => updateBrushSettings("airbrush", { softness: value });
  const setAirbrushOpacity = (value: number) => updateBrushSettings("airbrush", { opacity: value });
  const setBlendSize = (value: number) => updateBrushSettings("blend", { size: value });
  const setBlendStrength = (value: number) => updateBrushSettings("blend", { blendStrength: value });
  const setBlendSoftness = (value: number) => updateBrushSettings("blend", { softness: value });
  const setWetPaint = (value: boolean) => updateBrushSettings("blend", { wetPaint: value });
  const setColorPickup = (value: number) => updateBrushSettings("blend", { colorPickup: value });
  const setWetness = (value: number) => updateBrushSettings("blend", { wetness: value });
  const setSampleAllLayers = (value: boolean) => updateBrushSettings("blend", { sampleAllLayers: value });
  const [textureTip, setTextureTip] = useState<BrushTip | undefined>(undefined);
  const [renderSettings, setRenderSettings] = useState<Partial<Record<FunctionalBrushType, BrushRenderSettings>>>({});
  const [renderSettingsLoaded, setRenderSettingsLoaded] = useState(false);
  const [renderStorageError, setRenderStorageError] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const stored: unknown = JSON.parse(localStorage.getItem(renderSettingsStorageKey) ?? "{}");
        const restored: Partial<Record<FunctionalBrushType, BrushRenderSettings>> = {};
        if (stored && typeof stored === "object") for (const key of Object.keys(stored)) {
          if (isFunctionalBrush(key as FunctionalBrushType)) restored[key as FunctionalBrushType] = sanitizeRenderSettings((stored as Record<string, unknown>)[key]);
        }
        setRenderSettings(restored);
      } catch { setRenderStorageError("Render settings are available for this session, but saved settings could not be loaded."); }
      setRenderSettingsLoaded(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    if (!renderSettingsLoaded) return;
    try { localStorage.setItem(renderSettingsStorageKey, JSON.stringify(renderSettings)); }
    catch { /* The change handler reports storage failures without interrupting drawing. */ }
  }, [renderSettings, renderSettingsLoaded]);
  const changeRenderSettings = (value: BrushRenderSettings) => {
    if (!features.advancedBrush) return;
    const next = { ...renderSettings, [activeBrushType]: sanitizeRenderSettings(value) };
    setRenderSettings(next);
    try { localStorage.setItem(renderSettingsStorageKey, JSON.stringify(next)); setRenderStorageError(""); }
    catch { setRenderStorageError("Browser storage is unavailable or full. These Render settings will last only for this session."); }
  };
  const activeRenderSettings = features.advancedBrush ? renderSettings[activeBrushType] ?? defaultRenderSettings : defaultRenderSettings;

  const activeBrush = useMemo(
    () => createBrushEngine({
      ...getBrushPreset(activeBrushType),
      size: penSize,
      opacity: penOpacity,
      flow: activeBrushType === "airbrush" ? airbrushStrength : getBrushPreset(activeBrushType).flow,
      hardness: activeBrushType === "airbrush" ? 100 - airbrushSoftness : getBrushPreset(activeBrushType).hardness,
      smoothness,
      spacing,
      taper: brushTaper,
      render: activeRenderSettings,
      texture: {
        ...getBrushPreset(activeBrushType).texture,
        tip: activeBrushType === "texture" && features.advancedBrush ? textureTip : undefined,
      },
    }),
    [activeBrushType, airbrushSoftness, airbrushStrength, penOpacity, penSize, smoothness, spacing, textureTip, brushTaper, activeRenderSettings, features.advancedBrush],
  );

  const selectBrush = useCallback((type: FunctionalBrushType) => {
    if (!isFunctionalBrush(type) || !canUseBrush(artistLevel, type)) return;
    setActiveBrushType(type);
    setBlendBrushActive(false);
    setActiveTool("pen");
    setShowLiquifySettings(false);
    setShowPenSettings(false);
  }, [artistLevel]);

  useEffect(() => {
    if (!active) return;
    const testWindow = window as BrushTestWindow;
    testWindow.setDrawingBrush = selectBrush;

    return () => {
      if (testWindow.setDrawingBrush === selectBrush) delete testWindow.setDrawingBrush;
    };
  }, [selectBrush, active]);
  // COLORS

  const [selectedColor, setSelectedColor] = useState("#000000");
  const [hexInput, setHexInput] = useState("#000000");
  const [unmanagedColorHistory, setUnmanagedColorHistory] = useState<string[]>([]);
  const colorHistory = projectRecentColors ?? unmanagedColorHistory;
  const updateColorHistory = (colors: string[]) => {
    const normalized = normalizeRecentColors(colors);
    if (onRecentColorsChange) onRecentColorsChange(normalized);
    else setUnmanagedColorHistory(normalized);
  };
  const [isPickingColor, setIsPickingColor] = useState(false);
  const [colorPickMessage, setColorPickMessage] = useState("");
  useEffect(() => {
    if (!isPickingColor) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); setIsPickingColor(false); } };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [isPickingColor]);

  // PANELS

  const [showPalette, setShowPalette] = useState(false);
  const [showLayers, setShowLayers] = useState(false);
  const [showColorBlending, setShowColorBlending] = useState(false);

  // LAYERS

  const [layers, setLayers] = useState<Layer[]>([
    {
      id: 1,
      name: "Layer 1",
      ...layerDefaults,
    },
  ]);

  const [activeLayerId, setActiveLayerId] = useState(1);

  const nextLayerId = useRef(2);

  const layersRef = useRef(layers);
  const activeLayerIdRef = useRef(activeLayerId);

  // HISTORY

  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const historyArchive = useRef<HistoryArchive | null>(null);
  const storageFailed = useRef(false);
  const historyQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingHistory = useRef(0);
  const historyGeneration = useRef(0);
  const historyBusyRef = useRef(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const finishStrokeRef = useRef<() => void>(() => {});
  const getHistoryArchive = useCallback(() => {
    if (!historyArchive.current) historyArchive.current = new HistoryArchive(new BrowserHistoryStorage());
    return historyArchive.current;
  }, []);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({ undo: undoStack.current.length, redo: redoStack.current.length });
  }, []);

  // UPDATE REFS AFTER RENDER

  useEffect(() => {
    layersRef.current = layers;
    activeLayerIdRef.current = activeLayerId;
  }, [layers, activeLayerId]);

  // CREATE A LAYER CANVAS

  const createLayerCanvas = useCallback(
    (id: number, width: number, height: number) => {
      const canvas = document.createElement("canvas");

      canvas.width = width;
      canvas.height = height;

      layerCanvasRefs.current.set(id, canvas);

      return canvas;
    },
    []
  );

  // Document dimensions and Layer 1 are initialized atomically in createDocument.
  // KEEP REFS SYNCHRONIZED WHEN STATE CHANGES

  const updateLayers = (updated: Layer[]) => {
    layersRef.current = updated;
    setLayers(updated);
  };

  const updateActiveLayer = (id: number) => {
    activeLayerIdRef.current = id;
    setActiveLayerId(id);
  };

  // GET ACTIVE CANVAS

  const getActiveCanvas = useCallback(() => {
    return layerCanvasRefs.current.get(
      activeLayerIdRef.current
    );
  }, []);

  const getLayerCanvas = useCallback((id: number) => {
    return layerCanvasRefs.current.get(id);
  }, []);

  // GET POINTER POSITION

 const getPoint = (
  e: Pick<TabletSample, "clientX" | "clientY">
): Point => {
  const rect = drawingAreaRef.current!.getBoundingClientRect();

  return {
    x:
      ((e.clientX - rect.left) / rect.width) *
      canvasSizeRef.current.width,

    y:
      ((e.clientY - rect.top) / rect.height) *
      canvasSizeRef.current.height,
  };
};

  // CREATE HISTORY SNAPSHOT

  const createSnapshot = useCallback((): Snapshot => {
    const snapshotLayers: LayerSnapshot[] = [];

    for (const layer of layersRef.current) {
      const canvas = layerCanvasRefs.current.get(layer.id);

      if (!canvas) continue;

      const ctx = canvas.getContext("2d");

      if (!ctx) continue;

      snapshotLayers.push({
        ...layer,
        image: encodeHistoryImage(ctx.getImageData(
          0,
          0,
          canvas.width,
          canvas.height
        )),
      });
    }

    return {
      background: { ...backgroundRef.current },
      selection: selectionRef.current ? { ...selectionRef.current } : null,
      layers: snapshotLayers,
      activeLayerId: activeLayerIdRef.current,
      // Object updates are immutable; sharing this scene avoids cloning every
      // editable bubble and polygon for each brush contact.
      mangaObjects: historyObjectsRef.current,
    };
  }, []);

  // SAVE HISTORY

  const recordSnapshot = useCallback((destination: Snapshot[]) => {
    const snapshot = createSnapshot();
    const undo = undoStack.current, redo = redoStack.current;
    if (storageFailed.current) {
      const result = pushHistorySnapshot(undo, redo, destination, snapshot, historyBudget);
      if (!result.stored) setDocumentError("Browser Undo storage is unavailable and this edit exceeds the RAM history limit.");
    } else {
      destination.push(snapshot);
      const archive = getHistoryArchive();
      void archive.persist(snapshot).then(() => {
        archive.trim([...undo, ...redo], animationMode ? 0 : historyBudget);
      }).catch(() => {
        delete snapshot.archiveKey;
        storageFailed.current = true;
        let bytes = [...undo, ...redo].reduce((total, entry) => total + entry.layers.reduce((sum, layer) => sum + layer.image.data.byteLength, 0), 0);
        while (bytes > historyBudget) {
          const removed = undo.shift() ?? redo.shift();
          if (!removed) break;
          bytes -= removed.layers.reduce((sum, layer) => sum + layer.image.data.byteLength, 0);
          void archive.discard(removed);
        }
        setDocumentError("Browser Undo storage is full or blocked. History is now limited to RAM; older actions may be discarded. Free browser storage to retain longer history.");
        syncHistoryCounts();
      });
    }
    syncHistoryCounts();
  }, [createSnapshot, historyBudget, syncHistoryCounts, getHistoryArchive, animationMode]);

  const saveHistory = useCallback(() => {
    documentChangeRef.current?.();
    propertyEdit.current = null;
    for (const snapshot of redoStack.current) void getHistoryArchive().discard(snapshot);
    redoStack.current = [];
    recordSnapshot(undoStack.current);
  }, [recordSnapshot, getHistoryArchive]);

  // RESTORE HISTORY

  const restoreSnapshot = useCallback(
    (snapshot: Snapshot) => {
      // Decode and preflight before committing any layer changes. Reuse live
      // canvases when possible instead of allocating new GPU surfaces per Undo.
      const decoded = snapshot.layers.map((layer) => ({ layer,
        image: new ImageData(decodeHistoryImage(layer.image), layer.image.width, layer.image.height) }));
      const prepared = decoded.map(({ layer, image }) => {
        let canvas = layerCanvasRefs.current.get(layer.id);
        if (!canvas || canvas.width !== image.width || canvas.height !== image.height) {
          canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
        }
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not restore this layer. No history step was consumed.");
        return { id: layer.id, canvas, context, image };
      });
      strokeContext.current?.restore();
      strokeContext.current = null;
      taperedStroke.current = null;
      selectionDrag.current = null;
      propertyEdit.current = null;
      isDrawing.current = false;

      const restoredLayers: Layer[] = snapshot.layers.map(
        ({ id, name, opacity, blendMode, alphaLock, clipping, visible, locked }) => ({ id, name, opacity, blendMode, alphaLock, clipping, visible, locked })
      );

      const newCanvasMap = new Map<number, HTMLCanvasElement>();
      for (const { id, canvas, context, image } of prepared) {
        context.putImageData(image, 0, 0);
        newCanvasMap.set(id, canvas);
      }

      layerCanvasRefs.current = newCanvasMap;

      updateLayers(restoredLayers);
      updateActiveLayer(snapshot.activeLayerId);
      backgroundRef.current = snapshot.background;
      setBackground(snapshot.background);
      selectionRef.current = snapshot.selection;
      setSelection(snapshot.selection);
      if (snapshot.mangaObjects) {
        historyObjectsRef.current = structuredClone(snapshot.mangaObjects);
        restoreObjectsRef.current?.(historyObjectsRef.current);
      }
    },
    []
  );

  // Serialize rapid keyboard/tablet requests, including disk-backed restores.
  // Read before popping: a storage/decode failure must leave the step available.
  const navigateHistory = useCallback((forward: boolean) => {
    const generation = historyGeneration.current;
    pendingHistory.current++; historyBusyRef.current = true; setHistoryBusy(true);
    historyQueue.current = historyQueue.current.then(async () => {
      if (generation !== historyGeneration.current) return;
      finishStrokeRef.current();
      const source = forward ? redoStack.current : undoStack.current;
      const destination = forward ? undoStack.current : redoStack.current;
      const target = source[source.length - 1];
      if (!target) return;
      const restored = await getHistoryArchive().read(target);
      if (generation !== historyGeneration.current) return;
      // Saving the inverse happens before restore, while the current pixels exist.
      const inverse = createSnapshot();
      if (storageFailed.current && snapshotBytes(inverse) > historyBudget) {
        throw new Error("Undo storage is unavailable and the current artwork is too large to retain Redo safely. No history step was consumed.");
      }
      restoreSnapshot(restored);
      documentChangeRef.current?.();
      source.pop();
      if (storageFailed.current) {
        pushHistorySnapshot(undoStack.current, redoStack.current, destination, inverse, historyBudget);
      } else {
        destination.push(inverse);
        const archive = getHistoryArchive();
        try {
          await archive.persist(inverse);
          archive.trim([...source, ...destination], animationMode ? 0 : historyBudget);
        } catch {
          // Keep the inverse in RAM; don't silently lose Redo on a failed write.
          delete inverse.archiveKey; storageFailed.current = true;
          setDocumentError("Browser Undo storage is full or blocked. The current Undo/Redo state is retained in RAM, but longer history may be limited.");
        }
      }
      void getHistoryArchive().discard(target);
      if (!storageFailed.current) setDocumentError("");
      syncHistoryCounts();
    }).catch((error: unknown) => {
      setDocumentError(error instanceof Error ? error.message : "Undo could not be restored. Please try again.");
      syncHistoryCounts();
    }).finally(() => {
      pendingHistory.current--;
      if (!pendingHistory.current) { historyBusyRef.current = false; setHistoryBusy(false); }
    });
  }, [getHistoryArchive, createSnapshot, restoreSnapshot, syncHistoryCounts, historyBudget, animationMode]);
  const undo = useCallback(() => navigateHistory(false), [navigateHistory]);
  const redo = useCallback(() => navigateHistory(true), [navigateHistory]);

  // KEYBOARD SHORTCUTS

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (showNewCanvas || showGallery || pendingImage || !active || readOnly) return;
      const target = e.target;

      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement &&
          target.isContentEditable)
      ) {
        return;
      }

      if ((isDrawing.current || selectionDrag.current) && !(e.ctrlKey || e.metaKey)) return;
      if (target instanceof Element && target.closest("select,[role=dialog],dialog")) return;
      if (!(e.ctrlKey || e.metaKey)) {
        const key = e.key.toLowerCase();
        const layersShortcut = key === "j" && (e.getModifierState("Fn") || (e.altKey && !e.metaKey));
        if (layersShortcut) {
          if (!features.layers) return;
          e.preventDefault();
          setShowBrushLibrary(false); setShowPenSettings(false); setShowPalette(false); setShowColorBlending(false);
          setShowLayers((previous) => !previous);
          return;
        }
        if (e.altKey) return;
        const tools: Record<string, Tool> = { b: "pen", e: "eraser", g: "bucket" };
        const tool = tools[key];
        if (tool) { e.preventDefault(); onUseDrawingTools?.(); setBlendBrushActive(false); setActiveTool(tool); }
        if (features.brushSize && (e.key === "[" || e.key === "]")) {
          e.preventDefault();
          const maxSize = activeSettingsId === "blend" ? 200 : 100;
          const size = Math.max(1, Math.min(maxSize, penSize + (e.key === "]" ? 1 : -1)));
          setPenSize(size); setCustomSize(String(size));
        }
        return;
      }

      const key = e.key.toLowerCase();

      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }

      if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [undo, redo, showNewCanvas, showGallery, pendingImage, active, readOnly, penSize, activeSettingsId, features.brushSize, features.layers, onUseDrawingTools, setCustomSize, setPenSize]);

  // CHANGE COLOR

  const changeColor = (color: string) => {
    setIsPickingColor(false); setColorPickMessage("");
    const newColor = color.toUpperCase();

    setSelectedColor(newColor);
    setHexInput(newColor);
    updateColorHistory(addRecentColor(colorHistory, newColor));
  };

  // HEX INPUT

  const handleHexChange = (value: string) => {
    setHexInput(value);

    if (/^#[0-9A-Fa-f]{6}$/.test(value)) {
      changeColor(value);
    }
  };

  // PEN SIZE

  const changePenSize = (size: number) => {
    const newSize = sanitizeBrushSize(size, activeSettingsId, penSize);

    setPenSize(newSize);
    setCustomSize(String(newSize));
  };

  // SELECT TOOL

  const selectTool = (tool: Tool) => {
    if (!canUseTool(artistLevel, tool)) return;
    manga?.onUseDrawingTools?.();
    if (tool !== "liquify") setShowLiquifySettings(false);
    setBlendBrushActive(false);
    setIsPickingColor(false);
    setShowPalette(false); setShowLayers(false); setShowColorBlending(false);
    setShowBrushLibrary(false);
    if (tool === "bucket" || tool === "select") {
      setActiveTool(tool);
      setShowPenSettings(false);
      return;
    }

    if (!features.brushSize) { setActiveTool(tool); setShowPenSettings(false); return; }
    setShowPenSettings((prev) =>
      activeTool === tool ? !prev : true
    );

    setActiveTool(tool);
  };

  const toggleLiquify = () => {
    if (!features.liquify) return;
    if (activeTool === "liquify") {
      setShowLiquifySettings((open) => !open);
      return;
    }
    stopDrawing();
    manga?.onUseDrawingTools?.();
    setBlendBrushActive(false);
    setIsPickingColor(false);
    setShowPalette(false);
    setShowLayers(false);
    setShowColorBlending(false);
    setShowBrushLibrary(false);
    setShowPenSettings(false);
    setActiveTool("liquify");
    setShowLiquifySettings(true);
    setDocumentError("");
  };

  useEffect(() => {
    if (activeTool === "liquify") return;
    liquifySessionRef.current = null;
    liquifyStrokeRef.current = null;
    pendingLiquifyPointRef.current = null;
    if (liquifyFrameRef.current !== null) cancelAnimationFrame(liquifyFrameRef.current);
    liquifyFrameRef.current = null;
  }, [activeTool, activeLayerId]);

  // ADD LAYER

 // ADD LAYER
const addLayer = () => {
  if (!canvasReadyRef.current) return;
  const { width, height } = canvasSizeRef.current;
  if ((layersRef.current.length + 1) * width * height * 4 > LAYER_MEMORY_LIMIT || canAllocateLayer?.(width * height * 4) === false) {
    setDocumentError("Layer memory limit reached. Remove a layer before adding another.");
    return;
  }

  saveHistory();

  const id = nextLayerId.current++;

  createLayerCanvas(
    id,
    canvasSizeRef.current.width,
    canvasSizeRef.current.height
  );

  const newLayer: Layer = {
    id,
    name: `Layer ${id}`,
    ...layerDefaults,
  };

  updateLayers([...layersRef.current, newLayer]);
  updateActiveLayer(id);
};

  // DELETE LAYER

  const deleteLayer = (id: number) => {
    if (layersRef.current.length <= 1) return;

    saveHistory();

    const updated = layersRef.current.filter(
      (layer) => layer.id !== id
    );

    layerCanvasRefs.current.delete(id);

    updateLayers(updated);

    if (activeLayerIdRef.current === id) {
      updateActiveLayer(updated[updated.length - 1].id);
    }
  };

  // RENAME LAYER

  const renameLayer = (id: number, name: string) => {
    name = name.trim().slice(0, 80);
    if (!name || layersRef.current.find((layer) => layer.id === id)?.name === name) return;
    saveHistory();
    updateLayers(
      layersRef.current.map((layer) =>
        layer.id === id ? { ...layer, name } : layer
      )
    );
  };

  // CHANGE LAYER OPACITY

  const changeLayerOpacity = (id: number, value: number) => {
    if (!Number.isFinite(value)) return;

    const opacity = Math.min(100, Math.max(0, value));
    if (layersRef.current.find((layer) => layer.id === id)?.opacity === opacity) return;
    const editKey = `opacity:${id}`;
    if (propertyEdit.current !== editKey) { saveHistory(); propertyEdit.current = editKey; }

    updateLayers(
      layersRef.current.map((layer) =>
        layer.id === id ? { ...layer, opacity } : layer
      )
    );
  };

  // MOVE LAYER

  const changeLayer = (id: number, changes: Partial<Pick<Layer, "blendMode" | "alphaLock" | "clipping" | "visible" | "locked">>) => {
    saveHistory();
    updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer, ...changes } : layer));
  };

  const duplicateLayer = (id: number) => {
    const source = getLayerCanvas(id);
    const layer = layersRef.current.find((item) => item.id === id);
    if (!source || !layer) return;
    if ((layersRef.current.length + 1) * source.width * source.height * 4 > LAYER_MEMORY_LIMIT || canAllocateLayer?.(source.width * source.height * 4) === false) {
      setDocumentError("Layer memory limit reached. Remove a layer before duplicating."); return;
    }
    saveHistory();
    const nextId = nextLayerId.current++;
    const copy = createLayerCanvas(nextId, source.width, source.height);
    copy.getContext("2d")!.drawImage(source, 0, 0);
    const updated = [...layersRef.current];
    updated.splice(updated.findIndex((item) => item.id === id) + 1, 0, { ...layer, id: nextId, name: `${layer.name} copy` });
    updateLayers(updated); updateActiveLayer(nextId);
  };

  const transformLayer = (id: number, transform: LayerTransform) => {
    if (historyBusyRef.current || readOnly || !active || pendingImage) return;
    stopDrawing();
    const source = getLayerCanvas(id);
    if (!source) return;
    const rotating = transform === "rotate-left" || transform === "rotate-right";
    if (rotating && source.width !== source.height && !window.confirm("Rotate this layer 90° around the canvas center? Pixels outside the canvas will be cropped. You can Undo this change.")) return;
    const output = document.createElement("canvas");
    try {
      output.width = source.width; output.height = source.height;
      const ctx = output.getContext("2d");
      if (!ctx) throw new Error("Could not allocate the transformed layer.");
      const bounds = { x: 0, y: 0, width: source.width, height: source.height };
      paintTransformedImage(ctx, source, rotating ? rotateImagePlacement(bounds, transform === "rotate-left" ? -1 : 1)
        : { ...bounds, mirrorX: transform === "mirror-horizontal", mirrorY: transform === "mirror-vertical" });
      saveHistory();
      layerCanvasRefs.current.set(id, output);
      updateLayers(layersRef.current.map((layer) => layer.id === id ? { ...layer } : layer));
      source.width = source.height = 1;
    } catch (reason) {
      output.width = output.height = 1;
      setDocumentError(reason instanceof Error ? reason.message : "Could not transform this layer.");
    }
  };

  const clearLayer = (id: number) => {
    const canvas = getLayerCanvas(id);
    if (!canvas) return;
    saveHistory();
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  };

  const mergeDown = (id: number) => {
    const index = layersRef.current.findIndex((layer) => layer.id === id);
    if (index < 1) return;
    try {
      const merged = mergeLayerPair(layersRef.current, index, getLayerCanvas, backgroundRef.current);
      saveHistory();
      const lower = layersRef.current[index - 1];
      layerCanvasRefs.current.set(lower.id, merged.canvas);
      layerCanvasRefs.current.delete(id);
      merged.frozen.forEach((canvas, layerId) => layerCanvasRefs.current.set(layerId, canvas));
      updateLayers(layersRef.current.filter((layer) => layer.id !== id).map((layer) => layer.id === lower.id
        ? { ...layer, opacity: 100, blendMode: "normal", clipping: false }
        : merged.frozen.has(layer.id) ? { ...layer, clipping: false } : layer));
      updateActiveLayer(lower.id);
    } catch (error) { setDocumentError(error instanceof Error ? error.message : "Unable to merge these layers."); }
  };

  const changeBackground = (next: CanvasBackground) => {
    const key = `background:${next.mode}`;
    if (backgroundRef.current.mode !== next.mode || propertyEdit.current !== key) { saveHistory(); propertyEdit.current = key; }
    backgroundRef.current = { ...next }; setBackground(next);
  };

  const clearSelection = () => {
    if (!selectionRef.current) return;
    saveHistory(); selectionRef.current = null; setSelection(null);
  };

  const moveLayer = (id: number, direction: number) => {
    const currentLayers = layersRef.current;

    const index = currentLayers.findIndex(
      (layer) => layer.id === id
    );

    const newIndex = index + direction;

    if (newIndex < 0 || newIndex >= currentLayers.length) {
      return;
    }

    saveHistory();

    const updated = [...currentLayers];

    [updated[index], updated[newIndex]] = [
      updated[newIndex],
      updated[index],
    ];

    updateLayers(updated);
  };

  const reorderLayers = (draggedId: number, targetId: number) => {
    const displayedLayers = [...layersRef.current].reverse();
    const sourceIndex = displayedLayers.findIndex(
      (layer) => layer.id === draggedId
    );
    const targetIndex = displayedLayers.findIndex(
      (layer) => layer.id === targetId
    );

    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) {
      return;
    }

    saveHistory();

    const reordered = [...displayedLayers];
    const [draggedLayer] = reordered.splice(sourceIndex, 1);
    if (!draggedLayer) return;
    reordered.splice(targetIndex, 0, draggedLayer);

    updateLayers(reordered.reverse());
  };

  // PAINT BUCKET

 // IMPROVED PAINT BUCKET
const floodFill = (
  startX: number,
  startY: number,
  fillColor: string
) => {
  const canvas = getActiveCanvas();
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { width, height } = canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const data = image.data;
  const alphaLocked = !!layersRef.current.find((layer) => layer.id === activeLayerIdRef.current)?.alphaLock;

  const x = Math.floor(startX);
  const y = Math.floor(startY);

  if (x < 0 || y < 0 || x >= width || y >= height) return;

  const start = y * width + x;
  const startIndex = start * 4;

  const target = [
    data[startIndex],
    data[startIndex + 1],
    data[startIndex + 2],
    data[startIndex + 3],
  ];

  const fill = [
    parseInt(fillColor.slice(1, 3), 16),
    parseInt(fillColor.slice(3, 5), 16),
    parseInt(fillColor.slice(5, 7), 16),
    255,
  ];

  // Adjust tolerance between 0 and 255
  const tolerance = 35;

  const isSimilar = (position: number) => {
    const i = position * 4;
    const px = position % width, py = Math.floor(position / width);
    const mask = selectionRef.current;
    if (mask && (px < mask.x || py < mask.y || px >= mask.x + mask.width || py >= mask.y + mask.height)) return false;
    if (strokePanel.current && !pointInPolygon({ x: px + 0.5, y: py + 0.5 }, strokePanel.current)) return false;
    if (alphaLocked && data[i + 3] === 0) return false;

    // Compare alpha first
    if (Math.abs(data[i + 3] - target[3]) > tolerance) {
      return false;
    }

    // Ignore RGB for nearly transparent pixels
    if (target[3] < 20 && data[i + 3] < 20) {
      return true;
    }

    return (
      Math.abs(data[i] - target[0]) <= tolerance &&
      Math.abs(data[i + 1] - target[1]) <= tolerance &&
      Math.abs(data[i + 2] - target[2]) <= tolerance
    );
  };

  const visited = new Uint8Array(width * height);
  const stack: number[] = [start];

  while (stack.length > 0) {
    const position = stack.pop()!;

    if (visited[position]) continue;
    visited[position] = 1;

    if (!isSimilar(position)) continue;

    const i = position * 4;

    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    if (!alphaLocked) data[i + 3] = 255;

    const px = position % width;
    const py = Math.floor(position / width);

    if (px > 0) stack.push(position - 1);
    if (px < width - 1) stack.push(position + 1);
    if (py > 0) stack.push(position - width);
    if (py < height - 1) stack.push(position + width);
  }

  ctx.putImageData(image, 0, 0);
};

  const applyBlendAt = (canvas: HTMLCanvasElement, point: Point, travelDistance: number) => {
    const radius = blendSize / 2;
    const left = Math.max(0, Math.floor(point.x - radius - 1));
    const top = Math.max(0, Math.floor(point.y - radius - 1));
    const right = Math.min(canvas.width, Math.ceil(point.x + radius + 1));
    const bottom = Math.min(canvas.height, Math.ceil(point.y + radius + 1));
    const width = right - left, height = bottom - top;
    if (width <= 0 || height <= 0) return true;

    try {
      const targetContext = canvas.getContext("2d", { willReadFrequently: true });
      if (!targetContext) throw new Error("The active layer is unavailable.");
      const destination = targetContext.getImageData(left, top, width, height);
      let sample = destination;
      if (sampleAllLayers && artistLevel !== "easy") {
        const composite = blendCompositeCanvas.current ?? (blendCompositeCanvas.current = document.createElement("canvas"));
        resizeCanvasSurface(composite, width, height);
        const compositeContext = composite.getContext("2d", { willReadFrequently: true });
        if (!compositeContext) throw new Error("The layer sampling surface is unavailable.");
        compositeLayerRegion(
          compositeContext,
          layersRef.current,
          (id) => layerCanvasRefs.current.get(id),
          blendScratchPool.current,
          { x: left, y: top, width, height },
          backgroundRef.current,
        );
        sample = compositeContext.getImageData(0, 0, width, height);
      }

      const selectionMask = selectionRef.current;
      const panelMask = strokePanel.current;
      const result = blendBrushPixels({
        destination: destination.data,
        sample: sample.data,
        width,
        height,
        origin: { x: left, y: top },
        center: point,
        radius,
        strength: blendStrength,
        softness: blendSoftness,
        alphaLock: strokeAlphaLocked.current,
        wetPaint,
        colorPickup,
        wetness,
        carriedPigment: carriedBlendPigment.current,
        travelDistance,
        isPointAllowed: (x, y) => {
          if (selectionMask && (x < selectionMask.x || y < selectionMask.y || x >= selectionMask.x + selectionMask.width || y >= selectionMask.y + selectionMask.height)) return false;
          return !panelMask || pointInPolygon({ x, y }, panelMask);
        },
      });
      destination.data.set(result.pixels);
      targetContext.putImageData(destination, left, top);
      carriedBlendPigment.current = result.carriedPigment;
      return true;
    } catch (error) {
      const detail = error instanceof Error ? ` ${error.message}` : "";
      setDocumentError(`Blend Brush could not read or update canvas pixels.${detail}`);
      stopDrawing();
      return false;
    }
  };

  const applyLiquifyAt = (center: Point, drag: Point) => {
    const stroke = liquifyStrokeRef.current;
    if (!stroke) return false;
    const { session, settings } = stroke;
    const radius = Math.max(1, settings.size / 2);
    const dragDistance = Math.hypot(drag.x, drag.y);
    const margin = liquifySourceMargin(radius, dragDistance, settings);
    const bounds = getLiquifyRegionBounds(center, radius, margin, session.canvas.width, session.canvas.height);
    if (!bounds.width || !bounds.height) return true;
    try {
      const context = session.canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("The active layer is unavailable.");
      captureLiquifyBaselineTiles(context, center, radius, session.baseline);
      const image = context.getImageData(bounds.left, bounds.top, bounds.width, bounds.height);
      const source: LiquifyPixelRegion = { data: image.data, width: bounds.width, height: bounds.height, left: bounds.left, top: bounds.top };
      const baseline = settings.mode === "restore"
        ? composeLiquifyBaseline(bounds, session.baseline)
        : undefined;
      const selection = selectionRef.current;
      const panel = strokePanel.current;
      const isPointAllowed = selection || panel ? (x: number, y: number) => {
        if (selection && (x < selection.x || y < selection.y || x >= selection.x + selection.width || y >= selection.y + selection.height)) return false;
        return !panel || pointInPolygon({ x, y }, panel);
      } : undefined;
      const pixels = applyLiquifyWarp(source, center, drag, settings, baseline, isPointAllowed);
      if (!stroke.historySaved) {
        saveHistory();
        stroke.historySaved = true;
      }
      image.data.set(pixels);
      context.putImageData(image, bounds.left, bounds.top);
      strokeMoved.current ||= dragDistance > 0 || settings.mode !== "restore";
      return true;
    } catch (error) {
      const detail = error instanceof Error ? ` ${error.message}` : "";
      setDocumentError(`Liquify could not read or update this layer.${detail}`);
      liquifyStrokeRef.current = null;
      pendingLiquifyPointRef.current = null;
      if (liquifyFrameRef.current !== null) cancelAnimationFrame(liquifyFrameRef.current);
      liquifyFrameRef.current = null;
      isDrawing.current = false;
      return false;
    }
  };

  const processLiquifySegment = (point: Point) => {
    const stroke = liquifyStrokeRef.current;
    if (!stroke) return;
    const start = stroke.previous;
    const dx = point.x - start.x, dy = point.y - start.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.01) return;
    const spacing = Math.max(1, stroke.settings.size * 0.1);
    const steps = Math.min(64, Math.max(1, Math.ceil(distance / spacing)));
    let previous = start;
    for (let index = 1; index <= steps; index += 1) {
      const next = { x: start.x + dx * index / steps, y: start.y + dy * index / steps };
      if (!applyLiquifyAt(next, { x: next.x - previous.x, y: next.y - previous.y })) return;
      previous = next;
    }
    stroke.previous = point;
    strokeMoved.current = true;
  };

  const queueLiquifyPoint = (point: Point) => {
    pendingLiquifyPointRef.current = point;
    if (liquifyFrameRef.current !== null) return;
    liquifyFrameRef.current = requestAnimationFrame(() => {
      liquifyFrameRef.current = null;
      const latest = pendingLiquifyPointRef.current;
      pendingLiquifyPointRef.current = null;
      if (latest) processLiquifySegment(latest);
    });
  };

  const flushLiquifyPoint = () => {
    if (liquifyFrameRef.current !== null) cancelAnimationFrame(liquifyFrameRef.current);
    liquifyFrameRef.current = null;
    const latest = pendingLiquifyPointRef.current;
    pendingLiquifyPointRef.current = null;
    if (latest) processLiquifySegment(latest);
  };

  // DRAWING START

  const startDrawing = (
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
  if (!canvasReadyRef.current || showNewCanvas || showGallery || pendingImage || isPickingColor || manga?.editing || readOnly || historyBusyRef.current || !active || (e.button !== 0 && !isPenEraser(e))) return;
    const pointerTool = isPenEraser(e) ? "eraser" : activeTool;
    const tool: Tool | "blend" = isBlendBrushActive && pointerTool === "pen" ? "blend" : pointerTool;
    strokeTool.current = tool;

    const canvas = getActiveCanvas();

    if (!canvas) return;

    const rawPoint = getPoint(e);
    strokeAnchor.current = rawPoint;
    strokeRuler.current = manga?.objects.ruler && canUseRuler(artistLevel, manga.objects.ruler.kind) ? { ...manga.objects.ruler, origin: { ...manga.objects.ruler.origin } } : undefined;
    const panel = manga?.objects.panels.find((item) => item.id === manga.objects.clipPanelId);
    strokePanel.current = panel ? panelVertices(panel) : undefined;
    const point = tool === "pen" || tool === "eraser" ? rulerPoint(rawPoint, strokeAnchor.current, strokeRuler.current) : rawPoint;

    if (tool === "select") {
      saveHistory(); selectionDrag.current = point;
      selectionRef.current = { x: point.x, y: point.y, width: 0, height: 0 };
      return;
    }
    if (strokePanel.current && !pointInPolygon(point, strokePanel.current)) return;
    const layer = layersRef.current.find((item) => item.id === activeLayerIdRef.current);
    if (layer?.locked && tool !== "liquify") {
      setDocumentError("This layer is locked. Unlock it before drawing.");
      return;
    }
    if (tool === "liquify") {
      if (!features.liquify || !layer || layer.locked || layer.visible === false || layer.opacity === 0 || layer.alphaLock) {
        setDocumentError(layer?.locked ? "Liquify is unavailable on a locked layer."
          : layer?.visible === false || layer?.opacity === 0 ? "Liquify is unavailable on a hidden layer."
            : layer?.alphaLock ? "Liquify is unavailable while Alpha Lock is enabled."
              : "Liquify is unavailable because the active layer could not be found.");
        return;
      }
      if (!canvas.getContext("2d")) {
        setDocumentError("Liquify could not access the active layer.");
        return;
      }
      const existing = liquifySessionRef.current;
      const session = existing?.layerId === layer.id && existing.canvas === canvas
        ? existing
        : { layerId: layer.id, canvas, baseline: new Map<string, LiquifyPixelRegion>() };
      liquifySessionRef.current = session;
      liquifyStrokeRef.current = { session, settings: { ...liquifySettings }, previous: point, historySaved: false };
      pendingLiquifyPointRef.current = null;
      isDrawing.current = true;
      strokeMoved.current = false;
      previousPoint.current = point;
      setShowPenSettings(false);
      setDocumentError("");
      return;
    }
    if (layer?.alphaLock && tool === "eraser") return;

    saveHistory();

    if (tool === "bucket") {
      floodFill(point.x, point.y, selectedColor);
      return;
    }

    setShowPenSettings(false);

    isDrawing.current = true;
    strokeMoved.current = false;

    previousPoint.current = point;
    smoothPoint.current = point;
    eraserPathPoint.current = point;
    carriedBlendPigment.current = null;
    strokePressure.current = tabletPressure(e);
    strokeTilt.current = { tiltX: e.tiltX, tiltY: e.tiltY };

    const ctx = canvas.getContext("2d");

    if (!ctx) return;

    resetBrushStroke(ctx);
    // A distinct context identity preserves independent brush spacing/pressure
    // state while both streams paint the same clipped layer surface.
    mirrorContext.current = strokeRuler.current?.kind === "symmetry" ? new Proxy(ctx, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      set(target, key, value) { return Reflect.set(target, key, value, target); },
    }) : null;
    ctx.save(); strokeContext.current = ctx; strokeAlphaLocked.current = !!layer?.alphaLock;
    const mask = selectionRef.current;
    if (mask) { ctx.beginPath(); ctx.rect(mask.x, mask.y, mask.width, mask.height); ctx.clip(); }
    const vertices = strokePanel.current;
    if (vertices) {
      ctx.beginPath();
      vertices.forEach((vertex, index) => { if (index === 0) ctx.moveTo(vertex.x, vertex.y); else ctx.lineTo(vertex.x, vertex.y); });
      ctx.closePath(); ctx.clip();
    }
    taperedStroke.current = tool === "pen" ? beginTaperStroke(ctx, activeBrush, selectedColor,
      { point, pressure: strokePressure.current, ...strokeTilt.current }) : null;
    mirroredTaperStroke.current = taperedStroke.current && strokeRuler.current?.kind === "symmetry"
      ? { ...taperedStroke.current, points: [...taperedStroke.current.points] } : null;
    ctx.globalCompositeOperation = layer?.alphaLock ? "source-atop" : "source-over";
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
    if (tool === "blend") {
      if (!applyBlendAt(canvas, point, 0)) return;
      strokeMoved.current = true;
    }

  };

  // SMOOTH DRAWING

  const drawSample = (e: TabletSample) => {
    if (selectionDrag.current) {
      const point = getPoint(e), start = selectionDrag.current, size = canvasSizeRef.current;
      const x1 = Math.max(0, Math.min(size.width, Math.floor(start.x))), y1 = Math.max(0, Math.min(size.height, Math.floor(start.y)));
      const x2 = Math.max(0, Math.min(size.width, Math.ceil(point.x))), y2 = Math.max(0, Math.min(size.height, Math.ceil(point.y)));
      selectionRef.current = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
      return;
    }
    if (!isDrawing.current) return;
    if (strokeTool.current === "liquify") {
      queueLiquifyPoint(getPoint(e));
      return;
    }

    const canvas = strokeContext.current?.canvas;

    if (!canvas) return;

    const ctx = canvas.getContext("2d");

    if (!ctx) return;

    const point = rulerPoint(getPoint(e), strokeAnchor.current, strokeRuler.current);

    const pressure = tabletPressure(e);
    strokePressure.current = pressure;
    strokeTilt.current = { tiltX: e.tiltX, tiltY: e.tiltY };

    if (strokeTool.current === "blend") {
      let previous = previousPoint.current;
      for (const sample of interpolateBlendPath(previous, point, blendSize)) {
        const distance = Math.hypot(sample.x - previous.x, sample.y - previous.y);
        if (!applyBlendAt(canvas, sample, distance)) return;
        previous = sample;
      }
      smoothPoint.current = point;
      previousPoint.current = point;
      strokeMoved.current = true;
      return;
    }

    if (strokeTool.current === "pen") {
      ctx.globalCompositeOperation = strokeAlphaLocked.current ? "source-atop" : "source-over";
      const previous = smoothPoint.current;
      const smoothPointValue = smoothBrushPoint(previous, point, smoothness);

      if (taperedStroke.current) appendTaperStroke(ctx, taperedStroke.current, {
        point: smoothPointValue, pressure, ...strokeTilt.current,
      });
      else drawBrushSegment(ctx, activeBrush, {
        color: selectedColor,
        from: previous,
        to: smoothPointValue,
        pressure,
        ...strokeTilt.current,
      });
      mirrorMark(ctx, (mirror) => {
        if (mirroredTaperStroke.current) appendTaperStroke(mirror, mirroredTaperStroke.current, {
          point: smoothPointValue, pressure, ...strokeTilt.current,
        });
        else drawBrushSegment(mirror, activeBrush, {
          color: selectedColor, from: previous, to: smoothPointValue, pressure, ...strokeTilt.current,
        });
      });

      smoothPoint.current = smoothPointValue;
      previousPoint.current = point;
      strokeMoved.current = true;
      return;
    }

   ctx.lineWidth = penSize;
ctx.lineCap = "round";
ctx.lineJoin = "round";

ctx.globalAlpha = 1;

    if (strokeTool.current === "eraser") {
      ctx.globalCompositeOperation = "destination-out";

    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.strokeStyle = selectedColor;
    }

    const previous = smoothPoint.current;

    const smoothPointValue = smoothBrushPoint(previous, point, smoothness);

    const midpoint = {
      x: (previous.x + smoothPointValue.x) / 2,
      y: (previous.y + smoothPointValue.y) / 2,
    };

    if (smoothness === 0) {
      ctx.lineTo(point.x, point.y);
    } else {
      ctx.quadraticCurveTo(
        previous.x,
        previous.y,
        midpoint.x,
        midpoint.y
      );
    }

    ctx.stroke();
    mirrorMark(ctx, () => {
      ctx.beginPath(); ctx.moveTo(eraserPathPoint.current.x, eraserPathPoint.current.y);
      if (smoothness === 0) ctx.lineTo(point.x, point.y);
      else ctx.quadraticCurveTo(previous.x, previous.y, midpoint.x, midpoint.y);
      ctx.stroke();
    });
    eraserPathPoint.current = smoothness === 0 ? point : midpoint;

    ctx.beginPath();

    ctx.moveTo(
      smoothness === 0 ? point.x : midpoint.x,
      smoothness === 0 ? point.y : midpoint.y
    );

    smoothPoint.current = {
      x: smoothPointValue.x,
      y: smoothPointValue.y,
    };

    previousPoint.current = point;
    strokeMoved.current = true;

    ctx.globalCompositeOperation = "source-over";
  };

  const draw = (event: ReactPointerEvent<HTMLDivElement>) => {
    for (const sample of drawingSamples(event.nativeEvent)) drawSample(sample);
  };

  // STOP DRAWING

  const stopDrawing = (event?: ReactPointerEvent<HTMLDivElement>) => {
    // Pointer-up often has pressure zero: retain the last contact pressure.
    if (event?.type === "pointerup" && (isDrawing.current || selectionDrag.current)) {
      const point = getPoint(event);
      if (selectionDrag.current || Math.hypot(point.x - previousPoint.current.x, point.y - previousPoint.current.y) > 0.01) {
        drawSample({ clientX: event.clientX, clientY: event.clientY, pointerType: event.pointerType, pressure: strokePressure.current ?? event.pressure, ...strokeTilt.current });
      }
    }
    if (selectionDrag.current) {
      selectionDrag.current = null;
      if (!selectionRef.current?.width || !selectionRef.current?.height) selectionRef.current = null;
      setSelection(selectionRef.current); setActiveTool("pen");
      return;
    }
    if (strokeTool.current === "liquify") {
      flushLiquifyPoint();
      isDrawing.current = false;
      liquifyStrokeRef.current = null;
      pendingLiquifyPointRef.current = null;
      return;
    }
    if (!isDrawing.current) return;

    const canvas = strokeContext.current?.canvas;
    const ctx = canvas?.getContext("2d");

    if (ctx && taperedStroke.current) {
      ctx.globalCompositeOperation = strokeAlphaLocked.current ? "source-atop" : "source-over";
      if (strokeMoved.current) appendTaperStroke(ctx, taperedStroke.current, {
        point: previousPoint.current, pressure: strokePressure.current, ...strokeTilt.current,
      });
      finishTaperStroke(ctx, taperedStroke.current);
      // Restore the base only once; reflection must not erase the original replay.
      const stroke = taperedStroke.current;
      mirrorMark(ctx, (mirror) => drawTaperedStroke(mirror, stroke.engine, stroke.points, stroke.color, stroke.taper));
    }

    if (ctx && !taperedStroke.current && !strokeMoved.current) {
      const point = previousPoint.current;

      if (strokeTool.current === "pen") {
        ctx.globalCompositeOperation = strokeAlphaLocked.current ? "source-atop" : "source-over";
        drawBrushDot(ctx, activeBrush, point, selectedColor, strokePressure.current, strokeTilt.current);
        mirrorMark(ctx, (mirror) => drawBrushDot(mirror, activeBrush, point, selectedColor, strokePressure.current, strokeTilt.current));
      } else {
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = selectedColor;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(point.x, point.y, penSize / 2, 0, Math.PI * 2);
        ctx.fill();
        mirrorMark(ctx, () => {
          ctx.beginPath(); ctx.arc(point.x, point.y, penSize / 2, 0, Math.PI * 2); ctx.fill();
        });
      }
    }

    if (ctx && !taperedStroke.current && strokeMoved.current && strokeTool.current === "pen") {
      drawBrushSegment(ctx, activeBrush, {
        from: smoothPoint.current,
        to: previousPoint.current,
        color: selectedColor,
        pressure: strokePressure.current,
        ...strokeTilt.current,
      });
      mirrorMark(ctx, (mirror) => drawBrushSegment(mirror, activeBrush, {
        from: smoothPoint.current, to: previousPoint.current, color: selectedColor,
        pressure: strokePressure.current, ...strokeTilt.current,
      }));
    }

 if (ctx) {
  ctx.restore(); strokeContext.current = null;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.beginPath();
}

    isDrawing.current = false;
    taperedStroke.current = null;
    mirroredTaperStroke.current = null;
    mirrorContext.current = null;
  };

  // DISPLAY ALL LAYERS
  useEffect(() => { finishStrokeRef.current = stopDrawing; });
  useEffect(() => beforeChange((next) => {
    finishStrokeRef.current();
    if (next === "easy") setBlendBrushActive(false);
    const allowed = artistFeatures[next];
    if (!canUseTool(next, activeTool)) setActiveTool("pen");
    if (!canUseBrush(next, activeBrushType)) setActiveBrushType("pencil");
    if (!allowed.liquify) setShowLiquifySettings(false);
    if (!allowed.brushLibrary) setShowBrushLibrary(false);
    if (!allowed.brushSize) setShowPenSettings(false);
    if (!allowed.layers) setShowLayers(false);
    if (!allowed.colorDetails) setIsPickingColor(false);
    propertyEdit.current = null;
  }), [beforeChange, activeTool, activeBrushType]);

  useEffect(() => {
    if (!active) return;
    let frameId = 0;
    const scratchPool: HTMLCanvasElement[] = [];

    const render = () => {
      const display = displayCanvasRef.current;

      if (display) {
        const ctx = display.getContext("2d");

        if (ctx) {
          if (previewRef.current) {
            ctx.clearRect(0, 0, display.width, display.height);
            ctx.drawImage(previewRef.current, 0, 0, display.width, display.height);
          } else compositeLayers(ctx, layersRef.current, (id) => layerCanvasRefs.current.get(id), scratchPool, backgroundRef.current);
          const objects = mangaObjectsRef.current;
          if (objects) drawMangaObjects(ctx, objects, canvasSizeRef.current, true);
        }
      }

      const overlay = selectionOverlayRef.current, rect = selectionRef.current;
      if (overlay) {
        overlay.style.display = rect ? "block" : "none";
        if (rect) { overlay.style.left = `${rect.x}px`; overlay.style.top = `${rect.y}px`; overlay.style.width = `${rect.width}px`; overlay.style.height = `${rect.height}px`; }
      }

      frameId = requestAnimationFrame(render);
    };

    render();

    return () => { cancelAnimationFrame(frameId); scratchPool.forEach((canvas) => { canvas.width = canvas.height = 1; }); };
  }, [active]);

  // USER INTERFACE

  const createDocument = (request: NewCanvasRequest) => {
    const size = request.insertAsLayer ? canvasSizeRef.current : { width: request.width, height: request.height };
    const error = validateDimensions(size.width, size.height);
    if (error) throw new Error(error);
    if (request.insertAsLayer && (!request.image || !documentSize)) throw new Error("Open a document before inserting an image layer.");
    if (request.insertAsLayer && ((layersRef.current.length + 1) * size.width * size.height * 4 > LAYER_MEMORY_LIMIT || canAllocateLayer?.(size.width * size.height * 4) === false)) {
      throw new Error("Layer memory limit reached. Remove a layer before inserting this image.");
    }
    // Allocate and paint before replacing any existing artwork.
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This canvas could not be allocated. Try a smaller resolution.");
    if (request.image) paintPicture(context, request.image, size);
    stopDrawing();
    if (request.insertAsLayer) {
      saveHistory();
      const id = nextLayerId.current++;
      layerCanvasRefs.current.set(id, canvas);
      updateLayers([...layersRef.current, { id, name: request.image!.name, ...layerDefaults }]);
      updateActiveLayer(id);
    } else {
      historyGeneration.current++;
      setSavedArtworkId(undefined); setArtworkName("Untitled artwork");
      for (const snapshot of [...undoStack.current, ...redoStack.current]) void getHistoryArchive().discard(snapshot);
      layerCanvasRefs.current = new Map([[1, canvas]]);
      canvasSizeRef.current = { ...size };
      updateLayers([{ id: 1, name: "Layer 1", ...layerDefaults }]);
      selectionRef.current = null; setSelection(null);
      backgroundRef.current = { mode: "white", color: "#ffffff" }; setBackground(backgroundRef.current);
      propertyEdit.current = null;
      updateActiveLayer(1);
      nextLayerId.current = 2;
      undoStack.current = [];
      redoStack.current = [];
      syncHistoryCounts();
      setDocumentSize({ ...size });
      setPrintSettings(request.printSettings);
      canvasReadyRef.current = true;
    }
    setDocumentError("");
    setShowNewCanvas(false);
  };

  const liveDocument = (): EditorDocument | undefined => {
      if (!documentSize) return undefined;
      return { size: { ...documentSize }, printSettings, layers: layersRef.current, canvases: layerCanvasRefs.current, activeLayerId: activeLayerIdRef.current, nextLayerId: nextLayerId.current, background: backgroundRef.current, selection: selectionRef.current, undo: undoStack.current, redo: redoStack.current };
  };
  const loadDocument = (doc: EditorDocument) => {
      historyGeneration.current++;
      stopDrawing();
      layerCanvasRefs.current = doc.canvases;
      canvasSizeRef.current = { ...doc.size };
      updateLayers(doc.layers); updateActiveLayer(doc.activeLayerId);
      nextLayerId.current = doc.nextLayerId;
      backgroundRef.current = doc.background; setBackground(doc.background);
      selectionRef.current = doc.selection; setSelection(doc.selection);
      undoStack.current = doc.undo; redoStack.current = doc.redo;
      syncHistoryCounts();
      setPrintSettings(doc.printSettings); setDocumentSize({ ...doc.size });
      canvasReadyRef.current = true; propertyEdit.current = null; setDocumentError("");
  };
  useImperativeHandle(apiRef, () => ({
    capture: () => { if (historyBusyRef.current) return undefined; stopDrawing(); return liveDocument(); },
    busy: () => historyBusyRef.current,
    dismissPanels: () => { stopDrawing(); setShowLayers(false); setShowPalette(false); setShowBrushLibrary(false); setShowPenSettings(false); setShowColorBlending(false); setIsPickingColor(false); },
    peek: liveDocument,
    create: (size) => createDocument(size),
    load: loadDocument,
    recordHistory: () => { if (historyBusyRef.current) throw new Error("Wait for Undo/Redo to finish."); stopDrawing(); saveHistory(); },
  }));

  const applyImage = (placement: ImagePlacementRect) => {
    if (!pendingImage || !documentSize || historyBusyRef.current) return;
    if (!validImagePlacement(placement)) throw new Error("Choose a valid image size and position.");
    const bytes = documentSize.width * documentSize.height * 4;
    if ((layersRef.current.length + 1) * bytes > LAYER_MEMORY_LIMIT || canAllocateLayer?.(bytes) === false) throw new Error("Not enough layer memory. Remove an unused layer before importing.");
    const canvas = document.createElement("canvas");
    try {
      canvas.width = documentSize.width; canvas.height = documentSize.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not allocate the image layer.");
      paintTransformedImage(ctx, pendingImage.bitmap, placement);
      stopDrawing(); saveHistory();
      const id = nextLayerId.current++;
      layerCanvasRefs.current.set(id, canvas);
      updateLayers([...layersRef.current, { id, name: pendingImage.name, ...layerDefaults }]);
      updateActiveLayer(id);
    } catch (reason) { canvas.width = canvas.height = 1; throw reason; }
    setPendingImage(null); setShowLayers(true);
  };
  const openGallery = (mode: "save" | "browse" | "import") => {
    if (mode === "import" && !features.referenceImport) return;
    if (historyBusyRef.current || animationMode || (manga && mode !== "import")) return;
    setIsPickingColor(false);
    stopDrawing(); setShowPenSettings(false); setShowBrushLibrary(false); setShowPalette(false); setShowLayers(false); setShowColorBlending(false);
    setGalleryMode(mode); setShowGallery(true);
  };
  const gallery = showGallery && !animationMode && (!manga || galleryMode === "import") ? <GalleryModal mode={galleryMode} canSave={!managedMode && !!documentSize && galleryMode !== "import"}
    currentId={savedArtworkId} currentName={artworkName} getDocument={liveDocument}
    onClose={() => setShowGallery(false)}
    onSaved={(entry) => { setSavedArtworkId(entry.id); setArtworkName(entry.name); }}
    onImportFile={async (file) => {
      const image = await readPicture(file);
      setPendingImage(image); setShowGallery(false);
    }}
    onOpen={async (doc, entry) => {
      if (galleryMode === "import") {
        const canvas = document.createElement("canvas"), pool: HTMLCanvasElement[] = [];
        try {
          canvas.width = doc.size.width; canvas.height = doc.size.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("Could not prepare this saved image.");
          compositeLayers(ctx, doc.layers, (id) => doc.canvases.get(id), pool, doc.background);
          const bitmap = await createImageBitmap(canvas);
          setPendingImage({ ...doc.size, bitmap, name: entry.name }); setShowGallery(false);
        } finally {
          for (const source of [canvas, ...pool, ...doc.canvases.values()]) source.width = source.height = 1;
        }
        return;
      }
      for (const snapshot of [...undoStack.current, ...redoStack.current]) void getHistoryArchive().discard(snapshot);
      loadDocument(doc); setSavedArtworkId(entry.id); setArtworkName(entry.name); setShowGallery(false);
    }} /> : null;

  if (!documentSize) {
    if (managedMode) return null;
    return (
      <>
        <HomeScreen onNewProject={() => setShowNewCanvas(true)} onOpenGallery={() => openGallery("browse")} />
        {gallery}
        {showNewCanvas && !managedMode && <NewCanvasModal onClose={() => setShowNewCanvas(false)} onCreate={createDocument} />}
      </>
    );
  }

  return (
    <>
    <div aria-busy={historyBusy} inert={readOnly || historyBusy} className="relative h-screen w-screen overflow-hidden bg-white">
      <DrawingCanvas
        artistLevel={artistLevel}
        cursorSize={activeTool === "liquify" ? liquifySettings.size : isBlendBrushActive ? blendSize : penSize}
        cursorTool={activeTool}
        cursorEnabled={active && !readOnly && !historyBusy && !showNewCanvas && !showGallery && !pendingImage && !isPickingColor && !manga?.editing}
        drawingDisabled={!!pendingImage || isPickingColor || !!manga?.editing}
        overlay={<>{pendingImage ? <ImagePlacement image={pendingImage} dimensions={documentSize} areaRef={drawingAreaRef} controlsBottom={canvasControlsBottom} onApply={applyImage} onCancel={() => { setPendingImage(null); setShowLayers(true); }} /> : isPickingColor ? <div aria-label="Pick a canvas color" className="absolute inset-0 z-[7] cursor-crosshair touch-none" onPointerDown={(event) => {
          event.preventDefault(); event.stopPropagation();
          if (event.button !== 0 || historyBusyRef.current || readOnly || !active) return;
          const canvas = displayCanvasRef.current, point = getPoint(event);
          if (!canvas) return;
          try {
            const pixel = canvas.getContext("2d")?.getImageData(Math.max(0, Math.min(canvas.width - 1, Math.floor(point.x))), Math.max(0, Math.min(canvas.height - 1, Math.floor(point.y))), 1, 1).data;
            if (!pixel || pixel[3] === 0) { setColorPickMessage("This pixel is transparent. Pick a painted area or press Esc to cancel."); return; }
            changeColor(`#${Array.from(pixel.slice(0, 3), (channel) => channel.toString(16).padStart(2, "0")).join("")}`);
          } catch { setColorPickMessage("Could not read this canvas color. Try again or press Esc to cancel."); }
        }} /> : undefined}{!pendingImage && !isPickingColor && manga?.overlay}</>}
        onionPrevious={readOnly ? undefined : onionPrevious}
        onionNext={readOnly ? undefined : onionNext}
        controlsBottom={canvasControlsBottom}
        printSettings={printSettings}
        selectionOverlayRef={selectionOverlayRef}
        dimensions={documentSize}
        drawingAreaRef={drawingAreaRef}
        displayCanvasRef={displayCanvasRef}
        onPointerDown={startDrawing}
        onPointerMove={draw}
        onPointerUp={stopDrawing}
      />

      <div aria-label="Document controls" inert={!!pendingImage} className={`fixed top-5 right-5 z-20 flex max-w-[calc(100vw-8rem)] items-center gap-1 rounded-2xl border border-white/15 bg-zinc-950/90 p-2 text-xs text-zinc-300 shadow-xl backdrop-blur-xl lg:gap-2 ${pendingImage ? "opacity-40" : ""}`}>
        <span className={animationMode ? "whitespace-nowrap px-2" : "hidden whitespace-nowrap px-2 2xl:block"}>{documentSize?.width} × {documentSize?.height} px</span>
        {!managedMode && <>
          <button type="button" aria-label="New Canvas / Import" title="New Canvas / Import" onClick={() => { stopDrawing(); setShowBrushLibrary(false); setShowPenSettings(false); setShowNewCanvas(true); }} className="flex shrink-0 items-center gap-2 rounded-xl bg-violet-400/20 p-2 font-medium text-violet-200 transition hover:bg-violet-400/30">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4"><path d="M12 5v14M5 12h14" /></svg><span className="hidden whitespace-nowrap lg:inline">New Canvas / Import</span>
          </button>
          <button type="button" aria-label="Save artwork to gallery" title="Save artwork to gallery" onClick={() => openGallery("save")} className="flex shrink-0 items-center gap-2 rounded-xl bg-violet-500 p-2 font-medium text-white transition hover:bg-violet-400">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4"><path d="M5 3h12l4 4v14H3V3h2Z" /><path d="M7 3v6h10V3M7 21v-8h10v8" /></svg><span className="hidden lg:inline">Save</span>
          </button>
          <button type="button" aria-label="Your Gallery" title="Your Gallery" onClick={() => openGallery("browse")} className="flex shrink-0 items-center gap-2 rounded-xl p-2 text-violet-100 transition hover:bg-violet-400/15">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1" /><path d="m3 17 6-6 4 4 3-3 5 5" /></svg><span className="hidden lg:inline">Gallery</span>
          </button>
        </>}
      </div>
      {documentError && <div role="alert" className="fixed top-20 right-5 z-40 max-w-xs rounded-2xl border border-rose-400/25 bg-zinc-950 p-4 text-xs text-rose-200">{documentError}<button type="button" aria-label="Dismiss document error" onClick={() => setDocumentError("")} className="ml-3">×</button></div>}
      {showNewCanvas && !managedMode && <NewCanvasModal currentSize={documentSize} onClose={() => setShowNewCanvas(false)} onCreate={createDocument} />}
      {gallery}

      {!pendingImage && <>
      <ToolBar
        mangaTools={studioTools?.manga}
        advancedTools={studioTools?.advanced}
        isColorBlendingOpen={showColorBlending}
        isLiquifyOpen={showLiquifySettings}
        onToggleLiquify={toggleLiquify}
        onToggleColorBlending={() => {
          if (showColorBlending) { setShowColorBlending(false); return; }
          manga?.onUseDrawingTools?.();
          stopDrawing(); setIsPickingColor(false); setShowPalette(false); setShowLayers(false); setShowBrushLibrary(false); setShowPenSettings(false);
          if (activeTool === "liquify") { setActiveTool("pen"); setShowLiquifySettings(false); }
          setShowColorBlending(true);
        }}
        isLayersOpen={showLayers}
        onToggleLayers={() => { if (!features.layers) return; stopDrawing(); setShowBrushLibrary(false); setShowPenSettings(false); setShowPalette(false); setShowColorBlending(false); setShowLayers((v) => !v); }}
        artistLevel={artistLevel}
        bottomInset={panelBottomInset}
        onOpenBrushSettings={() => {
          if (!features.brushSize) return;
          manga?.onUseDrawingTools?.(); stopDrawing();
          if (activeTool === "liquify") { setActiveTool("pen"); setShowLiquifySettings(false); }
          if (activeTool === "bucket" || activeTool === "select") setActiveTool("pen");
          setShowBrushLibrary(false); setShowLayers(false); setShowPalette(false); setShowColorBlending(false);
          setShowPenSettings((previous) => !previous);
        }}
        animationMode={managedMode}
        isBrushLibraryOpen={showBrushLibrary}
        onToggleBrushLibrary={() => {
          if (!features.brushLibrary) return;
          manga?.onUseDrawingTools?.();
          setIsPickingColor(false);
          setShowPalette(false); setShowLayers(false); setShowColorBlending(false);
          setShowPenSettings(false);
          setShowBrushLibrary((previous) => !previous);
        }}
        activeTool={activeTool}
        onSelectTool={selectTool}
        onUndo={undo}
        onRedo={redo}
        undoCount={historyCounts.undo}
        redoCount={historyCounts.redo}
      />

      <LiquifyPanel
        isOpen={features.liquify && activeTool === "liquify" && showLiquifySettings}
        settings={liquifySettings}
        bottomInset={panelBottomInset}
        onChange={(changes) => setLiquifySettings((current) => ({ ...current, ...changes }))}
        onClose={() => setShowLiquifySettings(false)}
      />

      {features.brushLibrary && <BrushLibrary
        artistLevel={artistLevel}
        activePreset={activeBrush.preset}
        bottomInset={panelBottomInset}
        textureTip={textureTip}
        onTextureTipChange={setTextureTip}
        isOpen={features.brushLibrary && showBrushLibrary}
        activeBrush={activeBrushType}
        onSelectBrush={(type) => { manga?.onUseDrawingTools?.(); selectBrush(type); }}
        onClose={closeBrushLibrary}
      />}

      <ColorBlendingPanel
        isOpen={showColorBlending}
        activeBrush={activeBrushType}
        activeTool={activeTool}
        blendAvailable={artistLevel !== "easy"}
        blendBrushActive={isBlendBrushActive}
        blendSize={blendSize}
        blendStrength={blendStrength}
        blendSoftness={blendSoftness}
        wetPaint={wetPaint}
        colorPickup={colorPickup}
        wetness={wetness}
        sampleAllLayers={sampleAllLayers}
        brushSettingsStorageError={brushSettingsStorageError}
        size={airbrushSettings.size}
        strength={airbrushStrength}
        softness={airbrushSoftness}
        opacity={airbrushSettings.opacity ?? getBrushPreset("airbrush").opacity}
        onClose={() => setShowColorBlending(false)}
        onSelectAirbrush={() => {
          manga?.onUseDrawingTools?.();
          if (activeBrushType !== "airbrush" || activeTool !== "pen") selectBrush("airbrush");
          else setBlendBrushActive(false);
        }}
        onSelectBlendBrush={() => {
          if (artistLevel === "easy") return;
          manga?.onUseDrawingTools?.();
          setBlendBrushActive(true);
          setActiveTool("pen");
          setShowPenSettings(false);
        }}
        onChangeBlendSize={(value) => setBlendSize(Math.max(1, Math.min(200, value)))}
        onChangeBlendStrength={(value) => setBlendStrength(Math.max(0, Math.min(100, value)))}
        onChangeBlendSoftness={(value) => setBlendSoftness(Math.max(0, Math.min(100, value)))}
        onChangeWetPaint={setWetPaint}
        onChangeColorPickup={(value) => setColorPickup(Math.max(0, Math.min(100, value)))}
        onChangeWetness={(value) => setWetness(Math.max(0, Math.min(100, value)))}
        onChangeSampleAllLayers={setSampleAllLayers}
        onChangeSize={changePenSize}
        onChangeStrength={setAirbrushStrength}
        onChangeSoftness={setAirbrushSoftness}
        onChangeOpacity={(value) => setAirbrushOpacity(Math.min(100, Math.max(0, value)))}
      />

      {features.brushSize && showPenSettings && (
        <PenSettings
          onClose={() => setShowPenSettings(false)}
          artistLevel={artistLevel}
          brush={activeBrush}
          taper={brushTaper}
          onChangeTaper={setBrushTaper}
          renderSettings={activeRenderSettings}
          onChangeRenderSettings={changeRenderSettings}
          renderStorageError={renderStorageError}
          brushSettingsStorageError={brushSettingsStorageError}
          bottomInset={panelBottomInset}
          spacing={spacing}
          onChangeSpacing={setSpacing}
          activeTool={activeTool}
          penSize={penSize}
          customSize={customSize}
          smoothness={smoothness}
          penOpacity={penOpacity}
          selectedColor={selectedColor}
          onChangePenSize={changePenSize}
          onChangeCustomSize={(value) => {
            setCustomSize(value);
            const size = Number(value);
            if (value !== "" && Number.isInteger(size) && size >= 1 && size <= 100) changePenSize(size);
          }}
          onCustomSizeBlur={() => setCustomSize(String(penSize))}
          onChangeSmoothness={setSmoothness}
          onChangePenOpacity={setPenOpacity}
        />
      )}

      <ColorPalette
        key={projectId ?? "unmanaged"}
        alwaysOpen={!!studioTools}
        artistLevel={artistLevel}
        isPickingColor={isPickingColor}
        colorPickMessage={colorPickMessage}
        onPickColor={() => {
          if (!features.colorDetails) return;
          stopDrawing(); setShowBrushLibrary(false); setShowPenSettings(false); setShowLayers(false);
          setColorPickMessage(""); setIsPickingColor((previous) => !previous);
        }}
        bottomInset={panelBottomInset}
        isOpen={showPalette}
        selectedColor={selectedColor}
        hexInput={hexInput}
        colorHistory={colorHistory}
        onDeleteColor={(color) => updateColorHistory(removeRecentColor(colorHistory, color))}
        onClearColors={() => updateColorHistory([])}
        onToggle={() => { manga?.onUseDrawingTools?.(); setIsPickingColor(false); setShowLayers(false); setShowBrushLibrary(false); setShowPenSettings(false); setShowPalette((previous) => !previous); }}
        onChangeColor={changeColor}
        onHexChange={handleHexChange}
      />

      <LayersPanel
        hideToggle={!!studioTools}
        artistLevel={artistLevel}
        bottomInset={panelBottomInset}
        background={background}
        selection={selection}
        isSelecting={activeTool === "select"}
        onEndPropertyEdit={() => { propertyEdit.current = null; }}
        onChangeLayer={changeLayer}
        onDuplicateLayer={duplicateLayer}
        onMergeDown={mergeDown}
        onClearLayer={clearLayer}
        onTransformLayer={transformLayer}
        onChangeBackground={changeBackground}
        onStartSelection={() => { selectTool("select"); setShowLayers(false); }}
        onClearSelection={clearSelection}
        isOpen={features.layers && showLayers && active && !readOnly}
        layers={layers}
        getLayerCanvas={getLayerCanvas}
        activeLayerId={activeLayerId}
        onToggle={() => { manga?.onUseDrawingTools?.(); setIsPickingColor(false); setShowPalette(false); setShowBrushLibrary(false); setShowPenSettings(false); setShowLayers((previous) => !previous); }}
        onAddLayer={addLayer}
        onImportImage={() => openGallery("import")}
        onSelectLayer={updateActiveLayer}
        onRenameLayer={renameLayer}
        onChangeOpacity={changeLayerOpacity}
        onMoveLayer={moveLayer}
        onReorderLayers={reorderLayers}
        onDeleteLayer={deleteLayer}
      />
      </>}
    </div>
    {active && <ArtistLevelSlider level={artistLevel} onChange={setLevel} bottom={canvasControlsBottom} manga={!!manga} />}
    {historyBusy && <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-32 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-violet-400/25 bg-zinc-950/95 px-4 py-2 text-xs text-violet-100 shadow-xl">Restoring history…</div>}
    </>
  );
}
