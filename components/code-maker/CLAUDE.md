# code-maker — `<tc-code-maker mode="codes|oid">`

The code types the QR studio (`qrcode-sticker/`) does not style. The studio shows it under its "Other 1D / 2D codes" and "OID dot codes" tabs (`?family=codes|oid`).

- **codes:** every format the gozxing wasm can WRITE, asked from the engine (`formats()`): QR, Data Matrix, Code 128/39/93, Codabar, EAN-13/8, UPC-A/E, ITF.
  Live canvas (`drawMatrix`), PNG and SVG (`matrixSvg`), colours, module size, quiet zone, bar height, text under 1D codes, warnings (contrast, light-on-dark, quiet zone),
  and a read-back through the same wasm decoder ("✔ Reads back as …"). Per-format help is the `INFO` table at the top of `code-maker.js` (ids are gozxing's BarcodeFormat names).
  gozxing's own error text is shown for bad input. **Not available** (no writer in gozxing v0.1.1): Aztec, PDF417, MaxiCode, Micro QR, DataBar, Han Xin, DotCode, postal codes.
  To cover those, add bwip-js (writing) and zxing-wasm (reading); the UI is data-driven, so a new writer is one `INFO` entry plus an engine call.
- **oid:** OID dot codes for optical pens via Dotspeak's engine, loaded on first use (`import('/dotspeak/engine.js')` -> `loadEngine()`, ~1.6 MB gz): `dotspeak.oid(code, opts, artPngBytes?)`
  -> `{png, pdf, width, height, ink}`. Code 1–14999 (1–999 product ids, 1000+ stickers), size in mm, 300/600/1200 dpi, dot size (auto = dpi/300 px), optional picture under the dots
  with dither mode, max black, contrast, brightness, picture dot size, keep-out. The picture is converted to PNG first (the engine has no JPEG decoder). A camera cannot read OID codes.
  Both wasm programs use the global `Go` from whichever `wasm_exec.js` loads first; the shared one and `dotspeak/wasm_exec.js` must come from the same Go release (checked: identical).
- Pitfall met while building it: never name a data field like a method (`this._oid = null` shadowed `_oid()` and broke render).
