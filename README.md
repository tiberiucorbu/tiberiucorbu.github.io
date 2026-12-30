# tibi.rocks

A personal collection of standalone browser-based tools and experiments. Each page is a self-contained project — no build step, no bundler, no server required. Pages are plain HTML that load ES modules through an import map. Everything runs client-side — files never leave the device.

## Project structure

```
tiberiucorbu.github.io/
├── index.html              # Landing page
├── index.js                # …and its module entry point
├── package.json            # Dependencies that pages import; a handful of scripts
├── privacy.html            # Privacy policy (zero external third-party requests)
├── impressum.html          # Legal notice
├── licenses.html           # Auto-generated third-party & model license attributions
│
├── components/             # Shared UI & ML web components
│   ├── ocr-engine/         # PaddleOCR v5 wrapper (expiry-scanner, doc-organizer, vibecheck)
│   ├── embedding-search/   # Multilingual embedding search (e5-base via ONNX)
│   ├── sam2/               # SAM 2.1 Hiera-Tiny self-hosted segmentation worker (picture-book)
│   ├── brain/              # Local LLM/ASR pipeline (be-more-agent)
│   ├── u2net/              # Background removal (qrcode-sticker, picture-book)
│   ├── code-maker/         # QR & 1D/2D barcode generator (qrcode-sticker, vibecheck)
│   ├── voice-selector/     # Browser / local speech voice picker
│   ├── lang-picker/        # Language selector
│   ├── theme-toggle/       # Light/dark theme switch
│   ├── toast/              # Toast notification manager
│   └── ...                 # copy-button, save-button, share-button, fuzzysearch, etc.
│
├── website-commons/        # Shared styles, media, and page-level utilities
├── shared-assets/          # Self-hosted models and wasm binaries shared across tools
├── openscad-wasm/          # OpenSCAD WASM runtime (used by photodeck)
├── gozxing-wasm-binding/   # Go/WASM barcode bindings
├── scripts/                # Repo tooling: alignment, checks, wasm and APK builds
│
├── # Tools
├── barcode/                # Barcode & QR scanner (gozxing wasm + camera)
├── base64/                 # File to Base64 converter
├── be-more-agent/          # Browser-local voice agent with pluggable brain & body HAL
├── chord-viewer/           # Polyphonic Go WASM CQT spectrum, chord, BPM & progression viewer
├── doc-organizer/          # Document page organizer + searchable PDF builder
├── expiry-scanner/         # Document expiry scanner + template matching
├── guitar-tuner/           # Real-time FFT-YIN guitar & multi-instrument tuner
├── meal-planner/           # Meal planner with local semantic recipe search
├── pdf-adjust/             # Lossless PDF CropBox cropping, deskew & rotation
├── photodeck/              # Local photo, video & 3D (STL / OpenSCAD) studio
├── picture-book/           # Picture-book builder with PDF/scan import & SAM 2.1 zones
├── qrcode-sticker/         # QR & Code Studio — halftone photo QR codes & 1D/2D barcodes
├── screen-recorder/        # Desktop screen recorder (getUserMedia)
├── text-cleaner/           # Strip markdown, citations & invisible chars from AI text
├── tts/                    # Browser & offline text-to-speech (WAV export)
├── vibecheck/              # Hoard — local bin, container & inventory organizer (#ID + QR/OCR)
│
├── # Preschool & Educational Kids Games
├── vorschule/              # Vorschul-Held (dccs, sentence, stroop, story, planner, stickers, timer)
├── preschool-games/        # Preschool Games (animals, balloons, music, paint, shapes, words, …)
├── buchstaben-spiel/       # German alphabet typing & bubble pop game
│
├── # Arcade & Web Games
├── board-game/             # Declarative 2D SVG Hex & Square board game engine
├── robo/                   # Program a two-wheeled robot with a remote
├── water-blob/             # Endless 3D lane defender game
├── lasers-and-atoms/       # Quantum optics puzzle (compiled Go/Ebitengine)
├── dino3d/                 # 3D endless jumping dinosaur game
├── dino-thief/             # Two-player same-screen reaction game
├── uni-clicker/            # Unicorn idle clicker game
└── 404/                    # Custom 404 page
```


## How it works

- Each tool is just a folder with an `index.html` and a module beside it
- Pages are served as static HTML — no bundling or compilation needed
- Shared imports (`lit`, `three`, etc.) are mapped via [import maps](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/script/type/importmap) in each page's `index.html`, and every page's map starts from the same core
- The `node_modules` files pages reference are committed, so a static host can serve them
- `components/` holds reusable web components shared across tools
- `website-commons/` holds shared styles, media, and utilities
- All tools are fully client-side and self-hosted on the same origin — no backend, no external CDNs, no data leaves the browser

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
| `npm run test:board-game` | Runs Node tests for the declarative board-game engines |
| `npm run apk:prep` / `apk:build` | Wraps the site, or a single tool folder, as an Android APK via Capacitor |
| `npm run start-model` | Serves a local RamaLama model on :8080 — the endpoint be-more-agent's *RamaLama (Local)* brain talks to |
| `npm run doc-agent -- <image>` | Posts a document image at that endpoint and prints the extracted JSON |

`scripts/README.md` documents each one.

## Tools

