# Project — LLM Context

## What this is

Personal collection of standalone browser tools at tibi.rocks. No build step, no server, no
bundler. Static HTML + ES modules + import maps. Everything runs client-side, and every file the
browser asks for is a file that exists in this repo — including the parts of `node_modules/` that
pages reference (see *Publishing dependencies* below).

## Strict Legal, Privacy (DSGVO/GDPR) & Non-Liability Rules

This is a non-commercial personal hobby site meant to share useful browser tools safely — **never**
introduce legal, copyright, privacy, or liability exposure for the owner. Every new feature and
code review MUST enforce these rules strictly:

- **Zero silent third-party requests (DSGVO / TDDDG)**:
  - Never load external CDNs, webfonts, analytics, tracking, or remote AI models automatically on
    page load or without an explicit user confirmation dialog.
  - Any optional third-party download or connection (e.g., Hugging Face models, external CDNs, BYOK
    APIs) MUST default to offline/off, show a clear pre-download confirmation naming the remote
    host, size, and IP-address transmission with a link to `/privacy.html`, and be documented in
    both the German and English sections of `privacy.html`.
  - Keep `env.allowRemoteModels = false` wherever a local self-hosted model is used.
- **No copyright infringement, corporate IP theft, or trademark misuse**:
  - Never copy proprietary code, decompiled/reverse-engineered proprietary binaries, proprietary
    assets, or corporate brand names/trademarks into this repo. Build clean-room original
    implementations using standard published algorithms and permissively licensed dependencies.
  - Verify the exact license of every bundled library, WASM binary, font, dataset, and AI model
    (MIT / BSD / Apache-2.0 / CC0 / compatible non-commercial where noted), and always re-run
    `npm run importmaps` so `licenses.html` and `.gitignore` stay accurate.
- **No private data or unsafe/illegal capabilities**:
  - Never commit personal files, voice clips, private photos, secrets, API keys, or references to
    private/local-only sibling repos.
  - Never build or publish tools that facilitate illegal activity, DRM/access-control bypass,
    unauthorized impersonation/voice-cloning misuse, or scraping/abuse of third-party services.
- **No personal liability / clear AS-IS boundaries**:
  - Everything runs client-side with zero user data sent to or stored by the site owner.
  - Avoid medical, legal, financial, or safety-critical claims; keep MIT **AS-IS / no warranty**
    disclaimers accurate and flag any potential legal, licensing, or DSGVO risk proactively during
    implementation and review.

## Conventions

- **Framework**: Lit 2.8 web components (LitElement, css, html tagged templates)
- **Naming**: `tc-` prefix for custom elements (e.g., `tc-expiry-scanner`, `tc-doc-organizer`)
- **No bundler**: all code is raw ES modules served directly
- **Shared code**: `/components/` for reusable web components, `/website-commons/` for styles and
  page-level helpers
- **Storage**: IndexedDB for persistence, localStorage for small config (custom fields)
- **OCR**: PaddleOCR v5 via ONNX runtime (shared in `/components/ocr-engine/`)
- **PDF read**: pdfjs-dist. **PDF write**: pdf-lib (MIT)
- **Styling**: CSS-in-JS via Lit's `css` tagged template, dark theme, accent color `#00C9A7`

## The page shell

Every tool page is the same shape. `scripts/align-pages.py` enforces the module plumbing part of
it, so don't hand-tune it — edit and re-run.

```html
<head>
  <title>Tool Name</title>
  <meta name="description" content="What the tool does.">
  <script src="/website-commons/adopt-styles.js" type="module"></script>
  <link rel="icon" href="data:image/svg+xml,...">
  <script async src="/node_modules/es-module-shims/dist/es-module-shims.js"></script>
  <script type="importmap"> ...shared core, page extras, path prefixes... </script>
</head>
<body>
  ...
  <script src="/website-commons/website-commons.js" type="module"></script>
  <script src="./tool-name.js" type="module"></script>
</body>
```

- `adopt-styles.js` is the stylesheet for tool pages; it sets `document.adoptedStyleSheets`.
  `website-commons/style/styles.css` belongs to the landing page and `licenses.html` only —
  loading both makes them fight.
- `website-commons.js` registers and mounts the toast manager.
- The landing page follows the same pattern: `index.html` + `index.js`.

## Import maps

Every page's map starts with the same core (lit, lit-html, lit-element, @lit/reactive-element),
then whatever that page needs, then the trailing-slash prefixes `components/`, `shared-assets/`
and `website-commons/`. Uniform core means any shared component drops into any page.

- **Static imports use bare specifiers** — `import {html} from 'lit'` — resolved by the map.
- **Workers and dynamic `import()` write `/node_modules/...` in full.** Import maps do not apply
  inside workers, and es-module-shims cannot intercept a native dynamic `import()`.

Run `npm run align` after touching a map; `npm run align:check` fails if anything drifted.

## Publishing dependencies

