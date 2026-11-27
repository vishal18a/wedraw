# VEIKK VK640 setup

The application uses standard browser Pointer Events rather than a tablet-specific plugin. Pressure is read as a normalized 0–1 value without quantizing it to a particular device's advertised pressure levels. Available precision and tilt depend on the driver, operating system, and browser; the app cannot guarantee all 8192 physical levels are exposed.

1. Install the appropriate driver from [VEIKK's official downloads](https://veikk.com/pages/download). Check pressure in the driver first.
2. On Windows, use Pen mapping mode and enable Windows Ink in the VEIKK settings if that option is available. Restart the browser after changing driver settings. Try an up-to-date Edge or Chrome if the browser only reports mouse input or constant pressure.
3. Open the Brush Library and try Ink Pen with light and firm strokes. Pencil, Crayon, and Charcoal also widen their shading footprint when tilt is reported; Calligraphy follows the reported tilt direction. Other brushes retain their existing tip shapes.
4. Configure the tablet's six express keys in the VEIKK driver. Suggested bindings: `B` (brush), `E` (eraser), `Ctrl+Z` (undo), `Ctrl+Y` (redo), `[` (smaller brush), `]` (larger brush). On macOS use Command for undo/redo. `G` selects the bucket; hold Space while dragging to pan, or use the Pan button.

The app does not reprogram tablet keys or install drivers. A pen button can be configured as an existing keyboard shortcut. An eraser mapping works when the driver exposes the standard Pointer Events eraser flag; right-click alone intentionally does not paint or erase.

Pen hover never paints. Coalesced samples are consumed when supplied by the browser. Pointer capture, cancellation, focus-loss cleanup, and zoom-relative coordinate mapping are supported. Touch is briefly rejected after pen activity as best-effort palm rejection, not hardware-level palm detection.

Mouse and ordinary touch still work. Layers, selection masks, and drawing history use the existing rendering path. No direct USB, Bluetooth, or WebHID access is required.

## Verification

Run `node --test tests/tablet-input.test.mjs`, `npx tsc --noEmit --incremental false`, `npm run lint`, and `npm run build`.

Automated checks cover normalized pressure, eraser flags, coalesced samples, all ten presets, and the actual pencil tilt renderer. Browser smoke tests use simulated pen input; physical VK640 pressure curves, driver mappings, latency, tilt direction, and operating-system behavior must be verified on the user's tablet.
