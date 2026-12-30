# PhotoDeck (`photodeck/`)

Fast, local-first photo viewer & non-destructive editor built with Lit 2.8 (`<tc-photodeck>`) and raw ES modules (`.mjs`, no build step).

## Architecture

- `photodeck.mjs` — `<tc-photodeck>` LitElement studio UI (virtualized 100k-ready grid, Photo Tray hold dock, A/A & A/B side-by-side compare, Basic/Tone/Effects non-destructive editing, live RGB histogram, EXIF inspector, video player).
- `transport.mjs` — Standalone client-side **`WebLocalBackend`** using File System Access API (`showDirectoryPicker({ mode: 'readwrite' })`), drag & drop, and `<input type="file" multiple>`, persisting edits to `.photodeck.ini` when folder write access is granted. (Server/daemon connect removed so public PhotoDeck is purely standalone.)
- `web-engine.mjs` — Automatically loads `./pkg/photodeck_wasm.js` (compiled from the sibling `photodeck` Rust repo's `photodeck-wasm` crate) when present, hosts pluggable THMB ABI v1 `.wasm` thumbnailer plugins (`wasm-plugins.mjs` + `plugins/plugins.json`), and falls back seamlessly to a built-in Canvas 2D pixel pipeline + `.photodeck.ini` sidecar parser when `./pkg/` is absent.
- `wasm-plugins.mjs` & `plugins/` — Lazy-loading THMB ABI v1 WASM thumbnailer host (`0 KB` fetched at page load; fetches ~75 KB zero-import Rust SIMD `.wasm` modules like `thumb_stl.wasm` on demand inside `render-worker.mjs`). Built from the same Rust crate (`crates/photodeck-thumb-stl`) used natively by `photodeck-headless` and `photodeck-desktop` (`make wasm-plugins`).
- `model3d-viewer.mjs` — Lazy-loaded interactive Three.js 3D viewport (`<pd-model3d-viewer>`) for `.stl` and `.scad` models (orbit/zoom/pan, Studio/Clay/Metal/Wireframe materials, build-plate grid, mesh stats, PNG snapshot, STL download, plus experimental OpenSCAD customizer parameters & code compilation via `/openscad-wasm/`). Zero bundle cost when browsing photos/videos.

## Upgrading Client-Side Engine to Rust WASM (`pkg/`)

From the sibling `photodeck` Rust repo:

```bash
RUSTFLAGS="-C target-feature=+simd128" \
  cargo build --release --target wasm32-unknown-unknown -p photodeck-wasm

wasm-bindgen \
  --target web \
  --no-typescript \
  --out-dir ~/Sync/projects/tibi.github.io/photodeck/pkg \
  target/wasm32-unknown-unknown/release/photodeck_wasm.wasm
```

Drop `photodeck_wasm.js` and `photodeck_wasm_bg.wasm` in `photodeck/pkg/` — `web-engine.mjs` picks them up automatically on reload.
