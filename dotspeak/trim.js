import {css, html, LitElement, nothing} from 'lit';
import {decodePen, encodeWav, PEN_RATE} from './audio.js';
import {stopPlayback} from './playback.js';

/**
 * <tc-dotspeak-trim .bytes=<any browser-playable audio>> — cut a sound's start and end.
 * Drag the two handles on the waveform (or type the times), preview the selection, apply.
 * Events: `trim-apply` {wav: Uint8Array}  (mono, 22.05 kHz, 16-bit, 5 ms fades, nothing else changed)
 *         `trim-close`
 */
export class DotspeakTrim extends LitElement {
    static properties = {
        bytes: {type: Object}, title: {type: String},
        _pcm: {state: true}, _a: {state: true}, _b: {state: true}, _err: {state: true}, _playing: {state: true},
    };

    static styles = css`
        :host { display: block; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        .box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        h2 { margin: 0 0 10px; font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        canvas { width: 100%; height: 120px; display: block; background: var(--surface2); border-radius: 8px; touch-action: none; cursor: ew-resize; }
        .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
        label.f { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--muted); }
        input { font: inherit; width: 100px; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 5px 8px; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 6px 12px; }
        button.primary { background: var(--accent); color: #002; }
        button:disabled { opacity: .4; cursor: default; }
        .muted { font-size: 12.5px; color: var(--muted); }
        .error { color: #ff6b6b; font-size: 13px; }
    `;

    constructor() {
        super();
        this._pcm = null; this._a = 0; this._b = 0; this._err = ''; this._playing = false;
    }

    async updated(changed) {
        if (changed.has('bytes') && this.bytes) await this._load();
        if (this._pcm) this._draw();
    }

    async _load() {
        this._err = ''; this._pcm = null;
        try {
            const b = this.bytes;
            const pcm = await decodePen(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
            this._pcm = pcm; this._a = 0; this._b = pcm.length / PEN_RATE;
        } catch (e) {
            this._err = `Cannot read this sound: ${e.message}`;
        }
    }

    get _dur() { return this._pcm ? this._pcm.length / PEN_RATE : 0; }

    _draw() {
        const c = this.renderRoot.querySelector('canvas');
        if (!c) return;
        const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
        const g = c.getContext('2d');
        g.clearRect(0, 0, w, h);
        const x = this._pcm, step = x.length / w;
        g.fillStyle = '#00C9A7';
        for (let px = 0; px < w; px++) {
            let lo = 0, hi = 0;
            for (let i = Math.floor(px * step), e = Math.min(x.length, Math.floor((px + 1) * step) + 1); i < e; i++) { if (x[i] < lo) lo = x[i]; if (x[i] > hi) hi = x[i]; }
            g.fillRect(px, h / 2 - hi * h / 2, 1, Math.max(1, (hi - lo) * h / 2));
        }
        const xa = (this._a / this._dur) * w, xb = (this._b / this._dur) * w;
        g.fillStyle = 'rgba(0,0,0,.65)';
        g.fillRect(0, 0, xa, h); g.fillRect(xb, 0, w - xb, h);
        g.fillStyle = '#fff';
        g.fillRect(xa - 1, 0, 2 * devicePixelRatio, h); g.fillRect(xb - 1, 0, 2 * devicePixelRatio, h);
    }

    _pointer(e) {
        const r = e.currentTarget.getBoundingClientRect();
        const t = Math.max(0, Math.min(this._dur, ((e.clientX - r.left) / r.width) * this._dur));
        if (e.type === 'pointerdown') {
            this._drag = Math.abs(t - this._a) <= Math.abs(t - this._b) ? 'a' : 'b';
            e.currentTarget.setPointerCapture(e.pointerId);
        }
        if (!this._drag) return;
        if (this._drag === 'a') this._a = Math.min(t, this._b - 0.05);
        else this._b = Math.max(t, this._a + 0.05);
    }

    _num(which, v) {
        const t = Math.max(0, Math.min(this._dur, parseFloat(v) || 0));
        if (which === 'a') this._a = Math.min(t, this._b - 0.05);
        else this._b = Math.max(t, this._a + 0.05);
    }

    /** Move both handles to just inside the first and last audible sample. */
    _autoCut() {
        const x = this._pcm, thr = 0.02;
        let a = 0, b = x.length - 1;
        while (a < x.length && Math.abs(x[a]) < thr) a++;
        while (b > a && Math.abs(x[b]) < thr) b--;
        if (a >= b) return;
        const pad = 0.04 * PEN_RATE;
        this._a = Math.max(0, a - pad) / PEN_RATE;
        this._b = Math.min(x.length, b + pad) / PEN_RATE;
    }

    _slice() {
        const a = Math.round(this._a * PEN_RATE), b = Math.round(this._b * PEN_RATE);
        const y = Float32Array.from(this._pcm.subarray(a, b));
        const f = Math.min(Math.round(PEN_RATE * 0.005), y.length >> 1);
        for (let i = 0; i < f; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; }
        return y;
    }

    async _preview() {
        stopPlayback(); // one sound at a time, here too
        if (this._src) { this._src.stop(); this._src = null; this._playing = false; return; }
        const y = this._slice();
        this._ac ||= new AudioContext();
        const buf = this._ac.createBuffer(1, y.length, PEN_RATE);
        buf.copyToChannel(y, 0);
        const s = this._ac.createBufferSource();
        s.buffer = buf; s.connect(this._ac.destination);
        s.onended = () => { this._src = null; this._playing = false; };
        this._src = s; this._playing = true;
        s.start();
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._src?.stop();
        this._ac?.close();
    }

    _apply() {
        this._src?.stop();
        this.dispatchEvent(new CustomEvent('trim-apply', {bubbles: true, composed: true, detail: {wav: encodeWav(this._slice(), PEN_RATE)}}));
    }

    render() {
        const changed = this._pcm && (this._a > 0.001 || this._b < this._dur - 0.001);
        return html`<div class="box">
            <h2>Trim ${this.title || 'sound'}</h2>
            ${this._err ? html`<div class="error">${this._err}</div>` : nothing}
            ${this._pcm ? html`
                <canvas @pointerdown=${this._pointer} @pointermove=${this._pointer} @pointerup=${() => { this._drag = null; }}></canvas>
                <div class="row">
                    <label class="f">Start (s)<input type="number" step="0.01" min="0" .value=${this._a.toFixed(2)} @change=${(e) => this._num('a', e.target.value)}></label>
                    <label class="f">End (s)<input type="number" step="0.01" min="0" .value=${this._b.toFixed(2)} @change=${(e) => this._num('b', e.target.value)}></label>
                    <span class="muted">keeps ${(this._b - this._a).toFixed(2)} s of ${this._dur.toFixed(2)} s</span>
                </div>
                <div class="row">
                    <button @click=${this._autoCut}>Cut silence</button>
                    <button @click=${() => { this._a = 0; this._b = this._dur; }}>Reset</button>
                    <button @click=${this._preview}>${this._playing ? '■ Stop' : '▶ Preview'}</button>
                    <button class="primary" ?disabled=${!changed} @click=${this._apply}>Apply</button>
                    <button @click=${() => this.dispatchEvent(new CustomEvent('trim-close', {bubbles: true, composed: true}))}>Cancel</button>
                </div>
                <p class="muted">The result is saved as a 22.05 kHz mono WAV, the format the pen plays. Every code that uses this sound changes with it.</p>`
                : (this._err ? nothing : html`<div class="muted">Loading…</div>`)}
        </div>`;
    }
}

if (!customElements.get('tc-dotspeak-trim')) customElements.define('tc-dotspeak-trim', DotspeakTrim);
