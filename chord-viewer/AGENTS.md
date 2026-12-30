# Chord Viewer (`/chord-viewer/`)

Real-time polyphonic Constant-Q Transform (CQT) spectrum visualizer and live guitar/piano chord detector powered by a zero-dependency Go WebAssembly DSP core.

## Architecture

- **`wasm-core/`** — Pure Go stdlib DSP core (`cqt.go`, `chords.go`, `tempo.go`, `main_wasm.go`, `main_native.go`, `cqt_test.go`, `tempo_test.go`):
  - **Multi-resolution Sparse Spectral CQT** (`N = 8192`, 60 semitones `C2..B6`, $Q = 20$): right-aligned Hann windows so low bass notes (`E2` 82.4 Hz) use the full 8192-sample window for semitone separation while high notes respond in ~15–35 ms.
  - **Harmonic-suppressed Chromagram**: attenuates 2nd–6th overtones (`+12, +19, +24, +28, +31` semitones) while keeping local-peak checks on `rawCQT` to avoid carved-notch ghost peaks.
  - **132-Template Chord Classifier**: cosine similarity + missing-tone & outside-energy penalties + lowest-peak bass note detection (supports slash inversions like `G/B` and single-note rejection).
  - **Real-time BPM / Tempo Tracker (`tempo.go`)**: 50 Hz resampled positive CQT spectral flux + adaptive onset novelty + comb autocorrelation (`58–185 BPM`) with parabolic interpolation & live beat pulse.
  - **Fast JS↔WASM marshaling**: transfers raw `Float32Array` backing buffers via `Uint8Array` views (`js.CopyBytesToGo` / `js.CopyBytesToJS`).
- **`chord-cqt.wasm` + `wasm_exec.js`** — Matched Go WASM binary pair built exclusively by `scripts/build-wasm.sh`.
- **`chord-viewer.js`** — Lit 2.8 component (`tc-chord-viewer`) with fixed-height zero-CLS chord hero, live BPM + Tap Tempo, 12-note chromagram, 60-semitone Bars / Waterfall canvas, scrolling chord tape, interactive SVG guitar chord diagram, 3-octave polyphonic piano roll, and **Full-Screen Stage HUD** (`F` / `Esc`, 100vw×100vh zero-scroll stage display).
- **`chord-diagrams.mjs`** — Open + movable CAGED barre guitar shapes and Web Audio strum/note synthesizer.

## Rebuild & Test

```bash
bash scripts/build-wasm.sh chordcqt   # rebuild chord-cqt.wasm + matched wasm_exec.js
cd chord-viewer/wasm-core && go test -v ./...
npm run align && npm run check
```
