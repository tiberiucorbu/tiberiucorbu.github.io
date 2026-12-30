import { LitElement, html, css } from 'lit';
import {
  TUNINGS,
  centsBetween,
  findNearestString,
  freqToMidi,
  midiToFreq,
  midiToNoteLabel,
  resolveTuningStrings,
} from './tunings.mjs';
import {
  PitchSmoother,
  detectPitchYin,
  playInTuneChime,
  playPluckedReferenceTone,
} from './pitch-engine.mjs';

const IN_TUNE_CENTS = 4.0;
const LOCK_HOLD_MS = 450;
const SIGNAL_TIMEOUT_MS = 900;

export class TcGuitarTuner extends LitElement {
  static properties = {
    tuningId: { type: String },
    a4: { type: Number },
    autoMode: { type: Boolean },
    selectedIndex: { type: Number },
    listening: { type: Boolean },
    chimeEnabled: { type: Boolean },
    noiseGate: { type: Number },
    micError: { type: String },
    audioDevices: { type: Array },
    selectedDeviceId: { type: String },
    activeMicLabel: { type: String },

    // Live pitch state
    detectedFreq: { type: Number },
    detectedNote: { type: String },
    activeStringIdx: { type: Number },
    cents: { type: Number },
    hasSignal: { type: Boolean },
    signalLevel: { type: Number },
    inTuneProgress: { type: Number },
    tunedStrings: { type: Object }, // Set of string indices tuned in current session
    justLockedIdx: { type: Number },
  };

