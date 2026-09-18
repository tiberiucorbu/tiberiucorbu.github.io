/**
 * Tiny WebAudio noise-maker. No assets: every sound is one oscillator or a
 * burst of filtered noise. Created lazily so we never touch the audio context
 * before the first user gesture.
 */
export class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.master = null;
    this._noise = null;
  }

  _wake() {
    if (!this.enabled) return false;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master) this.master.gain.value = this.enabled ? 0.5 : 0;
    return this.enabled;
  }

  _noiseBuffer() {
    if (this._noise) return this._noise;
    const len = this.ctx.sampleRate * 0.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this._noise = buf;
    return buf;
  }

  /** Filtered noise burst — water, steam, impacts. */
  _hiss({ duration = 0.3, from = 2200, to = 400, gain = 0.25, type = 'bandpass', q = 1 }) {
    if (!this._wake()) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, to), t + duration);
    const vol = this.ctx.createGain();
    vol.gain.setValueAtTime(gain, t);
    vol.gain.exponentialRampToValueAtTime(0.0008, t + duration);
    src.connect(filter).connect(vol).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  /** Simple pitched blip. */
  _tone({ from = 440, to = 880, duration = 0.14, gain = 0.16, type = 'sine' }) {
    if (!this._wake()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    const vol = this.ctx.createGain();
    vol.gain.setValueAtTime(gain, t);
    vol.gain.exponentialRampToValueAtTime(0.0008, t + duration);
    osc.connect(vol).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  shoot() { this._hiss({ duration: 0.13, from: 1600, to: 620, gain: 0.13, q: 2 }); }
  extinguish() { this._hiss({ duration: 0.55, from: 5200, to: 300, gain: 0.3, q: 0.7 }); }
  pickup() { this._tone({ from: 620, to: 1320, duration: 0.16, gain: 0.14, type: 'triangle' }); }
  spill() { this._tone({ from: 900, to: 420, duration: 0.09, gain: 0.05, type: 'sine' }); }
  dry() { this._tone({ from: 220, to: 130, duration: 0.1, gain: 0.08, type: 'square' }); }
  hurt() {
    this._tone({ from: 200, to: 60, duration: 0.4, gain: 0.22, type: 'sawtooth' });
    this._hiss({ duration: 0.5, from: 900, to: 120, gain: 0.22, q: 0.6 });
  }
  levelUp() { this._tone({ from: 440, to: 1200, duration: 0.4, gain: 0.13, type: 'triangle' }); }
  gameOver() { this._tone({ from: 320, to: 40, duration: 1.2, gain: 0.24, type: 'sawtooth' }); }
}
