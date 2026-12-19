import { css, html, LitElement, nothing } from 'lit';
import qrcode from 'qrcode-generator';
import '/website-commons/js/button.js';
import '/website-commons/js/sticker-manager.js';
import '/components/copy-button/copy-button.js';
import { GozxingBarcodeDetector } from '/website-commons/js/gozxing.js';
import '/components/code-maker/code-maker.js';
import { drawStickerPlate, generateHalftoneQR, midToneFraction, renderTextArtCanvas, roundedRect } from './halftone-qr.js';

export class QRStickerGenerator extends LitElement {
    static properties = {
        bgMode: { type: String }, // 'solid' | 'transparent' | 'picture' (picture: classic mode only)
        bgImage: { state: true },
        bgFileName: { type: String },
        bgStrength: { type: Number },
        bgPlate: { type: Boolean },
        bgFrame: { type: Number },
        moduleStyle: { type: String }, // 'square' | 'rounded' | 'dots' (classic mode)
        quietModules: { type: Number },
        stickerSize: { type: Number },
        stickerPlate: { type: String }, // 'none' | 'circle' | 'square'
        family: { type: String }, // 'qr' (styled QR, this studio) | 'codes' (other 1D/2D codes) | 'oid' (OID dot codes)
        renderMode: { type: String }, // 'halftone' | 'sticker'
        currentType: { type: String },
        qrColor: { type: String },
        lightColor: { type: String },
        loading: { type: Boolean },
        stickerImage: { state: true },
        halftoneImage: { state: true },
        halftoneFileName: { type: String },
        isGrayscale: { type: Boolean },
        scanResult: { type: String },
        scanStatus: { type: String }, // 'ok' | 'bad' | ''
        scanning: { type: Boolean },
        formData: { type: Object },
        errorCorrectionLevel: { type: String },
        // Halftone specific
        ditherMode: { type: String },
        subGrid: { type: String },
        minVersion: { type: Number },
        protectMode: { type: String },
        maskFit: { type: Boolean },
        focusX: { type: Number },
        focusY: { type: Number },
        blackPoint: { type: Number },
        whitePoint: { type: Number },
        gamma: { type: Number },
        detail: { type: Number },
        autoLevels: { type: Boolean },
        contrast: { type: Number },
        brightness: { type: Number },
        zoom: { type: Number },
        invert: { type: Boolean },
        halftoneStats: { type: Object },
        _copyStatus: { state: true },
        // Text Art specific
        artSource: { type: String }, // 'image' | 'text'
        artText: { type: String },
        artFont: { type: String },
        artInvert: { type: Boolean }
    };

    static styles = css`
        :host {
            display: block;
            width: 100%;
            max-width: 100%;
            box-sizing: border-box;
            overflow-x: hidden;
        }

        * {
            box-sizing: border-box;
        }

        .container {
            display: grid;
            grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
            gap: 1.5rem;
            background: var(--tc-bg-surface, #1e1e1e);
            padding: 1.5rem;
            border-radius: var(--tc-radius, 8px);
            border: 1px solid var(--tc-border, #333);
            width: 100%;
            max-width: 100%;
            box-sizing: border-box;
            overflow: hidden;
        }

        .container > * {
            min-width: 0;
            max-width: 100%;
            box-sizing: border-box;
        }

        @media (max-width: 900px) {
            .container {
                grid-template-columns: minmax(0, 1fr);
                padding: 0.875rem;
                gap: 1.25rem;
            }
        }

        .canvas-wrapper.checker {
            background: repeating-conic-gradient(#d8d8d8 0 25%, #ffffff 0 50%) 0 0 / 20px 20px;
        }

        .mode-bar.three {
            grid-template-columns: 1fr 1fr 1fr;
        }

        .family-bar {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
            margin-bottom: 1rem;
        }

        .mode-bar {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;
            margin-bottom: 0.5rem;
        }

        .tabs-bar {
            display: flex;
            gap: 4px;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            width: 100%;
            max-width: 100%;
            box-sizing: border-box;
            scrollbar-width: none;
            margin-bottom: 0.75rem;
            padding: 0;
            border: none;
            --tc-button-height: 2rem;
        }

        .tabs-bar::-webkit-scrollbar {
            display: none;
        }

        .tabs-bar tc-button {
            flex-shrink: 0;
        }

        .left-panel {
            display: flex;
            flex-direction: column;
            gap: 1rem;
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
        }

        .form-group {
            display: flex;
            flex-direction: column;
            gap: 0.4rem;
            width: 100%;
            min-width: 0;
            box-sizing: border-box;
        }

        label {
            font-size: 0.82rem;
            color: var(--tc-text-muted, #999);
            font-weight: 500;
        }

        input, textarea, select {
            width: 100%;
            max-width: 100%;
            box-sizing: border-box;
            background: #111;
            color: white;
            border: 1px solid #333;
            padding: 8px 10px;
            border-radius: 6px;
            font-size: 0.875rem;
        }

        textarea {
            resize: vertical;
            min-height: 60px;
        }

        input:focus, textarea:focus, select:focus {
            outline: none;
            border-color: var(--tc-accent, #cc52ff);
        }

        input[type="range"] {
            padding: 0;
            cursor: pointer;
            accent-color: var(--tc-accent, #cc52ff);
            width: 100%;
        }

        input[type="color"] {
            padding: 2px 4px;
            height: 36px;
            cursor: pointer;
            width: 100%;
        }

        .color-row {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
            width: 100%;
            box-sizing: border-box;
        }

        .slider-row {
            display: grid;
            grid-template-columns: 75px 1fr 40px;
            align-items: center;
            gap: 8px;
            font-size: 0.8rem;
            width: 100%;
            box-sizing: border-box;
        }

        .slider-row span {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .slider-row output {
            text-align: right;
            color: var(--tc-accent, #cc52ff);
            font-variant-numeric: tabular-nums;
            font-weight: 600;
            font-size: 0.8rem;
        }

        .drop-zone {
            border: 2px dashed #444;
            border-radius: 8px;
            padding: 12px;
            text-align: center;
            cursor: pointer;
            transition: all 0.2s;
            background: #141414;
            color: #aaa;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 6px;
            width: 100%;
            box-sizing: border-box;
        }

        .drop-zone:hover, .drop-zone.over {
            border-color: var(--tc-accent, #cc52ff);
            background: #231b2b;
            color: #fff;
        }

        .drop-thumb {
            max-width: 68px;
            max-height: 68px;
            border-radius: 6px;
            border: 1px solid #444;
            object-fit: cover;
        }

        .drop-actions {
            display: flex;
            gap: 6px;
            flex-wrap: wrap;
            justify-content: flex-start;
            margin-top: 4px;
            width: 100%;
            box-sizing: border-box;
        }

        .stats-grid {
            display: grid;
            grid-template-columns: repeat(2, 1fr);
            gap: 6px;
            margin-top: 4px;
            width: 100%;
            box-sizing: border-box;
        }

        @media (min-width: 600px) and (max-width: 900px) {
            .stats-grid {
                grid-template-columns: repeat(4, 1fr);
            }
        }

        @media (min-width: 1100px) {
            .stats-grid {
                grid-template-columns: repeat(4, 1fr);
            }
        }

        .stat-card {
            background: #141414;
            border: 1px solid #2a2a2a;
            border-radius: 6px;
            padding: 6px 8px;
            text-align: center;
            min-width: 0;
            overflow: hidden;
        }

        .stat-card b {
            display: block;
            font-size: 0.65rem;
            letter-spacing: 0.05em;
            text-transform: uppercase;
            color: #777;
            margin-bottom: 2px;
        }

        .stat-card span {
            font-size: 0.85rem;
            font-weight: 600;
            color: #eee;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            display: block;
        }

        .preview-area {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 1rem;
            width: 100%;
            max-width: 100%;
            min-width: 0;
            box-sizing: border-box;
        }

        @media (min-width: 901px) {
            .preview-area {
                position: sticky;
                top: 1rem;
            }
        }

        .canvas-wrapper {
            position: relative;
            background: white;
            padding: 10px;
            border-radius: 8px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.3);
            width: 100%;
            max-width: 440px;
            box-sizing: border-box;
            display: flex;
            justify-content: center;
            align-items: center;
            overflow: hidden;
            margin: 0 auto;
        }

        canvas {
            max-width: 100%;
            width: 100%;
            height: auto;
            display: block;
            image-rendering: pixelated;
            box-sizing: border-box;
        }

        .grayscale canvas {
            filter: grayscale(1);
        }

        .actions {
            display: flex;
            gap: 8px;
            margin-top: 0.5rem;
            flex-wrap: wrap;
            width: 100%;
            box-sizing: border-box;
        }

        .actions tc-button {
            flex: 1 1 calc(50% - 6px);
            min-width: 105px;
        }

        @media (max-width: 480px) {
            .actions tc-button {
                flex: 1 1 100%;
            }
        }

        .test-panel {
            padding: 0.875rem;
            background: #141414;
            border: 1px solid #2a2a2a;
            border-radius: 8px;
            width: 100%;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            gap: 0.6rem;
            overflow: hidden;
        }

        .scan-badge {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px 8px;
            border-radius: 6px;
            font-size: 0.78rem;
            font-weight: 500;
            white-space: nowrap;
        }

        .scan-badge.ok {
            background: rgba(46, 125, 50, 0.2);
            border: 1px solid #2e7d32;
            color: #81c784;
        }

        .scan-badge.bad {
            background: rgba(198, 40, 40, 0.2);
            border: 1px solid #c62828;
            color: #ef9a9a;
        }

        .scan-video {
            width: 100%;
            height: 180px;
            background: black;
            border-radius: 4px;
            object-fit: cover;
        }

        .result-box {
            padding: 0.6rem 0.8rem;
            background: #1e1e1e;
            border: 1px solid #333;
            border-radius: 4px;
            font-family: var(--tc-font-mono, monospace);
            word-break: break-all;
            overflow-wrap: anywhere;
            display: flex;
            align-items: center;
            gap: 0.5rem;
            font-size: 0.8rem;
            max-width: 100%;
            box-sizing: border-box;
        }

        .attribution {
            font-size: 0.72rem;
            color: #666;
            text-align: center;
            margin-top: 6px;
            line-height: 1.4;
            width: 100%;
        }

        .attribution a {
            color: #888;
            text-decoration: underline;
        }

        .attribution a:hover {
            color: var(--tc-accent, #cc52ff);
        }
    `;

