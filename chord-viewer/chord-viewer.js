import { LitElement, html, css } from 'lit';
import {
  NOTE_NAMES,
  getChordPitchClasses,
  getGuitarChordShape,
  midiToName,
  playChordStrum,
  playNote,
} from './chord-diagrams.mjs';
import { analyzeProgression } from './progression-analyzer.mjs';

const FFT_SIZE = 8192;
const MIN_MIDI = 36; // C2
const NUM_BINS = 60; // C2..B6 (5 full octaves = 35 white keys + 25 black keys)
const NUM_WHITE_KEYS = 35;
const SIGNAL_HOLD_MS = 900;

// Exact horizontal center of each pitch class (0..11) within one 7-white-key octave,
// matching the rendered 5-octave piano keyboard pixel-for-pixel.
const PC_CENTER_IN_OCTAVE = [0.5, 1.0, 1.5, 2.0, 2.5, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 6.5];
const IS_BLACK_PC = new Set([1, 3, 6, 8, 10]);

// Precompute normalized centers & seamless waterfall column spans for all 60 CQT bins
const BIN_CENTER_NORM = new Float64Array(NUM_BINS);
const BIN_LEFT_NORM = new Float64Array(NUM_BINS);
const BIN_RIGHT_NORM = new Float64Array(NUM_BINS);
for (let k = 0; k < NUM_BINS; k++) {
  const oct = Math.floor(k / 12);
  const pc = k % 12;
  BIN_CENTER_NORM[k] = (oct * 7 + PC_CENTER_IN_OCTAVE[pc]) / NUM_WHITE_KEYS;
}
for (let k = 0; k < NUM_BINS; k++) {
  BIN_LEFT_NORM[k] = k === 0 ? 0 : (BIN_CENTER_NORM[k - 1] + BIN_CENTER_NORM[k]) * 0.5;
  BIN_RIGHT_NORM[k] = k === NUM_BINS - 1 ? 1 : (BIN_CENTER_NORM[k] + BIN_CENTER_NORM[k + 1]) * 0.5;
}

// Precompute 5-octave piano key metadata (C2..B6)
const PIANO_WHITE_KEYS = [];
const PIANO_BLACK_KEYS = [];
{
  let wIdx = 0;
  for (let midi = MIN_MIDI; midi < MIN_MIDI + NUM_BINS; midi++) {
    const pc = midi % 12;
    if (IS_BLACK_PC.has(pc)) {
      PIANO_BLACK_KEYS.push({ midi, pc, leftPct: (wIdx / NUM_WHITE_KEYS) * 100 });
    } else {
      PIANO_WHITE_KEYS.push({ midi, pc, label: pc === 0 ? midiToName(midi) : '' });
      wIdx++;
    }
  }
}

let wasmReadyPromise = null;

function loadChordWasm() {
  if (wasmReadyPromise) return wasmReadyPromise;
  wasmReadyPromise = new Promise((resolve, reject) => {
    if (window.ChordCQT) {
      resolve(window.ChordCQT);
      return;
    }
    if (typeof window.Go !== 'function') {
      reject(new Error('wasm_exec.js failed to load Go runtime'));
      return;
    }
    const go = new window.Go();
    window.__chordCqtReady = (api) => resolve(api);

    const instantiate = WebAssembly.instantiateStreaming
      ? WebAssembly.instantiateStreaming(fetch('./chord-cqt.wasm'), go.importObject)
          .catch(() => fetch('./chord-cqt.wasm')
            .then((r) => r.arrayBuffer())
            .then((buf) => WebAssembly.instantiate(buf, go.importObject)))
      : fetch('./chord-cqt.wasm')
          .then((r) => r.arrayBuffer())
          .then((buf) => WebAssembly.instantiate(buf, go.importObject));

    instantiate
      .then((res) => {
        go.run(res.instance);
      })
      .catch(reject);
  });
  return wasmReadyPromise;
}

export class TcChordViewer extends LitElement {
  static properties = {
    wasmStatus: { type: String }, // 'loading' | 'ready' | 'error'
    wasmError: { type: String },
    listening: { type: Boolean },
    micError: { type: String },
    a4: { type: Number },
    noiseGate: { type: Number },
    viewMode: { type: String }, // 'bars' | 'waterfall'
    analysisMode: { type: String }, // 'live' | 'song'
    holdChord: { type: Boolean },
    hudMode: { type: Boolean },

    // Live analysis state
    hasSignal: { type: Boolean },
    signalLevel: { type: Number },
    chordName: { type: String },
    chordRoot: { type: Number },
    chordQuality: { type: String },
    bassNote: { type: Number },
    confidence: { type: Number },
    candidates: { type: Array },
    activeNotes: { type: Array },
    chroma: { type: Array },

    // Real-time tempo / BPM state
    bpm: { type: Number },
    bpmConf: { type: Number },
    beatPulse: { type: Number },
    tapBpm: { type: Number },

    // Audio input device selection
    audioDevices: { type: Array },
    selectedDeviceId: { type: String },
    activeMicLabel: { type: String },

    // Scrolling chord progression tape + inspected chord
    chordTape: { type: Array },
    inspectedChord: { type: Object },
    copyFeedback: { type: Boolean },
    numeralStyle: { type: String }, // 'roman' | 'nashville'
  };

