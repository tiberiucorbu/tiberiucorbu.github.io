import {css, html, LitElement, nothing} from 'lit';
import '/website-commons/js/button.js';
import {decodeImageData, drawMatrix, encode, formats, matrixSvg} from '/website-commons/js/gozxing.js';

/**
 * <tc-code-maker mode="codes"> — 1D & 2D barcode generator for the code types the QR studio does not style.
 *
 *  mode="codes": every symbology the code engine (gozxing) can WRITE, drawn live at any size and colour, checked by reading
 *                the picture back, downloaded as PNG or SVG.
 */

// What the user needs to know about each symbology. IDs are gozxing's BarcodeFormat names.
const INFO = {
    QR_CODE: {label: 'QR Code', kind: '2D', example: 'https://example.com', hint: 'Any text or link. (The "QR styles" tab makes halftone and sticker versions.)'},
    DATA_MATRIX: {label: 'Data Matrix', kind: '2D', example: 'ABC-12345', hint: 'Small and dense: parts, electronics, pharma. Any text.'},
    CODE_128: {label: 'Code 128', kind: '1D', example: 'Hello-123', hint: 'Any ASCII text. The usual choice for shipping and logistics.'},
    CODE_39: {label: 'Code 39', kind: '1D', example: 'HELLO-123', hint: 'Capital letters, digits and - . $ / + % space.'},
    CODE_93: {label: 'Code 93', kind: '1D', example: 'HELLO-123', hint: 'Capital letters, digits and - . $ / + % space; denser than Code 39.'},
    CODABAR: {label: 'Codabar', kind: '1D', example: 'A123456A', hint: 'Digits and - $ : / . +, between a start and stop letter A–D (added for you if missing). Libraries, blood banks.'},
    EAN_13: {label: 'EAN-13', kind: '1D', example: '5901234123457', hint: '12 digits (the check digit is added) or 13 with a valid one. Retail products.'},
    EAN_8: {label: 'EAN-8', kind: '1D', example: '96385074', hint: '7 digits (the check digit is added) or 8. Small retail packs.'},
    UPC_A: {label: 'UPC-A', kind: '1D', example: '036000291452', hint: '11 digits (the check digit is added) or 12. North American retail.'},
    UPC_E: {label: 'UPC-E', kind: '1D', example: '01234565', hint: '7 or 8 digits starting with 0 or 1. A compressed UPC-A for small packs.'},
    ITF: {label: 'ITF (Interleaved 2 of 5)', kind: '1D', example: '12345670', hint: 'An even number of digits. Cartons and logistics.'},
    AZTEC: {label: 'Aztec', kind: '2D'},
    RSS_14: {label: 'GS1 DataBar-14', kind: '1D'},
};

const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const clean = (m) => String(m).replace(/^(\w+Exception: )+/, '');

