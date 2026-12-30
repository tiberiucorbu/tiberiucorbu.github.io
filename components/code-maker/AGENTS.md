# code-maker — `<tc-code-maker mode="codes">`

The code types the QR studio (`qrcode-sticker/`) does not style. The studio shows it under its "Other 1D / 2D codes" tab (`?family=codes`).

- **codes:** every format the gozxing wasm can WRITE, asked from the engine (`formats()`): QR, Data Matrix, Code 128/39/93, Codabar, EAN-13/8, UPC-A/E, ITF.
  Live canvas (`drawMatrix`), PNG and SVG (`matrixSvg`), colours, module size, quiet zone, bar height, text under 1D codes, warnings (contrast, light-on-dark, quiet zone),
  and a read-back through the same wasm decoder ("✔ Reads back as …"). Per-format help is the `INFO` table at the top of `code-maker.js` (ids are gozxing's BarcodeFormat names).
  gozxing's own error text is shown for bad input. **Not available** (no writer in gozxing v0.1.1): Aztec, PDF417, MaxiCode, Micro QR, DataBar, Han Xin, DotCode, postal codes.
  To cover those, add bwip-js (writing) and zxing-wasm (reading); the UI is data-driven, so a new writer is one `INFO` entry plus an engine call.