    constructor() {
        super();
        this.family = new URLSearchParams(location.search).get('family') === 'oid' ? 'oid' : new URLSearchParams(location.search).get('family') === 'codes' ? 'codes' : 'qr';
        this.renderMode = 'halftone';
        this.currentType = 'text';
        this.qrColor = '#000000';
        this.lightColor = '#ffffff';
        this.bgMode = 'solid';
        this.bgImage = null;
        this.bgFileName = '';
        this.bgStrength = 0.55;
        this.bgPlate = true;
        this.bgFrame = 0.12;
        this.moduleStyle = 'square';
        this.quietModules = 4;
        this.stickerSize = 0.24;
        this.stickerPlate = 'none';
        this.loading = false;
        this.stickerImage = null;
        this.halftoneImage = null;
        this.halftoneFileName = '';
        this.isGrayscale = false;
        this.scanResult = '';
        this.scanStatus = '';
        this.scanning = false;
        this.errorCorrectionLevel = 'H';
        this.formData = {};

        // Halftone parameters
        this.ditherMode = 'fs';
        this.subGrid = '3,1';
        this.minVersion = 0; // Auto density by default
        this.protectMode = 'finders';
        this.maskFit = true;
        this.focusX = 0.5;
        this.focusY = 0.5;
        this.blackPoint = 0;
        this.whitePoint = 1;
        this.gamma = 1;
        this.detail = 0;
        this.autoLevels = false;
        this.contrast = 1.3;
        this.brightness = 0.0;
        this.zoom = 1.0;
        this.invert = false;
        this.halftoneStats = null;
        this._copyStatus = null;
        this._scanDebounce = null;
        this._verTouched = false;

        // Text Art parameters
        this.artSource = 'image';
        this.artText = 'SCAN';
        this.artFont = 'Impact, -apple-system, sans-serif';
        this.artInvert = false;

        this.FORMATS = {
            text: {
                label: 'Text',
                fields: [{ name: 'text', label: 'Plain Text', type: 'textarea', placeholder: 'Enter text...' }],
                parse: (v) => ({ text: v }),
                generate: (d) => d.text || ''
            },
            url: {
                label: 'URL',
                fields: [{ name: 'url', label: 'URL', type: 'url', placeholder: 'https://...' }],
                parse: (v) => v.startsWith('http') ? { url: v } : null,
                generate: (d) => d.url || ''
            },
            wifi: {
                label: 'WiFi',
                fields: [
                    { name: 'ssid', label: 'Network Name (SSID)', type: 'text', placeholder: 'WiFi Network' },
                    { name: 'password', label: 'Password', type: 'text', placeholder: 'WiFi Password' },
                    { name: 'encryption', label: 'Security', type: 'select', options: ['WPA', 'WEP', 'nopass'] }
                ],
                parse: (v) => {
                    const m = v.match(/WIFI:T:([^;]+);S:([^;]+);P:([^;]+);;/);
                    return m ? { encryption: m[1], ssid: m[2], password: m[3] } : null;
                },
                generate: (d) => d.ssid ? `WIFI:T:${d.encryption || 'WPA'};S:${d.ssid || ''};P:${d.password || ''};;` : ''
            },
            vcard: {
                label: 'Contact',
                fields: [
                    { name: 'firstName', label: 'First Name', type: 'text', placeholder: 'First Name' },
                    { name: 'lastName', label: 'Last Name', type: 'text', placeholder: 'Last Name' },
                    { name: 'phone', label: 'Phone', type: 'tel', placeholder: 'Phone Number' },
                    { name: 'email', label: 'Email', type: 'email', placeholder: 'email@example.com' },
                    { name: 'org', label: 'Organization', type: 'text', placeholder: 'Company' }
                ],
                parse: (v) => v.includes('BEGIN:VCARD') ? { firstName: 'Parsed', lastName: 'Contact' } : null,
                generate: (d) => (d.firstName || d.lastName || d.phone || d.email || d.org)
                    ? `BEGIN:VCARD\nVERSION:3.0\nN:${d.lastName || ''};${d.firstName || ''}\nFN:${d.firstName || ''} ${d.lastName || ''}\nORG:${d.org || ''}\nTEL;TYPE=CELL:${d.phone || ''}\nEMAIL:${d.email || ''}\nEND:VCARD`
                    : ''
            },
            geo: {
                label: 'Maps',
                fields: [
                    { name: 'lat', label: 'Latitude', type: 'number', step: 'any', placeholder: '48.8584' },
                    { name: 'lon', label: 'Longitude', type: 'number', step: 'any', placeholder: '2.2945' }
                ],
                parse: (v) => {
                    const m = v.match(/geo:(-?\d+\.?\d*),(-?\d+\.?\d*)/);
                    return m ? { lat: m[1], lon: m[2] } : null;
                },
                generate: (d) => (d.lat && d.lon) ? `geo:${d.lat},${d.lon}` : ''
            },
            email: {
                label: 'Email',
                fields: [
                    { name: 'address', label: 'Recipient', type: 'email', placeholder: 'recipient@example.com' },
                    { name: 'subject', label: 'Subject', type: 'text', placeholder: 'Subject line' },
                    { name: 'body', label: 'Body', type: 'textarea', placeholder: 'Message body' }
                ],
                parse: (v) => {
                    if (!v.startsWith('mailto:')) return null;
                    const url = new URL(v.replace('mailto:', 'http://example.com/'));
                    return { address: v.split('?')[0].replace('mailto:', ''), subject: url.searchParams.get('subject'), body: url.searchParams.get('body') };
                },
                generate: (d) => d.address ? `mailto:${d.address}?subject=${encodeURIComponent(d.subject || '')}&body=${encodeURIComponent(d.body || '')}` : ''
            },
            sms: {
                label: 'SMS',
                fields: [
                    { name: 'phone', label: 'Phone Number', type: 'tel', placeholder: '+123456789' },
                    { name: 'message', label: 'Message', type: 'textarea', placeholder: 'Text message' }
                ],
                parse: (v) => {
                    const m = v.match(/smsto:([^:]+):(.*)/);
                    return m ? { phone: m[1], message: m[2] } : null;
                },
                generate: (d) => d.phone ? `smsto:${d.phone}:${d.message || ''}` : ''
            },
            whatsapp: {
                label: 'WhatsApp',
                fields: [
                    { name: 'phone', label: 'Phone (with country code)', type: 'tel', placeholder: '49123456789' },
                    { name: 'message', label: 'Message', type: 'textarea', placeholder: 'WhatsApp message' }
                ],
                parse: (v) => {
                    if (!v.includes('wa.me')) return null;
                    const url = new URL(v);
                    return { phone: url.pathname.replace('/', ''), message: url.searchParams.get('text') };
                },
                generate: (d) => d.phone ? `https://wa.me/${(d.phone || '').replace(/[^\d]/g, '')}?text=${encodeURIComponent(d.message || '')}` : ''
            },
            rating: {
                label: 'Rating',
                fields: [
                    { name: 'platform', label: 'Platform', type: 'select', options: ['Google', 'Yelp', 'Trustpilot'] },
                    { name: 'placeId', label: 'Place ID / URL', type: 'text', placeholder: 'Place ID or Review URL' }
                ],
                parse: (v) => null,
                generate: (d) => {
                    if (!d.placeId) return '';
                    if (d.platform === 'Google') return `https://search.google.com/local/writereview?placeid=${d.placeId}`;
                    if (d.platform === 'Yelp') return `https://www.yelp.com/writeareview/biz/${d.placeId}`;
                    return d.placeId;
                }
            }
        };
    }