  static styles = css`
    :host {
      --cv-bg: var(--tc-bg, #0d1117);
      --cv-surface: var(--tc-bg-surface, #151b26);
      --cv-elevated: var(--tc-bg-elevated, #1e2636);
      --cv-text: var(--tc-text, #e6edf3);
      --cv-strong: var(--tc-text-strong, #ffffff);
      --cv-muted: var(--tc-text-muted, #8b949e);
      --cv-border: var(--tc-border, #293347);
      --cv-accent: #00c9a7;
      --cv-cyan: #38bdf8;
      --cv-amber: #ffb84d;
      --cv-rose: #ff5470;
      display: block;
      width: 100%;
      color: var(--cv-text);
      font-family: var(--tc-font-body, 'Inter', system-ui, -apple-system, sans-serif);
      user-select: none;
    }

    * { box-sizing: border-box; }

    .shell {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    /* Header */
    .top-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 16px;
      background: var(--cv-surface);
      border: 1px solid var(--cv-border);
    }

    .title-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .title-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: linear-gradient(135deg, #00c9a7, #38bdf8);
      display: grid;
      place-items: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    .title-wrap h1 {
      margin: 0;
      font-size: 17px;
      font-weight: 700;
      color: var(--cv-strong);
      line-height: 1.15;
    }
    .title-sub {
      font-size: 11.5px;
      color: var(--cv-muted);
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .wasm-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 700;
      background: rgba(0, 201, 167, 0.14);
      border: 1px solid rgba(0, 201, 167, 0.4);
      color: var(--cv-accent);
    }
    .wasm-pill.loading {
      background: rgba(255, 184, 77, 0.14);
      border-color: rgba(255, 184, 77, 0.4);
      color: var(--cv-amber);
    }

    .controls-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    .btn {
      height: 36px;
      border-radius: 10px;
      border: 1px solid var(--cv-border);
      background: var(--cv-elevated);
      color: var(--cv-text);
      font-size: 13px;
      font-weight: 600;
      padding: 0 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
      transition: border-color 0.15s, background 0.15s, transform 0.1s;
    }
    .btn:hover { border-color: #3e4d69; }
    .btn:active { transform: scale(0.98); }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary {
      background: var(--cv-accent);
      border-color: var(--cv-accent);
      color: #051613;
    }
    .btn-primary:hover { background: #00dfb9; border-color: #00dfb9; }
    .btn-danger {
      background: rgba(255, 84, 112, 0.16);
      border-color: rgba(255, 84, 112, 0.5);
      color: #ff7a90;
    }
    .btn-toggle.active {
      background: rgba(0, 201, 167, 0.18);
      border-color: var(--cv-accent);
      color: var(--cv-accent);
    }
    .btn-toggle.song-active {
      background: rgba(56, 189, 248, 0.18);
      border-color: var(--cv-cyan);
      color: var(--cv-cyan);
    }
    .btn-sm {
      height: 30px;
      padding: 0 10px;
      font-size: 12px;
      border-radius: 8px;
    }

    .error-banner {
      padding: 10px 14px;
      border-radius: 12px;
      background: rgba(255, 84, 112, 0.14);
      border: 1px solid rgba(255, 84, 112, 0.45);
      color: #ff99aa;
      font-size: 13px;
    }

    /* Card base */
    .card {
      border-radius: 18px;
      background: var(--cv-surface);
      border: 1px solid var(--cv-border);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .section-label {
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--cv-muted);
    }

    /* Top 3-column Hero Stage: Chord+BPM | Guitar Diagram | Chromagram (fixed height -> zero layout shift) */
    .hero-grid {
      display: grid;
      grid-template-columns: minmax(240px, 1.25fr) 196px minmax(220px, 1fr);
      gap: 12px;
      align-items: stretch;
    }
    @media (max-width: 820px) {
      .hero-grid {
        grid-template-columns: 1fr 180px;
      }
      .chroma-box {
        grid-column: 1 / -1;
        height: 144px;
      }
    }
    @media (max-width: 560px) {
      .hero-grid {
        grid-template-columns: 1fr;
      }
    }

    .chord-box {
      border-radius: 14px;
      background: radial-gradient(circle at 50% 0%, rgba(0, 201, 167, 0.12), transparent 70%),
                  var(--cv-bg);
      border: 1px solid var(--cv-border);
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 196px;
      overflow: hidden;
    }
    .chord-box.active {
      border-color: rgba(0, 201, 167, 0.55);
      box-shadow: 0 0 28px rgba(0, 201, 167, 0.1);
    }

    .chord-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      height: 28px;
    }

    .chord-main-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
      height: 68px;
    }
    .chord-symbol {
      font-size: clamp(42px, 6vw, 58px);
      font-weight: 900;
      line-height: 1;
      letter-spacing: -0.03em;
      color: var(--cv-strong);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chord-symbol.has-chord { color: var(--cv-accent); }
    .chord-symbol.muted { color: var(--cv-muted); opacity: 0.45; }

    .conf-wrap {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      min-width: 78px;
      font-variant-numeric: tabular-nums;
    }
    .conf-pct {
      font-size: 11.5px;
      font-weight: 700;
      color: var(--cv-muted);
      white-space: nowrap;
    }
    .conf-bar {
      width: 68px;
      height: 5px;
      border-radius: 999px;
      background: var(--cv-elevated);
      overflow: hidden;
    }
    .conf-fill {
      height: 100%;
      background: var(--cv-accent);
      transition: width 0.08s linear;
    }

    /* Tempo / BPM pill */
    .bpm-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 28px;
      padding: 0 10px;
      border-radius: 999px;
      background: var(--cv-elevated);
      border: 1px solid var(--cv-border);
      font-size: 12px;
      font-weight: 800;
      color: var(--cv-text);
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      transition: border-color 0.12s, background 0.12s;
      white-space: nowrap;
    }
    .bpm-pill:hover { border-color: var(--cv-amber); }
    .bpm-pill.locked {
      border-color: rgba(255, 184, 77, 0.5);
      background: rgba(255, 184, 77, 0.1);
      color: var(--cv-amber);
    }
    .beat-led {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--cv-muted);
      opacity: 0.4;
      flex-shrink: 0;
      transition: transform 0.05s ease-out, opacity 0.05s, background 0.08s, box-shadow 0.05s;
    }
    .beat-led.pulsing { background: var(--cv-amber); }
    .bpm-tap-hint {
      font-size: 10px;
      font-weight: 700;
      opacity: 0.65;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .alts-row {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      overflow: hidden;
    }
    .alt-chip {
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: var(--cv-elevated);
      border: 1px solid var(--cv-border);
      color: var(--cv-muted);
      white-space: nowrap;
      cursor: pointer;
    }
    .alt-chip:hover { border-color: var(--cv-cyan); color: var(--cv-text); }

    .notes-row {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 26px;
      overflow: hidden;
      font-size: 11.5px;
      color: var(--cv-muted);
    }
    .note-badge {
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 800;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.35);
      color: var(--cv-cyan);
      white-space: nowrap;
    }
    .note-badge.root {
      background: rgba(0, 201, 167, 0.18);
      border-color: rgba(0, 201, 167, 0.55);
      color: var(--cv-accent);
    }

    /* Guitar Diagram box inside Hero Grid */
    .diagram-box {
      border-radius: 14px;
      background: var(--cv-bg);
      border: 1px solid var(--cv-border);
      padding: 10px 8px 6px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      height: 196px;
      overflow: hidden;
    }
    .diagram-title {
      font-size: 12.5px;
      font-weight: 800;
      color: var(--cv-strong);
      height: 18px;
      line-height: 18px;
      white-space: nowrap;
    }
    .diagram-svg {
      width: 152px;
      height: 158px;
      display: block;
    }

    /* 12-Note Chromagram */
    .chroma-box {
      border-radius: 14px;
      background: var(--cv-bg);
      border: 1px solid var(--cv-border);
      padding: 12px 10px 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 196px;
    }
    .chroma-bars {
      display: grid;
      grid-template-columns: repeat(12, 1fr);
      gap: 4px;
      flex: 1;
      align-items: end;
      padding: 8px 0 4px;
    }
    .chroma-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      height: 100%;
      gap: 4px;
      cursor: pointer;
    }
    .chroma-track {
      width: 100%;
      flex: 1;
      border-radius: 5px;
      background: rgba(255, 255, 255, 0.04);
      display: flex;
      align-items: flex-end;
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.04);
    }
    .chroma-fill {
      width: 100%;
      border-radius: 4px 4px 2px 2px;
      background: #4b5d7a;
      transition: height 0.05s linear, background 0.1s;
    }
    .chroma-col.in-chord .chroma-fill { background: var(--cv-cyan); }
    .chroma-col.is-root .chroma-fill {
      background: var(--cv-accent);
      box-shadow: 0 0 10px rgba(0, 201, 167, 0.5);
    }
    .chroma-label {
      font-size: 10px;
      font-weight: 700;
      color: var(--cv-muted);
    }
    .chroma-col.in-chord .chroma-label { color: var(--cv-cyan); }
    .chroma-col.is-root .chroma-label { color: var(--cv-accent); }

    /* ============================================================
       LINKED 60-SEMITONE CQT SPECTRUM + 5-OCTAVE PIANO (EXACT WIDTH)
       ============================================================ */
    .spectrum-piano-unit {
      width: 100%;
      border-radius: 14px;
      background: var(--cv-bg);
      border: 1px solid var(--cv-border);
      overflow-x: auto;
      overflow-y: hidden;
    }
    .spectrum-piano-inner {
      width: 100%;
      min-width: 560px;
      display: flex;
      flex-direction: column;
    }
    .spectrum-stage {
      position: relative;
      width: 100%;
      height: 174px;
      background: var(--cv-bg);
      overflow: hidden;
    }
    canvas.cqt-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }

    /* Flush-joined 5-octave piano (C2..B6 = 35 white keys + 25 black keys) */
    .piano-strip {
      position: relative;
      width: 100%;
      height: 86px;
      display: flex;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      background: #0d1117;
    }
    .white-key {
      flex: 1 1 0;
      min-width: 0;
      height: 100%;
      background: #d9e1eb;
      border: none;
      border-right: 1px solid #8a97aa;
      padding: 0 0 5px;
      position: relative;
      cursor: pointer;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      font-size: 9px;
      font-weight: 800;
      color: #465366;
      transition: background 0.06s;
    }
    .white-key:last-of-type { border-right: none; }
    .white-key:hover { background: #edf3fa; }
    .white-key.chord-tone { background: #b8e6fa; color: #052c40; }
    .white-key.root-tone { background: #9ef2e2; color: #042b23; }
    .white-key.sounding {
      background: var(--cv-cyan);
      color: #031521;
      box-shadow: inset 0 6px 12px rgba(56, 189, 248, 0.45);
    }
    .white-key.sounding.root-tone {
      background: var(--cv-accent);
      color: #031c17;
      box-shadow: inset 0 6px 12px rgba(0, 201, 167, 0.55);
    }

    .black-key {
      position: absolute;
      top: 0;
      width: 1.85%;
      height: 58%;
      transform: translateX(-50%);
      background: #151c28;
      border: 1px solid #090d14;
      border-top: none;
      border-radius: 0 0 4px 4px;
      padding: 0;
      z-index: 2;
      cursor: pointer;
      transition: background 0.06s;
    }
    .black-key:hover { background: #2a364c; }
    .black-key.chord-tone { background: #1e6087; border-color: var(--cv-cyan); }
    .black-key.root-tone { background: #0f7a68; border-color: var(--cv-accent); }
    .black-key.sounding {
      background: var(--cv-cyan);
      border-color: #ffffff;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.7);
    }
    .black-key.sounding.root-tone {
      background: var(--cv-accent);
      border-color: #ffffff;
      box-shadow: 0 0 14px rgba(0, 201, 167, 0.8);
    }

    /* Mic Strip */
    .mic-strip {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 11.5px;
      color: var(--cv-muted);
    }
    .mic-status {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 72px;
    }
    .live-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--cv-muted);
      opacity: 0.4;
      flex-shrink: 0;
    }
    .live-dot.on {
      background: var(--cv-accent);
      opacity: 1;
      box-shadow: 0 0 8px var(--cv-accent);
      animation: livePulse 1.4s ease-in-out infinite;
    }
    @keyframes livePulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(0.78); opacity: 0.45; }
    }
    .level-track {
      flex: 1;
      height: 6px;
      border-radius: 999px;
      background: var(--cv-bg);
      overflow: hidden;
      border: 1px solid var(--cv-border);
    }
    .level-fill {
      height: 100%;
      background: linear-gradient(90deg, #00c9a7, #ffb84d, #ff5470);
      transition: width 0.05s linear;
    }
    .mic-pct {
      min-width: 38px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }

    /* Scrolling Chord History Tape */
    .tape-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 46px;
      padding: 6px 10px;
      border-radius: 12px;
      background: var(--cv-bg);
      border: 1px solid var(--cv-border);
      overflow-x: auto;
      scrollbar-width: thin;
    }
    .tape-empty {
      font-size: 12.5px;
      color: var(--cv-muted);
      white-space: nowrap;
    }
    .tape-pill {
      padding: 5px 12px;
      border-radius: 10px;
      border: 1px solid var(--cv-border);
      background: var(--cv-elevated);
      color: var(--cv-text);
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
      transition: border-color 0.12s, background 0.12s, transform 0.1s;
    }
    .tape-pill:hover { border-color: var(--cv-accent); transform: translateY(-1px); }
    .tape-pill.latest {
      border-color: var(--cv-accent);
      background: rgba(0, 201, 167, 0.18);
      color: var(--cv-accent);
    }
    .tape-deg {
      font-size: 11px;
      font-weight: 800;
      color: var(--cv-cyan);
      opacity: 0.9;
    }
    .tape-pill.latest .tape-deg {
      color: var(--cv-strong);
      opacity: 0.85;
    }
    .tape-arrow {
      color: var(--cv-muted);
      font-size: 12px;
      opacity: 0.55;
      flex-shrink: 0;
    }

    /* Key & Progression Badges */
    .prog-badges {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .key-badge {
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 800;
      background: rgba(0, 201, 167, 0.16);
      border: 1px solid rgba(0, 201, 167, 0.45);
      color: var(--cv-accent);
      white-space: nowrap;
    }
    .pattern-badge {
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 800;
      background: rgba(56, 189, 248, 0.14);
      border: 1px solid rgba(56, 189, 248, 0.4);
      color: var(--cv-cyan);
      white-space: nowrap;
    }

    /* Settings bar */
    .settings-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: 14px;
      background: var(--cv-surface);
      border: 1px solid var(--cv-border);
      font-size: 12.5px;
      color: var(--cv-muted);
    }
    .setting-item {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .setting-item input[type="range"] {
      accent-color: var(--cv-accent);
      width: 96px;
    }
    .mic-select {
      height: 30px;
      max-width: 240px;
      border-radius: 8px;
      border: 1px solid var(--cv-border);
      background: var(--cv-elevated);
      color: var(--cv-text);
      font-size: 12px;
      font-weight: 600;
      padding: 0 8px;
      cursor: pointer;
    }
    .mic-select:focus { outline: none; border-color: var(--cv-accent); }
    .active-mic-name {
      max-width: 220px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--cv-text);
      opacity: 0.8;
    }

    /* ============================================================
       FULL-SCREEN STAGE HUD MODE (100vw x 100vh, zero scrolling)
       ============================================================ */
    .hud-overlay {
      position: fixed;
      inset: 0;
      z-index: 9999;
      width: 100vw;
      height: 100vh;
      background: radial-gradient(circle at 35% 15%, rgba(0, 201, 167, 0.11), transparent 52%),
                  radial-gradient(circle at 80% 25%, rgba(56, 189, 248, 0.08), transparent 45%),
                  #06090e;
      padding: 12px 18px 14px;
      display: grid;
      grid-template-rows: 40px minmax(0, 1.02fr) minmax(0, 1.08fr) 50px;
      gap: 12px;
      overflow: hidden;
    }

    .hud-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .hud-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 700;
      color: var(--cv-muted);
    }
    .hud-mic-bar {
      width: 110px;
      height: 6px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.07);
      overflow: hidden;
    }

    .hud-center {
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(200px, 240px) minmax(0, 1fr);
      gap: 12px;
      min-height: 0;
      align-items: stretch;
    }
    @media (max-width: 960px) {
      .hud-center { grid-template-columns: minmax(0, 1.2fr) minmax(180px, 220px); }
      .hud-chroma-panel { display: none !important; }
    }
    @media (max-width: 640px) {
      .hud-center { grid-template-columns: 1fr; }
      .hud-diagram-panel { display: none !important; }
    }

    .hud-panel {
      border-radius: 18px;
      background: rgba(21, 27, 38, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.08);
      backdrop-filter: blur(8px);
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 0;
      overflow: hidden;
    }
    .hud-panel.chord-glow {
      border-color: rgba(0, 201, 167, 0.45);
      box-shadow: 0 0 42px rgba(0, 201, 167, 0.12);
    }

    .hud-hero-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .hud-chord-giant {
      font-size: clamp(60px, 11.5vw, 144px);
      font-weight: 900;
      line-height: 0.95;
      letter-spacing: -0.04em;
      color: var(--cv-accent);
      text-shadow: 0 0 40px rgba(0, 201, 167, 0.35);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hud-chord-giant.muted {
      color: var(--cv-muted);
      opacity: 0.3;
      text-shadow: none;
    }

    .hud-bpm-stage {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 14px;
      border-radius: 14px;
      background: rgba(255, 184, 77, 0.08);
      border: 1px solid rgba(255, 184, 77, 0.28);
      cursor: pointer;
      flex-shrink: 0;
    }
    .hud-bpm-stage:hover { border-color: var(--cv-amber); }
    .hud-beat-ring {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: rgba(255, 184, 77, 0.35);
      border: 2px solid var(--cv-amber);
      transition: transform 0.05s ease-out, box-shadow 0.05s, background 0.05s;
    }
    .hud-bpm-val {
      font-size: clamp(24px, 3.4vw, 40px);
      font-weight: 900;
      line-height: 1;
      color: var(--cv-amber);
      font-variant-numeric: tabular-nums;
      min-width: 68px;
      text-align: right;
    }
    .hud-bpm-unit {
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: var(--cv-muted);
      text-transform: uppercase;
    }

    .hud-hero-bottom {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: nowrap;
      overflow: hidden;
    }

    .hud-diagram-panel {
      align-items: center;
      padding: 10px;
    }
    .hud-diagram-panel .diagram-box {
      border: none;
      background: transparent;
      padding: 0;
      width: 100%;
      height: 100%;
      min-height: 0;
    }
    .hud-diagram-panel .diagram-svg {
      width: min(176px, 100%);
      height: auto;
      max-height: calc(100% - 20px);
    }

    /* Linked Spectrum + Piano fills the entire HUD stage band cleanly */
    .hud-spectrum-piano {
      width: 100%;
      height: 100%;
      min-height: 0;
      border-radius: 18px;
      background: rgba(10, 14, 21, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .hud-spectrum-piano .spectrum-stage {
      flex: 1 1 0;
      height: auto;
      min-height: 0;
      background: transparent;
    }
    .hud-spectrum-piano .piano-strip {
      height: clamp(64px, 11vh, 96px);
      flex-shrink: 0;
    }

    .hud-tape-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 0 12px;
      border-radius: 14px;
      background: rgba(21, 27, 38, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.08);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .hud-tape-bar .tape-pill {
      font-size: 15px;
      padding: 6px 15px;
    }
  `;

