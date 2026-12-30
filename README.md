# tibi.rocks

A personal collection of standalone browser-based tools and experiments. Each page is a self-contained project — no build step, no bundler, no server required. Pages are plain HTML that load ES modules through an import map. Everything runs client-side — files never leave the device.

## Project structure

```
tiberiucorbu.github.io/
├── index.html              # Landing page (tibi.rocks)
├── index.js                # …and its module entry point
├── package.json            # Dependencies that pages import; a handful of scripts
│
├── components/             # Shared UI components (web components)
│   ├── ocr-engine/         # PaddleOCR v5 wrapper (shared by expiry-scanner + doc-organizer)
│   ├── embedding-search/   # Multilingual embedding search (e5-base via ONNX)
│   ├── brain/              # Local LLM/ASR pipeline used by be-more-agent
│   ├── u2net/              # Background removal (used by qrcode-sticker)
│   ├── copy-button/        # Copy-to-clipboard button
│   ├── save-button/        # Save/download button
│   ├── share-button/       # Web Share API button
│   ├── toast/              # Toast notification manager
│   ├── fuzzysearch/        # Fuzzy text search
│   ├── image-to-base64/    # Image conversion utility
│   ├── motivation-quote/   # Landing page quote rotator
│   ├── title-extractor/    # mT5 title extraction
│   └── text-to-emoji/      # Text to emoji conversion
│
├── website-commons/        # Shared styles, media, and page-level utilities
├── shared-assets/          # Models and wasm binaries shared across tools
│
├── expiry-scanner/         # Document expiry scanner + template matching
├── doc-organizer/          # Document page organizer + PDF builder
├── base64/                 # File to base64 converter
├── barcode/                # Barcode scanner (gozxing wasm + camera)
├── qrcode-sticker/         # QR stickers with local background removal
├── emoji/                  # Text to emoji converter
├── be-more-agent/          # Browser-local voice agent
├── screen-recorder/        # Screen recorder (getUserMedia)
├── photodeck/              # Local photo, video & 3D (STL / OpenSCAD) studio
├── activity-tracker/       # Activity tracker with SQLite
├── habit-tracker/          # Habit tracker
├── meal-planner/           # Meal planner with semantic search
├── title-extractor/        # Title extraction from text
├── vibecheck/              # Entity attribute & metrics tracker
├── road-bingo/             # Road sign bingo card generator
├── water-blob/             # 3D lane defender game
├── lasers-and-atoms/       # Quantum optics puzzle (compiled Go, generated elsewhere)
├── oripa-web/              # Origami crease pattern editor (Go maths core)
├── 404/                    # Custom 404 page
│
├── gozxing-wasm-binding/   # Go/WASM barcode bindings
└── scripts/                # Repo tooling: alignment, checks, wasm and APK builds
```


## How it works

- Each tool is just a folder with an `index.html` and a module beside it
- Pages are served as static HTML — no bundling or compilation needed
- Shared imports (`lit`, `three`, etc.) are mapped via [import maps](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script/type/importmap) in each page's `index.html`, and every page's map starts from the same core
- The `node_modules` files pages reference are committed, so a static host can serve them
- `components/` holds reusable web components shared across tools
- `website-commons/` holds shared styles, media, and utilities
- All tools are fully client-side — no backend, no data leaves the browser

## Running locally

```sh
npm start
```

This starts a local HTTP server on port 80 (`http-server`).

## Maintenance scripts

The only things in this repo that run outside the browser. None of them is a build step —
the site is served exactly as it sits on disk.

| Command | What it does |
|---------|--------------|
| `npm run check` | Walks every page's module graph off disk and reports missing files or bare specifiers no import map covers |
| `npm run align` | Rewrites the es-module-shims tag and import map in every page into the house style (`align:check` verifies instead) |
| `npm run importmaps` | Regenerates the `.gitignore` exceptions for referenced `node_modules` files, and `licenses.html` |
| `npm run build:wasm` | Builds every Go → WebAssembly module, each with a matching `wasm_exec.js` (`test:wasm` runs their Go tests) |
| `npm run apk:prep` / `apk:build` | Wraps the site, or a single tool folder, as an Android APK via Capacitor |
| `npm run start-model` | Serves a local RamaLama model on :8080 — the endpoint be-more-agent's *RamaLama (Local)* brain talks to |
| `npm run doc-agent -- <image>` | Posts a document image at that endpoint and prints the extracted JSON |