    connectedCallback() {
        super.connectedCallback();
        this._pasteHandler = (e) => {
            if (this.renderMode !== 'halftone') return;
            const items = e.clipboardData?.items || [];
            for (const item of items) {
                if (item.type.startsWith('image/')) {
                    const file = item.getAsFile();
                    if (file) {
                        this._handleHalftoneFile(file);
                        break;
                    }
                }
            }
        };
        window.addEventListener('paste', this._pasteHandler);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        if (this._pasteHandler) window.removeEventListener('paste', this._pasteHandler);
    }

    firstUpdated() {
        this.updateQR();
    }

    _handleInputChange(e) {
        const { name, value, type, checked } = e.target;
        if (name === 'qrColor') this.qrColor = value;
        else if (name === 'lightColor') this.lightColor = value;
        else if (name === 'isGrayscale') this.isGrayscale = checked;
        else if (name === 'maskFit') this.maskFit = checked;
        else if (name === 'invert') this.invert = checked;
        else if (name === 'ditherMode') this.ditherMode = value;
        else if (name === 'subGrid') this.subGrid = value;
        else if (name === 'protectMode') this.protectMode = value;
        else if (name === 'contrast') this.contrast = parseFloat(value);
        else if (name === 'blackPoint') this.blackPoint = Math.min(parseFloat(value), this.whitePoint - 0.05);
        else if (name === 'whitePoint') this.whitePoint = Math.max(parseFloat(value), this.blackPoint + 0.05);
        else if (name === 'gamma') this.gamma = parseFloat(value);
        else if (name === 'focusX') this.focusX = parseFloat(value);
        else if (name === 'focusY') this.focusY = parseFloat(value);
        else if (name === 'detail') this.detail = parseFloat(value);
        else if (name === 'autoLevels') this.autoLevels = checked;
        else if (name === 'brightness') this.brightness = parseFloat(value);
        else if (name === 'zoom') this.zoom = parseFloat(value);
        else if (name === 'minVersion') {
            this.minVersion = parseInt(value, 10);
            this._verTouched = true;
        }
        else if (name === 'errorCorrectionLevel') {
            const levels = ['L', 'M', 'Q', 'H'];
            this.errorCorrectionLevel = levels[parseInt(value, 10)];
        }
        else if (name === 'moduleStyle') this.moduleStyle = value;
        else if (name === 'quietModules') this.quietModules = parseInt(value, 10);
        else if (name === 'stickerSize') this.stickerSize = parseFloat(value);
        else if (name === 'stickerPlate') this.stickerPlate = value;
        else if (name === 'bgStrength') this.bgStrength = parseFloat(value);
        else if (name === 'bgFrame') this.bgFrame = parseFloat(value);
        else if (name === 'bgPlate') this.bgPlate = checked;
        else if (name === 'artText') this.artText = value;
        else if (name === 'artFont') this.artFont = value;
        else if (name === 'artInvert') this.artInvert = checked;
        else {
            this.formData = { ...this.formData, [name]: type === 'checkbox' ? checked : value };
        }
        this.updateQR();
    }

    _setArtSource(src) {
        this.artSource = src;
        if (src === 'text' && !this._verTouched && this.minVersion < 8) {
            this.minVersion = 8;
        }
        this.updateQR();
    }

    _setArtText(text) {
        this.artText = text;
        this.updateQR();
    }

    /** Presets for the tone range: which part of the picture's tones gets the whole black-to-white range. */
    _setTonePreset(name) {
        const p = { full: [0, 1], highlights: [0.5, 1], shadows: [0, 0.5], mid: [0.25, 0.75] }[name];
        if (!p) return;
        [this.blackPoint, this.whitePoint] = p;
        this.updateQR();
    }

    /** Crop window of the current picture in source pixels: size and the room it has to move. */
    _cropRoom() {
        const img = this.halftoneImage;
        if (!img) return { rx: 0, ry: 0, s: 1 };
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        const s = Math.min(iw, ih) / Math.max(0.1, this.zoom);
        return { rx: Math.max(0, iw - s), ry: Math.max(0, ih - s), s };
    }

    /** Drag the prepared picture to move the crop window: the picture follows the pointer. */
    _panDown(e) {
        if (!this.halftoneImage || this.artSource !== 'image') return;
        const room = this._cropRoom();
        this._pan = { x: e.clientX, y: e.clientY, fx: this.focusX, fy: this.focusY, ...room, box: e.currentTarget.getBoundingClientRect().width };
        e.currentTarget.setPointerCapture(e.pointerId);
    }

    _panMove(e) {
        const p = this._pan;
        if (!p) return;
        const k = p.s / p.box; // source pixels per screen pixel
        const clamp01 = (x) => Math.min(1, Math.max(0, x));
        if (p.rx > 1) this.focusX = clamp01(p.fx - ((e.clientX - p.x) * k) / p.rx);
        if (p.ry > 1) this.focusY = clamp01(p.fy - ((e.clientY - p.y) * k) / p.ry);
        this._panRaf ||= requestAnimationFrame(() => { this._panRaf = 0; this.updateQR(); });
    }

    _panUp() { this._pan = null; }

    _resetTone() {
        this.blackPoint = 0; this.whitePoint = 1; this.gamma = 1; this.detail = 0; this.autoLevels = false;
        this.updateQR();
    }

