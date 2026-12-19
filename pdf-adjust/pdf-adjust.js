import {LitElement, html, css, nothing} from 'lit';
import {PDFDocument, PDFName, StandardFonts, rgb, degrees, decodePDFRawStream} from 'pdf-lib';
import {getMask, findQuad} from 'components/u2net/u2net.js';
import '/website-commons/js/button.js';

/**
 * Illustration pages keep their editable source (a one-page picture-book as JSON, flate-compressed) in a stream that hangs off the
 * page's own dictionary. pdf-lib copies unknown page keys along with the page, so the source follows the page when it is moved,
 * extracted, merged or split, and it survives download and reload. Viewers ignore the key.
 */
const SRC_KEY = PDFName.of('PictureBookSource');

function writeIllustrationSource(doc, page, json) {
    page.node.set(SRC_KEY, doc.context.register(doc.context.flateStream(new TextEncoder().encode(json))));
}

function readIllustrationSource(doc, page) {
    const ref = page.node.get(SRC_KEY);
    const obj = ref && doc.context.lookup(ref);
    if (!obj) return null;
    try { return new TextDecoder().decode(decodePDFRawStream(obj).decode()); } catch { return null; }
}

const DEFAULT_CORNERS = () => [
    {x: 0, y: 0},
    {x: 100, y: 0},
    {x: 100, y: 100},
    {x: 0, y: 100},
];

function computePerspectiveMatrix(src0, src1, src2, src3, dst0, dst1, dst2, dst3) {
    const A = [];
    const b = [];
    const pairs = [
        [dst0, src0],
        [dst1, src1],
        [dst2, src2],
        [dst3, src3],
    ];
    for (const [d, s] of pairs) {
        A.push([d.x, d.y, 1, 0, 0, 0, -s.x * d.x, -s.x * d.y]);
        b.push(s.x);
        A.push([0, 0, 0, d.x, d.y, 1, -s.y * d.x, -s.y * d.y]);
        b.push(s.y);
    }
    const n = 8;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
        let maxRow = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
        }
        [M[col], M[maxRow]] = [M[maxRow], M[col]];
        const piv = M[col][col] || 1e-12;
        for (let j = col; j <= n; j++) M[col][j] /= piv;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const factor = M[r][col];
            for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
        }
    }
    return M.map(r => r[n]);
}

function parsePageRange(rangeStr, totalPages) {
    const out = new Set();
    for (const part of String(rangeStr || '').split(',')) {
        const s = part.trim();
        if (!s) continue;
        const m = s.match(/^(\d+)\s*-\s*(\d+)$/);
        if (m) {
            const a = Math.max(1, Math.min(totalPages, +m[1]));
            const b = Math.max(1, Math.min(totalPages, +m[2]));
            for (let p = Math.min(a, b); p <= Math.max(a, b); p++) out.add(p);
        } else if (/^\d+$/.test(s)) {
            const p = +s;
            if (p >= 1 && p <= totalPages) out.add(p);
        }
    }
    return [...out].sort((a, b) => a - b);
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const toHex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const hexToRgb = (hex) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    const n = m ? parseInt(m[1], 16) : 0;
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};
const RENDER_SCALE = 1.5; // preview px per PDF point

/** Merge pdf.js text runs into editable lines, in fractions of the rendered page. */
function buildTextLines(items, vp, Util, W, H) {
    const lines = [];
    for (const it of items) {
        if (!('str' in it) || !it.str) continue;
        const t = Util.transform(vp.transform, it.transform);
        const fh = Math.hypot(t[2], t[3]);
        if (!fh || Math.abs(t[1]) > fh * 0.1) continue;
        const k = Math.hypot(t[0], t[1]) / (Math.hypot(it.transform[0], it.transform[1]) || 1);
        const run = {str: it.str, x: t[4], base: t[5], fh, w: it.width * k};
        const last = lines.at(-1);
        const gap = last ? run.x - (last.x + last.w) : 0;
        if (last && Math.abs(last.base - run.base) < fh * 0.25 && Math.abs(last.fh - fh) < fh * 0.25
            && gap < fh * 0.6 && gap > -fh * 0.5) {
            last.str += run.str;
            last.w = run.x + run.w - last.x;
        } else if (run.str.trim()) {
            lines.push(run);
        }
    }
    return lines.map((l, i) => ({
        key: i,
        str: l.str.trimEnd(),
        x: l.x / W,
        y: (l.base - l.fh * 0.85) / H,
        w: l.w / W,
        h: (l.fh * 1.1) / H,
        fontFrac: l.fh / H,
    }));
}

/**
 * Standalone & embeddable 100% client-side PDF Toolbox (Crop, Deskew, Rotate, Merge, Split, Reorder, Metadata, Watermark, Compress).
 * Standalone: <tc-pdf-adjust></tc-pdf-adjust>
 * Embedded:   <tc-pdf-adjust .file=${file} .pageNum=${1} .embedded=${true} @pdf-adjust-save=${...} @pdf-adjust-close=${...}></tc-pdf-adjust>
 */
export class PdfAdjust extends LitElement {
    static properties = {
        file: {type: Object},
        pageNum: {type: Number},
        embedded: {type: Boolean},
        _tab: {state: true}, // 'edit' | 'pages' | 'tools'
        _tool: {state: true}, // 'view' | 'crop' | 'edittext' | 'text' | 'checkbox' | 'field' | 'image'
        _overlays: {state: true},
        _selId: {state: true},
        _textLines: {state: true},
        _pendingImage: {state: true},
        _boxH: {state: true},
        _isPdf: {state: true},
        _totalPages: {state: true},
        _previewUrl: {state: true},
        _naturalW: {state: true},
        _naturalH: {state: true},
        _corners: {state: true},
        _rotation: {state: true},
        _snapEdges: {state: true},
        _applyAllPages: {state: true},
        _quality: {state: true},
        _pageThumbs: {state: true}, // [{pageNum, url}]
        _selectedPages: {state: true}, // Set<number> (1-based)
        _pageRange: {state: true},
        _metaTitle: {state: true},
        _metaAuthor: {state: true},
        _metaSubject: {state: true},
        _metaKeywords: {state: true},
        _watermarkText: {state: true},
        _watermarkOpacity: {state: true},
        _compressScale: {state: true},
        _loading: {state: true},
        _busy: {state: true},
        _draggingIdx: {state: true},
        _status: {state: true},
        _lastResultBlob: {state: true},
        _illus: {state: true},
        _illusPages: {state: true},
    };

