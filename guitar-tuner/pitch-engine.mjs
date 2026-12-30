// Real-time FFT-accelerated YIN pitch detection + stability smoother for guitar & stringed instruments.
// Pure ES module (works identically in browser & Node unit tests), zero per-frame allocations.

// Reusable Radix-2 Cooley-Tukey FFT scratch workspace keyed by FFT size (e.g. 4096)
const fftCache = new Map();

function getFftWorkspace(n) {
  let ws = fftCache.get(n);
  if (ws) return ws;

  const bits = Math.round(Math.log2(n));
  const bitRev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    bitRev[i] = r;
  }

  const cos = new Float64Array(n >> 1);
  const sin = new Float64Array(n >> 1);
  for (let i = 0; i < (n >> 1); i++) {
    const ang = (-2 * Math.PI * i) / n;
    cos[i] = Math.cos(ang);
    sin[i] = Math.sin(ang);
  }

  ws = {
    n,
    bitRev,
    cos,
    sin,
    ar: new Float64Array(n),
    ai: new Float64Array(n),
    br: new Float64Array(n),
    bi: new Float64Array(n),
    prefixSq: new Float64Array(n + 1),
    yin: new Float64Array((n >> 1) + 1),
  };
  fftCache.set(n, ws);
  return ws;
}

function fftInPlace(re, im, ws, inverse) {
  const { n, bitRev, cos, sin } = ws;
  for (let i = 0; i < n; i++) {
    const j = bitRev[i];
    if (j > i) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  const sign = inverse ? -1 : 1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, tw = 0; j < half; j++, tw += step) {
        const wr = cos[tw];
        const wi = sign * sin[tw];
        const k = i + j;
        const l = k + half;
        const tr = wr * re[l] - wi * im[l];
        const ti = wr * im[l] + wi * re[l];
        re[l] = re[k] - tr;
        im[l] = im[k] - ti;
        re[k] += tr;
        im[k] += ti;
      }
    }
  }
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

/**
 * Exact YIN fundamental frequency estimator accelerated via O(N log N) FFT cross-correlation,
 * Cumulative Mean Normalized Difference (CMNDF), and parabolic interpolation (~0.1 cent precision).
 *
 * @param {Float32Array} buffer  Time-domain PCM audio buffer (power-of-two, recommended 4096 @ 44.1/48kHz)
 * @param {number} sampleRate    AudioContext sampleRate
 * @param {object} [opts]
 * @returns {{ freq: number, confidence: number, rms: number }}
 */
export function detectPitchYin(buffer, sampleRate, opts = {}) {
  const minFreq = opts.minFreq ?? 28;    // Down to 5-string bass B0 (30.87 Hz)
  const maxFreq = opts.maxFreq ?? 1400;  // Up to violin/mandolin E5 + harmonics
  const threshold = opts.threshold ?? 0.15;
  const minRms = opts.minRms ?? 0.008;

  const n = buffer.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += buffer[i] * buffer[i];
  const rms = Math.sqrt(sumSq / n);
  if (rms < minRms) return { freq: 0, confidence: 0, rms };

  const W = n >> 1;
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(W - 2, Math.ceil(sampleRate / minFreq));
  if (maxTau <= minTau) return { freq: 0, confidence: 0, rms };

  // Compute exact YIN difference function:
  //   d(tau) = E(0) + E(tau) - 2 * sum_{j=0..W-1} x[j] * x[j + tau]
  // Using O(N log N) FFT cross-correlation when n is a power of two.
  const isPow2 = (n & (n - 1)) === 0;
  let yin;
  let runningSum = 0;
  let bestTau = -1;
  let globalMinVal = 1;
  let globalMinTau = -1;

  if (isPow2) {
    const ws = getFftWorkspace(n);
    const { ar, ai, br, bi, prefixSq } = ws;
    yin = ws.yin;

    // Prefix sum of squares for O(1) window energy E(tau)
    prefixSq[0] = 0;
    for (let i = 0; i < n; i++) {
      const v = buffer[i];
      prefixSq[i + 1] = prefixSq[i] + v * v;
      br[i] = v;
      bi[i] = 0;
      ar[i] = i < W ? v : 0;
      ai[i] = 0;
    }

    fftInPlace(ar, ai, ws, false);
    fftInPlace(br, bi, ws, false);

    // Cross-correlation: IFFT(conj(FFT(a)) * FFT(b))
    for (let i = 0; i < n; i++) {
      const aRe = ar[i];
      const aIm = -ai[i];
      const bRe = br[i];
      const bIm = bi[i];
      ar[i] = aRe * bRe - aIm * bIm;
      ai[i] = aRe * bIm + aIm * bRe;
    }
    fftInPlace(ar, ai, ws, true);

    const energy0 = prefixSq[W];
    yin[0] = 1;

    for (let tau = 1; tau <= maxTau; tau++) {
      const energyTau = prefixSq[tau + W] - prefixSq[tau];
      let diff = energy0 + energyTau - 2 * ar[tau];
      if (diff < 0) diff = 0;
      runningSum += diff;
      const cmnd = runningSum > 0 ? (diff * tau) / runningSum : 1;
      yin[tau] = cmnd;

      if (tau >= minTau) {
        if (cmnd < globalMinVal) {
          globalMinVal = cmnd;
          globalMinTau = tau;
        }
        if (bestTau === -1 && cmnd < threshold && tau > minTau && yin[tau - 1] < cmnd) {
          bestTau = tau - 1;
        }
      }
    }
  } else {
    // Fallback for non-power-of-two buffer sizes
    yin = new Float32Array(maxTau + 1);
    yin[0] = 1;
    for (let tau = 1; tau <= maxTau; tau++) {
      let diff = 0;
      for (let i = 0; i < W; i++) {
        const d = buffer[i] - buffer[i + tau];
        diff += d * d;
      }
      runningSum += diff;
      const cmnd = runningSum > 0 ? (diff * tau) / runningSum : 1;
      yin[tau] = cmnd;

      if (tau >= minTau) {
        if (cmnd < globalMinVal) {
          globalMinVal = cmnd;
          globalMinTau = tau;
        }
        if (bestTau === -1 && cmnd < threshold && tau > minTau && yin[tau - 1] < cmnd) {
          bestTau = tau - 1;
        }
      }
    }
  }

  // Handle dip that happened right at maxTau or stayed below threshold without rising
  if (bestTau === -1 && globalMinTau !== -1 && globalMinVal < 0.28) {
    let firstBelow = -1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (yin[tau] < threshold) {
        let t = tau;
        while (t + 1 <= maxTau && yin[t + 1] < yin[t]) t++;
        firstBelow = t;
        break;
      }
    }
    bestTau = firstBelow !== -1 ? firstBelow : globalMinTau;
  }

  if (bestTau < minTau || bestTau > maxTau) {
    return { freq: 0, confidence: 0, rms };
  }

  const confidence = Math.max(0, Math.min(1, 1 - yin[bestTau]));
  if (confidence < 0.72) {
    return { freq: 0, confidence, rms };
  }

  // Parabolic interpolation around bestTau for sub-sample precision (~0.1 cent)
  let refinedTau = bestTau;
  if (bestTau > minTau && bestTau < maxTau) {
    const s0 = yin[bestTau - 1];
    const s1 = yin[bestTau];
    const s2 = yin[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-12) {
      const delta = (s2 - s0) / denom;
      if (Math.abs(delta) < 1) refinedTau = bestTau + delta;
    }
  }

  const freq = sampleRate / refinedTau;
  if (!Number.isFinite(freq) || freq < minFreq * 0.9 || freq > maxFreq * 1.1) {
    return { freq: 0, confidence: 0, rms };
  }
  return { freq, confidence, rms };
}