    /** The prepared picture (after tone, before the dither), small, so changes to the tone sliders can be judged. */
    _drawTonePreview(result) {
        const c = this.shadowRoot.getElementById('tone-canvas');
        if (!c || !result.gray) return;
        const W = result.grayW;
        c.width = W; c.height = W;
        const g = c.getContext('2d');
        const img = g.createImageData(W, W);
        for (let i = 0; i < W * W; i++) {
            const v = Math.round(result.gray[i] * 255);
            img.data[4 * i] = img.data[4 * i + 1] = img.data[4 * i + 2] = v;
            img.data[4 * i + 3] = 255;
        }
        g.putImageData(img, 0, 0);
    }

    _setBgMode(m) {
        this.bgMode = m;
        this.updateQR();
    }

    _handleBgFile(file) {
        if (!file) return;
        const img = new Image();
        img.onload = () => {
            this.bgImage = img;
            this.bgFileName = file.name;
            this.bgMode = 'picture';
            this.updateQR();
        };
        img.src = URL.createObjectURL(file);
    }

    _clearBgImage() {
        this.bgImage = null;
        this.bgFileName = '';
        if (this.bgMode === 'picture') this.bgMode = 'solid';
        this.updateQR();
    }

    /** Size and backing of the centre sticker: only shown when a sticker is actually chosen. */
    _stickerControls() {
        if (!this.stickerImage) return html`<p style="margin:0;font-size:.78rem;color:#888;">No sticker: the code is a plain, complete QR code.</p>`;
        return html`
            <div class="form-group">
                <label>Sticker size: ${Math.round(this.stickerSize * 100)} % of the code</label>
                <input type="range" name="stickerSize" min="0.12" max="0.34" step="0.01" .value=${this.stickerSize} @input=${this._handleInputChange}>
                <label>Sticker backing</label>
                <select name="stickerPlate" @change=${this._handleInputChange}>
                    ${[['none', 'None'], ['circle', 'Round plate'], ['square', 'Rounded square plate']].map(([v, l]) => html`<option value=${v} ?selected=${this.stickerPlate === v}>${l}</option>`)}
                </select>
            </div>`;
    }

    /** Background: paper colour, transparent, and (classic mode only) a picture. */
    _backgroundControls(allowPicture) {
        const mode = !allowPicture && this.bgMode === 'picture' ? 'solid' : this.bgMode;
        const choices = allowPicture ? [['solid', 'Solid'], ['transparent', 'Transparent'], ['picture', 'Picture']] : [['solid', 'Paper colour'], ['transparent', 'Transparent']];
        return html`
            <div class="form-group">
                <label>Background</label>
                <div class="mode-bar ${choices.length === 3 ? 'three' : ''}">
                    ${choices.map(([id, label]) => html`<tc-button variant="${mode === id ? 'primary' : 'secondary'}" @click=${() => this._setBgMode(id)}>${label}</tc-button>`)}
                </div>
                ${mode === 'solid' && allowPicture ? html`
                    <span style="font-size: 0.75rem; color: #888;">Paper colour</span>
                    <input type="color" name="lightColor" .value=${this.lightColor} @input=${this._handleInputChange}>` : ''}
                ${mode === 'transparent' ? html`<p style="margin:0;font-size:.78rem;color:#888;">The PNG has no background: print it on a light surface (a dark one makes the code unreadable).</p>` : ''}
                ${allowPicture && mode === 'picture' ? html`
                    <input type="file" accept="image/*" @change=${(e) => this._handleBgFile(e.target.files[0])}>
                    ${this.bgImage ? html`<span style="font-size:.78rem;color:#888;">${this.bgFileName} · <a href="#" @click=${(e) => { e.preventDefault(); this._clearBgImage(); }}>remove</a></span>` : html`<span style="font-size:.78rem;color:#888;">Choose a picture to put behind the code.</span>`}
                    <label>Picture strength: ${Math.round(this.bgStrength * 100)} % <span style="color:#888">(lower = more washed out, easier to scan)</span></label>
                    <input type="range" name="bgStrength" min="0.15" max="1" step="0.05" .value=${this.bgStrength} @input=${this._handleInputChange}>
                    <label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" name="bgPlate" ?checked=${this.bgPlate} @change=${this._handleInputChange}> Clear plate behind the code (the picture shows around it)</label>
                    ${this.bgPlate ? html`
                        <label>Picture border: ${Math.round(this.bgFrame * 100)} %</label>
                        <input type="range" name="bgFrame" min="0.04" max="0.3" step="0.01" .value=${this.bgFrame} @input=${this._handleInputChange}>` : ''}
                ` : ''}
            </div>`;
    }

    _handleTypeChange(type) {
        this.currentType = type;
        this.updateQR();
    }

    _setRenderMode(mode) {
        this.renderMode = mode;
        this.updateQR();
    }