function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export class CodeMaker extends LitElement {
    static properties = {
        mode: {type: String},
        _fmts: {state: true}, format: {state: true}, text: {state: true}, scale: {state: true}, margin: {state: true}, barHeight: {state: true},
        fg: {state: true}, bg: {state: true}, showText: {state: true}, error: {state: true}, readback: {state: true}, copied: {state: true},
    };

    static styles = css`
        :host { display: block; width: 100%; box-sizing: border-box; }
        * { box-sizing: border-box; }
        .container { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr); gap: 1.5rem; background: var(--tc-bg-surface, #1e1e1e); padding: 1.5rem; border-radius: var(--tc-radius, 8px); border: 1px solid var(--tc-border, #333); }
        @media (max-width: 900px) { .container { grid-template-columns: minmax(0, 1fr); padding: .875rem; gap: 1.25rem; } }
        .panel { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
        .form-group { display: flex; flex-direction: column; gap: .4rem; min-width: 0; }
        label { font-size: .82rem; color: var(--tc-text-muted, #999); font-weight: 500; }
        input, textarea, select { width: 100%; background: #111; color: white; border: 1px solid #333; padding: 8px 10px; border-radius: 6px; font-size: .875rem; }
        input:focus, textarea:focus, select:focus { outline: none; border-color: var(--tc-accent, #cc52ff); }
        input[type="range"] { padding: 0; accent-color: var(--tc-accent, #cc52ff); }
        input[type="color"] { padding: 2px 4px; height: 36px; cursor: pointer; }
        input[type="checkbox"] { width: auto; }
        textarea { resize: vertical; min-height: 60px; }
        .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .slider-row { display: grid; grid-template-columns: 90px 1fr 46px; align-items: center; gap: 8px; font-size: .8rem; }
        .slider-row output { text-align: right; color: var(--tc-accent, #cc52ff); font-weight: 600; font-variant-numeric: tabular-nums; }
        .hint { font-size: .8rem; color: var(--tc-text-muted, #999); margin: 0; line-height: 1.4; }
        .warn { font-size: .8rem; color: #e6c15c; background: #2a2616; border: 1px solid #4a4020; border-radius: 6px; padding: 6px 9px; margin: 0; }
        .error { font-size: .85rem; color: #ff6b6b; margin: 0; }
        .ok { font-size: .82rem; color: #6fd69a; margin: 0; }
        .preview { display: flex; flex-direction: column; align-items: center; gap: .75rem; min-width: 0; }
        .stage { width: 100%; background: repeating-conic-gradient(#222 0 25%, #1a1a1a 0 50%) 0 0 / 16px 16px; border-radius: 8px; padding: 14px; display: flex; justify-content: center; align-items: center; min-height: 160px; overflow: auto; }
        canvas, img.oid { max-width: 100%; height: auto; image-rendering: pixelated; background: #fff; display: block; }
        .actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
        code { background: #111; border: 1px solid #333; border-radius: 4px; padding: 0 4px; }
    `;

    constructor() {
        super();
        this.mode = 'codes';
        this._fmts = []; this.format = 'CODE_128'; this.text = INFO.CODE_128.example; this.scale = 6; this.margin = 10; this.barHeight = 40;
        this.fg = '#000000'; this.bg = '#ffffff'; this.showText = true; this.error = ''; this.readback = null; this.copied = '';
    }

    async connectedCallback() {
        super.connectedCallback();
        try { this._fmts = (await formats()).filter((f) => f.write); } catch (e) { this.error = `The code engine could not start: ${clean(e.message)}`; }
    }

    updated(changed) {
        const relevant = ['mode', 'format', 'text', 'scale', 'margin', 'barHeight', 'fg', 'bg', 'showText', '_fmts'];
        if (relevant.some((k) => changed.has(k))) this._draw();
    }

    // ---------------------------------------------------------------------------------------------------------------- codes -------
    get _isOneD() { return INFO[this.format]?.kind === '1D'; }

    _setFormat(id) {
        const prev = INFO[this.format]?.example;
        this.format = id;
        if (!this.text || this.text === prev) this.text = INFO[id]?.example || '';
        this.margin = INFO[id]?.kind === '1D' ? Math.max(10, this.margin) : Math.min(this.margin, 4) || 4;
    }

    _opts() {
        return {scale: this.scale, margin: this.margin, barHeight: this.barHeight, fg: this.fg, bg: this.bg, label: this._isOneD && this.showText ? this.text : ''};
    }

    async _draw() {
        const token = ++this._tok;
        const canvas = this.renderRoot.getElementById('cv');
        if (!canvas) return;
        if (!this.text) { this.error = ''; this.readback = null; this._matrix = null; canvas.width = canvas.height = 0; return; }
        try {
            const m = await encode(this.format, this.text);
            if (token !== this._tok) return;
            this._matrix = m; this.error = '';
            drawMatrix(canvas, m, this._opts());
            const g = canvas.getContext('2d');
            const data = g.getImageData(0, 0, canvas.width, canvas.height);
            const hits = await decodeImageData(data.data, canvas.width, canvas.height, {multiscale: true});
            if (token !== this._tok) return;
            this.readback = hits.find((h) => h.format === this.format) || hits[0] || {none: true};
        } catch (e) {
            if (token !== this._tok) return;
            this._matrix = null; this.error = clean(e.message); this.readback = null;
            canvas.width = canvas.height = 0;
        }
    }

    _png() { this.renderRoot.getElementById('cv').toBlob((b) => save(b, `${this.format.toLowerCase()}.png`)); }
    _svg() { if (this._matrix) save(new Blob([matrixSvg(this._matrix, this._opts())], {type: 'image/svg+xml'}), `${this.format.toLowerCase()}.svg`); }
    async _copySvg() {
        if (!this._matrix) return;
        try { await navigator.clipboard.writeText(matrixSvg(this._matrix, this._opts())); this.copied = 'Copied ✓'; } catch { this.copied = 'Copy failed'; }
        setTimeout(() => { this.copied = ''; }, 2000);
    }

    _warnings() {
        const w = [];
        const ratio = contrast(this.fg, this.bg);
        if (lum(this.fg) > lum(this.bg)) w.push('Light bars on a dark background: many scanners only read dark on light.');
        else if (ratio < 4) w.push(`Low contrast (${ratio.toFixed(1)}:1): scanners need about 4:1 or more.`);
        if (this._isOneD && this.margin < 10) w.push('1D codes need a quiet zone of about 10 modules on each side.');
        if (!this._isOneD && this.margin < 4) w.push('2D codes need a quiet zone of about 4 modules.');
        if (this.scale < 3) w.push('Very small modules: only fine for large, high-resolution prints.');
        return w;
    }

    _slider(label, prop, min, max, step = 1, unit = '') {
        return html`<div class="slider-row"><span>${label}</span><input type="range" min=${min} max=${max} step=${step} .value=${String(this[prop])} @input=${(e) => { this[prop] = +e.target.value; }}><output>${this[prop]}${unit}</output></div>`;
    }

    _codes() {
        const info = INFO[this.format] || {};
        const twoD = this._fmts.filter((f) => INFO[f.id]?.kind === '2D'), oneD = this._fmts.filter((f) => INFO[f.id]?.kind === '1D');
        const rb = this.readback;
        return html`
            <div class="container">
                <div class="panel">
                    <div class="form-group">
                        <label for="fmt">Code type</label>
                        <select id="fmt" @change=${(e) => this._setFormat(e.target.value)}>
                            <optgroup label="2D">${twoD.map((f) => html`<option value=${f.id} ?selected=${f.id === this.format}>${INFO[f.id]?.label || f.id}</option>`)}</optgroup>
                            <optgroup label="1D">${oneD.map((f) => html`<option value=${f.id} ?selected=${f.id === this.format}>${INFO[f.id]?.label || f.id}</option>`)}</optgroup>
                        </select>
                        <p class="hint">${info.hint || ''}</p>
                    </div>
                    <div class="form-group">
                        <label for="txt">Content</label>
                        ${this._isOneD
                            ? html`<input id="txt" .value=${this.text} placeholder=${info.example || ''} @input=${(e) => { this.text = e.target.value; }}>`
                            : html`<textarea id="txt" .value=${this.text} placeholder=${info.example || ''} @input=${(e) => { this.text = e.target.value; }}></textarea>`}
                        ${this.error ? html`<p class="error">${this.error}</p>` : nothing}
                    </div>
                    <div class="form-group">
                        ${this._slider('Module size', 'scale', 2, 16, 1, ' px')}
                        ${this._slider('Quiet zone', 'margin', 0, 20, 1, '')}
                        ${this._isOneD ? this._slider('Bar height', 'barHeight', 10, 120, 5, '') : nothing}
                    </div>
                    <div class="row2">
                        <div class="form-group"><label>Bars / modules</label><input type="color" .value=${this.fg} @input=${(e) => { this.fg = e.target.value; }}></div>
                        <div class="form-group"><label>Background</label><input type="color" .value=${this.bg} @input=${(e) => { this.bg = e.target.value; }}></div>
                    </div>
                    ${this._isOneD ? html`<label><input type="checkbox" .checked=${this.showText} @change=${(e) => { this.showText = e.target.checked; }}> Print the text under the bars</label>` : nothing}
                    ${this._warnings().map((w) => html`<p class="warn">${w}</p>`)}
                    <p class="hint">Also readable by the scanner but not writable here: ${['AZTEC', 'RSS_14'].map((id) => INFO[id].label).join(', ')}. Not supported at all in this build: PDF417, MaxiCode, Micro QR, Han Xin, DotCode, postal codes.</p>
                </div>
                <div class="preview">
                    <div class="stage"><canvas id="cv" aria-label="The generated code"></canvas>${!this.text ? html`<span class="hint">Enter some content</span>` : nothing}</div>
                    ${rb?.none ? html`<p class="warn">The picture does not read back. Try bigger modules, more contrast or a larger quiet zone.</p>`
                        : rb ? html`<p class="ok">✔ Reads back as <code>${rb.rawValue}</code> (${INFO[rb.format]?.label || rb.format})</p>` : nothing}
                    <div class="actions">
                        <tc-button variant="primary" ?disabled=${!this._matrix} @click=${this._png}>⬇ PNG</tc-button>
                        <tc-button variant="secondary" ?disabled=${!this._matrix} @click=${this._svg}>⬇ SVG</tc-button>
                        <tc-button variant="ghost" ?disabled=${!this._matrix} @click=${this._copySvg}>${this.copied || 'Copy SVG'}</tc-button>
                    </div>
                </div>
            </div>`;
    }

    render() {
        return this._codes();
    }
}

customElements.get('tc-code-maker') || customElements.define('tc-code-maker', CodeMaker);