  static styles = css`
    :host {
      --gt-bg: var(--tc-bg, #0d1117);
      --gt-surface: var(--tc-bg-surface, #151b26);
      --gt-elevated: var(--tc-bg-elevated, #1e2636);
      --gt-text: var(--tc-text, #e6edf3);
      --gt-strong: var(--tc-text-strong, #ffffff);
      --gt-muted: var(--tc-text-muted, #8b949e);
      --gt-border: var(--tc-border, #293347);
      --gt-accent: #00c9a7;
      --gt-low: #ffb84d;
      --gt-high: #ff5470;
      display: block;
      width: 100%;
      color: var(--gt-text);
      font-family: var(--tc-font-body, 'Inter', system-ui, -apple-system, sans-serif);
      user-select: none;
    }

    * { box-sizing: border-box; }

    .shell {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    /* Header & Controls */
    .top-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 16px;
      background: var(--gt-surface);
      border: 1px solid var(--gt-border);
    }

    .title-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .title-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: linear-gradient(135deg, #00c9a7, #0088ff);
      display: grid;
      place-items: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    .title-wrap h1 {
      margin: 0;
      font-size: 17px;
      font-weight: 700;
      color: var(--gt-strong);
      line-height: 1.15;
    }
    .title-sub {
      font-size: 11.5px;
      color: var(--gt-muted);
    }

    .controls-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }

    select, .btn {
      height: 36px;
      border-radius: 10px;
      border: 1px solid var(--gt-border);
      background: var(--gt-elevated);
      color: var(--gt-text);
      font-size: 13px;
      font-weight: 600;
      padding: 0 12px;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s, transform 0.1s;
    }
    select:focus, .btn:focus { outline: none; border-color: var(--gt-accent); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      white-space: nowrap;
    }
    .btn:hover { border-color: #3e4d69; }
    .btn:active { transform: scale(0.98); }
    .btn-primary {
      background: var(--gt-accent);
      border-color: var(--gt-accent);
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
      border-color: var(--gt-accent);
      color: var(--gt-accent);
    }
    .btn-sm {
      height: 30px;
      padding: 0 10px;
      font-size: 12px;
      border-radius: 8px;
    }

    .tuning-select {
      flex: 1 1 220px;
      max-width: 100%;
    }

    /* Error / Info Banner */
    .error-banner {
      padding: 10px 14px;
      border-radius: 12px;
      background: rgba(255, 84, 112, 0.14);
      border: 1px solid rgba(255, 84, 112, 0.45);
      color: #ff99aa;
      font-size: 13px;
    }

    /* Main Tuner Stage (GuitarTuna-inspired) */
    .tuner-card {
      position: relative;
      border-radius: 20px;
      background: var(--gt-surface);
      border: 1px solid var(--gt-border);
      padding: 18px 16px 20px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }

    .tuner-card.in-tune {
      border-color: rgba(0, 201, 167, 0.65);
      box-shadow: 0 0 36px rgba(0, 201, 167, 0.12);
    }

    /* Big Hint Pill — fixed height so changing hint text NEVER shifts panels below */
    .hint-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      height: 40px;
      max-width: 100%;
      padding: 0 18px;
      border-radius: 999px;
      font-size: 14.5px;
      font-weight: 800;
      letter-spacing: 0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      background: var(--gt-elevated);
      color: var(--gt-muted);
      border: 1px solid var(--gt-border);
      text-align: center;
      flex-shrink: 0;
      transition: background 0.12s, color 0.12s, border-color 0.12s;
    }
    .hint-pill.low {
      background: rgba(255, 184, 77, 0.16);
      border-color: rgba(255, 184, 77, 0.55);
      color: var(--gt-low);
    }
    .hint-pill.high {
      background: rgba(255, 84, 112, 0.16);
      border-color: rgba(255, 84, 112, 0.55);
      color: var(--gt-high);
    }
    .hint-pill.ok {
      background: rgba(0, 201, 167, 0.2);
      border-color: var(--gt-accent);
      color: var(--gt-accent);
      box-shadow: 0 0 20px rgba(0, 201, 167, 0.25);
    }

    /* Note Readout — fixed height & columns so Hz / Heard labels never shift layout */
    .note-readout {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
      height: 76px;
      flex-wrap: nowrap;
      flex-shrink: 0;
    }
    .big-note {
      font-size: clamp(46px, 10vw, 66px);
      font-weight: 900;
      line-height: 1;
      letter-spacing: -0.03em;
      min-width: 108px;
      text-align: right;
      color: var(--gt-strong);
      transition: color 0.12s;
    }
    .big-note.low { color: var(--gt-low); }
    .big-note.high { color: var(--gt-high); }
    .big-note.ok { color: var(--gt-accent); }
    .big-oct {
      font-size: 0.44em;
      font-weight: 700;
      opacity: 0.72;
      margin-left: 2px;
    }

    .freq-meta {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-width: 148px;
      height: 60px;
      font-size: 12.5px;
      line-height: 1.3;
      color: var(--gt-muted);
      font-variant-numeric: tabular-nums;
    }
    .freq-meta strong {
      color: var(--gt-text);
      font-size: 14px;
    }
    .freq-meta .heard-line {
      min-height: 16px;
      color: var(--gt-muted);
    }
    .freq-meta .heard-line.empty {
      visibility: hidden;
    }

    /* Precision Center-Track Meter + Trace Canvas */
    .meter-stage {
      position: relative;
      width: 100%;
      height: 132px;
      border-radius: 14px;
      background: radial-gradient(circle at 50% 0%, rgba(0, 201, 167, 0.08), transparent 65%),
                  var(--gt-bg);
      border: 1px solid var(--gt-border);
      overflow: hidden;
    }

    canvas.trace-canvas {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }

    .center-line {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 3px;
      transform: translateX(-50%);
      background: rgba(255, 255, 255, 0.18);
      transition: background 0.12s, box-shadow 0.12s;
    }
    .center-line.ok {
      background: var(--gt-accent);
      box-shadow: 0 0 14px var(--gt-accent);
    }

    .scale-ticks {
      position: absolute;
      top: 8px;
      left: 12px;
      right: 12px;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      font-weight: 700;
      color: var(--gt-muted);
      pointer-events: none;
    }
    .scale-ticks .tick-low { color: rgba(255, 184, 77, 0.85); }
    .scale-ticks .tick-center { color: var(--gt-accent); }
    .scale-ticks .tick-high { color: rgba(255, 84, 112, 0.85); }

    /* Live Bubble Indicator */
    .pitch-bubble {
      position: absolute;
      top: 46px;
      left: 50%;
      width: 56px;
      height: 56px;
      margin-left: -28px;
      border-radius: 50%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      font-weight: 800;
      font-size: 13px;
      font-variant-numeric: tabular-nums;
      background: var(--gt-elevated);
      border: 2.5px solid var(--gt-border);
      color: var(--gt-muted);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
      will-change: transform;
      transition: background 0.1s, border-color 0.1s, color 0.1s, opacity 0.2s;
    }
    .pitch-bubble.idle { opacity: 0.35; }
    .pitch-bubble.low {
      background: rgba(255, 184, 77, 0.22);
      border-color: var(--gt-low);
      color: var(--gt-low);
    }
    .pitch-bubble.high {
      background: rgba(255, 84, 112, 0.22);
      border-color: var(--gt-high);
      color: var(--gt-high);
    }
    .pitch-bubble.ok {
      background: var(--gt-accent);
      border-color: #ffffff;
      color: #051613;
      box-shadow: 0 0 24px rgba(0, 201, 167, 0.65);
    }

    .lock-bar-wrap {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 4px;
      background: rgba(255, 255, 255, 0.05);
    }
    .lock-bar {
      height: 100%;
      background: var(--gt-accent);
      transition: width 0.06s linear;
    }

    /* Live Mic Level Bar */
    .mic-strip {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 11.5px;
      color: var(--gt-muted);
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
      background: var(--gt-muted);
      opacity: 0.4;
      flex-shrink: 0;
    }
    .live-dot.on {
      background: var(--gt-accent);
      opacity: 1;
      box-shadow: 0 0 8px var(--gt-accent);
      animation: livePulse 1.4s ease-in-out infinite;
    }
    @keyframes livePulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(0.78); opacity: 0.45; }
    }
    .mic-pct {
      min-width: 38px;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .level-track {
      flex: 1;
      height: 6px;
      border-radius: 999px;
      background: var(--gt-bg);
      overflow: hidden;
      border: 1px solid var(--gt-border);
    }
    .level-fill {
      height: 100%;
      background: linear-gradient(90deg, #00c9a7, #ffb84d, #ff5470);
      transition: width 0.05s linear;
    }

    /* Headstock & String Pegs */
    .headstock-card {
      border-radius: 20px;
      background: var(--gt-surface);
      border: 1px solid var(--gt-border);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .headstock-header {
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
      color: var(--gt-muted);
    }

    .headstock-grid {
      display: grid;
      grid-template-columns: 1fr minmax(100px, 160px) 1fr;
      align-items: center;
      gap: 10px;
      padding: 6px 0;
    }

    .peg-col {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .peg-col.left { align-items: flex-end; }
    .peg-col.right { align-items: flex-start; }

    .peg-inline {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
      padding: 8px 0;
    }

    .peg-btn {
      min-width: 78px;
      height: 52px;
      padding: 0 12px;
      border-radius: 999px;
      border: 2px solid var(--gt-border);
      background: var(--gt-elevated);
      color: var(--gt-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      cursor: pointer;
      font-weight: 800;
      font-size: 16px;
      position: relative;
      transition: transform 0.12s, border-color 0.15s, background 0.15s, box-shadow 0.15s;
    }
    .peg-btn:hover {
      border-color: var(--gt-accent);
      transform: translateY(-1px);
    }
    .peg-btn .peg-num {
      font-size: 10.5px;
      font-weight: 700;
      color: var(--gt-muted);
      background: var(--gt-bg);
      width: 20px;
      height: 20px;
      border-radius: 50%;
      display: grid;
      place-items: center;
    }
    .peg-btn .peg-oct {
      font-size: 11px;
      font-weight: 600;
      opacity: 0.7;
    }
    .peg-btn.active {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.16);
      color: #ffffff;
      box-shadow: 0 0 18px rgba(56, 189, 248, 0.28);
    }
    .peg-btn.tuned {
      border-color: var(--gt-accent);
      background: rgba(0, 201, 167, 0.18);
      color: var(--gt-accent);
    }
    .peg-btn.active.tuned {
      background: var(--gt-accent);
      color: #051613;
      box-shadow: 0 0 22px rgba(0, 201, 167, 0.5);
    }
    .peg-btn.active.tuned .peg-num {
      background: rgba(0, 0, 0, 0.25);
      color: #051613;
    }

    .headstock-svg {
      width: 100%;
      max-width: 150px;
      height: auto;
      margin: 0 auto;
      display: block;
    }

    .settings-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border-radius: 14px;
      background: var(--gt-surface);
      border: 1px solid var(--gt-border);
      font-size: 12.5px;
      color: var(--gt-muted);
    }
    .setting-item {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .setting-item input[type="range"] {
      accent-color: var(--gt-accent);
      width: 96px;
    }
    .mic-select {
      height: 30px;
      max-width: 240px;
      border-radius: 8px;
      border: 1px solid var(--gt-border);
      background: var(--gt-elevated);
      color: var(--gt-text);
      font-size: 12px;
      font-weight: 600;
      padding: 0 8px;
      cursor: pointer;
    }
    .active-mic-name {
      max-width: 200px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--gt-text);
      opacity: 0.8;
    }

    @media (max-width: 540px) {
      .headstock-grid {
        grid-template-columns: 1fr 84px 1fr;
        gap: 6px;
      }
      .peg-btn {
        min-width: 68px;
        height: 46px;
        padding: 0 8px;
        font-size: 14.5px;
      }
      .hint-pill {
        font-size: 12.5px;
        padding: 0 12px;
        height: 36px;
      }
      .big-note {
        min-width: 86px;
      }
      .freq-meta {
        min-width: 124px;
      }
    }
  `;

