# barcode — the scanner

`barcode-detector.js` uses `createDetector()` from `website-commons/js/gozxing.js`: the browser's own `BarcodeDetector` first, then the gozxing wasm for everything the browser cannot read
(GS1 DataBar-14 on any browser, every format on browsers without a detector). Live video throttles the wasm fallback to once a second when the native detector found nothing; still images
(file / PDF scans) use no throttle and `multiscale`. Readable by the wasm: QR, Data Matrix, Aztec, Code 128/39/93, Codabar, EAN-13/8, UPC-A/E, ITF, GS1 DataBar-14.
Not readable by the wasm (gozxing v0.1.1 has no reader): PDF417, MaxiCode, Micro QR, DataBar Expanded; PDF417 works where the browser's detector supports it.
OID dot codes cannot be read with a camera at all.
