import { css, html, LitElement, nothing } from 'lit';
import qrcode from 'qrcode-generator';
import '/website-commons/js/button.js';
import '/website-commons/js/sticker-manager.js';
import '/components/copy-button/copy-button.js';

/**
 * Wraps the gozxing WASM module to provide a BarcodeDetector-compatible interface.
 */
class GozxingBarcodeDetector {
    #canvas;
    #ctx;

    constructor() {
        this.#canvas = new OffscreenCanvas(1, 1);
        this.#ctx = this.#canvas.getContext('2d', {willReadFrequently: true});
        this.ready = this.#init();
    }

    async #init() {
        if (typeof globalThis.gozxingDecode === 'function') return;
        while (typeof globalThis.Go === 'undefined') {
            await new Promise(r => setTimeout(r, 50));
        }
        const go = new Go();
        const result = await WebAssembly.instantiateStreaming(
            fetch('/shared-assets/wasm/gozxing-binding.wasm?v=2'),
            go.importObject
        );
        go.run(result.instance);
    }

    async detect(source) {
        await this.ready;
        let width, height;
        if (source instanceof ImageBitmap) {
            width = source.width;
            height = source.height;
        } else {
            width = source.width ?? source.videoWidth ?? source.naturalWidth;
            height = source.height ?? source.videoHeight ?? source.naturalHeight;
        }

        if (!width || !height) return [];

        this.#canvas.width = width;
        this.#canvas.height = height;
        this.#ctx.drawImage(source, 0, 0, width, height);
        const imageData = this.#ctx.getImageData(0, 0, width, height);
        const results = globalThis.gozxingDecode(imageData.data, width, height);
        if (!results) return [];
        return Array.from(results).map(r => ({ rawValue: r.rawValue }));
    }
}

export class QRStickerGenerator extends LitElement {
    static properties = {
        currentType: { type: String },
        qrColor: { type: String },
        loading: { type: Boolean },
        stickerImage: { state: true },
        isGrayscale: { type: Boolean },
        scanResult: { type: String },
        scanning: { type: Boolean },
        formData: { type: Object },
        errorCorrectionLevel: { type: String }
    };

    static styles = css`
        :host {
            display: block;
            width: 100%;
        }

        .container {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: var(--tc-space-xl, 2rem);
            background: var(--tc-bg-surface, #1e1e1e);
            padding: var(--tc-space-xl, 2rem);
            border-radius: var(--tc-radius, 8px);
            border: 1px solid var(--tc-border, #333);
        }

        @media (max-width: 900px) {
            .container {
                grid-template-columns: 1fr;
            }
        }

        .tabs {
            display: flex;
            gap: var(--tc-space-sm, 0.5rem);
            overflow-x: auto;
            padding-bottom: var(--tc-space-sm, 0.5rem);
            margin-bottom: var(--tc-space-lg, 1.25rem);
            border-bottom: 1px solid var(--tc-border, #333);
        }

        .tab {
            padding: var(--tc-space-sm, 0.5rem) var(--tc-space-md, 0.75rem);
            background: var(--tc-bg-elevated, #2a2a2a);
            border-radius: 20px;
            cursor: pointer;
            white-space: nowrap;
            font-size: var(--tc-fsize-sm, 0.875rem);
            transition: all 0.2s;
            border: 1px solid transparent;
        }

        .tab:hover {
            border-color: var(--tc-accent, #cc52ff);
        }

        .tab.active {
            background: var(--tc-accent, #cc52ff);
            color: white;
        }

        .left-panel {
            display: flex;
            flex-direction: column;
            gap: var(--tc-space-lg, 1.25rem);
        }

        .form-group {
            display: flex;
            flex-direction: column;
            gap: var(--tc-space-sm, 0.5rem);
        }

        label {
            font-size: var(--tc-fsize-sm, 0.875rem);
            color: var(--tc-text-muted, #999);
        }

        input, textarea, select {
            width: 100%;
            box-sizing: border-box;
            background: #111;
            color: white;
            border: 1px solid #333;
            padding: 8px;
            border-radius: 4px;
        }

        input[type="range"] {
            padding: 0;
            cursor: pointer;
        }

        .preview-area {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: var(--tc-space-lg, 1.25rem);
            position: sticky;
            top: 1rem;
        }

        .canvas-wrapper {
            position: relative;
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.3);
        }

        canvas {
            max-width: 100%;
            height: auto;
            display: block;
        }

        .grayscale canvas {
            filter: grayscale(1);
        }

        .actions {
            display: flex;
            gap: var(--tc-space-md, 0.75rem);
            margin-top: var(--tc-space-md, 0.75rem);
        }

        .test-panel {
            margin-top: 1rem;
            padding: 1rem;
            background: #111;
            border-radius: 8px;
            width: 100%;
            box-sizing: border-box;
        }

        .scan-video {
            width: 100%;
            height: 200px;
            background: black;
            border-radius: 4px;
            object-fit: cover;
        }

        .result-box {
            margin-top: 0.5rem;
            padding: 0.5rem;
            background: #222;
            border-radius: 4px;
            font-family: monospace;
            word-break: break-all;
            display: flex;
            align-items: center;
            gap: 0.5rem;
        }
    `;