  constructor() {
    super();
    this.tuningId = 'guitar-standard';
    this.a4 = 440;
    this.autoMode = true;
    this.selectedIndex = 0;
    this.listening = false;
    this.chimeEnabled = true;
    this.noiseGate = 0.009;
    this.micError = '';
    this.audioDevices = [];
    this.selectedDeviceId = localStorage.getItem('tc-audio-input-device') || '';
    this.activeMicLabel = '';
    this._onDeviceChange = () => this._enumerateAudioInputs(false);

    this.detectedFreq = 0;
    this.detectedNote = '';
    this.activeStringIdx = -1;
    this.cents = 0;
    this.hasSignal = false;
    this.signalLevel = 0;
    this.inTuneProgress = 0;
    this.tunedStrings = new Set();
    this.justLockedIdx = -1;

    this._audioCtx = null;
    this._toneCtx = null;
    this._stream = null;
    this._analyser = null;
    this._pcmBuf = null;
    this._rafId = 0;
    this._smoother = new PitchSmoother();
    this._lastSignalAt = 0;
    this._inTuneSince = 0;
    this._inTuneStringIdx = -1;
    this._tracePoints = []; // continuous 60fps ring: { norm: number | null, ok: boolean }
    this._frameCount = 0;
  }

  connectedCallback() {
    super.connectedCallback();
    navigator.mediaDevices?.addEventListener?.('devicechange', this._onDeviceChange);
    this._enumerateAudioInputs(false);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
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

  get currentTuning() {
    return TUNINGS.find((t) => t.id === this.tuningId) || TUNINGS[0];
  }

  get currentStrings() {
    return resolveTuningStrings(this.currentTuning, this.a4);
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
      this._enumerateAudioInputs(false);
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC({ latencyHint: 'interactive' });
      if (ctx.state === 'suspended') await ctx.resume();

      const src = ctx.createMediaStreamSource(stream);
      // Bandpass pre-filter: remove rumble (<35Hz) and harsh high-frequency hiss (>1500Hz)
      const hpf = ctx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 35;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 1500;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;

      src.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(analyser);

      this._stream = stream;
      this._audioCtx = ctx;
      this._analyser = analyser;
      this._pcmBuf = new Float32Array(analyser.fftSize);
      this._smoother.reset();
      this._tracePoints = [];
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
    this.inTuneProgress = 0;
    this._inTuneSince = 0;
    this.activeMicLabel = '';
  }

  _tick() {
    if (!this.listening || !this._analyser || !this._audioCtx) return;
    this._rafId = requestAnimationFrame(() => this._tick());
    if (this._audioCtx.state === 'suspended') {
      this._audioCtx.resume().catch(() => {});
    }
    this._frameCount++;

    this._analyser.getFloatTimeDomainData(this._pcmBuf);
    const strings = this.currentStrings;
    const minFreq = strings.length
      ? Math.max(26, Math.min(...strings.map((s) => s.freq)) * 0.55)
      : 28;
    const maxFreq = strings.length
      ? Math.min(1500, Math.max(...strings.map((s) => s.freq)) * 2.1)
      : 1400;

    const res = detectPitchYin(this._pcmBuf, this._audioCtx.sampleRate, {
      minFreq,
      maxFreq,
      minRms: this.noiseGate,
      threshold: 0.15,
    });

    const now = performance.now();
    // Visual mic level (0..100%)
    this.signalLevel = Math.min(100, Math.round((res?.rms || 0) * 900));

    if (res && res.freq > 0) {
      const freq = this._smoother.push(res.freq);
      this._lastSignalAt = now;
      this.hasSignal = true;
      this.detectedFreq = freq;

      const detectedMidi = freqToMidi(freq, this.a4);
      const detectedInfo = midiToNoteLabel(detectedMidi);
      this.detectedNote = detectedInfo.full;

      let targetIdx = -1;
      let cents = 0;

      if (this.currentTuning.layout === 'chromatic' || strings.length === 0) {
        const targetFreq = midiToFreq(detectedInfo.midi, this.a4);
        cents = centsBetween(freq, targetFreq);
      } else if (this.autoMode) {
        const nearest = findNearestString(freq, strings);
        if (nearest) {
          targetIdx = nearest.string.index;
          cents = nearest.cents;
        }
      } else {
        const idx = Math.max(0, Math.min(strings.length - 1, this.selectedIndex));
        targetIdx = idx;
        cents = centsBetween(freq, strings[idx].freq);
      }

      this.activeStringIdx = targetIdx;
      this.cents = cents;

      // Track in-tune stability lock (GuitarTuna chime + green check)
      if (Math.abs(cents) <= IN_TUNE_CENTS) {
        if (this._inTuneStringIdx !== targetIdx || !this._inTuneSince) {
          this._inTuneStringIdx = targetIdx;
          this._inTuneSince = now;
        }
        const held = now - this._inTuneSince;
        this.inTuneProgress = Math.min(1, held / LOCK_HOLD_MS);
        if (held >= LOCK_HOLD_MS && targetIdx >= 0 && !this.tunedStrings.has(targetIdx)) {
          const nextSet = new Set(this.tunedStrings);
          nextSet.add(targetIdx);
          this.tunedStrings = nextSet;
          this.justLockedIdx = targetIdx;
          if (this.chimeEnabled) playInTuneChime(this._getToneCtx());
        }
      } else {
        this._inTuneSince = 0;
        this.inTuneProgress = 0;
      }

      // Push live pitch point continuously every frame
      const norm = Math.max(-1, Math.min(1, cents / 50));
      this._tracePoints.push({ norm, ok: Math.abs(cents) <= IN_TUNE_CENTS });
    } else {
      // Continuously scroll the timeline even during silence (never freezes!)
      this._tracePoints.push({ norm: null, ok: false });
      if (this.hasSignal && now - this._lastSignalAt > SIGNAL_TIMEOUT_MS) {
        this.hasSignal = false;
        this.inTuneProgress = 0;
        this._inTuneSince = 0;
        this._smoother.reset();
      }
    }
    if (this._tracePoints.length > 72) this._tracePoints.shift();

    this._drawTrace();
  }

  _drawTrace() {
    const canvas = this.renderRoot?.querySelector('canvas.trace-canvas');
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

    // Subtle target green band (±4 cents = ±8% of half-width)
    const bandHalf = (IN_TUNE_CENTS / 50) * (w * 0.44);
    ctx.fillStyle = 'rgba(0, 201, 167, 0.08)';
    ctx.fillRect(w / 2 - bandHalf, 0, bandHalf * 2, h);

    // Continuous scrolling time-grid lines so the live stream visibly never pauses
    const startY = 74;
    const maxPts = 72;
    const stepY = (h - startY + 8) / maxPts;
    if (this.listening) {
      const spacing = 18;
      const offset = (this._frameCount * stepY) % spacing;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.lineWidth = 1;
      for (let y = startY + offset; y < h; y += spacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    // Subtle real-time live audio waveform ribbon across the background (shows continuous mic feed)
    if (this.listening && this._pcmBuf) {
      const buf = this._pcmBuf;
      const samples = 128;
      const stride = Math.floor(buf.length / samples);
      const midY = 74;
      ctx.strokeStyle = this.hasSignal
        ? 'rgba(0, 201, 167, 0.16)'
        : 'rgba(139, 148, 158, 0.16)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < samples; i++) {
        const x = (i / (samples - 1)) * w;
        const y = midY + Math.max(-1, Math.min(1, buf[i * stride] * 3.5)) * 22;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Continuously scrolling pitch trail (breaks cleanly across silent frames)
    const pts = this._tracePoints;
    if (pts.length < 2) return;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let i = 1; i < pts.length; i++) {
      const p0 = pts[pts.length - i];
      const p1 = pts[pts.length - 1 - i];
      if (p0.norm === null || p1.norm === null) continue;
      const x0 = w / 2 + p0.norm * (w * 0.44);
      const y0 = startY + (i - 1) * stepY;
      const x1 = w / 2 + p1.norm * (w * 0.44);
      const y1 = startY + i * stepY;
      const alpha = Math.max(0.05, 1 - i / maxPts) * 0.8;
      ctx.strokeStyle = p0.ok
        ? `rgba(0, 201, 167, ${alpha})`
        : p0.norm < 0
          ? `rgba(255, 184, 77, ${alpha})`
          : `rgba(255, 84, 112, ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
  }

  _onSelectTuning(e) {
    this.tuningId = e.target.value;
    this.selectedIndex = 0;
    this.activeStringIdx = -1;
    this.tunedStrings = new Set();
    this._tracePoints = [];
    this._smoother.reset();
  }

  _onPegClick(s) {
    this.autoMode = false;
    this.selectedIndex = s.index;
    this.activeStringIdx = s.index;
    playPluckedReferenceTone(this._getToneCtx(), s.freq);
  }

  _playCurrentRefTone() {
    const strings = this.currentStrings;
    if (!strings.length) return;
    const idx = this.activeStringIdx >= 0 ? this.activeStringIdx : this.selectedIndex;
    const s = strings[Math.max(0, Math.min(strings.length - 1, idx))];
    if (s) playPluckedReferenceTone(this._getToneCtx(), s.freq);
  }

  _computeHint(targetString) {
    if (!this.listening) {
      return { state: 'idle', text: 'Tap "Start Tuner" and pluck any string' };
    }
    if (!this.hasSignal) {
      const targetName = targetString ? ` (${targetString.note})` : '';
      return { state: 'idle', text: `Listening… pluck a string${targetName}` };
    }
    const c = this.cents;
    const absC = Math.abs(c);
    if (absC <= IN_TUNE_CENTS) {
      return { state: 'ok', text: '✓ IN TUNE!' };
    }
    if (c < -45) {
      const extra = targetString && this.detectedNote && this.detectedNote !== targetString.note
        ? ` · hearing ${this.detectedNote}`
        : '';
      return { state: 'low', text: `▲▲ WAY TOO LOW — Tighten string${extra}` };
    }
    if (c < 0) {
      return { state: 'low', text: `▲ TOO LOW — Tighten string (${Math.round(c)}¢)` };
    }
    if (c > 45) {
      const extra = targetString && this.detectedNote && this.detectedNote !== targetString.note
        ? ` · hearing ${this.detectedNote}`
        : '';
      return { state: 'high', text: `▼▼ WAY TOO HIGH — Loosen string${extra}` };
    }
    return { state: 'high', text: `▼ TOO HIGH — Loosen string (+${Math.round(c)}¢)` };
  }

  _renderHeadstock(strings, activeIdx) {
    const layout = this.currentTuning.layout;
    if (layout === 'chromatic') {
      return html`
        <div class="headstock-card">
          <div class="headstock-header">
            <span class="section-label">Chromatic Mode — Any Note (C1–C7)</span>
            <span class="title-sub">Auto-detects any musical pitch</span>
          </div>
        </div>
      `;
    }

    const renderPeg = (s) => {
      const isActive = activeIdx === s.index;
      const isTuned = this.tunedStrings.has(s.index);
      return html`
        <button class="peg-btn ${isActive ? 'active' : ''} ${isTuned ? 'tuned' : ''}"
                title="Lock to string ${s.stringNumber} (${s.note} · ${s.freq.toFixed(1)} Hz) &amp; play reference tone"
                @click=${() => this._onPegClick(s)}>
          <span class="peg-num">${isTuned ? '✓' : s.stringNumber}</span>
          <span>${s.label}<span class="peg-oct">${s.octave}</span></span>
        </button>
      `;
    };

    const allTuned = strings.length > 0 && this.tunedStrings.size >= strings.length;

    // Split pegs into left/right headstock columns for 3x3, 4x3, 2x2, 3x2
    let body;
    if (layout === 'inline') {
      body = html`<div class="peg-inline">${strings.map(renderPeg)}</div>`;
    } else {
      const leftCount = layout === '4x3' ? 4 : layout === '2x2' ? 2 : 3;
      // On a real guitar headstock, lowest strings are on the left from bottom (E2) up to top (D3),
      // and treble strings on the right from top (G3) down to bottom (E4)!
      const leftStrings = strings.slice(0, leftCount).reverse();
      const rightStrings = strings.slice(leftCount);

      body = html`
        <div class="headstock-grid">
          <div class="peg-col left">
            ${leftStrings.map(renderPeg)}
          </div>
          <svg class="headstock-svg" viewBox="0 0 120 190" aria-hidden="true">
            <defs>
              <linearGradient id="hsWood" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#2c3548"/>
                <stop offset="100%" stop-color="#19202d"/>
              </linearGradient>
            </defs>
            <path d="M36 188 L38 140 L18 118 L24 14 Q60 4 96 14 L102 118 L82 140 L84 188 Z"
                  fill="url(#hsWood)" stroke="#3c4a66" stroke-width="2.5"/>
            <rect x="37" y="138" width="46" height="8" rx="3" fill="#cfd8e3"/>
            ${strings.map((s, i) => {
              const x = 42 + (strings.length > 1 ? (i / (strings.length - 1)) * 36 : 18);
              const isActive = activeIdx === s.index;
              const isTuned = this.tunedStrings.has(s.index);
              const stroke = isActive
                ? (isTuned ? '#00C9A7' : '#38bdf8')
                : isTuned
                  ? 'rgba(0, 201, 167, 0.7)'
                  : 'rgba(200, 212, 230, 0.35)';
              return html`<line x1=${x} y1="146" x2=${x} y2="190" stroke=${stroke} stroke-width=${isActive ? 2.6 : 1.5} />`;
            })}
            <text x="60" y="78" text-anchor="middle" fill="rgba(255,255,255,0.22)" font-size="11" font-weight="800" letter-spacing="2">TIBI</text>
          </svg>
          <div class="peg-col right">
            ${rightStrings.map(renderPeg)}
          </div>
        </div>
      `;
    }

    return html`
      <div class="headstock-card">
        <div class="headstock-header">
          <span class="section-label">
            ${this.currentTuning.instrument} · ${this.currentTuning.name}
            ${allTuned ? ' — 🎉 All Tuned!' : ''}
          </span>
          <div class="controls-row">
            <button class="btn btn-sm" title="Play reference tone for selected string" @click=${() => this._playCurrentRefTone()}>
              🔊 Play Tone
            </button>
            <button class="btn btn-sm" title="Reset green tuned checkmarks" @click=${() => (this.tunedStrings = new Set())}>
              ↻ Reset
            </button>
          </div>
        </div>
        ${body}
        <div style="text-align:center;font-size:11.5px;color:var(--gt-muted)">
          Tip: Tap any peg to hear its reference tone &amp; lock Manual mode, or keep <strong>Auto</strong> on to detect strings automatically.
        </div>
      </div>
    `;
  }

  render() {
    const strings = this.currentStrings;
    const activeIdx = this.currentTuning.layout === 'chromatic'
      ? -1
      : this.autoMode
        ? this.activeStringIdx
        : Math.max(0, Math.min(strings.length - 1, this.selectedIndex));
    const targetString = activeIdx >= 0 ? strings[activeIdx] : null;
    const hint = this._computeHint(targetString);

    // Compute displayed note & target frequency
    let mainNote = '—';
    let mainOct = '';
    let targetFreqText = '';
    if (targetString) {
      mainNote = targetString.label;
      mainOct = targetString.octave;
      targetFreqText = `Target ${targetString.freq.toFixed(1)} Hz`;
    } else if (this.hasSignal && this.detectedNote) {
      mainNote = this.detectedNote.replace(/-?\d$/, '');
      mainOct = this.detectedNote.match(/-?\d$/)?.[0] || '';
      const midi = Math.round(freqToMidi(this.detectedFreq, this.a4));
      targetFreqText = `Target ${midiToFreq(midi, this.a4).toFixed(1)} Hz`;
    }

    // Map cents (-50..+50) to horizontal pixel percentage (-44%..+44%)
    const clampedNorm = Math.max(-1, Math.min(1, this.cents / 50));
    const offsetPct = this.hasSignal ? clampedNorm * 44 : 0;
    const bubbleLabel = !this.hasSignal
      ? '—'
      : hint.state === 'ok'
        ? '✓'
        : `${this.cents > 0 ? '+' : ''}${Math.round(this.cents)}¢`;

    // Group tunings by instrument for a clean <optgroup> dropdown
    const groups = [];
    for (const t of TUNINGS) {
      let g = groups.find((x) => x.label === t.instrument);
      if (!g) {
        g = { label: t.instrument, items: [] };
        groups.push(g);
      }
      g.items.push(t);
    }

    return html`
      <div class="shell">
        <header class="top-bar">
          <div class="title-wrap">
            <div class="title-icon">🎸</div>
            <div>
              <h1>Guitar Tuner</h1>
              <div class="title-sub">Real-time client-side YIN pitch tuner · zero server</div>
            </div>
          </div>

          <div class="controls-row">
            <select class="tuning-select" aria-label="Select instrument and tuning" .value=${this.tuningId} @change=${this._onSelectTuning}>
              ${groups.map((g) => html`
                <optgroup label=${g.label}>
                  ${g.items.map((t) => html`
                    <option value=${t.id} ?selected=${t.id === this.tuningId}>
                      ${t.instrument}: ${t.name}${t.strings.length ? ` (${t.strings.map((s) => s.replace(/-?\d$/, '')).join(' ')})` : ''}
                    </option>
                  `)}
                </optgroup>
              `)}
            </select>

            ${this.currentTuning.layout !== 'chromatic' ? html`
              <button class="btn btn-toggle ${this.autoMode ? 'active' : ''}"
                      title="Auto-detect which string you pluck vs manual string lock"
                      @click=${() => (this.autoMode = !this.autoMode)}>
                ${this.autoMode ? '⚡ Auto' : '🔒 Manual'}
              </button>
            ` : ''}

            <button class="btn ${this.listening ? 'btn-danger' : 'btn-primary'}" @click=${() => this.toggleListening()}>
              ${this.listening ? '⏹ Stop Mic' : '🎤 Start Tuner'}
            </button>
          </div>
        </header>

        ${this.micError ? html`<div class="error-banner" role="alert">${this.micError}</div>` : ''}

        <section class="tuner-card ${hint.state === 'ok' ? 'in-tune' : ''}">
          <div class="hint-pill ${hint.state}">${hint.text}</div>

          <div class="note-readout">
            <div class="big-note ${hint.state}">
              ${mainNote}<span class="big-oct">${mainOct}</span>
            </div>
            <div class="freq-meta">
              <strong>${this.hasSignal ? `${this.detectedFreq.toFixed(1)} Hz` : '— Hz'}</strong>
              <span>${targetFreqText || `A4 = ${this.a4} Hz`}</span>
              ${this.hasSignal && this.detectedNote && targetString && this.detectedNote !== targetString.note
                ? html`<span class="heard-line">Heard: ${this.detectedNote}</span>`
                : html`<span class="heard-line empty" aria-hidden="true">Heard: —</span>`}
            </div>
          </div>

          <div class="meter-stage">
            <canvas class="trace-canvas"></canvas>
            <div class="scale-ticks">
              <span class="tick-low">◀ TOO LOW (-50¢)</span>
              <span class="tick-center">0¢</span>
              <span class="tick-high">(+50¢) TOO HIGH ▶</span>
            </div>
            <div class="center-line ${hint.state === 'ok' ? 'ok' : ''}"></div>
            <div class="pitch-bubble ${hint.state}"
                 style="left: calc(50% + ${offsetPct.toFixed(2)}%)">
              ${bubbleLabel}
            </div>
            <div class="lock-bar-wrap">
              <div class="lock-bar" style="width:${Math.round(this.inTuneProgress * 100)}%"></div>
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

        ${this._renderHeadstock(strings, activeIdx)}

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
                   @input=${(e) => (this.a4 = Number(e.target.value))} />
          </label>
          <label class="setting-item">
            <span>Noise Gate</span>
            <input type="range" min="0.003" max="0.03" step="0.001" .value=${String(this.noiseGate)}
                   @input=${(e) => (this.noiseGate = Number(e.target.value))} />
          </label>
          <button class="btn btn-sm btn-toggle ${this.chimeEnabled ? 'active' : ''}"
                  @click=${() => (this.chimeEnabled = !this.chimeEnabled)}>
            ${this.chimeEnabled ? '🔔 Chime On' : '🔕 Chime Off'}
          </button>
        </div>
      </div>
    `;
  }
}

customElements.define('tc-guitar-tuner', TcGuitarTuner);
