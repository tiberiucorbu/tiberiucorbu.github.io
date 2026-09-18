# scripts/

Everything in this repo that runs outside the browser. **None of it is a build step** — the site
is served exactly as it sits on disk. These either check the repo, regenerate something committed
to it, or start something a page talks to.

Each one has an `npm run` entry; that list is the index.

## Keeping the pages in line

| Script | npm | What it does |
|---|---|---|
| `check-modules.py` | `npm run check` | Walks every page's module graph off disk, resolving bare specifiers through that page's own import map. Fails on a missing file or a specifier no map covers. No server needed. |
| `align-pages.py` | `npm run align`<br>`npm run align:check` | Rewrites the es-module-shims tag and import map in every page into the house style: shared core first, page extras, then the `components/` `shared-assets/` `website-commons/` prefixes. Idempotent. `align:check` verifies instead of writing. |
| `scan-importmaps.py` | `npm run importmaps` | Regenerates the auto-generated exception block in `.gitignore` so the `node_modules` files pages reference actually get committed, and rebuilds `licenses.html`. Scans import maps, `<script src>` tags, **and** the `/node_modules/...` URLs written directly in JS for workers and dynamic imports. |

Run `align` then `check` after touching any page's head.

## WebAssembly

| Script | npm | What it does |
|---|---|---|
| `build-wasm.sh` | `npm run build:wasm`<br>`npm run test:wasm` | The only place wasm gets built. Holds a table of every Go module, compiles each with the same toolchain, and writes that toolchain's `wasm_exec.js` beside each output. |

A `.wasm` and its `wasm_exec.js` are a matched pair — mixing Go releases gives a blank page and a
missing-import error. Commit them together.

```
bash scripts/build-wasm.sh --list       # show the module table
bash scripts/build-wasm.sh oripa        # one module
```

## Android wrapper

| Script | npm | What it does |
|---|---|---|
| `build-apk-prep.sh` | `npm run apk:prep` | Writes a Capacitor config into a folder so it can be wrapped as an APK. |
| `spit-apk.sh` | `npm run apk:build` | Full Capacitor + Gradle build to a debug APK. Needs the Android SDK and Java. |

Both default to the whole site; pass a folder to wrap a single tool:

```
bash scripts/build-apk-prep.sh habit-tracker
```

## Local model

`components/brain` (used by **be-more-agent**) has a *RamaLama (Local)* preset that posts to
`http://localhost:8080/v1/chat/completions` with model `qwen2.5vl:3b`. These two serve that
endpoint and let you poke it without a browser.

| Script | npm | What it does |
|---|---|---|
| `bootstrap-ramalama.sh` | `npm run start-model` | Pulls the model if needed and serves it on :8080, CPU-only. Needs [ramalama](https://github.com/containers/ramalama). |
| `doc-agent.py` | `npm run doc-agent -- <image>` | Posts a document image to that endpoint and prints the extracted JSON. Handy for checking the endpoint before pointing a page at it. Needs `requests` and `Pillow`. |

## Not here any more

The Fujitsu scanner station — `setup-fujitsu-scanner.sh`, `fix-scanner.sh`,
`process-all-scans.sh`, `clear-scans.sh` — lives in `~/Sync/automations/fujitsu-scanner/`.
It configures `/etc` on a Linux box and has nothing to do with this site.
