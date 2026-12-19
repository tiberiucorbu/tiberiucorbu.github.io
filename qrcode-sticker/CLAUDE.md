# qrcode-sticker — QR & Code Studio

Three families (top bar, `?family=qr|codes|oid`): **QR styles** (this element, below), **Other 1D/2D codes** and **OID dot codes** (`components/code-maker/`).

QR styles has two render modes:
- **Halftone** (`halftone-qr.js`): the picture is dithered into the modules. Options: transparent paper (light modules and margin see-through; also in the SVG), centre sticker with size and backing.
- **Classic sticker** (`updateQR`): plain modules in square / rounded / dots style (finder squares stay square), quiet zone 0–8 modules (default 4), background solid / transparent /
  picture (washed toward the paper colour by "strength", optional clear plate with the picture visible around it), centre sticker with size and backing.
- **No sticker is the default.** `<tc-sticker-manager allow-none>` starts with a "None" tile selected; with no sticker the code is complete (no hole in the middle). The module hole is only
  cut when a sticker is set. Without `allow-none` the library still auto-selects its first sticker (other tools rely on that).
- The studio checks its own picture by decoding it (`_testScan`, debounced): transparent pictures are flattened on white first, only a QR hit counts (the 1D readers sometimes "find" a barcode in a QR),
  and decoding uses `multiscale` because the readers fail on very large modules (a 1024 px picture of 23 px squares is not read; the same picture at 600 px is).
- **Halftone picture preparation** (`halftone-qr.js`): `extractGrayscale` crops a square window (zoom, and `focusX`/`focusY` 0..1 to place it inside the picture; 0.5 = centred as before, so a
  portrait can be top-aligned), turns it to luminance, then `toneMap`: auto levels (2nd–98th percentile), black point / white point (levels; "Highlights" = black point 50 %, "Shadows" = white point 50 %),
  midtones (gamma), detail (unsharp-mask local contrast), and last the original contrast / brightness. At default settings it equals the old single contrast/brightness step exactly.
  The studio shows the prepared picture (`result.gray`, before the dither) as a small canvas you can drag to pan, and hides the position sliders in a direction that has no room.
- Drawing helpers `roundedRect` and `drawStickerPlate` are exported from `halftone-qr.js` and used by both modes.

The code engine is `website-commons/js/gozxing.js` (loader, `encode`, `decodeImageData`, `drawMatrix`, `matrixSvg`, `createDetector`) over `shared-assets/wasm/gozxing-binding.wasm`, built from
`gozxing-wasm-binding/` by `scripts/build-wasm.sh gozxing` (logic in `codec.go`, JS glue in `main.go`, `go test` runs natively). Bump `VERSION` in `gozxing.js` and the `?v=` on the `wasm_exec.js`
script tags (barcode, qrcode-sticker, vibecheck) whenever the pair is rebuilt, or cached copies mismatch and the page goes blank.