Referenced `node_modules` files are committed, via an auto-generated exception block in
`.gitignore`. `npm run importmaps` regenerates that block (and `licenses.html`) by scanning
import maps, `<script src>` tags, *and* the `/node_modules/...` URLs written directly in JS.
Add a dependency reference without re-running it and the page works locally and 404s on Pages.

## WebAssembly

`scripts/build-wasm.sh` is the only place wasm gets built. It holds a table of every Go module,
compiles each with the same toolchain, and writes a copy of that toolchain's `wasm_exec.js` next
to each output. **A `.wasm` and its `wasm_exec.js` are a matched pair** — a binary loaded by a
`wasm_exec.js` from another Go release gives a blank page and a missing-import error. Commit them
together.

```
npm run build:wasm              # every module
bash scripts/build-wasm.sh oripa
bash scripts/build-wasm.sh --list
npm run test:wasm               # go test ./... for each module
```

`lasers-and-atoms/game.wasm` is deliberately outside that table: it is built and published by a
sibling project (see `lasers-and-atoms/AGENTS.md`); this repo only carries the artifact.

## Checks

Everything in `scripts/` has an `npm run` entry, and nothing in there is a build step. See
`scripts/README.md` for the full index.

| Command | What it does |
|---|---|
| `npm start` | `http-server . -p 80` |
| `npm run check` | Walks every page's module graph off disk, resolving bare specifiers through that page's import map. Catches missing files and unmapped specifiers. |
| `npm run align` / `align:check` | Rewrites / verifies the shims tag and import map in every page |
| `npm run importmaps` | Regenerates the `.gitignore` exceptions and `licenses.html` |
| `npm run build:wasm` / `test:wasm` | Builds every Go wasm module / runs their Go tests |
| `npm run test:board-game` | Node tests for the declarative board-game engines (rules, validation, random full playthroughs) |
| `npm run apk:prep` / `apk:build` | Wraps the site (or one tool folder) as an Android APK via Capacitor |
| `npm run start-model` | Serves the local RamaLama model that `components/brain`'s *RamaLama (Local)* preset talks to |
| `npm run doc-agent -- <image>` | Posts a document image at that endpoint and prints the extracted JSON |

## When adding a new tool

1. Create `tool-name/index.html` following the page shell above
2. Create `tool-name/tool-name.js` with the Lit component
3. Register the element: `customElements.define('tc-tool-name', ToolName)`
4. Add a `<tc-tool-item>` entry to the root `index.html` tools section, and a line to `sitemap.txt`
5. Run `npm run align && npm run check`
6. Create `tool-name/AGENTS.md` if the tool has architecture worth explaining

## Deliberate outliers

Not everything fits the shell, on purpose:

- **`lasers-and-atoms/`** — compiled Go/Ebitengine canvas game. No Lit, no import map, no `tc-`
  element. Generated by a sibling project; do not edit.
- **`oripa-web/`** — self-contained subproject with its own `styles.css`, relative module imports
  and a Node test suite. Its Go maths core is in the wasm build table.
- **`activity-tracker/`** — one enormous generated `index.html` with sqlite-wasm and its workers
  inlined as strings.

## Key gotchas

- **SVG in Lit**: `<polygon points>` does NOT accept `%` values. Use `viewBox="0 0 100 100"` with
  unitless numbers.
- **pdf-lib**: imported as ESM from `/node_modules/pdf-lib/dist/pdf-lib.esm.min.js`
- **paddleocr**: must be in `package.json` with `--save` or `npm install` will remove it
- **File System Access API**: needs `mode: 'readwrite'` at `showDirectoryPicker` time for save-back
- **createImageBitmap**: fails on PDF files — always use thumbUrl blob fallback
- **Lit Set reactivity**: creating a new Set with same contents triggers re-render (reference
  equality), but internal Set mutations don't
- **es-module-shims**: polyfills import maps for browsers that don't support them natively
- **Dependencies**: `npm install --registry https://registry.npmjs.org` (a corporate proxy may
  otherwise redirect to an internal registry)

## Tool-specific docs

- `doc-organizer/AGENTS.md` — page management, PDF building, searchable text layer
- `expiry-scanner/AGENTS.md` — template-based document scanning, field extraction, calendar integration
- `lasers-and-atoms/AGENTS.md` — why that directory breaks every rule above
- `water-blob/AGENTS.md` — the 3D lane defender
- `board-game/AGENTS.md` — classic games vs. the declarative engines (`meta.engine`), how to add a game or a mechanic
- `chord-viewer/AGENTS.md` — Go WASM multi-resolution CQT spectrum, chord & BPM engine
- `picture-book/AGENTS.md` — standalone picture-book builder, PDF/scan importer, SAM2/Magic Wand zones

## Browser testing (bwb MCP)

- Start the app: `python3 scripts/serve.py --mode localhost --port 8001 --no-open` (same as `npm run serve:agent`; run in background).
- Open `http://localhost:8001/index.html` with `browser_goto` (`mode: "browser"`). `localhost` is a secure context with COOP/COEP, so SW, WASM threads and SharedArrayBuffer work without HTTPS.
