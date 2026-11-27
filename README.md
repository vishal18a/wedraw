This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Adaptive artist levels

The **Artist level** slider in the lower-left of Creative Studio has three discrete positions (0/1/2). New visitors start in Easy. The preference is saved under `trade.artist-level.v1` in localStorage; blocked storage falls back safely to session behavior.

- **Easy:** large named Pencil, Eraser, Paint Bucket, Colors, and Undo/Redo controls; simple manga panels and editable speech bubbles. Optional **Show me how** help stays inline.
- **Medium:** adds the existing Brush Library (including G-Pen), brush size/opacity, basic layers and image import, rectangular selection, screentones, object editing, zoom/pan, and straight/parallel/perspective rulers.
- **Expert:** adds the already-implemented brush render/taper/spacing options, custom PNG tips, layer blending/alpha lock/clipping/transforms, polygon panels, symmetry, advanced tone controls, and export-guide/page-selection options. No unimplemented vector, 3D, shortcut-editor, or other placeholder controls are shown.

Level changes never create/load a document, re-key the main canvas, clear history, change layer properties, or refit the view. A stroke finishes with its original settings first; hidden active tools fall back to Pencil/Draw. Advanced settings and manga objects remain stored. Hidden rulers and brush modifiers are bypassed for new strokes, not removed from the project. Switching levels does not save artwork automatically.

To add an implemented tool later:

1. Add a capability to `artistFeatures` in [artistLevels.ts](./app/lib/artistLevels.ts), enabling it at its minimum level; higher levels inherit lower-level capabilities.
2. Gate the real control with that capability and guard its activation handler/keyboard shortcut with the same policy. Use `canUseTool`, `canUseBrush`, `canUseMangaMode`, and `canUseRuler` where applicable.
3. Keep document, canvas, layer, and view state outside visibility-dependent UI. Do not put an artist-level key on the editor or canvas.
4. Extend [artist-levels.test.mjs](./tests/artist-levels.test.mjs) and verify live canvas identity, pixels, layers, history, and transform across level changes.

The preference provider is [ArtistLevelContext.tsx](./app/components/ArtistLevelContext.tsx); the accessible control is [ArtistLevelSlider.tsx](./app/components/ArtistLevelSlider.tsx).

## Using Creative Studio

Choose **+ New Project** on the existing home screen, then Blank Drawing, Manga Page, Manga Chapter, Webtoon, or Custom Canvas. These are initial size/direction/page-count presets, not separate editors or restricted tool sets. All types start blank and use the same DrawingEditor, brush engine, layers, colors, view, and per-page history. No unfinished templates or Speed Lines controls are shown.

The **Drawing**, **Manga**, and **Advanced** toolbar categories collapse independently. **Page Manager** and **Export Settings** open accessible dialogs without resizing or remounting the canvas. Native canvas/layer resolution is independent of the on-screen zoom.

**← Home** first saves the full project locally. A failed save offers **Cancel**, **Retry Save**, or **Leave** with an explicit warning; Leave retains the live project in this tab, not in persistent storage. **Resume Project** returns to that same mounted editor with its session history and view intact. A retained project must save successfully before another project can replace it. Refreshing or closing a tab can still lose unsaved work, so a browser unload warning remains active.

**Saved Projects** uses the existing manga-project IndexedDB schema for all new project types and can open existing manga projects unchanged. **Your Gallery** still opens older drawing saves with their original editable layers and print settings; the next project save creates a new unified project and never overwrites the original gallery artwork. Clearing browser data removes local saves.

- Create a title/chapter with shared page dimensions and right-to-left or left-to-right reading direction. Add, duplicate, delete, rename, drag-reorder, and switch pages in **Page Manager**. Each page has its own layers and drawing/object Undo/Redo. Additional blank chapter pages allocate their drawing layers only when opened.
- Select **Rectangle panel** and drag, or **Polygon panel**, click vertices, then **Finish polygon**. The inspector controls borders and inset spacing. Enable **Panel clipping**, choose a panel, and return to **Draw** to constrain ink, erasers, and bucket fills.
- Drag a **Speech bubble**, then edit its dialogue, style, font, alignment, border, and tail in the inspector. **Edit objects** lets you move objects or resize with the lower-right handle; numeric geometry fields are also available.
- The Brush Library includes G-Pen, Mapping Pen, Turnip Pen, Fine Liner, Hatching, and Screentone with distinct pressure responses/patterns. Tablet pressure is used when supplied; mouse drawing uses the default weight.
- Drag a **Screentone** region, then adjust dot/line/crosshatch patterns, density, scale, rotation, opacity, and optional panel clipping. Tones remain editable separately from painted layers.
- Rulers support straight, parallel, symmetry, and perspective drawing. Set their angle/origin in the inspector. Guides are excluded from exports unless **Export guides** is checked.
- **Page PNG** exports the current page. **Pages ZIP** and **Chapter PDF** export all pages, or just pages checked in the page strip. Numbered pages remain in story order for either direction; RTL changes the strip layout and PDF viewer direction, not page numbering. Exports preserve native pixel dimensions; PDF pages embed full-resolution JPEGs on white.
- **Save Project** stores lossless layer PNGs and editable objects in this browser's IndexedDB. Saving is manual, plus the automatic save before Home. Drawing, panels, bubbles, tones, and ruler edits share the editor's page Undo/Redo controls and keyboard shortcuts. Page structure/project metadata have **Undo Page Change** / **Redo Page Change** inside Page Manager. All undo histories are session-only and start fresh when reopening a saved project.

Manga artwork/history allocations are bounded by a project memory budget. Large resolutions reduce how many pages/layers can be held at once; saving also reserves space for image encoding.

Checks:

```bash
npm run lint
npm run build
node --test tests/*.test.mjs app/lib/brushes/mangaBrushes.test.mjs
```

## Next.js resources

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