    static styles = css`
        :host {
            display: flex;
            flex-direction: column;
            flex: 1 1 0%;
            width: 100%;
            max-width: 100%;
            height: 100%;
            min-height: 0;
            overflow: hidden;
            background: #0f172a;
            color: #e2e8f0;
            font-family: system-ui, -apple-system, sans-serif;
            box-sizing: border-box;
        }
        *, *::before, *::after {
            box-sizing: border-box;
        }
        .topbar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
            padding: 8px 12px;
            background: #1e293b;
            border-bottom: 1px solid #334155;
            flex: 0 0 auto;
        }
        .title {
            font-weight: 700;
            font-size: 0.95em;
            color: #00C9A7;
            margin-right: 4px;
        }
        .pill {
            background: #334155;
            color: #e2e8f0;
            border: 1px solid #475569;
            border-radius: 6px;
            padding: 4px 10px;
            font-size: 0.82em;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 4px;
        }
        .pill:hover:not(:disabled) { background: #475569; }
        .pill:disabled { opacity: 0.5; cursor: not-allowed; }
        .pill.primary { background: #00C9A7; color: #0b1220; border-color: #00C9A7; font-weight: 700; }
        .pill.tab.active { background: #0f766e; border-color: #14b8a6; color: #fff; font-weight: 700; }
        .status-text {
            font-size: 0.8em;
            color: #94a3b8;
            margin-left: auto;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .workspace {
            flex: 1 1 0%;
            min-height: 0;
            display: flex;
            flex-direction: row;
            overflow: hidden;
        }
        @media (max-width: 900px) {
            .topbar { padding: 6px 8px; gap: 6px; }
            .status-text { flex: 1 1 100%; margin-left: 0; font-size: 0.75em; }
            .workspace {
                display: block;
                flex: 1 1 0%;
                min-height: 0;
                overflow-y: auto;
                overflow-x: hidden;
                -webkit-overflow-scrolling: touch;
            }
            .stage {
                display: flex;
                justify-content: center;
                align-items: center;
                min-height: 210px;
                padding: 22px;
            }
            .canvas-box img { max-height: 38dvh; max-width: calc(100vw - 56px); }
            .sidebar {
                width: 100% !important;
                max-width: 100%;
                min-width: 0;
                max-height: none;
                overflow: visible;
                border-left: none !important;
                border-top: 1px solid #334155;
                padding: 8px 8px 36px;
                gap: 8px;
            }
        }
        .stage {
            flex: 1 1 0%;
            min-width: 0;
            min-height: 0;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 26px;
            overflow: auto;
            background: #0b1220;
            position: relative;
        }
        .stage.pages-stage {
            align-items: flex-start;
            justify-content: flex-start;
        }
        .illus-dialog {
            position: fixed;
            inset: 0;
            z-index: 1000;
            background: rgba(0, 0, 0, 0.72);
            display: flex;
            padding: 8px;
        }
        .illus-dialog > tc-picture-book {
            flex: 1;
            min-width: 0;
            border-radius: 10px;
            overflow: hidden;
        }
        .drop-zone {
            border: 2px dashed #334155;
            border-radius: 12px;
            padding: 36px 24px;
            text-align: center;
            color: #94a3b8;
            max-width: 440px;
        }
        .canvas-box {
            position: relative;
            display: inline-block;
            line-height: 0;
            user-select: none;
            touch-action: pan-y;
            box-shadow: 0 8px 30px rgba(0, 0, 0, 0.6);
        }
        .canvas-box img {
            display: block;
            max-width: calc(100% - 8px);
            max-height: 60vh;
            width: auto;
            height: auto;
            pointer-events: none;
        }
        .loupe {
            position: absolute;
            top: 10px;
            z-index: 20;
            width: 112px;
            height: 112px;
            border-radius: 50%;
            border: 2px solid #00C9A7;
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.8);
            background: #0f172a;
            pointer-events: none;
        }
        .loupe.left { left: 10px; }
        .loupe.right { right: 10px; }
        .quad-svg {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
        }
        .knob {
            position: absolute;
            width: 22px;
            height: 22px;
            border-radius: 50%;
            border: 2px solid #0f172a;
            transform: translate(-50%, -50%);
            cursor: grab;
            touch-action: none;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.7);
            z-index: 5;
        }
        .knob:active { cursor: grabbing; transform: translate(-50%, -50%) scale(1.15); }
        .knob.k0 { background: #00C9A7; }
        .knob.k1 { background: #38bdf8; }
        .knob.k2 { background: #f43f5e; }
        .knob.k3 { background: #a78bfa; }
        .pages-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(135px, 1fr));
            gap: 10px;
            width: 100%;
        }
        .page-card {
            position: relative;
            background: #1e293b;
            border: 2px solid #334155;
            border-radius: 8px;
            padding: 6px;
            display: flex;
            flex-direction: column;
            gap: 6px;
            cursor: pointer;
        }
        .page-card.selected { border-color: #00C9A7; background: #132a2e; }
        .page-card img {
            width: 100%;
            height: 150px;
            object-fit: contain;
            background: #0f172a;
            border-radius: 4px;
        }
        .page-card-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 0.78em;
            color: #cbd5e1;
        }
        .sidebar {
            width: 300px;
            flex: 0 0 auto;
            background: #1e293b;
            border-left: 1px solid #334155;
            padding: 12px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }
        .sec {
            background: #0f172a;
            border: 1px solid #334155;
            border-radius: 8px;
            padding: 10px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .sec h4 {
            margin: 0;
            font-size: 0.78em;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: #94a3b8;
        }
        .row {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
            font-size: 0.82em;
        }
        .field-inp {
            width: 100%;
            box-sizing: border-box;
            background: #1e293b;
            color: #e2e8f0;
            border: 1px solid #334155;
            border-radius: 5px;
            padding: 5px 8px;
            font-size: 0.82em;
        }
        .nudge-grid {
            display: grid;
            grid-template-columns: auto 1fr;
            gap: 4px 8px;
            align-items: center;
            font-size: 0.78em;
        }
        .palette {
            display: flex;
            flex-direction: column;
            gap: 6px;
            padding: 8px;
            background: #1e293b;
            border-right: 1px solid #334155;
            flex: 0 0 auto;
            overflow-y: auto;
        }
        .tool {
            width: 52px;
            height: 48px;
            border-radius: 8px;
            border: 1px solid #475569;
            background: #334155;
            color: #e2e8f0;
            font-size: 1.15em;
            cursor: pointer;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 1px;
            padding: 0;
        }
        .tool small { font-size: 0.52em; letter-spacing: 0.02em; }
        .tool:hover { background: #475569; }
        .tool.active { background: #0f766e; border-color: #14b8a6; color: #fff; }
        @media (max-width: 900px) {
            .palette { flex-direction: row; border-right: none; border-bottom: 1px solid #334155; overflow-x: auto; }
        }
        .tl {
            position: absolute;
            z-index: 4;
            border: 1px dashed rgba(0, 201, 167, 0.75);
            background: rgba(0, 201, 167, 0.08);
            cursor: text;
        }
        .tl:hover { background: rgba(0, 201, 167, 0.25); }
        .ov {
            position: absolute;
            z-index: 6;
            line-height: normal;
            outline: 1px dashed transparent;
        }
        .ov:hover, .ov.sel { outline-color: #00C9A7; }
        .ov.inert { pointer-events: none; }
        .ov-input {
            width: 100%;
            height: 100%;
            border: 0;
            background: transparent;
            padding: 0;
            margin: 0;
            font-family: Helvetica, Arial, sans-serif;
            outline: none;
            box-sizing: border-box;
            white-space: pre;
        }
        .ov-field .ov-input {
            border: 1px solid #64748b;
            background: rgba(56, 189, 248, 0.18);
            color: #0f172a;
            padding: 0 4px;
            font-size: 12px;
        }
        .ov-check {
            width: 100%;
            height: 100%;
            border: 1.5px solid #334155;
            background: #fff;
            color: #000;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            box-sizing: border-box;
        }
        .ov-check svg { width: 80%; height: 80%; }
        .canvas-box .ov img {
            width: 100%;
            height: 100%;
            max-width: none;
            max-height: none;
            object-fit: fill;
        }
        .ov-bar {
            display: none;
            position: absolute;
            left: 0;
            top: -22px;
            gap: 2px;
            line-height: 1;
        }
        .ov:hover .ov-bar, .ov.sel .ov-bar { display: flex; }
        .ov-bar span {
            background: #0f172a;
            color: #e2e8f0;
            border: 1px solid #00C9A7;
            border-radius: 4px;
            font-size: 12px;
            padding: 3px 6px;
            cursor: pointer;
            touch-action: none;
        }
        .ov-rs {
            display: none;
            position: absolute;
            right: -7px;
            bottom: -7px;
            width: 13px;
            height: 13px;
            background: #00C9A7;
            border-radius: 3px;
            cursor: nwse-resize;
            touch-action: none;
        }
        .ov:hover .ov-rs, .ov.sel .ov-rs { display: block; }
        .hint { font-size: 0.78em; color: #94a3b8; line-height: 1.4; }
        .dot {
            display: inline-block;
            width: 8px;
            height: 8px;
            border-radius: 50%;
            margin-right: 4px;
        }
    `;

    constructor() {
        super();
        this.file = null;
        this._illusPages = new Set();
        this.pageNum = 1;
        this.embedded = false;
        this._tab = 'edit';
        this._tool = 'view';
        this._overlays = [];
        this._selId = null;
        this._textLines = [];
        this._pendingImage = null;
        this._boxH = 0;
        this._idc = 0;
        this._isPdf = false;
        this._totalPages = 1;
        this._previewUrl = '';
        this._naturalW = 0;
        this._naturalH = 0;
        this._corners = DEFAULT_CORNERS();
        this._rotation = 0;
        this._snapEdges = true;
        this._applyAllPages = false;
        this._quality = 0.85;
        this._pageThumbs = [];
        this._selectedPages = new Set();
        this._pageRange = '';
        this._metaTitle = '';
        this._metaAuthor = '';
        this._metaSubject = '';
        this._metaKeywords = '';
        this._watermarkText = 'CONFIDENTIAL';
        this._watermarkOpacity = 0.22;
        this._compressScale = 1.5;
        this._loading = false;
        this._busy = false;
        this._status = 'Open or drop a PDF / image — 100% offline & private';
        this._lastResultBlob = null;
        this._pdfjsPromise = null;
    }

    updated(changed) {
        if (changed.has('file') && this.file) {
            this._loadInputFile(this.file, this.pageNum || 1);
        } else if (changed.has('pageNum') && this.file && !changed.has('file')) {
            this._renderCurrentPage();
        }
        const box = this.shadowRoot.querySelector('.canvas-box');
        if (box !== this._obsEl) {
            this._ro ??= new ResizeObserver(es => { this._boxH = es[0].contentRect.height; });
            this._ro.disconnect();
            if (box) this._ro.observe(box);
            this._obsEl = box;
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._ro?.disconnect();
        if (this._previewUrl && this._previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(this._previewUrl);
        }
        for (const t of this._pageThumbs || []) {
            if (t.url?.startsWith('blob:')) URL.revokeObjectURL(t.url);
        }
    }

    async _getPdfJs() {
        if (!this._pdfjsPromise) {
            if (typeof Uint8Array !== 'undefined' && !Uint8Array.prototype.toHex) {
                Uint8Array.prototype.toHex = function () {
                    let s = '';
                    for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0');
                    return s;
                };
            }
            if (typeof Map !== 'undefined' && !Map.prototype.getOrInsert) {
                Map.prototype.getOrInsert = function (key, defaultValue) {
                    if (this.has(key)) return this.get(key);
                    this.set(key, defaultValue);
                    return defaultValue;
                };
            }
            if (typeof Map !== 'undefined' && !Map.prototype.getOrInsertComputed) {
                Map.prototype.getOrInsertComputed = function (key, callback) {
                    if (this.has(key)) return this.get(key);
                    const val = callback(key);
                    this.set(key, val);
                    return val;
                };
            }
            this._pdfjsPromise = import('/node_modules/pdfjs-dist/build/pdf.mjs').then(lib => {
                const origin = typeof location !== 'undefined' ? location.origin : '';
                const workerUrl = origin + '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
                const shim = `
if (!Uint8Array.prototype.toHex) {
  Uint8Array.prototype.toHex = function () {
    let s = '';
    for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0');
    return s;
  };
}
if (!Map.prototype.getOrInsert) {
  Map.prototype.getOrInsert = function (k, d) { if (this.has(k)) return this.get(k); this.set(k, d); return d; };
}
if (!Map.prototype.getOrInsertComputed) {
  Map.prototype.getOrInsertComputed = function (k, cb) { if (this.has(k)) return this.get(k); const v = cb(k); this.set(k, v); return v; };
}
${'import'} ${JSON.stringify(workerUrl)};
`;
                const blobUrl = URL.createObjectURL(new Blob([shim], {type: 'application/javascript'}));
                lib.GlobalWorkerOptions.workerPort = new Worker(blobUrl, {type: 'module'});
                return lib;
            });
        }
        return this._pdfjsPromise;
    }

    async _loadInputFile(file, targetPage = 1) {
        if (!file) return;
        this.file = file;
        this._isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        this.pageNum = Math.max(1, targetPage || 1);
        this._corners = DEFAULT_CORNERS();
        this._rotation = 0;
        this._overlays = [];
        this._selId = null;
        this._lastResultBlob = null;
        this._selectedPages = new Set();
        for (const t of this._pageThumbs || []) {
            if (t.url?.startsWith('blob:')) URL.revokeObjectURL(t.url);
        }
        this._pageThumbs = [];
        await this._renderCurrentPage();
        this._scanIllustrations();
        if (this._isPdf) {
            this._loadMetadataFields().catch(() => {});
            if (this._tab === 'pages') this._loadAllPageThumbs();
        }
    }

    async _loadMetadataFields() {
        if (!this.file || !this._isPdf) return;
        const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
        this._metaTitle = pdfDoc.getTitle() || '';
        this._metaAuthor = pdfDoc.getAuthor() || '';
        this._metaSubject = pdfDoc.getSubject() || '';
        this._metaKeywords = pdfDoc.getKeywords() || '';
    }

    async _renderCurrentPage() {
        if (!this.file) return;
        this._loading = true;
        this._status = `Loading ${this.file.name}...`;
        try {
            if (this._previewUrl && this._previewUrl.startsWith('blob:')) {
                URL.revokeObjectURL(this._previewUrl);
            }
            if (this._isPdf) {
                const pdfjsLib = await this._getPdfJs();
                const pdf = await pdfjsLib.getDocument({
                    data: await this.file.arrayBuffer(),
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    isEvalSupported: false,
                    verbosity: 0,
                }).promise;
                this._totalPages = pdf.numPages;
                const p = Math.max(1, Math.min(this.pageNum, pdf.numPages));
                this.pageNum = p;
                const page = await pdf.getPage(p);
                const vp = page.getViewport({scale: 1.5, rotation: (page.rotate + this._rotation) % 360});
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(vp.width));
                canvas.height = Math.max(1, Math.floor(vp.height));
                await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
                try {
                    const tc = await page.getTextContent();
                    this._textLines = buildTextLines(tc.items, vp, pdfjsLib.Util, canvas.width, canvas.height);
                } catch { this._textLines = []; }
                const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
                page.cleanup();
                try { await pdf.destroy(); } catch {}
                this._previewUrl = URL.createObjectURL(blob);
                this._naturalW = canvas.width;
                this._naturalH = canvas.height;
                this._status = `${this.file.name} — Page ${p}/${this._totalPages} (${canvas.width}×${canvas.height})`;
            } else {
                this._totalPages = 1;
                this._textLines = [];
                const bmp = await createImageBitmap(this.file);
                this._naturalW = bmp.width;
                this._naturalH = bmp.height;
                bmp.close();
                this._previewUrl = URL.createObjectURL(this.file);
                this._status = `${this.file.name} (${this._naturalW}×${this._naturalH})`;
            }
        } catch (err) {
            this._status = `Load failed: ${err.message}`;
        } finally {
            this._loading = false;
        }
    }