    constructor() {
        super();
        this.currentType = 'text';
        this.qrColor = '#000000';
        this.loading = false;
        this.stickerImage = null;
        this.isGrayscale = false;
        this.scanResult = '';
        this.scanning = false;
        this.errorCorrectionLevel = 'H';
        this.formData = {
            label: '',
            footer: ''
        };
        
        this.FORMATS = {
            text: {
                label: 'Text',
                fields: [{ name: 'text', label: 'Plain Text', type: 'textarea' }],
                parse: (v) => ({text: v}),
                generate: (d) => d.text || ' '
            },
            url: {
                label: 'URL',
                fields: [{ name: 'url', label: 'URL', type: 'url', placeholder: 'https://...' }],
                parse: (v) => v.startsWith('http') ? {url: v} : null,
                generate: (d) => d.url || 'https://'
            },
            wifi: {
                label: 'WiFi',
                fields: [
                    { name: 'ssid', label: 'Network Name (SSID)', type: 'text' },
                    { name: 'password', label: 'Password', type: 'text' },
                    { name: 'encryption', label: 'Security', type: 'select', options: ['WPA', 'WEP', 'nopass'] }
                ],
                parse: (v) => {
                    const m = v.match(/WIFI:T:([^;]+);S:([^;]+);P:([^;]+);;/);
                    return m ? {encryption: m[1], ssid: m[2], password: m[3]} : null;
                },
                generate: (d) => `WIFI:T:${d.encryption || 'WPA'};S:${d.ssid || ''};P:${d.password || ''};;`
            },
            vcard: {
                label: 'Contact',
                fields: [
                    { name: 'firstName', label: 'First Name', type: 'text' },
                    { name: 'lastName', label: 'Last Name', type: 'text' },
                    { name: 'phone', label: 'Phone', type: 'tel' },
                    { name: 'email', label: 'Email', type: 'email' },
                    { name: 'org', label: 'Organization', type: 'text' }
                ],
                parse: (v) => v.includes('BEGIN:VCARD') ? {firstName: 'Parsed', lastName: 'Contact'} : null,
                generate: (d) => `BEGIN:VCARD\nVERSION:3.0\nN:${d.lastName || ''};${d.firstName || ''}\nFN:${d.firstName || ''} ${d.lastName || ''}\nORG:${d.org || ''}\nTEL;TYPE=CELL:${d.phone || ''}\nEMAIL:${d.email || ''}\nEND:VCARD`
            },
            geo: {
                label: 'Maps',
                fields: [
                    { name: 'lat', label: 'Latitude', type: 'number', step: 'any', placeholder: '48.8584' },
                    { name: 'lon', label: 'Longitude', type: 'number', step: 'any', placeholder: '2.2945' }
                ],
                parse: (v) => {
                    const m = v.match(/geo:(-?\d+\.?\d*),(-?\d+\.?\d*)/);
                    return m ? {lat: m[1], lon: m[2]} : null;
                },
                generate: (d) => `geo:${d.lat || 0},${d.lon || 0}`
            },
            email: {
                label: 'Email',
                fields: [
                    { name: 'address', label: 'Recipient', type: 'email' },
                    { name: 'subject', label: 'Subject', type: 'text' },
                    { name: 'body', label: 'Body', type: 'textarea' }
                ],
                parse: (v) => {
                    if (!v.startsWith('mailto:')) return null;
                    const url = new URL(v.replace('mailto:', 'http://example.com/'));
                    return { address: v.split('?')[0].replace('mailto:', ''), subject: url.searchParams.get('subject'), body: url.searchParams.get('body') };
                },
                generate: (d) => `mailto:${d.address || ''}?subject=${encodeURIComponent(d.subject || '')}&body=${encodeURIComponent(d.body || '')}`
            },
            sms: {
                label: 'SMS',
                fields: [
                    { name: 'phone', label: 'Phone Number', type: 'tel' },
                    { name: 'message', label: 'Message', type: 'textarea' }
                ],
                parse: (v) => {
                    const m = v.match(/smsto:([^:]+):(.*)/);
                    return m ? {phone: m[1], message: m[2]} : null;
                },
                generate: (d) => `smsto:${d.phone || ''}:${d.message || ''}`
            },
            whatsapp: {
                label: 'WhatsApp',
                fields: [
                    { name: 'phone', label: 'Phone (with country code)', type: 'tel', placeholder: '49123456789' },
                    { name: 'message', label: 'Message', type: 'textarea' }
                ],
                parse: (v) => {
                    if (!v.includes('wa.me')) return null;
                    const url = new URL(v);
                    return { phone: url.pathname.replace('/', ''), message: url.searchParams.get('text') };
                },
                generate: (d) => `https://wa.me/${(d.phone || '').replace(/[^\d]/g, '')}?text=${encodeURIComponent(d.message || '')}`
            },
            rating: {
                label: 'Rating',
                fields: [
                    { name: 'platform', label: 'Platform', type: 'select', options: ['Google', 'Yelp', 'Trustpilot'] },
                    { name: 'placeId', label: 'Place ID / URL', type: 'text', placeholder: 'ChIJN1t_tDeuEmsRUsoyG83VY24' }
                ],
                parse: (v) => null, // Too complex to reverse accurately
                generate: (d) => {
                    if (d.platform === 'Google') return `https://search.google.com/local/writereview?placeid=${d.placeId || ''}`;
                    if (d.platform === 'Yelp') return `https://www.yelp.com/writeareview/biz/${d.placeId || ''}`;
                    return d.placeId || '';
                }
            }
        };
    }