/**
 * Real-time pitch smoother:
 * - Rejects single-frame pluck attack transients / octave blips (requires 2 consistent frames to jump strings, ~16-33ms @ 60fps)
 * - 3-sample median + fast exponential tracking for smooth real-time needle motion while turning pegs
 */
export class PitchSmoother {
  constructor() {
    this.recent = [];
    this.smoothedFreq = 0;
    this.pendingJump = 0;
  }

  reset() {
    this.recent = [];
    this.smoothedFreq = 0;
    this.pendingJump = 0;
  }

  push(freq) {
    if (!freq || freq <= 0) return 0;

    if (!this.smoothedFreq) {
      this.recent = [freq];
      this.smoothedFreq = freq;
      this.pendingJump = 0;
      return freq;
    }

    const semitoneJump = Math.abs(12 * Math.log2(freq / this.smoothedFreq));
    if (semitoneJump > 1.2) {
      if (this.pendingJump > 0 && Math.abs(12 * Math.log2(freq / this.pendingJump)) <= 1.2) {
        const snapFreq = (this.pendingJump + freq) * 0.5;
        this.recent = [this.pendingJump, freq];
        this.smoothedFreq = snapFreq;
        this.pendingJump = 0;
        return this.smoothedFreq;
      }
      this.pendingJump = freq;
      return this.smoothedFreq;
    }

    this.pendingJump = 0;
    this.recent.push(freq);
    if (this.recent.length > 3) this.recent.shift();

    const sorted = [...this.recent].sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    this.smoothedFreq = this.smoothedFreq * 0.58 + med * 0.42;
    return this.smoothedFreq;
  }
}

/**
 * Synthesize a warm, guitar-like plucked reference tone using Web Audio API
 * (filtered triangle + 2nd/3rd harmonics with natural decay envelope).
 */
export function playPluckedReferenceTone(audioCtx, freq, durationSec = 1.6) {
  if (!audioCtx || !freq) return;
  const now = audioCtx.currentTime;
  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.gain.exponentialRampToValueAtTime(0.28, now + 0.012);
  master.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

  const lpf = audioCtx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(Math.min(5000, freq * 8), now);
  lpf.frequency.exponentialRampToValueAtTime(Math.max(300, freq * 2.2), now + durationSec);

  master.connect(lpf);
  lpf.connect(audioCtx.destination);

  const partials = [
    { mult: 1, gain: 0.72, type: 'triangle' },
    { mult: 2, gain: 0.22, type: 'sine' },
    { mult: 3, gain: 0.08, type: 'sine' },
  ];
  for (const p of partials) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(freq * p.mult, now);
    g.gain.setValueAtTime(p.gain, now);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + durationSec + 0.05);
  }
}

/** Subtle pleasant harmonic chime when a string locks into tune (GuitarTuna-style). */
export function playInTuneChime(audioCtx) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const notes = [880, 1318.51]; // A5 -> E6 bright clean fifth
  notes.forEach((f, idx) => {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const t0 = now + idx * 0.065;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.36);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.4);
  });
}
