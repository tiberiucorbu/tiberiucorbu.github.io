# PhotoDeck (`photodeck/`)

Fast, local-first photo viewer & non-destructive editor built with Lit 2.8 (`<tc-photodeck>`) and raw ES modules (`.mjs`, no build step).

## Architecture

- `photodeck.mjs` — `<tc-photodeck>` LitElement studio UI (virtualized 100k-ready grid, Photo Tray hold dock, A/A & A/B side-by-side compare, Basic/Tone/Effects non-destructive editing, live RGB histogram, EXIF inspector, video player).
- `transport.mjs` — Dual backend:
  - **`WebLocalBackend`** (default on static `tibi.rocks`): 100% client-side using File System Access API (`showDirectoryPicker({ mode: 'readwrite' })`), drag & drop, and `<input type="file" multiple>`, persisting edits to `.photodeck.ini` when folder write access is granted.
  - **`DaemonBackend`** (optional): click the status pill in the top bar to connect to a local or LAN `photodeck-headless` Rust binary over standard HTTP POST `/api/rpc` + SSE `/api/events` (no WebSockets). Works cleanly behind HTTPS reverse proxies (Caddy, Nginx, Tailscale Serve) with strict `--allow-origin` CORS and optional `--token` exchanged via `POST /api/auth` into an `HttpOnly; SameSite=Strict` cookie (no secrets in query strings).
- `web-engine.mjs` — Automatically loads `./pkg/photodeck_wasm.js` (compiled from the sibling `photodeck` Rust repo's `photodeck-wasm` crate) when present, and falls back seamlessly to a built-in Canvas 2D pixel pipeline + `.photodeck.ini` sidecar parser when `./pkg/` is absent.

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