    firstUpdated() {
        this.updateQR();
    }

    _handleInputChange(e) {
        const { name, value, type, checked } = e.target;
        if (name === 'qrColor') this.qrColor = value;
        else if (name === 'isGrayscale') this.isGrayscale = checked;
        else if (name === 'errorCorrectionLevel') {
            const levels = ['L', 'M', 'Q', 'H'];
            this.errorCorrectionLevel = levels[parseInt(value)];
        }
        else this.formData = { ...this.formData, [name]: type === 'checkbox' ? checked : value };
        this.updateQR();
    }

    _handleTypeChange(type) {
        this.currentType = type;
        this.updateQR();
    }

    _onStickerChange(e) {
        const sticker = e.detail.sticker;
        if (!sticker) { this.stickerImage = null; this.updateQR(); return; }
        const img = new Image();
        img.onload = () => { this.stickerImage = img; this.updateQR(); };
        img.src = sticker.dataUrl;
    }

    async updateQR() {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const qrData = this.FORMATS[this.currentType].generate(this.formData);
        
        try {
            // Use auto-versioning (0) to handle any data size
            let qr = qrcode(0, this.errorCorrectionLevel || 'H');
            qr.addData(qrData);
            qr.make();
            
            // If sticker is present, ensure at least version 5 (37 modules) for density
            if (this.stickerImage && qr.getModuleCount() < 37) {
                qr = qrcode(5, this.errorCorrectionLevel || 'H');
                qr.addData(qrData);
                qr.make();
            }
            
            const moduleCount = qr.getModuleCount();
            const size = 1024;
            canvas.width = size;
            canvas.height = size + (this.formData.label ? 120 : 0) + (this.formData.footer ? 80 : 0);
            const cellSize = size / moduleCount;

            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            let offsetY = 0;
            if (this.formData.label) {
                ctx.fillStyle = 'black';
                ctx.font = 'bold 60px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(this.formData.label, size / 2, 80);
                offsetY = 100;
            }

            const stickerMaxArea = size * 0.25; 
            const center = size / 2;
            ctx.fillStyle = this.qrColor;
            for (let row = 0; row < moduleCount; row++) {
                for (let col = 0; col < moduleCount; col++) {
                    if (qr.isDark(row, col)) {
                        const modX = col * cellSize + cellSize / 2;
                        const modY = row * cellSize + cellSize / 2;
                        const dist = Math.sqrt(Math.pow(modX - center, 2) + Math.pow(modY - center, 2));
                        if (this.stickerImage && dist < (stickerMaxArea / 2) + cellSize) continue; 
                        ctx.fillRect(col * cellSize, offsetY + row * cellSize, Math.ceil(cellSize), Math.ceil(cellSize));
                    }
                }
            }

            if (this.stickerImage) {
                const img = this.stickerImage;
                const aspect = img.width / img.height;
                let dw = aspect > 1 ? stickerMaxArea : stickerMaxArea * aspect;
                let dh = aspect > 1 ? stickerMaxArea / aspect : stickerMaxArea;
                ctx.save();
                ctx.shadowColor = 'rgba(0,0,0,0.2)'; ctx.shadowBlur = 15;
                ctx.drawImage(img, center - dw / 2, offsetY + center - dh / 2, dw, dh);
                ctx.restore();
            }

            if (this.formData.footer) {
                ctx.fillStyle = '#666';
                ctx.font = '32px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(this.formData.footer, size / 2, offsetY + size + 50);
            }
        } catch (e) { console.error(e); }
    }

