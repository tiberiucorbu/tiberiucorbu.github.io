# Dotspeak — LLM Context

Talking-sticker books for OID pens: pick a glyph (emoji / your stickers / an image), record or choose a
sound, print the sticker sheet (PDF), get the matching `.gme`. Also unpacks and rebuilds `.gme` files and
prints a printer-calibration sheet. Everything runs in the browser.

## Two kinds of files in this directory

**Generated: do not edit.** Source of truth is the sibling project `dotspeak` (`../dotspeak` next to this
repo); publish with its `./deploy-web.sh`.

| File | Notes |
|---|---|
| `dotspeak.wasm` | The Go engine (GME parse/write, OID tiles, dithering, sticker sheets, PDF) |
| `wasm_exec.js` | From the same Go toolchain. A matched pair with the `.wasm`: a mismatch gives a blank page and a missing-import error |
| `NOTICE-tttool.txt` | MIT notice for the tttool-derived logic and data. Must ship with the engine |

**Source: edit here.**

| File | Notes |
|---|---|
| `index.html`, `dotspeak.js` | Page shell: `tc-dotspeak` is just the workspace plus the credits footer |
| `engine.js` | Loads the wasm once; `download()` helper |
| `book.js` | `tc-dotspeak-book`, **the whole app**. A book is *created or opened* (a `.gme` or a project `.zip`), then edited the same way: codes with glyph, name and sounds (simple codes: sound list, random / in order; official script codes: per-line editor, edit as text), print stickers (PDF), download `.gme` / project `.zip`, mini book (pages of A6, 4 per A4, pick which pages to print), simulated pen (`penPowerOn/penTap/penTimer`), alternate version, code reader (a book that speaks the digits of any code you tap), printer calibration, single code. Creating a book is editing an empty one (`newBook`, `newCode`, `setSounds`) |
| `text-image.js` | `textPng(text, w, h)`: renders captions/titles (any language, emoji) to a PNG of an exact pixel size for the mini book; the engine only dithers and prints it |
| `glyph-store.js` | IndexedDB store for the glyphs (pictures under the stickers); they also travel in the project zip as `glyphs/<code>.png` |
| `labels.js` | Names for codes and sounds. **A .gme stores no names**, so they live in localStorage (key = product id + code range + count at open; a new book gets a `new-…` key; saving also stores them under the new fingerprint) and in the project zip (`labels`, `transcript` in project.json). Code names come from the sticker labels, typed names, or the first sound's text (tttool transcript `.csv`: `ID;VALUE;REFERENCEVALUE`, ID = sound number) |
| `known-ids.js` | Official product ids from the tip-toi-reveng wiki (incomplete: e.g. 299 is missing), used to warn about clashes when making an alternate version |
| `playback.js` | `playSequence()` / `stopPlayback()` for the pen simulator (a new tap preempts running audio) |
| `recorder.js` | `startRecording()` → WAV for the pen (used by the editor) |
| `glyph-picker.js`, `glyph.js`, `emoji-search.js` | Glyph picker: emoji (keyword + AI search), the site's sticker library (`tc-sticker-manager`), upload |
| `audio.js` | Record/convert audio to 22.05 kHz mono PCM WAV (what the pen plays reliably) |

The JS-facing API lives in the Go project (`cmd/wasm/main.go`): `load, media, zip, assemble, oid, oidSheet,
stickers`, plus the edit calls `codes, mediaList, script, addMedia, replaceMedia, addSound, addCode, cloneCode, setScript, save` (see `cmd/wasm/edit.go`); `stickers` (items `{label, variants:[wav…], random?, art?}`: several sounds per sticker cycle on each tap, or play at random; returns `{zip, pdf, gme, pages, legend}`).
Changing it means changing both repos; the Go tests do not cover the JS side.

## Gotchas

- **`npm run check` only resolves imports, it does not parse the files.** A syntax error in `book.js` still passes it and shows as a blank page.
  Check modules with `cp file.js /tmp/x.mjs && node --check /tmp/x.mjs` and look at the browser console.

- **Emoji AI search uses `multilingual-e5-small`**, not the shared module's e5-base: `emoji-embeddings.bin` holds
  384-dim vectors. `components/text-to-emoji` embeds with the wrong model and points at a missing
  `/emoji/emoji-chars.json`.
- **Dithered colour emoji come out pale**, so `glyph.js` applies a gamma to the grayscale copy it sends to the
  engine (the colour preview is separate).
- **Print the PDF at 100 % at the dpi it was made for.** Dot size 2 px does not fit at 300 dpi; the UI switches to 1 px.
- `tc-sticker-manager` auto-selects its first sticker and emits `sticker-change`; the picker only uses it when the
  user presses "Use selected sticker".
- The inspector reads whole files into memory (a 66 MB GME takes a few seconds and a few hundred MB).
- Inspired by tttool (MIT). Not affiliated with Ravensburger; tiptoi is their trademark and is named only to
  describe compatibility.

- Code rows, sound chips and the technical list show duration + size (`_soundInfo` in `book.js`, from `secs`/`size` of `mediaList`); a code row shows its first sound. Duration is 0 (hidden) for formats the engine can't read.
- "🗣 Say it" next to Record/Audio opens the shared `<tc-tts>` (`../tts/`) in a dialog; its WAV goes through `toPenWav` like a recording. Lazy-loaded. Engines: see `tts/CLAUDE.md`.
- `playback.js` is the single player (one sound at a time, like the pen; `playOne`/`playSequence`, `onPlayback` progress). `audio.js` `playBytes` delegates to it. Buttons that play a sound carry `data-pk="m<index>"`; `book.js` draws the progress stripe by setting `--p` on them (no re-render per frame).
- `trim.js` `<tc-dotspeak-trim>`: waveform with two draggable handles, "Cut silence", preview, Apply (22.05 kHz mono WAV, 5 ms fades). Opened by ✂ on a sound; replaces it everywhere it is used.