  constructor() {
    super();
    this.wasmStatus = 'loading';
    this.wasmError = '';
    this.listening = false;
    this.micError = '';
    this.a4 = 440;
    this.noiseGate = 0.008;
    this.viewMode = 'bars';
    this.analysisMode = 'live'; // 'live' (close-to-live) | 'song' (vocal & drum resistant)
    this.holdChord = true;
    this.hudMode = false;

    this.hasSignal = false;
    this.signalLevel = 0;
    this.chordName = '';
    this.chordRoot = -1;
    this.chordQuality = '';
    this.bassNote = -1;
    this.confidence = 0;
    this.candidates = [];
    this.activeNotes = [];
    this.chroma = new Array(12).fill(0);
    this.bpm = 0;
    this.bpmConf = 0;
    this.beatPulse = 0;
    this.tapBpm = 0;
    this.audioDevices = [];
    this.selectedDeviceId = localStorage.getItem('tc-audio-input-device') || '';
    this.activeMicLabel = '';
    this.chordTape = [];
    this.inspectedChord = null;
    this.copyFeedback = false;
    this.numeralStyle = 'roman';

    this._wasm = null;
    this._audioCtx = null;
    this._toneCtx = null;
    this._stream = null;
    this._analyser = null;
    this._rafId = 0;
    this._frameCount = 0;

    // Pre-allocated typed arrays + byte views for zero-copy Go WASM transfer
    this._pcmBuf = new Float32Array(FFT_SIZE);
    this._pcmBytes = new Uint8Array(this._pcmBuf.buffer);
    this._cqtBuf = new Float32Array(NUM_BINS);
    this._cqtBytes = new Uint8Array(this._cqtBuf.buffer);
    this._chromaBuf = new Float32Array(12);
    this._chromaBytes = new Uint8Array(this._chromaBuf.buffer);

    this._waterfall = [];
    this._lastSignalAt = 0;
    this._pendingTapeChord = '';
    this._pendingTapeSince = 0;
    this._tapTimes = [];
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onFullscreenChange = this._onFullscreenChange.bind(this);
    this._onDeviceChange = () => this._enumerateAudioInputs(false);
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    navigator.mediaDevices?.addEventListener?.('devicechange', this._onDeviceChange);
    this._enumerateAudioInputs(false);
    loadChordWasm()
      .then((api) => {
        this._wasm = api;
        this._wasm.init(48000, this.a4);
        this.wasmStatus = 'ready';
      })
      .catch((err) => {
        this.wasmStatus = 'error';
        this.wasmError = `Failed to load Go WASM CQT engine: ${err?.message || err}`;
      });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this._onKeyDown);
    document.removeEventListener('fullscreenchange', this._onFullscreenChange);
    navigator.mediaDevices?.removeEventListener?.('devicechange', this._onDeviceChange);
    this.stopListening();
    try { this._toneCtx?.close(); } catch { /* ignore */ }
  }

  async _enumerateAudioInputs(requestPermission = false) {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      if (requestPermission && navigator.mediaDevices.getUserMedia) {
        const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
        probe.getTracks().forEach((t) => t.stop());
      }
      const list = await navigator.mediaDevices.enumerateDevices();
      this.audioDevices = list.filter((d) => d.kind === 'audioinput');
      // If saved device no longer exists, fall back cleanly to default
      if (this.selectedDeviceId && this.audioDevices.length &&
          !this.audioDevices.some((d) => d.deviceId === this.selectedDeviceId)) {
        this.selectedDeviceId = '';
      }
    } catch (err) {
      if (requestPermission) {
        this.micError = err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access in your browser bar and try again.'
          : `Could not detect microphones: ${err?.message || err}`;
      }
    }
  }

  async _onSelectMic(deviceId) {
    this.selectedDeviceId = deviceId;
    try {
      if (deviceId) localStorage.setItem('tc-audio-input-device', deviceId);
      else localStorage.removeItem('tc-audio-input-device');
    } catch { /* ignore */ }
    if (this.listening) {
      this.stopListening();
      await this.startListening();
    }
  }

  _onKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      this.toggleHudMode();
    } else if (e.key === 'Escape' && this.hudMode) {
      this.exitHudMode();
    } else if (e.key === ' ' && this.hudMode) {
      e.preventDefault();
      this.toggleListening();
    } else if (e.key === 'w' || e.key === 'W') {
      this.viewMode = this.viewMode === 'bars' ? 'waterfall' : 'bars';
    } else if (e.key === 's' || e.key === 'S') {
      this.analysisMode = this.analysisMode === 'live' ? 'song' : 'live';
    }
  }

  _onFullscreenChange() {
    if (!document.fullscreenElement && this.hudMode) {
      this.hudMode = false;
    }
  }

  async toggleHudMode() {
    if (this.hudMode) {
      await this.exitHudMode();
    } else {
      this.hudMode = true;
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        // Fallback: CSS fixed 100vw x 100vh HUD overlay still works seamlessly
      }
      this.updateComplete.then(() => this._drawSpectrum());
    }
  }

  async exitHudMode() {
    this.hudMode = false;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch { /* ignore */ }
    this.updateComplete.then(() => this._drawSpectrum());
  }

  _onTapTempo() {
    const now = performance.now();
    if (this._tapTimes.length && now - this._tapTimes[this._tapTimes.length - 1] > 2200) {
      this._tapTimes = [];
    }
    this._tapTimes.push(now);
    if (this._tapTimes.length > 6) this._tapTimes.shift();
    this.beatPulse = 1.0;

    if (this._tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this._tapTimes.length; i++) {
        sum += this._tapTimes[i] - this._tapTimes[i - 1];
      }
      const avgMs = sum / (this._tapTimes.length - 1);
      const bpm = 60000 / avgMs;
      if (bpm >= 40 && bpm <= 240) {
        this.tapBpm = Math.round(bpm);
      }
    }
  }

  _getToneCtx() {
    if (this._audioCtx && this._audioCtx.state !== 'closed') return this._audioCtx;
    if (!this._toneCtx || this._toneCtx.state === 'closed') {
      const AC = window.AudioContext || window.webkitAudioContext;
      this._toneCtx = new AC();
    }
    if (this._toneCtx.state === 'suspended') this._toneCtx.resume();
    return this._toneCtx;
  }

  async toggleListening() {
    if (this.listening) {
      this.stopListening();
    } else {
      await this.startListening();
    }
  }

  async startListening() {
    this.micError = '';
    if (!this._wasm) {
      this.micError = 'WASM CQT engine is still loading…';
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.micError = 'Microphone API requires HTTPS or localhost in a modern browser.';
      return;
    }
    try {
      const audioConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      };
      if (this.selectedDeviceId) {
        audioConstraints.deviceId = { exact: this.selectedDeviceId };
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
      } catch (firstErr) {
        // Fallback to default mic if saved deviceId became unavailable
        if (this.selectedDeviceId && (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'NotFoundError')) {
          this.selectedDeviceId = '';
          delete audioConstraints.deviceId;
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
        } else {
          throw firstErr;
        }
      }
      const track = stream.getAudioTracks()[0];
      this.activeMicLabel = track?.label || 'Default Microphone';
      const settingsId = track?.getSettings?.()?.deviceId;
      if (settingsId && !this.selectedDeviceId) {
        this.selectedDeviceId = settingsId;
      }
      // Refresh labeled device list now that mic permission is active
      this._enumerateAudioInputs(false);
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC({ latencyHint: 'interactive' });
      if (ctx.state === 'suspended') await ctx.resume();

      const src = ctx.createMediaStreamSource(stream);
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 50;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0;

      src.connect(hpf);
      hpf.connect(analyser);

      this._wasm.init(ctx.sampleRate, this.a4);
      this._wasm.reset();

      this._stream = stream;
      this._audioCtx = ctx;
      this._analyser = analyser;
      this._waterfall = [];
      this._frameCount = 0;
      this.inspectedChord = null;
      this.listening = true;
      this._tick();
    } catch (err) {
      this.micError = err?.name === 'NotAllowedError'
        ? 'Microphone permission denied. Allow mic access in your browser bar and try again.'
        : `Could not open microphone: ${err?.message || err}`;
      this.stopListening();
    }
  }

  stopListening() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = 0;
    if (this._stream) {
      for (const t of this._stream.getTracks()) t.stop();
      this._stream = null;
    }
    if (this._audioCtx) {
      try { this._audioCtx.close(); } catch { /* ignore */ }
      this._audioCtx = null;
    }
    this._analyser = null;
    this.listening = false;
    this.hasSignal = false;
    this.signalLevel = 0;
    this.activeNotes = [];
    this.activeMicLabel = '';
  }

  _onCalibrationChange(val) {
    this.a4 = val;
    if (this._wasm) {
      const sr = this._audioCtx?.sampleRate || 48000;
      this._wasm.init(sr, this.a4);
    }
  }

  _tick() {
    if (!this.listening || !this._analyser || !this._audioCtx || !this._wasm) return;
    this._rafId = requestAnimationFrame(() => this._tick());
    if (this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    this._frameCount++;

    this._analyser.getFloatTimeDomainData(this._pcmBuf);
    const now = performance.now();
    const modeNum = this.analysisMode === 'song' ? 1 : 0;
    const res = this._wasm.analyze(
      this._pcmBytes,
      this.noiseGate,
      this._cqtBytes,
      this._chromaBytes,
      now,
      modeNum
    );
    if (!res) return;

    this.signalLevel = Math.min(100, Math.round((res.rms || 0) * 900));

    // Real-time tempo / BPM & beat pulse from Go WASM spectral flux tracker
    if (res.bpm > 0 && res.bpmConf > 0.15) {
      this.bpm = Math.round(res.bpm);
      this.bpmConf = res.bpmConf;
      this.tapBpm = 0;
    } else {
      this.bpmConf = res.bpmConf || 0;
    }
    this.beatPulse = Math.max(res.beatPulse || 0, this.beatPulse * 0.82);

    // Update chroma smoothly every frame (never freezes)
    this.chroma = Array.from(this._chromaBuf);

    // Push snapshot into waterfall continuously every frame
    this._waterfall.push(new Float32Array(this._cqtBuf));
    if (this._waterfall.length > 96) this._waterfall.shift();

    const commitMs = this.analysisMode === 'song' ? 320 : 80;

    if (res.hasSignal) {
      this._lastSignalAt = now;
      this.hasSignal = true;
      this.activeNotes = res.activeNotes || [];
      if (res.chordName) {
        this.chordName = res.chordName;
        this.chordRoot = res.root;
        this.chordQuality = res.quality;
        this.bassNote = res.bassNote;
        this.confidence = res.confidence || 0;
        this.candidates = res.candidates || [];
        this.inspectedChord = null;

        if (res.quality !== 'note' && res.confidence >= 0.56) {
          if (this._pendingTapeChord !== res.chordName) {
            this._pendingTapeChord = res.chordName;
            this._pendingTapeSince = now;
          } else if (now - this._pendingTapeSince >= commitMs) {
            const last = this.chordTape[this.chordTape.length - 1];
            if (!last || last.name !== res.chordName) {
              const entry = {
                id: `${now}-${res.chordName}`,
                name: res.chordName,
                root: res.root,
                quality: res.quality,
                bass: res.bassNote,
              };
              this.chordTape = [...this.chordTape.slice(-23), entry];
              this.updateComplete.then(() => {
                const strip = this.renderRoot?.querySelector('.tape-strip, .hud-tape-bar');
                if (strip) strip.scrollLeft = strip.scrollWidth;
              });
            }
          }
        }
      }
    } else if (this.hasSignal && now - this._lastSignalAt > SIGNAL_HOLD_MS) {
      this.hasSignal = false;
      this.activeNotes = [];
      this._pendingTapeChord = '';
      this._pendingTapeSince = 0;
      if (!this.holdChord) {
        this.chordName = '';
        this.chordRoot = -1;
        this.chordQuality = '';
        this.bassNote = -1;
        this.confidence = 0;
        this.candidates = [];
      }
    }

    this._drawSpectrum();
  }

  _drawSpectrum() {
    const canvas = this.renderRoot?.querySelector('canvas.cqt-canvas');
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const shownRoot = this.inspectedChord ? this.inspectedChord.root : this.chordRoot;
    const shownQuality = this.inspectedChord ? this.inspectedChord.quality : this.chordQuality;
    const chordPCs = getChordPitchClasses(shownRoot, shownQuality);

    // Subtle piano-roll black-key guide lanes aligned pixel-for-pixel with the piano below
    const blackLaneW = w * 0.0185;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    for (let k = 0; k < NUM_BINS; k++) {
      if (IS_BLACK_PC.has(k % 12)) {
        const cx = BIN_CENTER_NORM[k] * w;
        ctx.fillRect(cx - blackLaneW * 0.5, 0, blackLaneW, h);
      }
    }

    // Vertical octave dividers right on the left edge of C2, C3, C4, C5, C6
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    for (let oct = 1; oct < 5; oct++) {
      const x = ((oct * 7) / NUM_WHITE_KEYS) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    if (this.viewMode === 'waterfall') {
      // Scrolling piano-roll waterfall raining straight down onto the exact piano keys!
      const rows = this._waterfall;
      const maxRows = 96;
      const rowH = h / maxRows;
      for (let r = 0; r < rows.length; r++) {
        const frame = rows[rows.length - 1 - r];
        // Newest frame sits right at the bottom edge touching the piano keys, rising upward
        // OR newest at top raining down — bottom-up touching keys feels immediately linked!
        const y = h - (r + 1) * rowH;
        for (let k = 0; k < NUM_BINS; k++) {
          const v = frame[k];
          if (v < 0.06) continue;
          const pc = (MIN_MIDI + k) % 12;
          let color;
          if (pc === shownRoot) {
            color = `rgba(0, 201, 167, ${Math.min(1, v * 1.15)})`;
          } else if (chordPCs.has(pc)) {
            color = `rgba(56, 189, 248, ${Math.min(1, v * 1.05)})`;
          } else {
            color = `rgba(180, 198, 224, ${Math.min(0.85, v * 0.78)})`;
          }
          const x0 = BIN_LEFT_NORM[k] * w;
          const x1 = BIN_RIGHT_NORM[k] * w;
          ctx.fillStyle = color;
          ctx.fillRect(x0, y, Math.max(1.5, x1 - x0), Math.ceil(rowH) + 0.5);
        }
      }
    } else {
      // Subtle horizontal grid lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      for (let g = 1; g <= 3; g++) {
        const gy = (h * g) / 4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Live mic waveform ribbon behind bars (shows continuous mic stream even in silence)
      if (this.listening) {
        const samples = 128;
        const stride = Math.floor(this._pcmBuf.length / samples);
        const midY = h * 0.5;
        ctx.strokeStyle = this.hasSignal
          ? 'rgba(0, 201, 167, 0.14)'
          : 'rgba(139, 148, 158, 0.15)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < samples; i++) {
          const x = (i / (samples - 1)) * w;
          const y = midY + Math.max(-1, Math.min(1, this._pcmBuf[i * stride] * 3.5)) * (h * 0.18);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // 60-semitone Constant-Q bars centered pixel-for-pixel above each exact piano key!
      const barW = Math.max(3, (w / NUM_WHITE_KEYS) * 0.42);
      for (let k = 0; k < NUM_BINS; k++) {
        const v = this._cqtBuf[k];
        if (v < 0.01) continue;
        const barH = Math.max(2, v * (h - 10));
        const cx = BIN_CENTER_NORM[k] * w;
        const x = cx - barW * 0.5;
        const y = h - barH;
        const pc = (MIN_MIDI + k) % 12;

        if (pc === shownRoot) {
          ctx.fillStyle = '#00c9a7';
        } else if (chordPCs.has(pc)) {
          ctx.fillStyle = '#38bdf8';
        } else {
          ctx.fillStyle = 'rgba(155, 174, 204, 0.58)';
        }
        ctx.fillRect(x, y, barW, barH);
      }
    }
  }

  _inspectChord(chord) {
    this.inspectedChord = chord;
    playChordStrum(this._getToneCtx(), chord.root, chord.quality, this.a4);
  }

  _copyProgression(prog) {
    if (!this.chordTape.length) return;
    const chordsStr = this.chordTape.map((c, idx) => {
      const tag = prog?.tagged?.[idx];
      if (!tag) return c.name;
      const deg = this.numeralStyle === 'nashville' ? tag.num : tag.roman;
      return `${c.name} (${deg})`;
    }).join(' → ');
    const prefix = prog
      ? `${prog.keyLabel}${prog.patternName ? ` · ${prog.patternName}` : ''}: `
      : '';
    navigator.clipboard?.writeText(`${prefix}${chordsStr}`).then(() => {
      this.copyFeedback = true;
      setTimeout(() => (this.copyFeedback = false), 1500);
    }).catch(() => {});
  }

  _renderGuitarDiagram(root, quality, label) {
    const shape = getGuitarChordShape(root, quality);
    if (!shape) {
      return html`
        <div class="diagram-box">
          <div class="diagram-title">${label || 'Guitar Shape'}</div>
          <div style="flex:1;display:grid;place-items:center;text-align:center;font-size:11.5px;color:var(--cv-muted);padding:0 10px;">
            Strum a chord or click one on the tape
          </div>
        </div>
      `;
    }

    const { frets, baseFret, barreFret, isRootString } = shape;
    const x0 = 28;
    const y0 = 26;
    const strGap = 20;
    const fretGap = 27;
    const numFrets = 4;

    let barreEl = '';
    if (barreFret !== null) {
      const relFret = barreFret - baseFret + 1;
      if (relFret >= 1 && relFret <= numFrets) {
        const firstStr = frets.findIndex((f) => f === barreFret);
        let lastStr = firstStr;
        frets.forEach((f, i) => { if (f === barreFret) lastStr = i; });
        const by = y0 + (relFret - 0.5) * fretGap;
        barreEl = html`
          <line x1=${x0 + firstStr * strGap} y1=${by} x2=${x0 + lastStr * strGap} y2=${by}
                stroke="rgba(56, 189, 248, 0.55)" stroke-width="14" stroke-linecap="round" />
        `;
      }
    }

    return html`
      <div class="diagram-box">
        <div class="diagram-title">${label}</div>
        <svg class="diagram-svg" viewBox="0 0 156 156" aria-label="Guitar chord diagram for ${label}">
          ${baseFret > 1 ? html`
            <text x="14" y=${y0 + fretGap * 0.5 + 4} text-anchor="middle" fill="#8b949e" font-size="11" font-weight="700">${baseFret}fr</text>
          ` : ''}

          <line x1=${x0} y1=${y0} x2=${x0 + 5 * strGap} y2=${y0}
                stroke=${baseFret === 1 ? '#e6edf3' : '#4a5a75'}
                stroke-width=${baseFret === 1 ? 4 : 1.5} />

          ${[1, 2, 3, 4].map((f) => html`
            <line x1=${x0} y1=${y0 + f * fretGap} x2=${x0 + 5 * strGap} y2=${y0 + f * fretGap}
                  stroke="#36445e" stroke-width="1.3" />
          `)}

          ${[0, 1, 2, 3, 4, 5].map((s) => html`
            <line x1=${x0 + s * strGap} y1=${y0} x2=${x0 + s * strGap} y2=${y0 + numFrets * fretGap}
                  stroke="#4e5e7a" stroke-width=${1.8 - s * 0.14} />
          `)}

          ${barreEl}

          ${frets.map((f, s) => {
            const cx = x0 + s * strGap;
            if (f < 0) {
              return html`<text x=${cx} y=${y0 - 9} text-anchor="middle" fill="#8b949e" font-size="12" font-weight="700">×</text>`;
            }
            if (f === 0) {
              return html`
                <circle cx=${cx} cy=${y0 - 11} r="4.5" fill="none"
                        stroke=${isRootString[s] ? '#00c9a7' : '#cbd5e1'} stroke-width="2" />
              `;
            }
            const rel = f - baseFret + 1;
            if (rel < 1 || rel > numFrets) return '';
            const cy = y0 + (rel - 0.5) * fretGap;
            return html`
              <circle cx=${cx} cy=${cy} r="7.5"
                      fill=${isRootString[s] ? '#00c9a7' : '#38bdf8'}
                      stroke="#0d1117" stroke-width="1.5" />
            `;
          })}

          ${['E', 'A', 'D', 'G', 'B', 'e'].map((sn, s) => html`
            <text x=${x0 + s * strGap} y=${y0 + numFrets * fretGap + 15}
                  text-anchor="middle" fill="#6e7c91" font-size="10" font-weight="700">${sn}</text>
          `)}
        </svg>
      </div>
    `;
  }

  /** 5-octave piano keyboard (C2..B6) pixel-aligned 1-to-1 with the 60 CQT bins directly above it. */
  _renderLinkedPiano(shownRoot, shownQuality) {
    const chordPCs = getChordPitchClasses(shownRoot, shownQuality);
    const activeSet = new Set(this.activeNotes);

    const keyClasses = (midi, pc) => {
      const sounding = activeSet.has(midi);
      const isRoot = pc === shownRoot;
      const isChord = chordPCs.has(pc);
      return `${isChord ? 'chord-tone' : ''} ${isRoot ? 'root-tone' : ''} ${sounding ? 'sounding' : ''}`;
    };

    return html`
      <div class="piano-strip" aria-label="5-octave piano keyboard C2 to B6 linked to CQT spectrum">
        ${PIANO_WHITE_KEYS.map((k) => html`
          <button class="white-key ${keyClasses(k.midi, k.pc)}"
                  title=${midiToName(k.midi)}
                  @click=${() => playNote(this._getToneCtx(), k.midi, this.a4)}>
            ${k.label}
          </button>
        `)}
        ${PIANO_BLACK_KEYS.map((k) => html`
          <button class="black-key ${keyClasses(k.midi, k.pc)}"
                  style="left:${k.leftPct.toFixed(4)}%"
                  title=${midiToName(k.midi)}
                  @click=${() => playNote(this._getToneCtx(), k.midi, this.a4)}></button>
        `)}
      </div>
    `;
  }

  _renderChromaBars(shownRoot, chordPCs) {
    return html`
      <div class="chroma-bars">
        ${NOTE_NAMES.map((name, pc) => {
          const val = this.chroma[pc] || 0;
          const pct = Math.max(4, Math.round(val * 100));
          const isRoot = pc === shownRoot;
          const inChord = chordPCs.has(pc);
          return html`
            <div class="chroma-col ${inChord ? 'in-chord' : ''} ${isRoot ? 'is-root' : ''}"
                 title="Play ${name}3"
                 @click=${() => playNote(this._getToneCtx(), 48 + pc, this.a4)}>
              <div class="chroma-track">
                <div class="chroma-fill" style="height:${pct}%"></div>
              </div>
              <span class="chroma-label">${name}</span>
            </div>
          `;
        })}
      </div>
    `;
  }

  render() {
    const shown = this.inspectedChord || (this.chordName ? {
      name: this.chordName,
      root: this.chordRoot,
      quality: this.chordQuality,
      bass: this.bassNote,
    } : null);

    const shownRoot = shown ? shown.root : -1;
    const shownQuality = shown ? shown.quality : '';
    const chordPCs = getChordPitchClasses(shownRoot, shownQuality);
    const alts = this.candidates.slice(1, 4);
    const displayBpm = this.tapBpm || this.bpm;
    const bpmLocked = (this.bpmConf > 0.25 && this.bpm > 0) || this.tapBpm > 0;
    const pulse = this.beatPulse || 0;
    const ledStyle = pulse > 0.08
      ? `background:#ffb84d;opacity:${(0.45 + pulse * 0.55).toFixed(2)};transform:scale(${(1 + pulse * 0.45).toFixed(2)});box-shadow:0 0 ${(pulse * 14).toFixed(1)}px #ffb84d`
      : '';

    const isSong = this.analysisMode === 'song';
    const prog = analyzeProgression(this.chordTape);
    const renderDeg = (idx) => {
      const t = prog?.tagged?.[idx];
      if (!t) return '';
      return html`<span class="tape-deg">${this.numeralStyle === 'nashville' ? t.num : t.roman}</span>`;
    };

    if (this.hudMode) {
      return html`
        <div class="hud-overlay">
          <!-- Floating minimal stage controls -->
          <div class="hud-topbar">
            <div class="hud-brand">
              <span class="live-dot ${this.listening ? 'on' : ''}"></span>
              <span>${this.listening ? (isSong ? 'SONG HUD' : 'LIVE HUD') : 'STAGE HUD'}</span>
              ${this.activeMicLabel ? html`<span class="active-mic-name" title=${this.activeMicLabel}>· ${this.activeMicLabel}</span>` : ''}
              <div class="hud-mic-bar">
                <div class="level-fill" style="width:${this.signalLevel}%"></div>
              </div>
              <span class="mic-pct">${this.listening ? `${this.signalLevel}%` : 'Off'}</span>
            </div>

            <div class="controls-row">
              <button class="btn btn-sm btn-toggle ${!isSong ? 'active' : ''}"
                      title="Close-to-live response for guitar / piano (shortcut: S)"
                      @click=${() => (this.analysisMode = 'live')}>⚡ Live</button>
              <button class="btn btn-sm btn-toggle ${isSong ? 'song-active' : ''}"
                      title="Vocal &amp; drum resistant smoothing for full songs (shortcut: S)"
                      @click=${() => (this.analysisMode = 'song')}>🎵 Song</button>
              <button class="btn btn-sm btn-toggle ${this.viewMode === 'bars' ? 'active' : ''}"
                      @click=${() => (this.viewMode = 'bars')}>📊 Bars</button>
              <button class="btn btn-sm btn-toggle ${this.viewMode === 'waterfall' ? 'active' : ''}"
                      @click=${() => (this.viewMode = 'waterfall')}>🌊 Waterfall</button>
              <button class="btn btn-sm" ?disabled=${shownRoot < 0}
                      @click=${() => playChordStrum(this._getToneCtx(), shownRoot, shownQuality, this.a4)}>
                🔊 Play
              </button>
              <button class="btn btn-sm ${this.listening ? 'btn-danger' : 'btn-primary'}"
                      ?disabled=${this.wasmStatus !== 'ready'}
                      @click=${() => this.toggleListening()}>
                ${this.listening ? '⏹ Stop' : '🎤 Start'}
              </button>
              <button class="btn btn-sm" title="Exit Stage HUD (Esc)" @click=${() => this.exitHudMode()}>
                ✕ Exit HUD
              </button>
            </div>
          </div>

          <!-- Giant Stage Center: Chord + BPM | Guitar Diagram | Chromagram -->
          <div class="hud-center">
            <div class="hud-panel ${shown ? 'chord-glow' : ''}">
              <div class="hud-hero-top">
                <span class="section-label">
                  ${this.inspectedChord
                    ? 'Inspecting Tape Chord'
                    : this.hasSignal
                      ? 'Detected Chord'
                      : this.listening ? 'Listening…' : 'Press Space or Start'}
                  ${shown && shown.bass >= 0 ? html` · Bass <strong style="color:var(--cv-text)">${NOTE_NAMES[shown.bass]}</strong>` : ''}
                </span>
                <div class="hud-bpm-stage" title="Detected BPM (click to Tap Tempo)" @click=${() => this._onTapTempo()}>
                  <div class="hud-beat-ring"
                       style=${pulse > 0.08
                         ? `background:rgba(255,184,77,${(0.35 + pulse * 0.65).toFixed(2)});transform:scale(${(1 + pulse * 0.35).toFixed(2)});box-shadow:0 0 ${(pulse * 22).toFixed(1)}px #ffb84d`
                         : ''}></div>
                  <div>
                    <div class="hud-bpm-val">${displayBpm || '—'}</div>
                    <div class="hud-bpm-unit">${this.tapBpm ? 'TAP BPM' : 'BPM'}</div>
                  </div>
                </div>
              </div>

              <div class="hud-chord-giant ${shown ? '' : 'muted'}">
                ${shown ? shown.name : '—'}
              </div>

              <div class="hud-hero-bottom">
                <div class="notes-row">
                  ${this.activeNotes.length ? html`
                    <span>Notes:</span>
                    ${this.activeNotes.slice(0, 7).map((m) => html`
                      <span class="note-badge ${(m % 12) === shownRoot ? 'root' : ''}">${midiToName(m)}</span>
                    `)}
                  ` : html`<span style="opacity:0.55">Strum a chord to see live notes &amp; tempo</span>`}
                </div>
                <div class="alts-row">
                  ${alts.map((c) => html`
                    <button class="alt-chip" @click=${() => this._inspectChord(c)}>${c.name}</button>
                  `)}
                </div>
              </div>
            </div>

            <div class="hud-panel hud-diagram-panel">
              ${this._renderGuitarDiagram(shownRoot, shownQuality, shown ? shown.name : '')}
            </div>

            <div class="hud-panel hud-chroma-panel">
              <span class="section-label">12-Note Chromagram</span>
              ${this._renderChromaBars(shownRoot, chordPCs)}
            </div>
          </div>

          <!-- Full-Width Linked CQT Spectrum + 5-Octave Piano (exact same width!) -->
          <div class="hud-spectrum-piano">
            <div class="spectrum-stage">
              <canvas class="cqt-canvas"></canvas>
            </div>
            ${this._renderLinkedPiano(shownRoot, shownQuality)}
          </div>

          <!-- Pinned Bottom Chord Progression Tape + Live Key / Pattern Guess -->
          <div class="hud-tape-bar">
            ${prog ? html`
              <span class="key-badge" style="flex-shrink:0">${prog.keyLabel}</span>
              ${prog.patternName ? html`
                <span class="pattern-badge" style="flex-shrink:0">${prog.patternName}</span>
              ` : ''}
            ` : html`<span class="section-label" style="flex-shrink:0">Tape:</span>`}
            ${this.chordTape.length === 0 ? html`
              <span class="tape-empty">Detected chord progression, key &amp; 1–4–5 / blues guess stream here live · Press F / Esc to exit HUD</span>
            ` : this.chordTape.map((c, idx) => html`
              ${idx > 0 ? html`<span class="tape-arrow">→</span>` : ''}
              <button class="tape-pill ${idx === this.chordTape.length - 1 ? 'latest' : ''}"
                      @click=${() => this._inspectChord(c)}>
                <span>${c.name}</span>${renderDeg(idx)}
              </button>
            `)}
          </div>
        </div>
      `;
    }

    return html`
      <div class="shell">
        <header class="top-bar">
          <div class="title-wrap">
            <div class="title-icon">🎹</div>
            <div>
              <h1>Chord Viewer</h1>
              <div class="title-sub">
                Polyphonic CQT Spectrum, Chords &amp; BPM
                <span class="wasm-pill ${this.wasmStatus === 'loading' ? 'loading' : ''}">
                  ${this.wasmStatus === 'ready' ? '⚡ Go WASM CQT' : this.wasmStatus === 'error' ? '⚠ WASM Error' : '⏳ Loading WASM…'}
                </span>
              </div>
            </div>
          </div>

          <div class="controls-row">
            <button class="btn btn-sm"
                    title="Full-Screen Stage HUD (shortcut: F)"
                    @click=${() => this.toggleHudMode()}>
              ⛶ Stage HUD
            </button>
            <button class="btn btn-sm"
                    ?disabled=${shownRoot < 0}
                    title="Audition current chord"
                    @click=${() => playChordStrum(this._getToneCtx(), shownRoot, shownQuality, this.a4)}>
              🔊 Play Chord
            </button>
            <button class="btn ${this.listening ? 'btn-danger' : 'btn-primary'}"
                    ?disabled=${this.wasmStatus !== 'ready'}
                    @click=${() => this.toggleListening()}>
              ${this.listening ? '⏹ Stop Mic' : '🎤 Start Listening'}
            </button>
          </div>
        </header>

        ${this.wasmError ? html`<div class="error-banner" role="alert">${this.wasmError}</div>` : ''}
        ${this.micError ? html`<div class="error-banner" role="alert">${this.micError}</div>` : ''}

        <!-- Top Stage: Chord+BPM | Guitar Diagram | Chromagram, followed by Full-Width Linked Spectrum + Piano -->
        <section class="card">
          <div class="hero-grid">
            <div class="chord-box ${shown ? 'active' : ''}">
              <div class="chord-top-row">
                <span class="section-label">
                  ${this.inspectedChord
                    ? 'Inspecting Tape'
                    : this.hasSignal
                      ? 'Detected Chord'
                      : this.listening
                        ? (shown ? 'Last Chord' : 'Listening…')
                        : 'Ready'}
                </span>
                <button class="bpm-pill ${bpmLocked ? 'locked' : ''}"
                        title="Live detected BPM — click repeatedly to Tap Tempo"
                        @click=${() => this._onTapTempo()}>
                  <span class="beat-led ${pulse > 0.08 ? 'pulsing' : ''}" style=${ledStyle}></span>
                  <span>${displayBpm ? `${displayBpm} BPM` : '— BPM'}</span>
                  <span class="bpm-tap-hint">${this.tapBpm ? 'Tap' : ''}</span>
                </button>
              </div>

              <div class="chord-main-row">
                <div class="chord-symbol ${shown ? 'has-chord' : 'muted'}">
                  ${shown ? shown.name : '—'}
                </div>
                <div class="conf-wrap">
                  <span class="conf-pct">
                    ${shown && shown.bass >= 0 ? `Bass ${NOTE_NAMES[shown.bass]} · ` : ''}${shown && !this.inspectedChord ? `${Math.round(this.confidence * 100)}%` : '—'}
                  </span>
                  <div class="conf-bar">
                    <div class="conf-fill" style="width:${shown && !this.inspectedChord ? Math.round(this.confidence * 100) : 0}%"></div>
                  </div>
                </div>
              </div>

              <div class="alts-row">
                ${alts.length ? alts.map((c) => html`
                  <button class="alt-chip" title="Inspect &amp; play ${c.name}"
                          @click=${() => this._inspectChord(c)}>
                    ${c.name}
                  </button>
                `) : html`<span style="font-size:11.5px;color:var(--cv-muted)">Strum a guitar or play piano chords near your mic</span>`}
              </div>

              <div class="notes-row">
                ${this.activeNotes.length ? html`
                  <span>Notes:</span>
                  ${this.activeNotes.slice(0, 6).map((m) => html`
                    <span class="note-badge ${(m % 12) === shownRoot ? 'root' : ''}">${midiToName(m)}</span>
                  `)}
                ` : html`<span style="opacity:0.65">Active pitches appear here in real time</span>`}
              </div>
            </div>

            ${this._renderGuitarDiagram(shownRoot, shownQuality, shown ? shown.name : '')}

            <div class="chroma-box">
              <div class="card-header">
                <span class="section-label">12-Note Chromagram</span>
              </div>
              ${this._renderChromaBars(shownRoot, chordPCs)}
            </div>
          </div>

          <!-- Linked 60-Semitone CQT Spectrum + 5-Octave Piano (exact same width!) -->
          <div class="card-header">
            <span class="section-label">Constant-Q Spectrum + Linked 5-Octave Piano (C2–B6 · Click keys to play)</span>
            <div class="controls-row">
              <button class="btn btn-sm btn-toggle ${!isSong ? 'active' : ''}"
                      title="Close-to-live responsiveness for solo guitar or piano"
                      @click=${() => (this.analysisMode = 'live')}>
                ⚡ Live
              </button>
              <button class="btn btn-sm btn-toggle ${isSong ? 'song-active' : ''}"
                      title="Vocal &amp; drum resistant smoothing for full songs"
                      @click=${() => (this.analysisMode = 'song')}>
                🎵 Song
              </button>
              <button class="btn btn-sm btn-toggle ${this.viewMode === 'bars' ? 'active' : ''}"
                      @click=${() => (this.viewMode = 'bars')}>
                📊 Bars
              </button>
              <button class="btn btn-sm btn-toggle ${this.viewMode === 'waterfall' ? 'active' : ''}"
                      @click=${() => (this.viewMode = 'waterfall')}>
                🌊 Waterfall
              </button>
            </div>
          </div>

          <div class="spectrum-piano-unit">
            <div class="spectrum-piano-inner">
              <div class="spectrum-stage">
                <canvas class="cqt-canvas"></canvas>
              </div>
              ${this._renderLinkedPiano(shownRoot, shownQuality)}
            </div>
          </div>

          <div class="mic-strip">
            <span class="mic-status">
              <span class="live-dot ${this.listening ? 'on' : ''}"></span>
              ${this.listening ? 'Live' : 'Mic off'}
            </span>
            ${this.activeMicLabel ? html`<span class="active-mic-name" title=${this.activeMicLabel}>${this.activeMicLabel}</span>` : ''}
            <div class="level-track">
              <div class="level-fill" style="width:${this.signalLevel}%"></div>
            </div>
            <span class="mic-pct">${this.listening ? `${this.signalLevel}%` : 'Off'}</span>
          </div>
        </section>

        <!-- Scrolling Chord Progression Tape + Key & Pattern Guesser -->
        <section class="card">
          <div class="card-header">
            <div class="prog-badges">
              <span class="section-label">Progression Tape (${this.chordTape.length})</span>
              ${prog ? html`
                <span class="key-badge">${prog.keyLabel}</span>
                ${prog.patternName
                  ? html`<span class="pattern-badge">${prog.patternName}</span>`
                  : html`<span class="pattern-badge">${prog.formula}</span>`}
              ` : ''}
            </div>
            <div class="controls-row">
              <button class="btn btn-sm btn-toggle ${this.numeralStyle === 'nashville' ? 'active' : ''}"
                      title="Switch between Roman numerals (I–IV–V) and Nashville numbers (1–4–5)"
                      @click=${() => (this.numeralStyle = this.numeralStyle === 'roman' ? 'nashville' : 'roman')}>
                ${this.numeralStyle === 'roman' ? 'I–IV–V' : '1–4–5'}
              </button>
              <button class="btn btn-sm" ?disabled=${!this.chordTape.length} @click=${() => this._copyProgression(prog)}>
                ${this.copyFeedback ? '✓ Copied!' : '📋 Copy'}
              </button>
              <button class="btn btn-sm" ?disabled=${!this.chordTape.length}
                      @click=${() => { this.chordTape = []; this.inspectedChord = null; }}>
                🗑 Clear
              </button>
            </div>
          </div>
          <div class="tape-strip">
            ${this.chordTape.length === 0 ? html`
              <span class="tape-empty">Detected chords, key &amp; progression pattern (e.g. Key of G · 1–4–5, 12-Bar Blues, I–V–vi–IV) stream here — tap any chord to replay.</span>
            ` : this.chordTape.map((c, idx) => html`
              ${idx > 0 ? html`<span class="tape-arrow">→</span>` : ''}
              <button class="tape-pill ${idx === this.chordTape.length - 1 ? 'latest' : ''}"
                      title="Inspect &amp; play ${c.name}"
                      @click=${() => this._inspectChord(c)}>
                <span>${c.name}</span>${renderDeg(idx)}
              </button>
            `)}
          </div>
        </section>

        <!-- Settings Bar -->
        <div class="settings-bar">
          <div class="setting-item">
            <span>🎙️ Mic:</span>
            ${this.audioDevices.some((d) => d.label) ? html`
              <select class="mic-select" aria-label="Select microphone input"
                      .value=${this.selectedDeviceId}
                      @change=${(e) => this._onSelectMic(e.target.value)}>
                <option value="" ?selected=${!this.selectedDeviceId}>System Default</option>
                ${this.audioDevices.map((d, idx) => html`
                  <option value=${d.deviceId} ?selected=${d.deviceId === this.selectedDeviceId}>
                    ${d.label || `Microphone ${idx + 1}`}
                  </option>
                `)}
              </select>
            ` : html`
              <button class="btn btn-sm" @click=${() => this._enumerateAudioInputs(true)}>
                🎙️ Detect Microphones
              </button>
            `}
          </div>
          <label class="setting-item">
            <span>Calibration A4: <strong>${this.a4} Hz</strong></span>
            <input type="range" min="432" max="448" step="1" .value=${String(this.a4)}
                   @input=${(e) => this._onCalibrationChange(Number(e.target.value))} />
          </label>
          <label class="setting-item">
            <span>Noise Gate</span>
            <input type="range" min="0.003" max="0.03" step="0.001" .value=${String(this.noiseGate)}
                   @input=${(e) => (this.noiseGate = Number(e.target.value))} />
          </label>
          <button class="btn btn-sm btn-toggle ${this.holdChord ? 'active' : ''}"
                  title="Keep displaying the last detected chord between strums"
                  @click=${() => (this.holdChord = !this.holdChord)}>
            ${this.holdChord ? '📌 Hold Last Chord' : '💨 Clear on Silence'}
          </button>
        </div>
      </div>
    `;
  }
}

customElements.define('tc-chord-viewer', TcChordViewer);
