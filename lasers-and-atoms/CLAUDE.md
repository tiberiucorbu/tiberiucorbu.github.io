# Lasers and Atoms — LLM Context

## What this is

A quantum-optics puzzle game. Route colored laser beams through atoms and optical components to
ignite a fusion core. Compiled Go running on WebAssembly.

**This directory is generated. Do not edit it.** Source of truth is the
`Lasers and Atoms` sibling project; publish with its `./deploy-web.sh`.

## How it diverges from the site's conventions

This is the one tool here that is not Lit + import maps, because it is a compiled canvas game:

- **No Lit, no import map, no `tc-` element.** Ebitengine creates and owns a `<canvas>` and
  renders everything itself. There is no DOM to componentize.
- **No `focused-page-layout`.** Ebitengine sizes its canvas to the window, so a header in
  document flow ends up underneath it. The page is full-bleed with a floating `#home` link.
- It does adopt `/website-commons/adopt-styles.js` and reads the `--tc-*` variables, so the
  loading shell and chrome match the rest of the site.

## Files

| File | Notes |
|---|---|
| `index.html` | Full-bleed page, floating home link, loading shell |
| `boot.js` | Fetches and instantiates the bundle, reports download progress |
| `wasm_exec.js` | From the Go toolchain. Must match the compiler that built `game.wasm` |
| `game.wasm` | The whole game. ~13 MB raw, ~3 MB gzipped as Pages serves it |

## Gotchas

- **`wasm_exec.js` and `game.wasm` are a matched pair.** Copying one without the other gives a
  blank canvas and a console error about a missing import. The deploy script always copies both.
- **`touch-action: none` on the canvas is required**, or mobile browsers steal taps and drags for
  scrolling and the game feels broken.
- **The bundle is a fresh ~13 MB blob in git on every deploy.** Publish deliberately.
- No network access, no storage, no telemetry. Progress lives in memory only, so a reload starts
  the campaign over — persistence is a later milestone.