| Tool | Description |
|------|-------------|
| [Base64 Converter](https://tiberiucorbu.github.io/base64) | Convert files to Base64 strings instantly |
| [AI Text Cleaner](https://tiberiucorbu.github.io/text-cleaner) | Strip markdown, citations, invisible characters and extra whitespace from AI text |
| [Picture Book](https://tiberiucorbu.github.io/picture-book) | Standalone browser picture-book builder with PDF/scan import and interactive SAM 2.1 / Magic Wand zones |
| [Screen Recorder](https://tiberiucorbu.github.io/screen-recorder) | Record your screen with system and mic audio |
| [Barcode Scanner](https://tiberiucorbu.github.io/barcode) | Scan barcodes and QR codes with your camera (gozxing WASM) |
| [Meal Planner](https://tiberiucorbu.github.io/meal-planner) | Plan meals with local semantic recipe search |
| [Expiry Scanner](https://tiberiucorbu.github.io/expiry-scanner) | Scan documents, extract dates/fields via PaddleOCR, create calendar reminders with template matching (EN/DE/FR/RO) |
| [PhotoDeck](https://tiberiucorbu.github.io/photodeck) | Local photo, video & 3D (STL / OpenSCAD) studio |
| [Guitar Tuner](https://tiberiucorbu.github.io/guitar-tuner) | Real-time FFT-YIN guitar & multi-instrument tuner with live hints and plucked reference tones |
| [Chord Viewer](https://tiberiucorbu.github.io/chord-viewer) | Real-time polyphonic Go WASM Constant-Q spectrum, chord, BPM & key/progression viewer with Stage HUD |
| [Doc Organizer](https://tiberiucorbu.github.io/doc-organizer) | Organize scanned documents via FSA: view/rotate/crop/OCR pages, reorder across PDFs, export searchable PDFs |
| [PDF Adjust & Crop](https://tiberiucorbu.github.io/pdf-adjust) | Lossless PDF CropBox cropping, perspective deskew & rotation |
| [Be More Agent](https://tiberiucorbu.github.io/be-more-agent) | Browser-local voice agent with animated face, pluggable brain & hardware body HAL |
| [QR & Code Studio](https://tiberiucorbu.github.io/qrcode-sticker) | Create halftone photo QR codes, custom AI stickers, and 1D/2D barcodes |
| [Hoard (VibeCheck)](https://tiberiucorbu.github.io/vibecheck) | Local-first bin, container & inventory organizer with `#ID` short codes, QR labels & OCR |
| [Text to Speech](https://tiberiucorbu.github.io/tts) | Turn text into speech / WAV files locally in the browser |

## Preschool & Educational Kids Games

| Game | Description |
|------|-------------|
| [Vorschul-Held](https://tiberiucorbu.github.io/vorschule) | German preschool & school-readiness training: [DCCS](https://tiberiucorbu.github.io/vorschule/dccs), [Satz-Reise](https://tiberiucorbu.github.io/vorschule/sentence), [Verkehrte Welt](https://tiberiucorbu.github.io/vorschule/stroop), [Bilder-Geschichte](https://tiberiucorbu.github.io/vorschule/story), planner, stickers & timer |
| [Preschool Games](https://tiberiucorbu.github.io/preschool-games) | Educational playground: [Balloons](https://tiberiucorbu.github.io/preschool-games/balloons), [Animals](https://tiberiucorbu.github.io/preschool-games/animals), [Shapes](https://tiberiucorbu.github.io/preschool-games/shapes), [Music](https://tiberiucorbu.github.io/preschool-games/music), [Paint](https://tiberiucorbu.github.io/preschool-games/paint), [Wort-Entdecker](https://tiberiucorbu.github.io/preschool-games/words), planner & stickers |
| [Buchstaben Spiel](https://tiberiucorbu.github.io/buchstaben-spiel) | German alphabet typing and bubble pop game with audio speech |

## Arcade & Web Games

| Game | Description |
|------|-------------|
| [Board Game Configurator](https://tiberiucorbu.github.io/board-game) | Configurable 2D SVG board game engine for Hex & Square games with dice, tokens, cards & turn effects |
| [ROBO](https://tiberiucorbu.github.io/robo) | Program a two-wheeled robot with a remote and collect the blocks |
| [Water Blob](https://tiberiucorbu.github.io/water-blob) | Endless 3D lane defender game |
| [Lasers and Atoms](https://tiberiucorbu.github.io/lasers-and-atoms) | Quantum optics puzzle compiled from Go/Ebitengine |
| [3D Dino](https://tiberiucorbu.github.io/dino3d) | Infinite jumping dinosaur clone in 3D perspective |
| [Dino Thief](https://tiberiucorbu.github.io/dino-thief) | Two-player same-screen reaction game |
| [Unicorn Clicker](https://tiberiucorbu.github.io/uni-clicker) | Magical idle clicker game |

## Shared components

| Component | Used by | Purpose |
|-----------|---------|---------|
| `components/ocr-engine/` | expiry-scanner, doc-organizer, vibecheck | PaddleOCR v5 via ONNX runtime — word-level text detection + recognition |
| `components/embedding-search/` | expiry-scanner, meal-planner | Multilingual-e5-base embeddings for semantic similarity search |
| `components/sam2/` | picture-book | Self-hosted SAM 2.1 Hiera-Tiny (`q4`, ONNX / WebGPU + WASM) interactive segmentation worker |
| `components/u2net/` | qrcode-sticker, picture-book | Local U²-Net ONNX background removal |
| `components/code-maker/` | qrcode-sticker, vibecheck | QR & 1D/2D barcode generator |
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