    async _loadAllPageThumbs() {
        if (!this.file || !this._isPdf) return;
        const pdfjsLib = await this._getPdfJs();
        const pdf = await pdfjsLib.getDocument({
            data: await this.file.arrayBuffer(),
            cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
            cMapPacked: true,
            standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
            isEvalSupported: false,
            verbosity: 0,
        }).promise;
        this._totalPages = pdf.numPages;
        const thumbs = [];
        for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const vp = page.getViewport({scale: 0.35});
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(vp.width));
            canvas.height = Math.max(1, Math.floor(vp.height));
            await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
            const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.78));
            page.cleanup();
            thumbs.push({pageNum: p, url: blob ? URL.createObjectURL(blob) : ''});
            this._pageThumbs = [...thumbs];
        }
        try { await pdf.destroy(); } catch {}
    }

    async _commitNewPdfBytes(bytes, nextPage = 1, statusMsg = 'Updated PDF') {
        const blob = new Blob([bytes], {type: 'application/pdf'});
        const outFile = new File([blob], this.file?.name || 'document.pdf', {
            type: 'application/pdf',
            lastModified: Date.now(),
        });
        await this._loadInputFile(outFile, nextPage);
        this._lastResultBlob = blob;
        this._status = statusMsg;
        if (this.embedded) {
            this.dispatchEvent(new CustomEvent('pdf-adjust-save', {
                detail: {blob, file: outFile, isPdf: true, pageNum: this.pageNum, rotation: this._rotation},
                bubbles: true,
                composed: true,
            }));
        }
    }

    /* ── Crop & Perspective ── */

    _isRectangular() {
        const c = this._corners;
        const eps = 0.6;
        return Math.abs(c[0].y - c[1].y) < eps
            && Math.abs(c[3].y - c[2].y) < eps
            && Math.abs(c[0].x - c[3].x) < eps
            && Math.abs(c[1].x - c[2].x) < eps;
    }

    _onKnobDown(idx, e) {
        e.preventDefault();
        e.stopPropagation();
        try { e.currentTarget?.setPointerCapture?.(e.pointerId); } catch {}
        const box = this.shadowRoot.querySelector('.canvas-box');
        if (!box) return;
        const startCorners = this._corners.map(p => ({...p}));
        this._draggingIdx = idx;
        const toPct = (ev) => {
            const rect = box.getBoundingClientRect();
            if (!rect.width || !rect.height || !Number.isFinite(ev.clientX) || !Number.isFinite(ev.clientY)) return null;
            return {
                x: Math.max(0, Math.min(100, ((ev.clientX - rect.left) / rect.width) * 100)),
                y: Math.max(0, Math.min(100, ((ev.clientY - rect.top) / rect.height) * 100)),
            };
        };
        const onMove = (ev) => {
            const p = toPct(ev);
            if (!p) return;
            const next = startCorners.map(c => ({...c}));
            next[idx] = {x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10};
            if (this._snapEdges && !ev.altKey) {
                const adjX = [3, 2, 1, 0][idx];
                const adjY = [1, 0, 3, 2][idx];
                next[adjX].x = next[idx].x;
                next[adjY].y = next[idx].y;
            }
            this._corners = next;
            this.updateComplete.then(() => this._drawLoupe(next[idx].x, next[idx].y));
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            this._draggingIdx = null;
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        this.updateComplete.then(() => this._drawLoupe(startCorners[idx].x, startCorners[idx].y));
    }

    _drawLoupe(pctX, pctY) {
        const loupe = this.shadowRoot.querySelector('.loupe');
        const img = this.shadowRoot.querySelector('.canvas-box img');
        if (!loupe || !img || !img.naturalWidth) return;
        const ctx = loupe.getContext('2d');
        const w = loupe.width, h = loupe.height;
        const sx = (pctX / 100) * img.naturalWidth;
        const sy = (pctY / 100) * img.naturalHeight;
        const sampleSize = Math.max(40, Math.min(img.naturalWidth, img.naturalHeight) * 0.16);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(
            img,
            sx - sampleSize / 2, sy - sampleSize / 2, sampleSize, sampleSize,
            0, 0, w, h
        );
        ctx.strokeStyle = '#00C9A7';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
        ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
        ctx.stroke();
    }

    async _autoDetectQuad() {
        const img = this.shadowRoot.querySelector('.canvas-box img');
        if (!img || !img.naturalWidth || this._busy) return;
        this._busy = true;
        this._status = 'Running U2Net auto-detect...';
        try {
            const maskInfo = await getMask(img);
            const quad = findQuad(maskInfo, img.naturalWidth, img.naturalHeight, 127);
            if (quad && quad.length === 4) {
                this._corners = quad.map(pt => ({
                    x: Math.max(0, Math.min(100, Math.round((pt.x / img.naturalWidth) * 1000) / 10)),
                    y: Math.max(0, Math.min(100, Math.round((pt.y / img.naturalHeight) * 1000) / 10)),
                }));
                this._snapEdges = this._isRectangular();
                this._status = '✨ U2Net detected document corners';
            } else {
                this._status = 'U2Net could not find distinct document edges';
            }
        } catch (err) {
            this._status = `Auto-detect failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    _nudge(idx, dx, dy) {
        const next = this._corners.map(c => ({...c}));
        next[idx] = {
            x: Math.max(0, Math.min(100, Math.round((next[idx].x + dx) * 10) / 10)),
            y: Math.max(0, Math.min(100, Math.round((next[idx].y + dy) * 10) / 10)),
        };
        if (this._snapEdges) {
            const adjX = [3, 2, 1, 0][idx];
            const adjY = [1, 0, 3, 2][idx];
            next[adjX].x = next[idx].x;
            next[adjY].y = next[idx].y;
        }
        this._corners = next;
    }

    async _rotate(deg) {
        const prev = this._rotation;
        const wrapped = ((this._rotation + deg) % 360 + 360) % 360;
        this._rotation = Math.round(wrapped * 100) / 100;
        if (this._isPdf && (this._rotation % 90 === 0) && (prev % 90 === 0 || deg % 90 === 0)) {
            await this._renderCurrentPage();
        }
    }

    async _setRotation(val) {
        const num = parseFloat(val);
        this._rotation = Number.isFinite(num) ? Math.max(0, Math.min(359.99, Math.round(num * 100) / 100)) : 0;
    }

    async _buildAdjustedResult() {
        if (!this.file) return null;
        const c = this._corners;
        const isRect = this._isRectangular();
        const isRightAngle = (this._rotation % 90) === 0;

        if (this._isPdf && isRect && isRightAngle) {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const minX = Math.min(c[0].x, c[3].x) / 100;
            const maxX = Math.max(c[1].x, c[2].x) / 100;
            const minY = Math.min(c[0].y, c[1].y) / 100;
            const maxY = Math.max(c[2].y, c[3].y) / 100;
            const indices = this._applyAllPages
                ? pdfDoc.getPageIndices()
                : [Math.max(0, Math.min(this.pageNum - 1, pdfDoc.getPageCount() - 1))];

            for (const idx of indices) {
                const page = pdfDoc.getPage(idx);
                const box = page.getCropBox() || page.getMediaBox();
                const nx = box.x + minX * box.width;
                const ny = box.y + (1 - maxY) * box.height;
                const nw = Math.max(10, (maxX - minX) * box.width);
                const nh = Math.max(10, (maxY - minY) * box.height);
                page.setCropBox(nx, ny, nw, nh);
                page.setMediaBox(nx, ny, nw, nh);
                if (this._rotation) {
                    const cur = page.getRotation().angle;
                    page.setRotation(degrees((cur + this._rotation) % 360));
                }
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            return {blob: new Blob([outBytes], {type: 'application/pdf'}), isPdf: true, pageNum: this.pageNum, rotation: this._rotation};
        }

        let bmp;
        if (this._isPdf) {
            const pdfjsLib = await this._getPdfJs();
            const pdf = await pdfjsLib.getDocument({
                data: await this.file.arrayBuffer(),
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                isEvalSupported: false,
                verbosity: 0,
            }).promise;
            const page = await pdf.getPage(this.pageNum);
            const rightAngleRot = isRightAngle ? this._rotation : 0;
            const vp = page.getViewport({scale: 2.0, rotation: (page.rotate + rightAngleRot) % 360});
            const tmp = document.createElement('canvas');
            tmp.width = Math.max(1, Math.floor(vp.width));
            tmp.height = Math.max(1, Math.floor(vp.height));
            await page.render({canvasContext: tmp.getContext('2d'), viewport: vp}).promise;
            page.cleanup();
            try { await pdf.destroy(); } catch {}
            bmp = await createImageBitmap(tmp);
        } else {
            bmp = await createImageBitmap(this.file);
        }

        const fineRot = this._isPdf && isRightAngle ? 0 : this._rotation;
        if (fineRot !== 0) {
            const rad = (fineRot * Math.PI) / 180;
            const cos = Math.abs(Math.cos(rad));
            const sin = Math.abs(Math.sin(rad));
            const rw = Math.max(1, Math.round(bmp.width * cos + bmp.height * sin));
            const rh = Math.max(1, Math.round(bmp.width * sin + bmp.height * cos));
            const rCanvas = document.createElement('canvas');
            rCanvas.width = rw;
            rCanvas.height = rh;
            const rCtx = rCanvas.getContext('2d');
            rCtx.fillStyle = '#ffffff';
            rCtx.fillRect(0, 0, rw, rh);
            rCtx.translate(rw / 2, rh / 2);
            rCtx.rotate(rad);
            rCtx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
            bmp.close();
            bmp = await createImageBitmap(rCanvas);
        }

        let outCanvas;
        if (isRect) {
            const sx = Math.round(Math.min(c[0].x, c[3].x) / 100 * bmp.width);
            const sy = Math.round(Math.min(c[0].y, c[1].y) / 100 * bmp.height);
            const ex = Math.round(Math.max(c[1].x, c[2].x) / 100 * bmp.width);
            const ey = Math.round(Math.max(c[2].y, c[3].y) / 100 * bmp.height);
            const sw = Math.max(10, ex - sx);
            const sh = Math.max(10, ey - sy);
            outCanvas = document.createElement('canvas');
            outCanvas.width = sw;
            outCanvas.height = sh;
            const ctx = outCanvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sw, sh);
            ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
        } else {
            const src = c.map(p => ({x: p.x / 100 * bmp.width, y: p.y / 100 * bmp.height}));
            const w = Math.max(10, Math.round(Math.max(
                Math.hypot(src[1].x - src[0].x, src[1].y - src[0].y),
                Math.hypot(src[2].x - src[3].x, src[2].y - src[3].y)
            )));
            const h = Math.max(10, Math.round(Math.max(
                Math.hypot(src[3].x - src[0].x, src[3].y - src[0].y),
                Math.hypot(src[2].x - src[1].x, src[2].y - src[1].y)
            )));
            const srcCanvas = document.createElement('canvas');
            srcCanvas.width = bmp.width;
            srcCanvas.height = bmp.height;
            srcCanvas.getContext('2d').drawImage(bmp, 0, 0);
            const srcData = srcCanvas.getContext('2d').getImageData(0, 0, bmp.width, bmp.height);

            outCanvas = document.createElement('canvas');
            outCanvas.width = w;
            outCanvas.height = h;
            const outCtx = outCanvas.getContext('2d');
            const outData = outCtx.createImageData(w, h);
            const m = computePerspectiveMatrix(
                src[0], src[1], src[2], src[3],
                {x: 0, y: 0}, {x: w, y: 0}, {x: w, y: h}, {x: 0, y: h}
            );
            for (let py = 0; py < h; py++) {
                for (let px = 0; px < w; px++) {
                    const den = m[6] * px + m[7] * py + 1;
                    const sxi = Math.round((m[0] * px + m[1] * py + m[2]) / den);
                    const syi = Math.round((m[3] * px + m[4] * py + m[5]) / den);
                    const di = (py * w + px) * 4;
                    if (sxi >= 0 && sxi < bmp.width && syi >= 0 && syi < bmp.height) {
                        const si = (syi * bmp.width + sxi) * 4;
                        outData.data[di] = srcData.data[si];
                        outData.data[di + 1] = srcData.data[si + 1];
                        outData.data[di + 2] = srcData.data[si + 2];
                        outData.data[di + 3] = 255;
                    } else {
                        outData.data[di] = 255;
                        outData.data[di + 1] = 255;
                        outData.data[di + 2] = 255;
                        outData.data[di + 3] = 255;
                    }
                }
            }
            outCtx.putImageData(outData, 0, 0);
        }
        bmp.close();

        const jpgBlob = await new Promise(r => outCanvas.toBlob(r, 'image/jpeg', this._quality));
        if (this._isPdf) {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const img = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
            const targetIdx = Math.max(0, Math.min(this.pageNum - 1, pdfDoc.getPageCount() - 1));
            pdfDoc.removePage(targetIdx);
            const newPage = pdfDoc.insertPage(targetIdx, [outCanvas.width * 0.5, outCanvas.height * 0.5]);
            newPage.drawImage(img, {x: 0, y: 0, width: newPage.getWidth(), height: newPage.getHeight()});
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            return {
                blob: new Blob([outBytes], {type: 'application/pdf'}),
                thumbBlob: jpgBlob,
                isPdf: true,
                pageNum: this.pageNum,
                rotation: this._rotation,
            };
        }
        return {blob: jpgBlob, thumbBlob: jpgBlob, isPdf: false, pageNum: 1, rotation: this._rotation};
    }

    async _applyAndEmit() {
        if (!this.file || this._busy) return;
        if (this._overlays.length) {
            this._status = 'Apply your pending edits first (pick another tool → Apply edits)';
            return;
        }
        this._busy = true;
        this._status = 'Applying crop / adjustment...';
        try {
            const res = await this._buildAdjustedResult();
            if (!res) return;
            const outFile = new File([res.blob], this.file.name, {
                type: res.isPdf ? 'application/pdf' : 'image/jpeg',
                lastModified: Date.now(),
            });
            await this._loadInputFile(outFile, this.pageNum);
            this._lastResultBlob = res.blob;
            this._status = '✅ Adjustment applied';
            if (this.embedded) {
                this.dispatchEvent(new CustomEvent('pdf-adjust-save', {
                    detail: {
                        blob: res.blob,
                        thumbBlob: res.thumbBlob || null,
                        file: outFile,
                        isPdf: res.isPdf,
                        pageNum: res.pageNum,
                        rotation: res.rotation,
                    },
                    bubbles: true,
                    composed: true,
                }));
            }
        } catch (err) {
            this._status = `Apply failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    /* ── Tool palette & overlay edits (text / fields / checkboxes / images) ── */

    _nid() { return 'o' + (++this._idc); }

    _setTool(t) {
        if (t === 'image') {
            this.shadowRoot.querySelector('#imgIn')?.click();
            return;
        }
        this._tool = t;
        if (t === 'crop') this._selId = null;
        const hints = {
            view: 'Select / move tool',
            crop: 'Crop: drag the corner knobs',
            edittext: 'Click a text line to edit it',
            text: 'Click on the page to add text',
            checkbox: 'Click on the page to add a checkbox',
            field: 'Click on the page to add a fillable field',
        };
        this._status = hints[t] || this._status;
    }

    async _onImagePicked(e) {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
            let blob = f, type = f.type === 'image/png' ? 'png' : f.type === 'image/jpeg' ? 'jpg' : null;
            const bmp = await createImageBitmap(f);
            if (!type) {
                const c = document.createElement('canvas');
                c.width = bmp.width;
                c.height = bmp.height;
                c.getContext('2d').drawImage(bmp, 0, 0);
                blob = await new Promise(r => c.toBlob(r, 'image/png'));
                type = 'png';
            }
            this._pendingImage = {
                url: URL.createObjectURL(blob),
                bytes: new Uint8Array(await blob.arrayBuffer()),
                type,
                ar: bmp.width / bmp.height,
            };
            bmp.close();
            this._tab = 'edit';
            this._tool = 'image';
            this._status = 'Click on the page to place the image';
        } catch (err) {
            this._status = `Image failed: ${err.message}`;
        }
    }

    _updOv(id, patch) {
        this._overlays = this._overlays.map(o => o.id === id ? {...o, ...patch} : o);
    }

    _delOv(id) {
        this._overlays = this._overlays.filter(o => o.id !== id);
        if (this._selId === id) this._selId = null;
    }

    _focusOv(id) {
        this.updateComplete.then(() => this.shadowRoot.querySelector(`.ov[data-id="${id}"] input`)?.focus());
    }

    _onBoxPointerDown(e) {
        const tool = this._tool;
        if (!['text', 'checkbox', 'field', 'image'].includes(tool)) {
            if (tool !== 'crop') this._selId = null;
            return;
        }
        const box = this.shadowRoot.querySelector('.canvas-box');
        const r = box.getBoundingClientRect();
        const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
        const W = this._naturalW, H = this._naturalH;
        const id = this._nid();
        const base = {id, page: this.pageNum};
        let ov;
        if (tool === 'text') {
            const ff = (14 * RENDER_SCALE) / H, h = ff * 1.4;
            ov = {...base, type: 'text', x: clamp(u, 0, 0.7), y: clamp(v - h / 2, 0, 1 - h), w: 0.3, h, text: 'Text', fontFrac: ff, color: '#000000'};
        } else if (tool === 'checkbox') {
            const w = 24 / W, h = 24 / H;
            ov = {...base, type: 'check', x: clamp(u - w / 2, 0, 1 - w), y: clamp(v - h / 2, 0, 1 - h), w, h, checked: false};
        } else if (tool === 'field') {
            const h = 27 / H;
            ov = {...base, type: 'field', x: clamp(u, 0, 0.7), y: clamp(v - h / 2, 0, 1 - h), w: 0.3, h, text: ''};
        } else {
            const img = this._pendingImage;
            if (!img) return;
            const w = 0.25, h = (w * W / img.ar) / H;
            ov = {...base, type: 'image', x: clamp(u - w / 2, 0, 1 - w), y: clamp(v - h / 2, 0, 1 - h), w, h, url: img.url, bytes: img.bytes, imgType: img.type};
        }
        this._overlays = [...this._overlays, ov];
        this._selId = id;
        this._tool = 'view';
        this._status = 'Placed — drag ✥ to move, the corner handle to resize, then "Apply edits"';
        if (tool === 'text' || tool === 'field') this._focusOv(id);
    }

    _sampleBox(line) {
        const out = {bg: '#ffffff', color: '#000000'};
        const img = this.shadowRoot.querySelector('.canvas-box img');
        if (!img?.naturalWidth) return out;
        try {
            const W = img.naturalWidth, H = img.naturalHeight;
            const x = clamp(Math.floor(line.x * W), 0, W - 1), y = clamp(Math.floor(line.y * H), 0, H - 1);
            const w = clamp(Math.ceil(line.w * W), 1, W - x), h = clamp(Math.ceil(line.h * H), 1, H - y);
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d', {willReadFrequently: true});
            ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
            const d = ctx.getImageData(0, 0, w, h).data;
            const hist = new Map();
            for (let i = 0; i < d.length; i += 4) {
                const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
                const e = hist.get(k) || {n: 0, r: 0, g: 0, b: 0};
                e.n++; e.r += d[i]; e.g += d[i + 1]; e.b += d[i + 2];
                hist.set(k, e);
            }
            const top = [...hist.values()].sort((a, b) => b.n - a.n)[0];
            const bg = [top.r / top.n, top.g / top.n, top.b / top.n];
            let far = 0, fc = [0, 0, 0];
            for (let i = 0; i < d.length; i += 4) {
                const dist = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
                if (dist > far) { far = dist; fc = [d[i], d[i + 1], d[i + 2]]; }
            }
            out.bg = toHex(...bg);
            if (far > 90) out.color = toHex(...fc);
        } catch {}
        return out;
    }

    _editLine(line) {
        const {bg, color} = this._sampleBox(line);
        const id = this._nid();
        this._overlays = [...this._overlays, {
            id, page: this.pageNum, type: 'replace', lineKey: line.key,
            x: line.x, y: line.y, w: line.w, h: line.h,
            text: line.str, fontFrac: line.fontFrac, color, bg,
        }];
        this._selId = id;
        this._focusOv(id);
    }

    _startDrag(ov, mode, e) {
        e.preventDefault();
        e.stopPropagation();
        this._selId = ov.id;
        const r = this.shadowRoot.querySelector('.canvas-box').getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY;
        const o = {...ov};
        const onMove = (ev) => {
            const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
            if (mode === 'move') {
                this._updOv(o.id, {x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h)});
                return;
            }
            const w = clamp(o.w + dx, 0.02, 1 - o.x);
            let h = o.h;
            if (o.type === 'image') h = ((w * r.width) / ((o.w * r.width) / (o.h * r.height))) / r.height;
            else if (o.type === 'check') h = (w * r.width) / r.height;
            else if (o.type === 'field') h = clamp(o.h + dy, 0.01, 1 - o.y);
            this._updOv(o.id, {w, h});
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }

    _safeText(font, text) {
        const set = new Set(font.getCharacterSet());
        let out = '';
        for (const ch of String(text || '').replace(/[\r\n]+/g, ' ')) {
            if (set.has(ch.codePointAt(0))) { out += ch; continue; }
            const base = ch.normalize('NFD')[0];
            out += set.has(base.codePointAt(0)) ? base : '?';
        }
        return out;
    }

    async _applyOverlays() {
        if (!this._overlays.length || !this._isPdf || this._busy) return;
        if (this._rotation) {
            this._status = 'Reset the rotation (Crop tool) before applying edits';
            return;
        }
        this._busy = true;
        this._status = 'Applying edits...';
        try {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
            let form = null;
            let n = 0;
            const count = this._overlays.length;
            for (const ov of this._overlays) {
                const page = pdfDoc.getPage(ov.page - 1);
                const box = page.getCropBox() || page.getMediaBox();
                const W = box.width, H = box.height;
                const R = ((page.getRotation().angle % 360) + 360) % 360;
                const dW = R % 180 ? H : W, dH = R % 180 ? W : H;
                const map = (u, v) => {
                    const dx = u * dW, dy = v * dH;
                    const [a, b] = R === 0 ? [dx, dy] : R === 90 ? [dy, H - dx] : R === 180 ? [W - dx, H - dy] : [W - dy, dx];
                    return {x: box.x + a, y: box.y + (H - b)};
                };
                const rotate = degrees(R);
                const bl = map(ov.x, ov.y + ov.h);
                const width = ov.w * dW, height = ov.h * dH;
                const name = `f${Date.now().toString(36)}_${++n}`;

                if (ov.type === 'replace' || ov.type === 'text') {
                    if (ov.type === 'replace') {
                        page.drawRectangle({x: bl.x, y: bl.y, width, height, color: hexToRgb(ov.bg), borderWidth: 0, rotate});
                    }
                    const text = this._safeText(font, ov.text);
                    if (!text.trim()) continue;
                    const size = ov.fontFrac * dH;
                    const p = map(ov.x, ov.y + ov.h / 2 + ov.fontFrac * 0.32);
                    page.drawText(text, {x: p.x, y: p.y, size, font, color: hexToRgb(ov.color), rotate});
                } else if (ov.type === 'image') {
                    const img = ov.imgType === 'png' ? await pdfDoc.embedPng(ov.bytes) : await pdfDoc.embedJpg(ov.bytes);
                    page.drawImage(img, {x: bl.x, y: bl.y, width, height, rotate});
                } else if (ov.type === 'field') {
                    form ??= pdfDoc.getForm();
                    const tf = form.createTextField(name);
                    tf.addToPage(page, {x: bl.x, y: bl.y, width, height, rotate, borderWidth: 1, borderColor: rgb(0.4, 0.4, 0.45), font});
                    tf.setFontSize(clamp(height * 0.6, 6, 14));
                    if (ov.text) tf.setText(this._safeText(font, ov.text));
                } else if (ov.type === 'check') {
                    form ??= pdfDoc.getForm();
                    const cb = form.createCheckBox(name);
                    cb.addToPage(page, {x: bl.x, y: bl.y, width, height, rotate, borderWidth: 1, borderColor: rgb(0.2, 0.2, 0.25), backgroundColor: rgb(1, 1, 1)});
                    if (ov.checked) cb.check();
                }
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, this.pageNum, `✅ Applied ${count} edit(s)`);
        } catch (err) {
            this._status = `Apply edits failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    _renderOverlay(ov) {
        const sel = ov.id === this._selId;
        const inert = this._tool === 'crop';
        const style = `left:${ov.x * 100}%;top:${ov.y * 100}%;width:${ov.w * 100}%;height:${ov.h * 100}%;`;
        const fs = `${ov.fontFrac * this._boxH}px`;
        let body;
        if (ov.type === 'text' || ov.type === 'replace') {
            body = html`<input class="ov-input" spellcheck="false"
                style="font-size:${fs};color:${ov.color};${ov.type === 'replace' ? `background:${ov.bg};` : ''}"
                .value=${ov.text} @input=${e => this._updOv(ov.id, {text: e.target.value})}>`;
        } else if (ov.type === 'field') {
            body = html`<input class="ov-input" placeholder="Field" spellcheck="false"
                .value=${ov.text} @input=${e => this._updOv(ov.id, {text: e.target.value})}>`;
        } else if (ov.type === 'check') {
            body = html`<div class="ov-check" @click=${() => this._updOv(ov.id, {checked: !ov.checked})}>
                ${ov.checked ? html`<svg viewBox="0 0 20 20"><path d="M3 10.5l4.5 4.5L17 5" fill="none" stroke="#000" stroke-width="2.6"/></svg>` : nothing}</div>`;
        } else {
            body = html`<img src=${ov.url} draggable="false" alt="">`;
        }
        return html`
            <div class="ov ov-${ov.type} ${sel ? 'sel' : ''} ${inert ? 'inert' : ''}" data-id=${ov.id} style=${style}
                 @pointerdown=${e => { e.stopPropagation(); this._selId = ov.id; }}>
                ${body}
                <div class="ov-bar">
                    <span title="Move" @pointerdown=${e => this._startDrag(ov, 'move', e)}>✥</span>
                    <span title="Delete" @click=${() => this._delOv(ov.id)}>✕</span>
                </div>
                <span class="ov-rs" @pointerdown=${e => this._startDrag(ov, 'resize', e)}></span>
            </div>`;
    }

    _renderEditSidebar() {
        const tool = this._tool;
        const pending = this._overlays.length;
        const sel = this._overlays.find(o => o.id === this._selId && o.page === this.pageNum);
        const hints = {
            view: 'Pick a tool in the palette. The crop frame is shown only while the Crop tool is active.',
            edittext: this._textLines.length
                ? 'Click any highlighted text line, then type the new text. The original is covered with the page background colour.'
                : 'No selectable text on this page (probably a scan). Use Add text instead.',
            text: 'Click on the page to drop a text box.',
            checkbox: 'Click on the page to add a real, clickable checkbox.',
            field: 'Click on the page to add a fillable text field (AcroForm).',
            image: 'Click on the page to place the image.',
        };
        return html`
            <div class="sec">
                <h4>Tool</h4>
                <div class="hint">${hints[tool] || ''}</div>
            </div>
            ${sel ? html`
                <div class="sec">
                    <h4>Selected: ${sel.type}</h4>
                    ${sel.type === 'text' || sel.type === 'replace' ? html`
                        <div class="row">
                            <label>Size (pt)</label>
                            <input type="number" min="4" max="200" step="0.5" class="field-inp" style="width:70px"
                                   .value=${String(Math.round(sel.fontFrac * this._naturalH / RENDER_SCALE * 2) / 2)}
                                   @input=${e => { const v = parseFloat(e.target.value); if (v > 0) this._updOv(sel.id, {fontFrac: v * RENDER_SCALE / this._naturalH}); }}>
                            <label>Colour</label>
                            <input type="color" .value=${sel.color} @input=${e => this._updOv(sel.id, {color: e.target.value})}>
                        </div>
                        ${sel.type === 'replace' ? html`
                            <div class="row"><label>Cover colour</label>
                                <input type="color" .value=${sel.bg} @input=${e => this._updOv(sel.id, {bg: e.target.value})}></div>` : nothing}
                    ` : nothing}
                    ${sel.type === 'check' ? html`
                        <label class="row" style="cursor:pointer"><input type="checkbox" .checked=${sel.checked}
                            @change=${e => this._updOv(sel.id, {checked: e.target.checked})}> Checked by default</label>` : nothing}
                    <button class="pill" @click=${() => this._delOv(sel.id)}>🗑️ Delete</button>
                </div>` : nothing}
            <div class="sec">
                <h4>Edits (${pending})</h4>
                <button class="pill primary" style="justify-content:center; padding:8px 12px;"
                        ?disabled=${!pending || this._busy} @click=${() => this._applyOverlays()}>
                    ${this._busy ? '⏳ Applying...' : (this.embedded ? '✅ Apply edits & Save to Doc' : '✅ Apply edits')}
                </button>
                <button class="pill" ?disabled=${!pending} @click=${() => { this._overlays = []; this._selId = null; }}>↺ Discard edits</button>
                <div class="hint">Text edits cover the original and draw new text (Helvetica). Fields and checkboxes become real PDF form fields.</div>
            </div>`;
    }

    _renderPalette() {
        const isPdf = this._isPdf;
        const tools = [
            ['view', '🖱️', 'Select', true],
            ['crop', '✂️', 'Crop', true],
            ['edittext', '✏️', 'Edit text', isPdf],
            ['text', '🔤', 'Add text', isPdf],
            ['checkbox', '☑️', 'Checkbox', isPdf],
            ['field', '▭', 'Field', isPdf],
            ['image', '🖼️', 'Image', isPdf],
        ];
        return html`
            <div class="palette">
                ${tools.filter(t => t[3]).map(([id, icon, label]) => html`
                    <button class="tool ${this._tool === id ? 'active' : ''}" title=${label} @click=${() => this._setTool(id)}>
                        <span>${icon}</span><small>${label}</small>
                    </button>`)}
                <input id="imgIn" type="file" accept="image/*" hidden @change=${e => this._onImagePicked(e)}>
            </div>`;
    }

    /* ── Pages: Merge, Split, Extract, Reorder, Rotate, Delete ── */

    _togglePageSelect(pNum) {
        const next = new Set(this._selectedPages);
        if (next.has(pNum)) next.delete(pNum);
        else next.add(pNum);
        this._selectedPages = next;
    }

    _getTargetPages() {
        if (this._pageRange.trim()) {
            const parsed = parsePageRange(this._pageRange, this._totalPages);
            if (parsed.length) return parsed;
        }
        return [...this._selectedPages].sort((a, b) => a - b);
    }

    async _mergeFiles(fileList) {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        this._busy = true;
        this._status = `Merging ${files.length} file(s)...`;
        try {
            const basePdf = (this.file && this._isPdf)
                ? await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true})
                : await PDFDocument.create();

            if (this.file && !this._isPdf) {
                files.unshift(this.file);
            }

            for (const f of files) {
                const isPdfFile = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
                if (isPdfFile) {
                    const srcDoc = await PDFDocument.load(await f.arrayBuffer(), {ignoreEncryption: true});
                    const copied = await basePdf.copyPages(srcDoc, srcDoc.getPageIndices());
                    for (const pg of copied) basePdf.addPage(pg);
                } else if (f.type.startsWith('image/')) {
                    const bytes = new Uint8Array(await f.arrayBuffer());
                    const img = f.type === 'image/png' ? await basePdf.embedPng(bytes) : await basePdf.embedJpg(bytes);
                    const pg = basePdf.addPage([img.width, img.height]);
                    pg.drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});
                }
            }
            const outBytes = await basePdf.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, 1, `✅ Merged into ${basePdf.getPageCount()} pages`);
        } catch (err) {
            this._status = `Merge failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _movePage(pNum, delta) {
        if (!this.file || !this._isPdf || this._busy) return;
        const target = pNum + delta;
        if (target < 1 || target > this._totalPages) return;
        this._busy = true;
        try {
            const srcDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const order = srcDoc.getPageIndices();
            const a = pNum - 1, b = target - 1;
            [order[a], order[b]] = [order[b], order[a]];
            const outDoc = await PDFDocument.create();
            const copied = await outDoc.copyPages(srcDoc, order);
            for (const pg of copied) outDoc.addPage(pg);
            const outBytes = await outDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, target, `Moved page ${pNum} → ${target}`);
        } catch (err) {
            this._status = `Reorder failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _rotateSelectedPages(deg) {
        const targets = this._getTargetPages();
        const pagesToRot = targets.length ? targets : [this.pageNum];
        if (!this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        try {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            for (const p of pagesToRot) {
                const pg = pdfDoc.getPage(p - 1);
                pg.setRotation(degrees((pg.getRotation().angle + deg + 360) % 360));
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, this.pageNum, `Rotated ${pagesToRot.length} page(s)`);
        } catch (err) {
            this._status = `Rotate failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _deleteSelectedPages() {
        const targets = this._getTargetPages();
        if (!targets.length || !this.file || !this._isPdf || this._busy) return;
        if (targets.length >= this._totalPages) {
            this._status = 'Cannot delete all pages';
            return;
        }
        this._busy = true;
        try {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            for (const p of [...targets].sort((a, b) => b - a)) {
                pdfDoc.removePage(p - 1);
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, 1, `Deleted ${targets.length} page(s)`);
        } catch (err) {
            this._status = `Delete failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _extractSelectedPages() {
        const targets = this._getTargetPages();
        if (!targets.length || !this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        try {
            const srcDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const outDoc = await PDFDocument.create();
            const copied = await outDoc.copyPages(srcDoc, targets.map(p => p - 1));
            for (const pg of copied) outDoc.addPage(pg);
            const outBytes = await outDoc.save({useObjectStreams: false});
            const blob = new Blob([outBytes], {type: 'application/pdf'});
            const base = this.file.name.replace(/\.pdf$/i, '');
            this._triggerDownload(blob, `${base}_extracted.pdf`);
            this._status = `✅ Extracted ${targets.length} page(s)`;
        } catch (err) {
            this._status = `Extract failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _splitAllPages() {
        if (!this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        try {
            const srcDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const base = this.file.name.replace(/\.pdf$/i, '');
            const count = srcDoc.getPageCount();
            for (let i = 0; i < count; i++) {
                const outDoc = await PDFDocument.create();
                const [pg] = await outDoc.copyPages(srcDoc, [i]);
                outDoc.addPage(pg);
                const bytes = await outDoc.save({useObjectStreams: false});
                this._triggerDownload(new Blob([bytes], {type: 'application/pdf'}), `${base}_p${i + 1}.pdf`);
            }
            this._status = `✅ Split into ${count} PDF files`;
        } catch (err) {
            this._status = `Split failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    /* ── Tools: Metadata, Watermark, Compress ── */

    async _saveMetadata({strip = false} = {}) {
        if (!this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        try {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            if (strip) {
                pdfDoc.setTitle('');
                pdfDoc.setAuthor('');
                pdfDoc.setSubject('');
                pdfDoc.setKeywords([]);
                pdfDoc.setProducer('');
                pdfDoc.setCreator('');
                this._metaTitle = '';
                this._metaAuthor = '';
                this._metaSubject = '';
                this._metaKeywords = '';
            } else {
                pdfDoc.setTitle(this._metaTitle || '');
                pdfDoc.setAuthor(this._metaAuthor || '');
                pdfDoc.setSubject(this._metaSubject || '');
                pdfDoc.setKeywords(this._metaKeywords ? this._metaKeywords.split(',').map(s => s.trim()).filter(Boolean) : []);
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, this.pageNum, strip ? '🧹 Stripped all metadata' : '✅ Metadata saved');
        } catch (err) {
            this._status = `Metadata failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _applyWatermark() {
        const text = (this._watermarkText || '').trim();
        if (!text || !this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        try {
            const pdfDoc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
            for (const page of pdfDoc.getPages()) {
                const {width, height} = page.getSize();
                const size = Math.max(18, Math.min(width, height) * 0.08);
                page.drawText(text, {
                    x: width * 0.18,
                    y: height * 0.42,
                    size,
                    font,
                    color: rgb(0.75, 0.15, 0.15),
                    opacity: this._watermarkOpacity,
                    rotate: degrees(38),
                });
            }
            const outBytes = await pdfDoc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(outBytes, this.pageNum, `💧 Applied watermark "${text}"`);
        } catch (err) {
            this._status = `Watermark failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _compressPdf() {
        if (!this.file || !this._isPdf || this._busy) return;
        this._busy = true;
        this._status = 'Compressing PDF pages...';
        try {
            const pdfjsLib = await this._getPdfJs();
            const srcPdf = await pdfjsLib.getDocument({
                data: await this.file.arrayBuffer(),
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                isEvalSupported: false,
                verbosity: 0,
            }).promise;
            const outDoc = await PDFDocument.create();
            for (let p = 1; p <= srcPdf.numPages; p++) {
                const page = await srcPdf.getPage(p);
                const vp = page.getViewport({scale: this._compressScale});
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(vp.width));
                canvas.height = Math.max(1, Math.floor(vp.height));
                await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
                const jpgBlob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', this._quality));
                page.cleanup();
                const img = await outDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
                const newPg = outDoc.addPage([img.width, img.height]);
                newPg.drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});
            }
            try { await srcPdf.destroy(); } catch {}
            const outBytes = await outDoc.save({useObjectStreams: true});
            const beforeKb = Math.round(this.file.size / 1024);
            const afterKb = Math.round(outBytes.byteLength / 1024);
            await this._commitNewPdfBytes(outBytes, 1, `📉 Compressed: ${beforeKb} KB → ${afterKb} KB`);
        } catch (err) {
            this._status = `Compress failed: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    _triggerDownload(blob, filename) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    _downloadResult() {
        const blob = this._lastResultBlob || this.file;
        if (!blob) return;
        this._triggerDownload(blob, this.file?.name || 'adjusted.pdf');
    }

    /** Size (mm) for a new illustration page: the current PDF page, else A4 portrait. */
    async _illustrationPageSize() {
        if (this.file && this._isPdf) {
            try {
                const doc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
                const pg = doc.getPage(Math.max(0, Math.min(this.pageNum - 1, doc.getPageCount() - 1)));
                let {width, height} = pg.getSize();
                if (pg.getRotation().angle % 180) [width, height] = [height, width];
                return {w: (width * 25.4) / 72, h: (height * 25.4) / 72};
            } catch { /* fall through to A4 */ }
        }
        return {w: 210, h: 297};
    }

    /** Which pages of the open PDF are illustration pages (carry a stored source). Runs after every load, so moves and merges are followed. */
    async _scanIllustrations() {
        const found = new Set();
        if (this.file && this._isPdf) {
            try {
                const doc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
                doc.getPages().forEach((pg, i) => { if (pg.node.get(SRC_KEY)) found.add(i + 1); });
            } catch { /* not readable: no illustration pages */ }
        }
        this._illusPages = found;
    }

    /** Which page the Illustration actions mean: the single page ticked in the Pages tab, else the one on screen. */
    _illusTarget() {
        const sel = [...this._selectedPages];
        return sel.length === 1 ? sel[0] : this.pageNum;
    }

    /** Opens the illustration editor (the picture-book component, embedded) on a blank page. */
    async _openIllustration() {
        if (this._busy) return;
        this._status = 'Loading the illustration editor…';
        try {
            await import('../picture-book/picture-book.js');
            this._illus = {...(await this._illustrationPageSize())};
            this._status = '';
        } catch (err) {
            this._status = `Cannot open the illustration editor: ${err.message}`;
        }
    }

    /** Re-opens an illustration page in the editor, from the source stored inside the PDF. Saving replaces the page in place. */
    async _editIllustration(pageNum = this._illusTarget()) {
        if (this._busy || !this.file || !this._isPdf) return;
        this._status = 'Loading the illustration…';
        try {
            const doc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
            const json = readIllustrationSource(doc, doc.getPage(pageNum - 1));
            if (!json) { this._status = `Page ${pageNum} is not an illustration page that can be edited.`; return; }
            const source = JSON.parse(json);
            await import('../picture-book/picture-book.js');
            this._illus = {w: source.page.w, h: source.page.h, source, replace: pageNum};
            this._status = '';
        } catch (err) {
            this._status = `Cannot open the illustration: ${err.message}`;
        }
    }

    /**
     * The editor returns a PDF of its pages plus an editable source for each. A new illustration is inserted after the current page
     * (or starts a PDF); an edited one replaces its page in place (extra pages added while editing follow it).
     */
    async _illustrationSaved(e) {
        const {pdf: blob, sources = []} = e.detail || {};
        const replace = this._illus?.replace || 0;
        this._illus = null;
        if (!blob) return;
        this._busy = true;
        this._status = replace ? 'Saving the illustration…' : 'Adding the illustration page…';
        try {
            const src = await PDFDocument.load(await blob.arrayBuffer());
            let doc;
            let at = 0;
            if (this.file && this._isPdf) {
                doc = await PDFDocument.load(await this.file.arrayBuffer(), {ignoreEncryption: true});
                if (replace) { at = replace - 1; doc.removePage(at); } else at = Math.min(this.pageNum, doc.getPageCount());
            } else {
                doc = await PDFDocument.create();
                if (this.file) { // an image becomes page 1
                    const bytes = new Uint8Array(await this.file.arrayBuffer());
                    const img = this.file.type === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
                    doc.addPage([img.width, img.height]).drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});
                    at = 1;
                }
            }
            const pages = await doc.copyPages(src, src.getPageIndices());
            pages.forEach((pg, i) => {
                if (sources[i]) writeIllustrationSource(doc, pg, sources[i]);
                doc.insertPage(at + i, pg);
            });
            const out = await doc.save({useObjectStreams: false});
            await this._commitNewPdfBytes(out, at + 1, replace ? '✅ Illustration saved' : `✅ Added ${pages.length} illustration page${pages.length === 1 ? '' : 's'}`);
        } catch (err) {
            this._status = `Could not ${replace ? 'save' : 'add'} the page: ${err.message}`;
        } finally {
            this._busy = false;
        }
    }

    render() {
        const c = this._corners;
        const pointsStr = c.map(p => `${p.x},${p.y}`).join(' ');
        const LABELS = ['TL', 'TR', 'BR', 'BL'];
        const COLORS = ['#00C9A7', '#38bdf8', '#f43f5e', '#a78bfa'];

        return html`
            <div class="topbar">
                <span class="title">🧰 PDF Toolbox</span>
                ${!this.embedded ? html`
                    <label class="pill" style="cursor:pointer;">
                        📂 Open
                        <input type="file" accept="application/pdf,image/*" hidden
                               @change=${e => { const f = e.target.files?.[0]; if (f) this._loadInputFile(f, 1); }}>
                    </label>
                    <button class="pill primary" ?disabled=${!this.file || this._busy} @click=${() => this._downloadResult()}>
                        💾 Download
                    </button>
                ` : html`
                    <button class="pill" @click=${() => this.dispatchEvent(new CustomEvent('pdf-adjust-close', {bubbles: true, composed: true}))}>
                        ✕ Close
                    </button>
                `}
                <button class="pill tab ${this._tab === 'edit' ? 'active' : ''}" @click=${() => { this._tab = 'edit'; }}>🖊️ Edit</button>
                ${this._isPdf ? html`
                    <button class="pill tab ${this._tab === 'pages' ? 'active' : ''}" @click=${() => {
                        this._tab = 'pages';
                        if (!this._pageThumbs.length) this._loadAllPageThumbs();
                    }}>📑 Pages (${this._totalPages})</button>
                    <button class="pill tab ${this._tab === 'tools' ? 'active' : ''}" @click=${() => { this._tab = 'tools'; }}>🔐 Tools</button>
                ` : nothing}
                ${this._tab === 'edit' && this._isPdf && this._totalPages > 1 ? html`
                    <button class="pill" ?disabled=${this.pageNum <= 1 || this._loading}
                            @click=${() => { this.pageNum = Math.max(1, this.pageNum - 1); this._renderCurrentPage(); }}>◀</button>
                    <span style="font-size:0.82em;">p.${this.pageNum}/${this._totalPages}</span>
                    <button class="pill" ?disabled=${this.pageNum >= this._totalPages || this._loading}
                            @click=${() => { this.pageNum = Math.min(this._totalPages, this.pageNum + 1); this._renderCurrentPage(); }}>▶</button>
                ` : nothing}
                ${this._isPdf && this._illusPages.has(this.pageNum) ? html`
                    <button class="pill primary" ?disabled=${this._busy} title="This page is an illustration page: open it in the illustration editor" @click=${() => this._editIllustration(this.pageNum)}>🎨 Edit illustration</button>
                ` : nothing}
                <span class="status-text" title=${this._status}>${this._status}</span>
            </div>

            <div class="workspace"
                 @dragover=${e => e.preventDefault()}
                 @drop=${e => {
                     e.preventDefault();
                     const files = e.dataTransfer?.files;
                     if (!files?.length) return;
                     if (!this.file) this._loadInputFile(files[0], 1);
                     else this._mergeFiles(files);
                 }}>
                ${this.file && this._tab === 'edit' ? this._renderPalette() : nothing}
                <div class="stage ${this._tab === 'pages' ? 'pages-stage' : ''}">
                    ${!this.file ? html`
                        <div class="drop-zone">
                            <div style="font-size:2em; margin-bottom:8px;">🧰</div>
                            <div style="font-weight:700; color:#e2e8f0; margin-bottom:6px;">Client-Side PDF Toolbox</div>
                            <div style="font-size:0.85em;">Drop a PDF or Image to Crop, Deskew, Merge, Split, Reorder, Watermark, Strip Metadata, or Compress — zero server upload.</div>
                            <button class="pill" style="margin-top:14px;" @click=${() => this._openIllustration()}>🎨 Or start with a blank illustration page</button>
                        </div>
                    ` : this._tab === 'pages' ? html`
                        <div class="pages-grid">
                            ${Array.from({length: this._totalPages}, (_, i) => i + 1).map(pNum => {
                                const thumb = this._pageThumbs.find(t => t.pageNum === pNum);
                                const sel = this._selectedPages.has(pNum);
                                return html`
                                    <div class="page-card ${sel ? 'selected' : ''}" @click=${() => this._togglePageSelect(pNum)} @dblclick=${() => { if (this._illusPages.has(pNum)) this._editIllustration(pNum); }}>
                                        ${thumb?.url ? html`<img src=${thumb.url} alt="Page ${pNum}">` : html`<div style="height:150px; display:flex; align-items:center; justify-content:center; color:#64748b;">p.${pNum}</div>`}
                                        <div class="page-card-bar">
                                            <label style="display:flex; align-items:center; gap:4px;" @click=${e => e.stopPropagation()}>
                                                <input type="checkbox" .checked=${sel} @change=${() => this._togglePageSelect(pNum)}>
                                                <b>p.${pNum}</b>${this._illusPages.has(pNum) ? html`<span title="Illustration page: double-click to edit">🎨</span>` : nothing}
                                            </label>
                                            <div style="display:flex; gap:3px;" @click=${e => e.stopPropagation()}>
                                                <button class="pill" style="padding:1px 5px;" ?disabled=${pNum <= 1 || this._busy} @click=${() => this._movePage(pNum, -1)} title="Move left">◀</button>
                                                <button class="pill" style="padding:1px 5px;" ?disabled=${pNum >= this._totalPages || this._busy} @click=${() => this._movePage(pNum, 1)} title="Move right">▶</button>
                                            </div>
                                        </div>
                                    </div>
                                `;
                            })}
                        </div>
                    ` : this._loading ? html`<div>⏳ Rendering page...</div>` : html`
                        ${this._tool === 'crop' && this._draggingIdx != null ? html`
                            <canvas class="loupe ${this._draggingIdx === 0 || this._draggingIdx === 3 ? 'right' : 'left'}"
                                    width="112" height="112"></canvas>
                        ` : nothing}
                        <div class="canvas-box" @pointerdown=${e => this._onBoxPointerDown(e)}
                             style="${(!this._isPdf || this._rotation % 90 !== 0) && this._rotation ? `transform: rotate(${this._rotation}deg);` : ''}">
                            <img src=${this._previewUrl} alt="Document preview">
                            ${this._tool === 'edittext' ? this._textLines
                                .filter(l => !this._overlays.some(o => o.page === this.pageNum && o.lineKey === l.key))
                                .map(l => html`<div class="tl" title=${l.str}
                                    style="left:${l.x * 100}%;top:${l.y * 100}%;width:${l.w * 100}%;height:${l.h * 100}%;"
                                    @pointerdown=${e => { e.stopPropagation(); this._editLine(l); }}></div>`) : nothing}
                            ${this._overlays.filter(o => o.page === this.pageNum).map(o => this._renderOverlay(o))}
                            ${this._tool === 'crop' ? html`
                                <svg class="quad-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                                    <polygon points=${pointsStr} fill="rgba(0, 201, 167, 0.14)" stroke="#00C9A7" stroke-width="0.6"/>
                                </svg>
                                ${c.map((p, i) => html`
                                    <div class="knob k${i}" style="left:${p.x}%; top:${p.y}%;"
                                         @pointerdown=${e => this._onKnobDown(i, e)}></div>
                                `)}` : nothing}
                        </div>
                    `}
                </div>

                <div class="sidebar">
                    ${this._tab === 'pages' ? html`
                        <div class="sec">
                            <h4>Illustration</h4>
                            <button class="pill primary" style="justify-content:center;" ?disabled=${this._busy} @click=${() => this._openIllustration()}>🎨 New illustration page…</button>
                            <button class="pill" style="justify-content:center;" ?disabled=${this._busy || !this._illusPages.has(this._illusTarget())} @click=${() => this._editIllustration()}>✎ Edit illustration (page ${this._illusTarget()})</button>
                            <div style="font-size:0.75em; color:#94a3b8;">Stickers, cutouts, pictures and formatted text on a blank page the size of this one, added after page ${this.pageNum}.
                                ${this._illusPages.size ? `This PDF has ${this._illusPages.size} illustration page${this._illusPages.size === 1 ? '' : 's'} (marked 🎨), still editable: tick one page, or double-click it.` : ''}</div>
                        </div>
                        <div class="sec">
                            <h4>Merge &amp; Add</h4>
                            <label class="pill primary" style="justify-content:center; cursor:pointer;">
                                ➕ Merge PDFs / Images
                                <input type="file" multiple accept="application/pdf,image/*" hidden
                                       @change=${e => { if (e.target.files?.length) this._mergeFiles(e.target.files); }}>
                            </label>
                        </div>
                        <div class="sec">
                            <h4>Split &amp; Extract</h4>
                            <input class="field-inp" type="text" placeholder="Range e.g. 1-3, 5 (or use checkboxes)"
                                   .value=${this._pageRange}
                                   @input=${e => { this._pageRange = e.target.value; }}>
                            <div class="row">
                                <button class="pill" @click=${() => { this._selectedPages = new Set(Array.from({length: this._totalPages}, (_, i) => i + 1)); }}>☑ All</button>
                                <button class="pill" @click=${() => { this._selectedPages = new Set(); this._pageRange = ''; }}>☐ Clear</button>
                            </div>
                            <button class="pill" ?disabled=${this._busy} @click=${() => this._extractSelectedPages()}>📤 Extract Selected / Range</button>
                            <button class="pill" ?disabled=${this._busy} @click=${() => this._splitAllPages()}>✂️ Split Every Page</button>
                        </div>
                        <div class="sec">
                            <h4>Page Actions</h4>
                            <div class="row">
                                <button class="pill" ?disabled=${this._busy} @click=${() => this._rotateSelectedPages(-90)}>↺ -90°</button>
                                <button class="pill" ?disabled=${this._busy} @click=${() => this._rotateSelectedPages(90)}>↻ +90°</button>
                            </div>
                            <button class="pill" ?disabled=${this._busy || !this._getTargetPages().length} @click=${() => this._deleteSelectedPages()}>🗑️ Delete Selected</button>
                        </div>
                    ` : this._tab === 'tools' ? html`
                        <div class="sec">
                            <h4>Metadata &amp; Privacy</h4>
                            <input class="field-inp" placeholder="Title" .value=${this._metaTitle} @input=${e => { this._metaTitle = e.target.value; }}>
                            <input class="field-inp" placeholder="Author" .value=${this._metaAuthor} @input=${e => { this._metaAuthor = e.target.value; }}>
                            <input class="field-inp" placeholder="Subject" .value=${this._metaSubject} @input=${e => { this._metaSubject = e.target.value; }}>
                            <input class="field-inp" placeholder="Keywords (comma-separated)" .value=${this._metaKeywords} @input=${e => { this._metaKeywords = e.target.value; }}>
                            <div class="row">
                                <button class="pill primary" ?disabled=${this._busy} @click=${() => this._saveMetadata({strip: false})}>💾 Save Info</button>
                                <button class="pill" ?disabled=${this._busy} @click=${() => this._saveMetadata({strip: true})}>🧹 Strip All</button>
                            </div>
                        </div>
                        <div class="sec">
                            <h4>Watermark</h4>
                            <input class="field-inp" placeholder="Watermark text" .value=${this._watermarkText} @input=${e => { this._watermarkText = e.target.value; }}>
                            <button class="pill" ?disabled=${this._busy} @click=${() => this._applyWatermark()}>💧 Stamp All Pages</button>
                        </div>
                        <div class="sec">
                            <h4>Compress PDF</h4>
                            <label style="font-size:0.78em; color:#94a3b8;">JPEG Quality: ${Math.round(this._quality * 100)}%</label>
                            <input type="range" min="0.3" max="0.95" step="0.05" .value=${String(this._quality)}
                                   @input=${e => { this._quality = +e.target.value; }}>
                            <button class="pill" ?disabled=${this._busy} @click=${() => this._compressPdf()}>📉 Compress PDF</button>
                        </div>
                    ` : this._tool !== 'crop' ? this._renderEditSidebar() : html`
                        <div class="sec">
                            <h4>Crop &amp; Perspective</h4>
                            <div class="row">
                                <label style="display:flex; align-items:center; gap:5px; cursor:pointer;">
                                    <input type="checkbox" .checked=${this._snapEdges} @change=${e => { this._snapEdges = e.target.checked; }}>
                                    Snap Rectangle
                                </label>
                                ${this._isPdf && this._totalPages > 1 ? html`
                                    <label style="display:flex; align-items:center; gap:5px; cursor:pointer;">
                                        <input type="checkbox" .checked=${this._applyAllPages} @change=${e => { this._applyAllPages = e.target.checked; }}>
                                        All Pages
                                    </label>
                                ` : nothing}
                            </div>
                            <div class="nudge-grid">
                                ${c.map((_, i) => html`
                                    <div><span class="dot" style="background:${COLORS[i]}"></span>${LABELS[i]}</div>
                                    <div class="row">
                                        <button class="pill" style="padding:2px 6px;" @click=${() => this._nudge(i, -1, 0)}>◀</button>
                                        <button class="pill" style="padding:2px 6px;" @click=${() => this._nudge(i, 0, -1)}>▲</button>
                                        <button class="pill" style="padding:2px 6px;" @click=${() => this._nudge(i, 0, 1)}>▼</button>
                                        <button class="pill" style="padding:2px 6px;" @click=${() => this._nudge(i, 1, 0)}>▶</button>
                                    </div>
                                `)}
                            </div>
                            <div class="row">
                                <button class="pill" ?disabled=${this._busy || this._loading} @click=${() => this._autoDetectQuad()} title="Detect document corners with U2Net">✨ Auto Detect (U2Net)</button>
                                <button class="pill" @click=${() => { this._corners = DEFAULT_CORNERS(); }}>↺ Reset Quad</button>
                            </div>
                        </div>

                        <div class="sec">
                            <h4>Rotate &amp; Straighten</h4>
                            <div class="row">
                                <button class="pill" @click=${() => this._rotate(-90)} title="-90°">↺ -90°</button>
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(-1)}>-1</button>
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(-0.5)}>-.5</button>
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(-0.1)}>-.1</button>
                                <input type="number" step="0.1" min="0" max="359.99"
                                       .value=${String(this._rotation)}
                                       @change=${e => this._setRotation(e.target.value)}
                                       style="width:54px; padding:3px 4px; font-size:0.85em; background:#1e293b; color:#e2e8f0; border:1px solid #475569; border-radius:4px; text-align:center;">
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(0.1)}>+.1</button>
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(0.5)}>+.5</button>
                                <button class="pill" style="padding:3px 6px;" @click=${() => this._rotate(1)}>+1</button>
                                <button class="pill" @click=${() => this._rotate(90)} title="+90°">↻ +90°</button>
                            </div>
                        </div>

                        <div class="sec">
                            <h4>Apply</h4>
                            <div style="font-size:0.78em; color:#94a3b8;">
                                ${this._isPdf && this._isRectangular() && (this._rotation % 90 === 0)
                                    ? 'Mode: Lossless vector PDF CropBox'
                                    : 'Mode: Perspective / Raster warp'}
                            </div>
                            <button class="pill primary" style="justify-content:center; padding:8px 12px;"
                                    ?disabled=${!this.file || this._busy || this._loading}
                                    @click=${() => this._applyAndEmit()}>
                                ${this._busy ? '⏳ Applying...' : (this.embedded ? '✅ Apply & Save to Doc' : '✂️ Apply Crop / Adjust')}
                            </button>
                        </div>
                    `}
                </div>
            </div>
            ${this._illus ? html`
                <div class="illus-dialog">
                    <tc-picture-book embedded .pageSize=${this._illus} .source=${this._illus.source || null}
                                     @illustration-save=${(e) => this._illustrationSaved(e)}
                                     @illustration-close=${() => { this._illus = null; }}></tc-picture-book>
                </div>` : nothing}
        `;
    }
}

if (!customElements.get('tc-pdf-adjust')) customElements.define('tc-pdf-adjust', PdfAdjust);
