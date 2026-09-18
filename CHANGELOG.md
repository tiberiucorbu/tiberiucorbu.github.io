# Changelog

## Unreleased

- Moved shared JS to `components/` package (copy-button, save-button, share-button, toast, text-to-emoji, image-to-base64, fuzzysearch)
- Added meal planner
- Added habit tracker component
- Removed deprecated pages: create-message, msg, smoke, recipe-finder, ml5-test, image-annotate
- Dropped the Nx workspace and npm workspaces: no build step, no TypeScript generators, no
  per-folder `package.json` stubs, no `.iml` files. The site is served exactly as it sits on disk
- Removed `main/`: the landing page entry point is now `index.js`, and its quote component moved
  to `components/motivation-quote/`
- Aligned every page on one shell — same `adopt-styles.js`, same root-absolute es-module-shims
  tag, same import map core, `<title>`/description on all of them. `scripts/align-pages.py`
  keeps them that way
- Import maps now use trailing-slash prefixes (`components/`, `shared-assets/`,
  `website-commons/`) and drop specifiers nothing imported
- Added `scripts/check-modules.py` (`npm run check`): walks each page's module graph off disk and
  fails on missing files or unmapped bare specifiers
- Unified the wasm build in `scripts/build-wasm.sh`: one table of Go modules, one toolchain, and a
  matching `wasm_exec.js` written beside every output
- `scripts/scan-importmaps.py` now also scans JS for `/node_modules/...` URLs, so worker and
  dynamic-import dependencies get published instead of 404ing on Pages
- Fixed: 404 page's malformed script tag, landing page's unregistered `tc-3d-scene` and
  `tc-toast-manager`, `activity-tracker` and `road-bingo` loading a Lit component with no import
  map, and `components/brain` pointing at a vendored transformers build with dead imports
- Deduplicated `merge-deep`/`once-promise`/`streamify` into `website-commons/`
- Landing page and `sitemap.txt` now list every tool that exists
- Moved `build-apk-prep.sh` and `spit-apk.sh` into `scripts/`; both now default to the whole site
- Every script in `scripts/` has an `npm run` entry, and `scripts/README.md` indexes them
- Moved the Fujitsu scanner station scripts out to `~/Sync/automations/fujitsu-scanner/` — they
  configure `/etc` on a Linux box and have nothing to do with the site
- Dropped the superseded `fix-scanner.sh` in favour of the v2 variant, and the orphaned
  `scan-to-pdf-new.sh` + `scanner-config.json` that no installer deployed

## 2023-12-21

- Experimented with WASM (gozxing-wasm-binding) and added barcode styling

## 2023-11-16

- Added STL Viewer (three.js)
- Adjusted main landing page layout

## 2023-09-25

- Restored font and adjusted tool item card styles

## 2023-09-09 – 2023-09-14

- Added Habit Tracker
- Barcode scanner: added torch toggle, camera selector, fixed NPE

## 2023-08-17 – 2023-08-26

- Organised pages into standalone subfolders
- Added copy, share, and save buttons
- Added custom 404 page

## 2023-05-31

- Added Barcode Scanner using BarcodeDetector and MediaStreamTrackProcessor APIs

## 2023-05-17

- Added Screen Recorder using getUserMedia

## 2023-05-04 – 2023-05-13

- Uni Clicker mini-game (contributor: @vBush95 — tippy tooltips, upgrades)
- Added sitemap

## 2022-12-04

- Style fixes and button adjustments

## 2022 and earlier

- Initial site setup, emoji converter, base64 tool, music section, cookie notice
- Motivation quotes, 3D scene header, Rick Astley easter egg