    async _testScan() {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        const detector = new GozxingBarcodeDetector();
        const results = await detector.detect(canvas);
        if (results.length > 0) {
            this.scanResult = results[0].rawValue;
        } else {
            this.scanResult = "No QR detected in preview";
        }
    }

    async _startScanner() {
        this.scanning = true;
        await this.updateComplete;
        const detector = new GozxingBarcodeDetector();
        const video = this.shadowRoot.getElementById('scan-video');
        if (!video) return;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            video.srcObject = stream;
            
            // Wait for video dimensions
            await new Promise((resolve) => {
                video.onloadedmetadata = () => {
                    video.play().then(resolve);
                };
            });

            const scan = async () => {
                if (!this.scanning) return;
                if (video.videoWidth > 0 && video.videoHeight > 0) {
                    const results = await detector.detect(video);
                    if (results.length > 0) {
                        const val = results[0].rawValue;
                        this._prefill(val);
                        this._stopScanner();
                        return;
                    }
                }
                requestAnimationFrame(scan);
            };
            requestAnimationFrame(scan);
        } catch (e) {
            console.error("Scanner failed", e);
            this.scanning = false;
        }
    }

    _stopScanner() {
        this.scanning = false;
        const video = this.shadowRoot.getElementById('scan-video');
        if (video && video.srcObject) {
            video.srcObject.getTracks().forEach(t => t.stop());
            video.srcObject = null;
        }
    }

    _prefill(val) {
        for (const [type, format] of Object.entries(this.FORMATS)) {
            const parsed = format.parse(val);
            if (parsed) {
                this.currentType = type;
                this.formData = { ...this.formData, ...parsed };
                this.updateQR();
                return;
            }
        }
        this.currentType = 'text';
        this.formData = { ...this.formData, text: val };
        this.updateQR();
    }

    _download() {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        const link = document.createElement('a');
        link.download = `qr-sticker.png`;
        link.href = canvas.toDataURL();
        link.click();
    }

    render() {
        const format = this.FORMATS[this.currentType];
        const levels = ['L', 'M', 'Q', 'H'];
        const levelIdx = levels.indexOf(this.errorCorrectionLevel);

        return html`
            <div class="container ${this.isGrayscale ? 'grayscale' : ''}">
                <div class="left-panel">
                    <div class="tabs">
                        ${Object.entries(this.FORMATS).map(([key, f]) => html`
                            <div class="tab ${this.currentType === key ? 'active' : ''}" @click=${() => this._handleTypeChange(key)}>${f.label}</div>
                        `)}
                        <tc-button variant="secondary" @click=${this._startScanner}>📷 Scan to Prefill</tc-button>
                    </div>

                    ${this.scanning ? html`
                        <div class="form-group">
                            <video id="scan-video" class="scan-video" playsinline></video>
                            <tc-button variant="danger" @click=${this._stopScanner}>Cancel Scan</tc-button>
                        </div>
                    ` : ''}

                    <div class="form">
                        <div class="form-group">
                            <label>Top Label (Clear Text)</label>
                            <input name="label" .value=${this.formData.label || ''} @input=${this._handleInputChange} placeholder="e.g. OFFICE PRINTER">
                        </div>
                        ${format.fields.map(field => html`
                            <div class="form-group">
                                <label>${field.label}</label>
                                ${field.type === 'textarea' 
                                    ? html`<textarea name="${field.name}" .value=${this.formData[field.name] || ''} @input=${this._handleInputChange}></textarea>`
                                    : field.type === 'select'
                                        ? html`<select name="${field.name}" @change=${this._handleInputChange}>
                                            ${field.options.map(opt => html`<option value="${opt}" ?selected=${this.formData[field.name] === opt}>${opt}</option>`)}
                                          </select>`
                                        : html`<input type="${field.type}" name="${field.name}" .value=${this.formData[field.name] || ''} placeholder="${field.placeholder || ''}" step="${field.step || ''}" @input=${this._handleInputChange}>`
                                }
                            </div>
                        `)}
                        <div class="form-group">
                            <label>Footer Note</label>
                            <input name="footer" .value=${this.formData.footer || ''} @input=${this._handleInputChange} placeholder="e.g. Scan for support">
                        </div>
                    </div>
                    
                    <div class="form-group">
                        <label>Stickers Library</label>
                        <tc-sticker-manager @sticker-change=${this._onStickerChange}></tc-sticker-manager>
                    </div>

                    <div class="form-group">
                        <label>Error Correction Level: ${this.errorCorrectionLevel} (${[7, 15, 25, 30][levelIdx]}%)</label>
                        <input type="range" name="errorCorrectionLevel" min="0" max="3" .value=${levelIdx} @input=${this._handleInputChange}>
                        <div style="display: flex; justify-content: space-between; font-size: 0.7rem; color: #888; padding: 0 4px;">
                            <span>Low (7%)</span>
                            <span>Medium</span>
                            <span>Quartile</span>
                            <span>High (30%)</span>
                        </div>
                        <div style="font-size: 0.7rem; color: #aaa; margin-top: 4px;">
                            Higher levels allow for larger stickers but increase QR density.
                        </div>
                    </div>

                    <div class="form-group">
                        <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                            <input type="checkbox" name="isGrayscale" ?checked=${this.isGrayscale} @change=${this._handleInputChange}>
                            Preview Grayscale (for B&W printers)
                        </label>
                    </div>

                    <div class="actions">
                        <tc-button variant="primary" @click=${this._download} style="flex: 1;">Download PNG</tc-button>
                    </div>
                </div>

                <div class="preview-area">
                    <div class="canvas-wrapper">
                        <canvas id="qr-canvas"></canvas>
                    </div>
                    
                    <div class="test-panel">
                        <div style="display:flex; gap: 8px; align-items:center">
                            <tc-button variant="secondary" @click=${this._testScan}>🔍 Test Scan Preview</tc-button>
                            ${this.scanResult ? html`
                                <tc-copy .value=${this.scanResult}>
                                    <tc-button variant="icon" title="Copy result">📋</tc-button>
                                </tc-copy>
                            ` : ''}
                        </div>
                        ${this.scanResult ? html`<div class="result-box">${this.scanResult}</div>` : ''}
                    </div>
                </div>
            </div>
        `;
    }
}

customElements.get('tc-qr-sticker') || customElements.define('tc-qr-sticker', QRStickerGenerator);