    _handleHalftoneFile(file) {
        if (!file || !file.type.startsWith('image/')) return;
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            this.halftoneImage = img;
            this.focusX = this.focusY = 0.5;
            this.halftoneFileName = file.name;
            const mid = midToneFraction(img);
            if (mid > 0.30 && !this._verTouched && this.minVersion < 12) {
                this.minVersion = 12;
            }
            this.updateQR();
        };
        img.src = url;
    }

    _loadSampleHalftone() {
        const img = new Image();
        img.onload = () => {
            this.halftoneImage = img;
            this.focusX = this.focusY = 0.5;
            this.halftoneFileName = 'Sample Photo';
            if (!this._verTouched && this.minVersion < 12) {
                this.minVersion = 12;
            }
            this.updateQR();
        };
        img.src = '/qrcode-sticker/demo-halftone.png';
    }

    _clearHalftoneImage() {
        this.focusX = this.focusY = 0.5;
        this.halftoneImage = null;
        this.halftoneFileName = '';
        this.updateQR();
    }

    _useStickerInHalftone() {
        if (this.stickerImage) {
            this.halftoneImage = this.stickerImage;
            this.halftoneFileName = 'Sticker Image';
            this.updateQR();
        }
    }

    _onStickerChange(e) {
        const sticker = e.detail.sticker;
        if (!sticker) {
            this.stickerImage = null;
            this.updateQR();
            return;
        }
        const img = new Image();
        img.onload = () => {
            this.stickerImage = img;
            this.updateQR();
        };
        img.src = sticker.dataUrl;
    }

    async updateQR() {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        if (!canvas) return;
        const qrData = this.FORMATS[this.currentType].generate(this.formData);

        // Empty state: do not generate when input is empty
        if (!qrData || !qrData.trim()) {
            canvas.width = 1024;
            canvas.height = 1024;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = this.lightColor;
            ctx.fillRect(0, 0, 1024, 1024);
            ctx.fillStyle = '#888';
            ctx.font = '36px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('Enter text or URL above to generate QR code', 512, 512);
            this.scanResult = '';
            this.scanStatus = '';
            this.halftoneStats = null;
            this.lastHalftone = null;
            return;
        }

        if (this.renderMode === 'halftone') {
            try {
                let imageSource = this.halftoneImage;
                if (this.artSource === 'text') {
                    imageSource = renderTextArtCanvas(this.artText || 'SCAN', 512, {
                        fontFamily: this.artFont,
                        color: this.artInvert ? '#ffffff' : '#000000',
                        background: this.artInvert ? '#000000' : '#ffffff'
                    });
                }

                const result = generateHalftoneQR({
                    text: qrData,
                    image: imageSource,
                    ecl: this.errorCorrectionLevel,
                    minVersion: this.minVersion,
                    sub: this.subGrid.split(',').map(Number),
                    ditherMode: this.ditherMode,
                    protect: this.protectMode,
                    maskFit: this.maskFit,
                    focusX: this.focusX,
                    focusY: this.focusY,
                    blackPoint: this.blackPoint,
                    whitePoint: this.whitePoint,
                    gamma: this.gamma,
                    detail: this.detail,
                    autoLevels: this.autoLevels,
                    contrast: parseFloat(this.contrast),
                    brightness: parseFloat(this.brightness),
                    zoom: parseFloat(this.zoom),
                    invert: this.invert,
                    quietZone: 4,
                    darkColor: this.qrColor,
                    lightColor: this.lightColor,
                    transparent: this.bgMode === 'transparent'
                });
                this.lastHalftone = result;
                this.halftoneStats = result.stats;
                this._drawTonePreview(result);
                result.drawTo(canvas, 1024, {
                    label: this.formData.label,
                    footer: this.formData.footer,
                    sticker: this.stickerImage,
                    stickerSize: this.stickerSize,
                    stickerPlate: this.stickerPlate
                });
                this._scheduleScanTest();
            } catch (e) {
                console.error('Halftone QR generation error:', e);
            }
            return;
        }

        // Sticker mode (classic)
        const ctx = canvas.getContext('2d');
        try {
            let qr = qrcode(0, this.errorCorrectionLevel || 'H');
            qr.addData(qrData);
            qr.make();

            if (this.stickerImage && qr.getModuleCount() < 37) {
                qr = qrcode(5, this.errorCorrectionLevel || 'H');
                qr.addData(qrData);
                qr.make();
            }

            const moduleCount = qr.getModuleCount();
            const quiet = this.quietModules;
            const size = 1024; // the code itself, quiet zone included
            const hasLabel = !!this.formData.label, hasFooter = !!this.formData.footer;
            const usePicture = this.bgMode === 'picture' && this.bgImage;
            const plate = usePicture && this.bgPlate;
            const frame = plate ? Math.round(size * this.bgFrame) : 0; // picture shown around a clear plate
            const offsetY = hasLabel ? 100 : 0;
            canvas.width = size + 2 * frame;
            canvas.height = size + 2 * frame + (hasLabel ? 120 : 0) + (hasFooter ? 80 : 0);
            const cellSize = size / (moduleCount + 2 * quiet);
            const originX = frame;
            const originY = frame + offsetY;

            // --- background: paper colour, nothing at all, or a (washed) picture with an optional clear plate under the code
            if (this.bgMode === 'transparent') {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            } else {
                ctx.fillStyle = this.lightColor;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                if (usePicture) {
                    const img = this.bgImage;
                    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
                    const k = Math.max(canvas.width / iw, canvas.height / ih); // cover
                    ctx.drawImage(img, (canvas.width - iw * k) / 2, (canvas.height - ih * k) / 2, iw * k, ih * k);
                    ctx.globalAlpha = 1 - this.bgStrength; // wash it toward the paper colour so the code stays readable
                    ctx.fillStyle = this.lightColor;
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.globalAlpha = 1;
                    if (plate) {
                        ctx.fillStyle = this.lightColor;
                        roundedRect(ctx, originX, originY, size, size, Math.round(size * 0.035));
                        ctx.fill();
                    }
                }
            }

            if (hasLabel) {
                ctx.fillStyle = this.qrColor;
                ctx.font = 'bold 60px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(this.formData.label, canvas.width / 2, 80);
            }

            // --- modules
            const stickerMaxArea = size * this.stickerSize;
            const center = size / 2;
            const isFinder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= moduleCount - 7) || (r >= moduleCount - 7 && c < 7);
            ctx.fillStyle = this.qrColor;
            for (let row = 0; row < moduleCount; row++) {
                for (let col = 0; col < moduleCount; col++) {
                    if (!qr.isDark(row, col)) continue;
                    const localX = (quiet + col) * cellSize, localY = (quiet + row) * cellSize;
                    const dist = Math.hypot(localX + cellSize / 2 - center, localY + cellSize / 2 - center);
                    if (this.stickerImage && dist < (stickerMaxArea / 2) + cellSize) continue; // room for the sticker (only when there is one)
                    const px = originX + localX, py = originY + localY;
                    if (this.moduleStyle === 'rounded' && !isFinder(row, col)) { // gentle corners; the finder squares stay square so the code stays easy to find
                        roundedRect(ctx, px, py, Math.ceil(cellSize), Math.ceil(cellSize), cellSize * 0.26);
                        ctx.fill();
                    } else if (this.moduleStyle === 'dots' && !isFinder(row, col)) {
                        ctx.beginPath();
                        ctx.arc(px + cellSize / 2, py + cellSize / 2, cellSize * 0.46, 0, Math.PI * 2);
                        ctx.fill();
                    } else {
                        ctx.fillRect(px, py, Math.ceil(cellSize), Math.ceil(cellSize));
                    }
                }
            }

            // --- sticker, with an optional backing
            if (this.stickerImage) {
                const img = this.stickerImage;
                const aspect = img.width / img.height;
                const dw = aspect > 1 ? stickerMaxArea : stickerMaxArea * aspect;
                const dh = aspect > 1 ? stickerMaxArea / aspect : stickerMaxArea;
                drawStickerPlate(ctx, this.stickerPlate, originX + center, originY + center, dw, dh, this.lightColor);
                ctx.save();
                ctx.shadowColor = 'rgba(0,0,0,0.2)';
                ctx.shadowBlur = 15;
                ctx.drawImage(img, originX + center - dw / 2, originY + center - dh / 2, dw, dh);
                ctx.restore();
            }

            if (hasFooter) {
                ctx.fillStyle = '#666';
                ctx.font = '32px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(this.formData.footer, canvas.width / 2, originY + size + frame + 50);
            }
            this._scheduleScanTest();
        } catch (e) {
            console.error(e);
        }
    }

    _scheduleScanTest() {
        clearTimeout(this._scanDebounce);
        this._scanDebounce = setTimeout(() => this._testScan(true), 350);
    }

    async _detectQR(source) {
        if (this.bgMode === 'transparent') { // see-through pixels are black to a detector: test it the way it will be seen, on paper
            const flat = document.createElement('canvas');
            flat.width = source.width;
            flat.height = source.height;
            const fg = flat.getContext('2d');
            fg.fillStyle = '#ffffff';
            fg.fillRect(0, 0, flat.width, flat.height);
            fg.drawImage(source, 0, 0);
            source = flat;
        }
        if ('BarcodeDetector' in window) {
            try {
                const formats = await BarcodeDetector.getSupportedFormats();
                if (formats.includes('qr_code')) {
                    const detector = new BarcodeDetector({ formats: ['qr_code'] });
                    const results = await detector.detect(source);
                    if (results && results.length > 0) return results.map(r => ({ rawValue: r.rawValue, format: 'qr_code' }));
                }
            } catch (e) { /* fallback */ }
        }
        const gozxing = new GozxingBarcodeDetector({ multiscale: true }); // the studio draws big modules, which the reader prefers smaller
        return await gozxing.detect(source);
    }

    async _testScan(isAuto = false) {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        if (!canvas) return;
        const qrData = this.FORMATS[this.currentType].generate(this.formData);
        if (!qrData || !qrData.trim()) return;

        try {
            const results = await this._detectQR(canvas);
            // The 1D readers sometimes "find" a barcode in a QR code: only a QR hit counts here.
            const qr = (results || []).find((r) => !r.format || /qr/i.test(r.format));
            if (qr) {
                this.scanResult = qr.rawValue;
                this.scanStatus = 'ok';
            } else {
                if (!isAuto) {
                    this.scanResult = results?.length ? 'Read as another code type, not as a QR code' : 'No QR detected in preview';
                }
                this.scanStatus = 'bad';
            }
        } catch (e) {
            if (!isAuto) this.scanResult = 'Scan test error: ' + e.message;
            this.scanStatus = 'bad';
        }
    }

    async _startScanner() {
        this.scanning = true;
        await this.updateComplete;
        const video = this.shadowRoot.getElementById('scan-video');
        if (!video) return;

        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
            video.srcObject = stream;
            await new Promise((resolve) => {
                video.onloadedmetadata = () => video.play().then(resolve);
            });

            const scanLoop = async () => {
                if (!this.scanning) return;
                if (video.videoWidth > 0 && video.videoHeight > 0) {
                    const results = await this._detectQR(video);
                    if (results && results.length > 0) {
                        const val = results[0].rawValue;
                        this._prefill(val);
                        this._stopScanner();
                        return;
                    }
                }
                requestAnimationFrame(scanLoop);
            };
            requestAnimationFrame(scanLoop);
        } catch (e) {
            console.error('Camera scanner failed:', e);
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

    _downloadPNG() {
        const canvas = this.shadowRoot.getElementById('qr-canvas');
        if (!canvas) return;
        const link = document.createElement('a');
        const verStr = this.renderMode === 'halftone' && this.lastHalftone ? `-v${this.lastHalftone.q.version}` : '';
        link.download = `qr-${this.renderMode}${verStr}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
    }

    _downloadSVG() {
        if (!this.lastHalftone) return;
        const svg = this.lastHalftone.svgString({ sticker: this.stickerImage, stickerSize: this.stickerSize, stickerPlate: this.stickerPlate });
        const blob = new Blob([svg], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = `halftone-qr-v${this.lastHalftone.q.version}.svg`;
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    async _copySVG() {
        if (!this.lastHalftone) return;
        try {
            await navigator.clipboard.writeText(this.lastHalftone.svgString({ sticker: this.stickerImage, stickerSize: this.stickerSize, stickerPlate: this.stickerPlate }));
            this._copyStatus = 'Copied SVG ✓';
            setTimeout(() => {
                this._copyStatus = null;
            }, 2000);
        } catch (e) {
            this._copyStatus = 'Copy failed';
            setTimeout(() => {
                this._copyStatus = null;
            }, 2000);
        }
    }

    _setFamily(f) {
        this.family = f;
        const u = new URL(location.href);
        f === 'qr' ? u.searchParams.delete('family') : u.searchParams.set('family', f);
        history.replaceState(null, '', u);
        if (f === 'qr') this.updateComplete.then(() => this.updateQR());
    }

    render() {
        const tabs = [['qr', '🖼️ QR styles'], ['codes', '▦ Other 1D / 2D codes'], ['oid', '⠿ OID dot codes']];
        return html`
            <div class="family-bar">
                ${tabs.map(([id, label]) => html`<tc-button variant="${this.family === id ? 'primary' : 'secondary'}" @click=${() => this._setFamily(id)}>${label}</tc-button>`)}
            </div>
            ${this.family === 'qr' ? this._renderQr() : html`<tc-code-maker .mode=${this.family}></tc-code-maker>`}`;
    }

    _renderQr() {
        const format = this.FORMATS[this.currentType];
        const levels = ['L', 'M', 'Q', 'H'];
        const levelIdx = levels.indexOf(this.errorCorrectionLevel);

        return html`
            <div class="container ${this.isGrayscale ? 'grayscale' : ''}">
                <div class="left-panel">
                    <!-- Design Mode Switcher -->
                    <div class="mode-bar">
                        <tc-button variant="${this.renderMode === 'halftone' ? 'primary' : 'secondary'}"
                                   @click=${() => this._setRenderMode('halftone')}>
                            🖼️ Halftone Dither
                        </tc-button>
                        <tc-button variant="${this.renderMode === 'sticker' ? 'primary' : 'secondary'}"
                                   @click=${() => this._setRenderMode('sticker')}>
                            🏷️ Classic Sticker
                        </tc-button>
                    </div>

                    <!-- Data Type Bar -->
                    <div class="tabs-bar">
                        ${Object.entries(this.FORMATS).map(([key, f]) => html`
                            <tc-button variant="${this.currentType === key ? 'primary' : 'ghost'}"
                                       @click=${() => this._handleTypeChange(key)}>
                                ${f.label}
                            </tc-button>
                        `)}
                        <tc-button variant="secondary" @click=${this._startScanner}>📷 Scan</tc-button>
                    </div>

                    ${this.scanning ? html`
                        <div class="form-group">
                            <video id="scan-video" class="scan-video" playsinline></video>
                            <tc-button variant="danger" @click=${this._stopScanner}>Cancel Scan</tc-button>
                        </div>
                    ` : ''}

                    <!-- Data Inputs -->
                    <div class="form">
                        <div class="form-group">
                            <label>Top Label (Optional Header)</label>
                            <input name="label" .value=${this.formData.label || ''}
                                   @input=${this._handleInputChange} placeholder="e.g. SCAN ME">
                        </div>
                        ${format.fields.map(field => html`
                            <div class="form-group">
                                <label>${field.label}</label>
                                ${field.type === 'textarea' 
                                    ? html`<textarea name="${field.name}" .value=${this.formData[field.name] || ''} placeholder="${field.placeholder || ''}" @input=${this._handleInputChange}></textarea>`
                                    : field.type === 'select'
                                        ? html`<select name="${field.name}" @change=${this._handleInputChange}>
                                            ${field.options.map(opt => html`<option value="${opt}" ?selected=${this.formData[field.name] === opt}>${opt}</option>`)}
                                          </select>`
                                        : html`<input type="${field.type}" name="${field.name}" .value=${this.formData[field.name] || ''} placeholder="${field.placeholder || ''}" step="${field.step || ''}" @input=${this._handleInputChange}>`
                                }
                            </div>
                        `)}
                        <div class="form-group">
                            <label>Footer Note (Optional Text)</label>
                            <input name="footer" .value=${this.formData.footer || ''}
                                   @input=${this._handleInputChange} placeholder="e.g. Free WiFi / Scan for menu">
                        </div>
                    </div>

                    <!-- Halftone Mode Specific Controls -->
                    ${this.renderMode === 'halftone' ? html`
                        <div class="form-group">
                            <label>Center Sticker (Optional Overlay)</label>
                            <tc-sticker-manager allow-none @sticker-change=${this._onStickerChange}></tc-sticker-manager>
                        </div>
                        ${this._stickerControls()}

                        <div class="form-group">
                            <label>Dither Artwork Source</label>
                            <div class="mode-bar">
                                <tc-button variant="${this.artSource === 'image' ? 'primary' : 'secondary'}"
                                           @click=${() => this._setArtSource('image')}>
                                    🖼️ Image / Photo
                                </tc-button>
                                <tc-button variant="${this.artSource === 'text' ? 'primary' : 'secondary'}"
                                           @click=${() => this._setArtSource('text')}>
                                    🔤 Readable Words
                                </tc-button>
                            </div>
                        </div>

                        ${this.artSource === 'text' ? html`
                            <div class="form-group">
                                <label>Embedded Words (Human-Readable)</label>
                                <input type="text" name="artText" .value=${this.artText}
                                       @input=${this._handleInputChange} placeholder="e.g. SCAN, WIFI, PAY, MENU">
                                <div class="drop-actions" style="margin-top: 6px;">
                                    ${['SCAN', 'WIFI', 'PAY', 'MENU', 'HELLO', 'LOVE', 'VIP'].map(w => html`
                                        <tc-button variant="${this.artText === w ? 'primary' : 'secondary'}"
                                                   @click=${() => this._setArtText(w)}>
                                            ${w}
                                        </tc-button>
                                    `)}
                                </div>
                                <div style="font-size: 0.72rem; color: #888; margin-top: 4px;">
                                    Short bold words (2–6 chars) embed directly into QR module patterns, staying readable by human eyes and scannable by cameras.
                                </div>
                            </div>

                            <div class="form-group">
                                <label>Word Typography</label>
                                <select name="artFont" @change=${this._handleInputChange}>
                                    <option value="Impact, -apple-system, sans-serif" ?selected=${this.artFont.includes('Impact')}>Impact (Heavy blocky — Best contrast)</option>
                                    <option value="system-ui, -apple-system, sans-serif" ?selected=${this.artFont.includes('system-ui')}>Modern Sans (Clean bold)</option>
                                    <option value="'Arial Black', Gadget, sans-serif" ?selected=${this.artFont.includes('Arial Black')}>Arial Black (Heavy)</option>
                                    <option value="'Courier New', monospace" ?selected=${this.artFont.includes('Courier')}>Monospace (Retro code)</option>
                                    <option value="Georgia, serif" ?selected=${this.artFont.includes('Georgia')}>Serif (Editorial)</option>
                                </select>
                            </div>

                            <div class="form-group">
                                <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                                    <input type="checkbox" name="artInvert" ?checked=${this.artInvert} @change=${this._handleInputChange}>
                                    Invert Letter Colors (Light text on dark block)
                                </label>
                            </div>
                        ` : html`
                            <div class="form-group">
                                <label>Picture / Artwork (Drop, Paste, or Choose)</label>
                                <input type="file" id="halftone-file-input" accept="image/*" style="display:none"
                                       @change=${(e) => this._handleHalftoneFile(e.target.files[0])}>
                                
                                <div class="drop-zone"
                                     @click=${() => this.shadowRoot.getElementById('halftone-file-input').click()}
                                     @dragover=${(e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
                                     @dragleave=${(e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); }}
                                     @drop=${(e) => {
                                         e.preventDefault();
                                         e.currentTarget.classList.remove('over');
                                         if (e.dataTransfer.files[0]) this._handleHalftoneFile(e.dataTransfer.files[0]);
                                     }}>
                                    ${this.halftoneImage ? html`
                                        <img class="drop-thumb" src="${this.halftoneImage.src}" alt="Halftone preview">
                                    ` : ''}
                                    <div>
                                        <b>${this.halftoneFileName || 'Choose or drop an image'}</b>
                                        <div style="font-size: 0.72rem; color: #888; margin-top: 2px;">
                                            Click, drag & drop, or paste (Ctrl+V) from clipboard
                                        </div>
                                    </div>
                                </div>

                                <div class="drop-actions">
                                    <tc-button variant="secondary" @click=${this._loadSampleHalftone}>Use Sample Photo</tc-button>
                                    ${this.halftoneImage ? html`
                                        <tc-button variant="secondary" @click=${this._clearHalftoneImage}>Clear Photo</tc-button>
                                    ` : ''}
                                    ${this.stickerImage ? html`
                                        <tc-button variant="secondary" @click=${this._useStickerInHalftone}>Use Current Sticker</tc-button>
                                    ` : ''}
                                </div>
                            </div>
                        `}

                        <div class="form-group">
                            <label>Dithering Algorithm</label>
                            <select name="ditherMode" @change=${this._handleInputChange}>
                                <option value="fs" ?selected=${this.ditherMode === 'fs'}>Floyd–Steinberg (Smooth error diffusion / Best for photos)</option>
                                <option value="atkinson" ?selected=${this.ditherMode === 'atkinson'}>Atkinson (High contrast / MacPaint style)</option>
                                <option value="bayer" ?selected=${this.ditherMode === 'bayer'}>Bayer 4×4 (Ordered matrix / Retro crosshatch)</option>
                                <option value="thr" ?selected=${this.ditherMode === 'thr'}>Threshold (Simple 50% high contrast cutoff)</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label>Module Grid Subdivision (Picture Ratio)</label>
                            <select name="subGrid" @change=${this._handleInputChange}>
                                <option value="3,1" ?selected=${this.subGrid === '3,1'}>3×3 Grid · 1×1 Center (89% picture area — Recommended)</option>
                                <option value="4,2" ?selected=${this.subGrid === '4,2'}>4×4 Grid · 2×2 Center (75% picture area — Extra scannable)</option>
                                <option value="5,1" ?selected=${this.subGrid === '5,1'}>5×5 Grid · 1×1 Center (96% picture area — Maximum detail)</option>
                                <option value="5,3" ?selected=${this.subGrid === '5,3'}>5×5 Grid · 3×3 Center (64% picture area — High reliability)</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label>Reference Marks Protection</label>
                            <select name="protectMode" @change=${this._handleInputChange}>
                                <option value="finders" ?selected=${this.protectMode === 'finders'}>Finders only (3 corner eyes solid — Recommended)</option>
                                <option value="all" ?selected=${this.protectMode === 'all'}>All reference marks (Finders, timing, alignment)</option>
                                <option value="none" ?selected=${this.protectMode === 'none'}>None (Full halftone across all marks)</option>
                            </select>
                        </div>

                        <div class="form-group">
                            <label>QR Density / Min Version: ${this.minVersion === 0 ? 'Auto' : `Version ${this.minVersion}`}</label>
                            <div class="slider-row">
                                <span>Density</span>
                                <input type="range" name="minVersion" min="0" max="25" .value=${this.minVersion} @input=${this._handleInputChange}>
                                <output>${this.minVersion === 0 ? 'Auto' : `v${this.minVersion}`}</output>
                            </div>
                            <div style="font-size: 0.72rem; color: #888;">
                                Higher version adds more modules, giving the pattern much finer resolution.
                            </div>
                        </div>

                        <div class="form-group">
                            <label>${this.artSource === 'text' ? 'Pattern & Alignment Adjustments' : 'Image Adjustments'}</label>
                            
                            ${this.artSource === 'image' ? html`
                                <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;">
                                    <div style="flex:none;">
                                        <canvas id="tone-canvas" title="Drag to move the picture inside the frame" style="width:132px;height:132px;image-rendering:pixelated;border:1px solid #333;border-radius:6px;background:#888;display:block;cursor:grab;touch-action:none;"
                                                @pointerdown=${this._panDown} @pointermove=${this._panMove} @pointerup=${this._panUp} @pointercancel=${this._panUp}></canvas>
                                        <span style="font-size:.7rem;color:#888;">Prepared picture · drag it to move</span>
                                    </div>
                                    <div style="flex:1;min-width:170px;display:flex;flex-direction:column;gap:6px;">
                                        <span style="font-size:.78rem;color:#aaa;">Which tones carry the picture?</span>
                                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                                            ${[['full', 'Full range'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['mid', 'Mid-tones']].map(([id, label]) => html`<tc-button variant="secondary" @click=${() => this._setTonePreset(id)}>${label}</tc-button>`)}
                                        </div>
                                        <span style="font-size:.7rem;color:#888;">Highlights: the dark tones are given up and the light ones get the whole range. Shadows: the other way round.</span>
                                    </div>
                                </div>
                                <div class="slider-row">
                                    <span>Black point</span>
                                    <input type="range" name="blackPoint" min="0" max="0.9" step="0.01" .value=${this.blackPoint} @input=${this._handleInputChange}>
                                    <output>${Math.round(this.blackPoint * 100)}%</output>
                                </div>
                                <div class="slider-row">
                                    <span>White point</span>
                                    <input type="range" name="whitePoint" min="0.1" max="1" step="0.01" .value=${this.whitePoint} @input=${this._handleInputChange}>
                                    <output>${Math.round(this.whitePoint * 100)}%</output>
                                </div>
                                <div class="slider-row">
                                    <span>Midtones</span>
                                    <input type="range" name="gamma" min="0.4" max="2.5" step="0.05" .value=${this.gamma} @input=${this._handleInputChange}>
                                    <output>${this.gamma.toFixed(2)}</output>
                                </div>
                                <div class="slider-row">
                                    <span>Detail</span>
                                    <input type="range" name="detail" min="0" max="2" step="0.1" .value=${this.detail} @input=${this._handleInputChange}>
                                    <output>${this.detail.toFixed(1)}</output>
                                </div>
                                <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
                                    <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                                        <input type="checkbox" name="autoLevels" ?checked=${this.autoLevels} @change=${this._handleInputChange}>
                                        Auto levels (stretch to fill the range)
                                    </label>
                                    <a href="#" style="font-size:.78rem;" @click=${(e) => { e.preventDefault(); this._resetTone(); }}>Reset tone</a>
                                </div>
                                <div class="slider-row">
                                    <span>Contrast</span>
                                    <input type="range" name="contrast" min="0.5" max="2.5" step="0.05" .value=${this.contrast} @input=${this._handleInputChange}>
                                    <output>${this.contrast.toFixed(2)}</output>
                                </div>

                                <div class="slider-row">
                                    <span>Brightness</span>
                                    <input type="range" name="brightness" min="-0.5" max="0.5" step="0.05" .value=${this.brightness} @input=${this._handleInputChange}>
                                    <output>${this.brightness > 0 ? '+' : ''}${this.brightness.toFixed(2)}</output>
                                </div>

                                <div class="slider-row">
                                    <span>Zoom</span>
                                    <input type="range" name="zoom" min="1.0" max="3.0" step="0.05" .value=${this.zoom} @input=${this._handleInputChange}>
                                    <output>${this.zoom.toFixed(2)}×</output>
                                </div>
                                ${(() => {
                                    const room = this._cropRoom();
                                    if (!this.halftoneImage) return '';
                                    if (room.rx <= 1 && room.ry <= 1) return html`<div style="font-size:.72rem;color:#888;">This picture is square and fully shown: zoom in to be able to move it.</div>`;
                                    return html`
                                        ${room.rx > 1 ? html`<div class="slider-row">
                                            <span>Position ↔</span>
                                            <input type="range" name="focusX" min="0" max="1" step="0.01" .value=${this.focusX} @input=${this._handleInputChange}>
                                            <output>${Math.round(this.focusX * 100)}%</output>
                                        </div>` : ''}
                                        ${room.ry > 1 ? html`<div class="slider-row">
                                            <span>Position ↕</span>
                                            <input type="range" name="focusY" min="0" max="1" step="0.01" .value=${this.focusY} @input=${this._handleInputChange}>
                                            <output>${Math.round(this.focusY * 100)}%</output>
                                        </div>` : ''}
                                        <div style="font-size:.72rem;color:#888;">For a portrait, move it up (0 % = top edge) so the head stays in the picture. <a href="#" @click=${(e) => { e.preventDefault(); this.focusX = this.focusY = 0.5; this.updateQR(); }}>Centre</a></div>`;
                                })()}
                            ` : ''}

                            <div style="display: flex; gap: 16px; margin-top: 6px; flex-wrap: wrap;">
                                <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                                    <input type="checkbox" name="maskFit" ?checked=${this.maskFit} @change=${this._handleInputChange}>
                                    Optimal Mask Fit
                                </label>
                                ${this.artSource === 'image' ? html`
                                    <label style="display: flex; align-items: center; gap: 6px; cursor: pointer;">
                                        <input type="checkbox" name="invert" ?checked=${this.invert} @change=${this._handleInputChange}>
                                        Invert Image
                                    </label>
                                ` : ''}
                            </div>
                        </div>

                        <div class="form-group">
                            <label>QR Colors</label>
                            <div class="color-row">
                                <div>
                                    <span style="font-size: 0.75rem; color: #888;">Dark / Ink</span>
                                    <input type="color" name="qrColor" .value=${this.qrColor} @input=${this._handleInputChange}>
                                </div>
                                <div>
                                    <span style="font-size: 0.75rem; color: #888;">Light / Paper</span>
                                    <input type="color" name="lightColor" .value=${this.lightColor} @input=${this._handleInputChange}>
                                </div>
                            </div>
                        </div>
                        ${this._backgroundControls(false)}
                    ` : html`
                        <!-- Classic Sticker Controls -->
                        <div class="form-group">
                            <label>Center Sticker (Optional)</label>
                            <tc-sticker-manager allow-none @sticker-change=${this._onStickerChange}></tc-sticker-manager>
                        </div>
                        ${this._stickerControls()}

                        <div class="form-group">
                            <label>QR Color</label>
                            <input type="color" name="qrColor" .value=${this.qrColor} @input=${this._handleInputChange}>
                        </div>

                        <div class="form-group">
                            <label>Module style</label>
                            <select name="moduleStyle" @change=${this._handleInputChange}>
                                ${[['square', 'Square'], ['rounded', 'Rounded'], ['dots', 'Dots (finder squares stay square)']].map(([v, l]) => html`<option value=${v} ?selected=${this.moduleStyle === v}>${l}</option>`)}
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Quiet zone: ${this.quietModules} modules</label>
                            <input type="range" name="quietModules" min="0" max="8" step="1" .value=${this.quietModules} @input=${this._handleInputChange}>
                        </div>
                        ${this._backgroundControls(true)}
                    `}

                    <!-- Error Correction -->
                    <div class="form-group">
                        <label>Error Correction Level: ${this.errorCorrectionLevel} (${[7, 15, 25, 30][levelIdx]}%)</label>
                        <input type="range" name="errorCorrectionLevel" min="0" max="3" .value=${levelIdx} @input=${this._handleInputChange}>
                        <div style="display: flex; justify-content: space-between; font-size: 0.7rem; color: #888; padding: 0 4px;">
                            <span>Low (7%)</span>
                            <span>Medium</span>
                            <span>Quartile</span>
                            <span>High (30%)</span>
                        </div>
                    </div>

                    <div class="form-group">
                        <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                            <input type="checkbox" name="isGrayscale" ?checked=${this.isGrayscale} @change=${this._handleInputChange}>
                            Preview Grayscale (for B&W printers)
                        </label>
                    </div>

                    <div class="actions">
                        <tc-button variant="primary" @click=${this._downloadPNG}>Download PNG</tc-button>
                        ${this.renderMode === 'halftone' ? html`
                            <tc-button variant="secondary" @click=${this._downloadSVG}>Download SVG</tc-button>
                            <tc-button variant="secondary" @click=${this._copySVG}>
                                ${this._copyStatus || 'Copy SVG'}
                            </tc-button>
                        ` : ''}
                    </div>

                    ${this.renderMode === 'halftone' ? html`
                        <div class="attribution">
                            Halftone QR method based on Chu et al. (SIGGRAPH Asia 2013) & Jorge C. Lucero.
                        </div>
                    ` : ''}
                </div>

                <!-- Preview Area -->
                <div class="preview-area">
                    <div class="canvas-wrapper ${this.bgMode === 'transparent' ? 'checker' : ''}">
                        <canvas id="qr-canvas"></canvas>
                    </div>

                    ${this.renderMode === 'halftone' && this.halftoneStats ? html`
                        <div class="stats-grid">
                            <div class="stat-card">
                                <b>QR Size</b>
                                <span>v${this.halftoneStats.version} · ${this.halftoneStats.ecl}</span>
                            </div>
                            <div class="stat-card">
                                <b>Modules</b>
                                <span>${this.halftoneStats.modules} × ${this.halftoneStats.modules}</span>
                            </div>
                            <div class="stat-card">
                                <b>Picture Area</b>
                                <span>${this.halftoneStats.picturePct}%</span>
                            </div>
                            <div class="stat-card">
                                <b>Mask Pattern</b>
                                <span>${this.halftoneStats.mask} ${this.maskFit ? '(fitted)' : ''}</span>
                            </div>
                        </div>
                    ` : ''}

                    <div class="test-panel">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                            <tc-button variant="secondary" @click=${() => this._testScan(false)}>🔍 Test Scan</tc-button>
                            
                            ${this.scanStatus === 'ok' ? html`
                                <span class="scan-badge ok">✓ Scannable</span>
                            ` : this.scanStatus === 'bad' ? html`
                                <span class="scan-badge bad">⚠️ Scanner Struggling</span>
                            ` : ''}
                        </div>

                        ${this.scanResult ? html`
                            <div class="result-box">
                                <span style="flex: 1; min-width: 0;">${this.scanResult}</span>
                                <tc-copy .value=${this.scanResult}>
                                    <tc-button variant="icon" title="Copy result">📋</tc-button>
                                </tc-copy>
                            </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        `;
    }
}

customElements.get('tc-qr-sticker') || customElements.define('tc-qr-sticker', QRStickerGenerator);