`scripts/README.md` documents each one.

## Tools

| Tool | Description |
|------|-------------|
| [Expiry Scanner](/expiry-scanner) | Scan documents, extract dates/fields via OCR, create calendar reminders. Template-based matching with embedding similarity. Custom fields, multilingual date parsing (EN/DE/FR/RO). |
| [Doc Organizer](/doc-organizer) | Organize scanned documents: load folder via FSA, view/rotate/crop/OCR pages, reorder across PDFs, export as searchable PDF with invisible text layer. Auto-order presets for flatbed/booklet scanning. |
| [Base64 Converter](/base64) | Convert files to base64 strings |
| [Screen Recorder](/screen-recorder) | Record your screen using getUserMedia |
| [Barcode Scanner](/barcode) | Scan barcodes with your camera |
| [Text to Emoji](/emoji) | Convert text to emoji art |
| [Activity Tracker](/activity-tracker) | Track activities with offline SQLite |
| [Habit Tracker](/habit-tracker) | Track daily habits |
| [Meal Planner](/meal-planner) | Plan meals with AI-powered semantic recipe search |
| [PhotoDeck](/photodeck) | Local photo, video & 3D (STL / OpenSCAD) studio |
| [Guitar Tuner](/guitar-tuner) | Real-time FFT-YIN guitar & multi-instrument tuner with live hints and plucked reference tones |
| [Chord Viewer](/chord-viewer) | Real-time polyphonic Go WASM Constant-Q spectrum, chord, BPM & key/progression viewer with Stage HUD |
| [Picture Book](/picture-book) | Standalone browser picture-book builder with PDF/scan import and interactive SAM 2.1 / Magic Wand zones |
| [Road Bingo](/road-bingo) | Road sign bingo card generator |
| [QR Sticker](/qrcode-sticker) | Create and edit QR stickers with local AI background removal |
| [Be More Agent](/be-more-agent) | Browser-local voice agent with a pluggable brain |
| [Title Extractor](/title-extractor) | Pull a title out of any text with a local multilingual model |
| [VibeCheck](/vibecheck) | Entity attribute & metrics tracker for items, products and code modules |
| [Water Blob](/water-blob) | Endless 3D lane defender |
| [Lasers and Atoms](/lasers-and-atoms) | Quantum optics puzzle compiled from Go |
| [Oripa Web](/oripa-web) | Origami crease pattern editor with a Go maths core |

## Shared components

| Component | Used by | Purpose |
|-----------|---------|---------|
| `components/ocr-engine/` | expiry-scanner, doc-organizer | PaddleOCR v5 via ONNX runtime — word-level text detection + recognition |
| `components/embedding-search/` | expiry-scanner, meal-planner | Multilingual-e5-base embeddings for semantic similarity search |
| `components/sam2/` | picture-book | SAM 2.1 Hiera-Tiny (ONNX / WebGPU + WASM) interactive image segmentation worker |
| `components/toast/` | all tools | Toast notification system via BroadcastChannel |

## Key dependencies

| Package | License | Purpose |
|---------|---------|---------|
| `lit` 2.8.0 | BSD-3 | Web components framework |
| `pdfjs-dist` | Apache-2.0 | PDF rendering and text extraction |
| `pdf-lib` 1.17.1 | MIT | PDF creation with text layer |
| `paddleocr` | Apache-2.0 | PaddleOCR v5 JS wrapper |
| `onnxruntime-web` | MIT | ONNX inference (WebGPU) |
| `@huggingface/transformers` | Apache-2.0 | Embedding model loading |
| `three` 0.158.0 | MIT | 3D rendering for STL viewer |
| `es-module-shims` 1.8.0 | MIT | Import map polyfill |

## Agent & architecture docs

`AGENTS.md` at the root describes the page shell, import map rules, and WASM build pipeline.
Tools with architecture worth explaining carry their own `AGENTS.md` (e.g. `expiry-scanner/AGENTS.md`, `doc-organizer/AGENTS.md`, `chord-viewer/AGENTS.md`, `picture-book/AGENTS.md`, `lasers-and-atoms/AGENTS.md`, `water-blob/AGENTS.md`).

## License & Disclaimer

MIT — see [LICENSE](LICENSE) and [licenses.html](licenses.html) for third-party package, runtime, and model attributions.

This is a personal, non-commercial browser-tool playground built with a mix of hand-written code and AI coding assistants. Everything runs locally in your browser and is provided **as-is** without warranty.
