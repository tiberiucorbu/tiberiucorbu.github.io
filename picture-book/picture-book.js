import {css, html, LitElement, nothing, svg, unsafeCSS} from 'lit';
import {unsafeHTML} from '/node_modules/lit-html/directives/unsafe-html.js';
import {getPreferredBcp47} from '/website-commons/lang.js';
import '/website-commons/js/sticker-manager.js';
import {removeBackground} from '/website-commons/js/cutout.js';
import {saveSticker} from '/website-commons/js/sticker-store.js';
import {bytesToDataUrl, startRecording, toWav} from '/website-commons/js/wav.js';
import {createNarrator, hasNarration, narrationEntries} from './narrate.js';
import {mdToText} from './markdown.js';
import {BACKGROUNDS, FONTS, PAGE_SIZES, TEXT_PRESETS, bgCss, bgIsDark, labelOf, newBook, newPage, pageSize, rid} from './model.js';
import {PAGE_CSS, itemBox, itemInner, pageHtml} from './render.js';
import {deleteBook, getBook, lastBookId, listBooks, saveBook} from './store.js';
import {download, fileName, htmlBlob, jsonBlob, manifestBlob, parseBookJson, pdfBlob} from './export.js';
import {importPagesFromFiles, rasterizePageForWand, runMagicWand, runMarkerSelect} from './pdf-import.js';

const MAX_IMG = 1600; // longest side kept for pictures, to keep a book light
const round1 = (v) => Math.round(v * 10) / 10;

let emojiLib = null;
const loadEmojis = () => (emojiLib ||= fetch('/website-commons/media/emoji-lib.json').then((r) => r.json()).then((o) => Object.values(o)));

/** Read an image file/blob/data URL, scale it down if huge, keep transparency (PNG) where there may be some. */
async function toAsset(src, type = 'image/png') {
    const url = typeof src === 'string' ? src : await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(src); });
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_IMG / Math.max(img.naturalWidth, img.naturalHeight));
    if (k === 1 && url.startsWith('data:image/')) return {src: url, w: img.naturalWidth, h: img.naturalHeight};
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const jpeg = /jpe?g/.test(src.type || type) && !/png|webp|gif/.test(src.type || '');
    return {src: c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9), w: c.width, h: c.height};
}

export class TcPictureBook extends LitElement {
    static properties = {
        embedded: {type: Boolean, reflect: true},
        hosted: {type: Boolean, reflect: true},
        bookOnly: {type: Boolean},
        pageSize: {type: Object},
        source: {type: Object},
        badges: {type: Object},
        defaultTab: {type: String},
        book: {state: true}, cur: {state: true}, sel: {state: true}, also: {state: true},
        snapLines: {state: true}, snapOn: {state: true}, guidesOn: {state: true}, toPage: {state: true},
        tab: {state: true}, books: {state: true}, dlg: {state: true},
        tool: {state: true},            // 'select' | 'box' | 'poly' | 'wand' | 'marker'
        wandKind: {state: true},        // 'color' | 'text'
        wandTol: {state: true},
        wandGap: {state: true},         // 'tight' | 'normal' | 'paragraph'
        markerRadius: {state: true},    // mm
        markerSmart: {state: true},     // true = SAM 2.1 AI object select, false = freehand paint
        markerGranularity: {state: true}, // 'whole' | 'detail'
        markerOp: {state: true},        // 'new' | 'add' | 'sub' (Ctrl = add, Alt = subtract)
        markerMod: {state: true},       // live visual modifier ('new' | 'add' | 'sub') from Ctrl/Alt keys
        sam2Cached: {state: true},      // true once SAM 2.1 ONNX weights are cached in browser Cache API
        markerPts: {state: true},
        markerCursor: {state: true},
        draftRect: {state: true},
        polyPts: {state: true},
        polyCursor: {state: true},
        showZones: {state: true},
        zoom: {state: true},
        emojiQ: {state: true}, emojiGroup: {state: true}, emojis: {state: true}, libSticker: {state: true},
        mode: {state: true}, speaking: {state: true}, recording: {state: true},
        busy: {state: true}, note: {state: true}, error: {state: true},
        canUndo: {state: true}, canRedo: {state: true}, saved: {state: true},
    };

    static styles = [unsafeCSS(PAGE_CSS), css`
        :host { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 8px; background: #121212; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        :host([hosted]) { height: min(72vh, 660px); min-height: 480px; border: 1px solid var(--border); border-radius: 10px; }
        * { box-sizing: border-box; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 5px 10px; }
        button.primary { background: var(--accent); color: #002; font-weight: 600; }
        button.ghost { border-color: var(--border); color: var(--text); }
        button.sm { padding: 3px 8px; font-size: 12.5px; }
        button:disabled { opacity: .4; cursor: default; }
        input, select, textarea { font: inherit; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 5px 8px; max-width: 100%; }
        textarea { width: 100%; resize: vertical; }
        label.f { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
        h3 { margin: 12px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        .row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
        .muted { color: var(--muted); font-size: 12.5px; }
        .error { color: #ff6b6b; font-size: 13px; }
        .top, .strip { flex: none; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px; }
        .top { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
        .subbar { flex: none; display: flex; gap: 8px; align-items: center; flex-wrap: nowrap; height: 40px; min-height: 40px; max-height: 40px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; background: var(--surface2); border: 1px solid var(--border); border-radius: 8px; padding: 0 10px; margin-bottom: 8px; font-size: 12.5px; }
        .subbar::-webkit-scrollbar { display: none; }
        .subbar > * { flex: none; white-space: nowrap; }
        .subbar .sub-hint { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .title { font-size: 17px; font-weight: 600; background: transparent; border-color: transparent; width: 220px; }
        .title:hover, .title:focus { border-color: var(--border); background: var(--surface2); }
        .chip { font-size: 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 999px; padding: 2px 10px; color: var(--muted); cursor: copy; }
        .spacer { flex: 1; }
        .sep { width: 1px; height: 20px; background: var(--border); margin: 0 2px; }
        .save-state { display: inline-block; min-width: 52px; }
        .work { flex: 1; min-height: 0; display: grid; grid-template-columns: 255px minmax(0, 1fr) 295px; gap: 10px; }
        :host([hosted]) .work { grid-template-columns: 280px minmax(0, 1fr) 275px; }
        @media (max-width: 900px) { :host { overflow: auto; padding-bottom: 34px; } :host([hosted]) { height: auto; } .work, :host([hosted]) .work { flex: none; height: auto; grid-template-columns: 1fr; } .stage-wrap { height: 110vw; max-height: 80vh; } .panel { max-height: 380px; } }
        .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px; overflow: auto; scrollbar-gutter: stable; min-width: 0; min-height: 0; }
        .tabs { display: flex; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
        .tabs button { padding: 3px 7px; font-size: 12.5px; border-color: var(--border); color: var(--text); }
        .tabs button.on { border-color: var(--accent); color: var(--accent); }
        .egrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(38px, 1fr)); gap: 3px; margin-top: 8px; }
        .egrid button { font-size: 22px; padding: 2px; border-color: transparent; line-height: 1.2; }
        .egrid button:hover { background: var(--surface2); border-color: var(--border); }
        .assets { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
        .assets img { width: 52px; height: 52px; object-fit: contain; background: repeating-conic-gradient(#333 0 25%, #2a2a2a 0 50%) 0 0 / 12px 12px; border-radius: 6px; cursor: pointer; border: 1px solid var(--border); }
        .zlist { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
        .zrow { display: flex; gap: 6px; align-items: center; padding: 5px 8px; border-radius: 7px; border: 1px solid var(--border); background: var(--surface2); font-size: 12.5px; cursor: pointer; }
        .zrow.on { border-color: var(--accent); }
        .zrow .zlbl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .zpill { font-size: 10.5px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); white-space: nowrap; }
        .zpill.bound { border-color: var(--accent); color: var(--accent); background: rgba(0, 201, 167, .12); }
        .zpill.bin { border-color: #c084fc; color: #e9d5ff; background: rgba(168, 85, 247, .22); }
        .zpill.launch { border-color: #e879f9; color: #fae8ff; background: rgba(232, 121, 249, .24); }
        .stage-wrap { position: relative; min-width: 0; min-height: 0; display: flex; }
        .stagebox { flex: 1; container-type: size; background: #101010; border: 1px solid var(--border); border-radius: 10px; min-width: 0; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
        .stage-toasts { position: absolute; left: 12px; right: 12px; bottom: 12px; display: flex; flex-direction: column; align-items: center; gap: 6px; pointer-events: none; z-index: 20; }
        .toast-pill { pointer-events: auto; max-width: min(560px, 100%); padding: 6px 12px; border-radius: 999px; font-size: 12.5px; line-height: 1.3; background: rgba(24, 24, 28, 0.92); border: 1px solid var(--border); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55); backdrop-filter: blur(6px); display: inline-flex; align-items: center; gap: 8px; }
        .toast-pill.busy { color: var(--text); border-color: var(--border); }
        .toast-pill.note { color: var(--accent); border-color: rgba(0, 201, 167, 0.45); }
        .toast-pill.err { color: #ff8080; border-color: rgba(255, 107, 107, 0.55); }
        .toast-pill button.x { border: none; background: transparent; color: inherit; padding: 0 2px; font-size: 13px; line-height: 1; opacity: .7; }
        .toast-pill button.x:hover { opacity: 1; }
        .stage-pad { display: flex; min-width: 100%; min-height: 100%; padding: 48px; }
        .stage { position: relative; margin: auto; flex: none; width: calc(min(100cqw - 96px, (100cqh - 96px) * var(--ar)) * var(--zoom, 1)); aspect-ratio: var(--ar); box-shadow: 0 4px 24px #000a; outline: 1px solid rgba(255, 255, 255, .2); user-select: none; touch-action: none; }
        .work.edit .stage .pb-page { overflow: visible; }
        .work.read .stage .pb-page { overflow: hidden; }
        .zoom-grp { display: inline-flex; align-items: center; gap: 2px; }
        .zoom-grp button { padding: 3px 7px; font-size: 12px; min-width: 28px; }
        .zoom-grp .zoom-pct { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; }
        .pg-dims { display: grid; grid-template-columns: 1fr 1fr auto; gap: 5px; align-items: end; margin-top: 6px; }
        .pg-dims input { width: 100%; padding: 4px 5px; }
        .stage.over { outline: 3px dashed var(--accent); }
        .stage.tool-box, .stage.tool-poly, .stage.tool-marker { cursor: crosshair; }
        .stage.tool-wand { cursor: cell; }
        .stage.tool-box .it, .stage.tool-poly .it, .stage.tool-wand .it, .stage.tool-marker .it { pointer-events: none; }
        .it { cursor: move; }
        .work.read { grid-template-columns: minmax(0, 1fr); }
        .work.read .panel { display: none; }
        :host([hosted]) .work.read { grid-template-columns: 280px minmax(0, 1fr); }
        :host([hosted]) .work.read .panel.left { display: block; }
        :host([hosted]) .work.read .panel.left .edit-only { display: none; }
        .work.read .it { cursor: default; }
        .work.read .it.pb-tap { cursor: pointer; }
        .work.read .it.pb-tap:hover { filter: drop-shadow(0 0 1cqw rgba(0, 201, 167, .8)); }
        .badge { position: absolute; left: 0; top: 0; font-size: 11px; background: #00C9A7; color: #002; border-radius: 999px; padding: 0 4px; line-height: 16px; pointer-events: none; transform: translate(-30%, -30%); }
        .host-badge { position: absolute; top: 2px; right: 2px; background: rgba(0, 201, 167, .94); color: #002; font: 700 10px/1.25 system-ui, sans-serif; padding: 1px 5px; border-radius: 999px; pointer-events: none; box-shadow: 0 1px 4px #0008; z-index: 3; }
        .host-badge.bin { background: rgba(168, 85, 247, .94); color: #fff; }
        .host-badge.launch { background: rgba(232, 121, 249, .96); color: #1b0526; }
        .work.read .badge { display: none; }
        .rec { color: #ff6b6b; border-color: #ff6b6b; }
        .it.sel { outline: 2px solid var(--accent); outline-offset: 1px; }
        .it.also { outline: 2px dashed var(--accent); outline-offset: 1px; }
        .it.host-active { animation: pb-pulse .85s ease-in-out infinite; outline: 2px solid var(--accent); }
        .draft-box { position: absolute; pointer-events: none; border: 2px solid var(--accent); background: rgba(0, 201, 167, .22); border-radius: 4px; z-index: 8; }
        .poly-overlay, .marker-overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 8; overflow: visible; }
        .ruler { position: absolute; z-index: 6; background: #1a1a1a; border: 1px solid #333; }
        .ruler.t { left: 0; right: 0; top: -20px; height: 18px; cursor: s-resize; }
        .ruler.l { top: 0; bottom: 0; left: -20px; width: 18px; cursor: e-resize; }
        .guide { position: absolute; z-index: 5; }
        .guide.x { top: 0; bottom: 0; width: 11px; margin-left: -5px; cursor: ew-resize; }
        .guide.y { left: 0; right: 0; height: 11px; margin-top: -5px; cursor: ns-resize; }
        .guide i { position: absolute; background: #ff4fa3; }
        .guide.locked { pointer-events: none; }
        .guide.locked i { background: #a98bff; }
        .guide.x i { left: 5px; top: 0; bottom: 0; width: 1px; }
        .guide.y i { top: 5px; left: 0; right: 0; height: 1px; }
        .snapline { position: absolute; z-index: 7; background: var(--accent); pointer-events: none; }
        .snapline.x { top: 0; bottom: 0; width: 1px; }
        .snapline.y { left: 0; right: 0; height: 1px; }
        .al { display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px; }
        .al button { padding: 3px 0; font-size: 15px; border-color: var(--border); color: var(--text); }
        .gl { display: flex; gap: 6px; align-items: center; margin-top: 6px; font-size: 12.5px; color: var(--muted); }
        .gl input { width: 80px; }
        .h { position: absolute; width: 16px; height: 16px; border-radius: 50%; background: var(--accent); border: 2px solid #002; touch-action: none; z-index: 4; }
        .h.rs { right: 2px; bottom: 2px; cursor: nwse-resize; }
        .h.rot { left: calc(50% - 8px); top: 2px; cursor: grab; }
        .strip { display: flex; gap: 10px; margin-top: 8px; overflow-x: auto; align-items: flex-end; }
        .thumb { flex: none; width: 68px; cursor: pointer; text-align: center; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .thumb .pv { border: 2px solid var(--border); border-radius: 3px; pointer-events: none; overflow: hidden; }
        .thumb.on .pv { border-color: var(--accent); }
        .thumb.on { color: var(--accent); }
        .swatches { display: flex; gap: 5px; flex-wrap: wrap; }
        .sw { width: 28px; height: 28px; border-radius: 50%; border: 2px solid var(--border); padding: 0; }
        .sw.on { border-color: var(--accent); }
        .nums { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; }
        .nums input { width: 100%; padding: 4px 5px; }
        .tb { display: flex; gap: 4px; margin: 4px 0; }
        .tb button { padding: 1px 8px; border-color: var(--border); color: var(--text); }
        .dlg { position: fixed; inset: 0; background: #000b; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 16px; }
        .dlg > div { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; width: min(560px, 100%); max-height: 86vh; overflow: auto; }
        .bk { display: flex; gap: 8px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--border); }
        .bk b { flex: 1; font-weight: 500; }
    `];

    constructor() {
        super();
        this.embedded = false; this.hosted = false; this.bookOnly = false;
        this.pageSize = null; this.source = null; this.badges = null; this.defaultTab = '';
        this.book = null; this.cur = 0; this.sel = null; this.tab = 'emoji'; this.books = []; this.dlg = '';
        this.tool = 'select'; this.wandKind = 'color'; this.wandTol = 32; this.wandGap = 'normal';
        this.markerRadius = 12; this.markerSmart = localStorage.getItem('picture-book:sam2-consent') === '1'; this.markerGranularity = 'whole';
        this.markerOp = 'new'; this.markerMod = ''; this.markerPts = []; this.markerCursor = null;
        this.sam2Cached = false;
        this._pendingMarkerAction = null;
        this.draftRect = null; this.polyPts = []; this.polyCursor = null; this.showZones = false; this.zoom = 1;
        this.emojiQ = ''; this.emojiGroup = ''; this.emojis = []; this.libSticker = null;
        this.busy = ''; this.note = ''; this.error = ''; this.canUndo = false; this.canRedo = false; this.saved = true;
        this.also = []; this.snapLines = null; this.toPage = true;
        this.snapOn = localStorage.getItem('picture-book:snap') !== '0'; this.guidesOn = localStorage.getItem('picture-book:guides') !== '0';
        this.mode = 'edit'; this.speaking = ''; this.recording = null;
        this._entries = {};
        this._narrator = createNarrator(this._entries, {onStart: (id) => { this.speaking = id; }, onEnd: () => { this.speaking = ''; }});
        this._undo = []; this._redo = []; this._drag = null; this._timer = 0;
        this._wandCache = null; this._lastSourceRef = null;
        this._move = (e) => this._onMove(e);
        this._up = () => this._onUp();
        this._key = (e) => this._onKey(e);
        this._keyUp = (e) => this._syncMarkerMod(e);
        this._flush = () => { if (!this.embedded && !this.hosted && this.book && !this.saved) { clearTimeout(this._timer); saveBook(this.book).then(() => { this.saved = true; }).catch(() => {}); } };
        this._hide = () => { if (document.visibilityState === 'hidden') this._flush(); };
    }

    async connectedCallback() {
        super.connectedCallback();
        if (this.defaultTab) this.tab = this.defaultTab;
        window.addEventListener('pointermove', this._move);
        window.addEventListener('pointerup', this._up);
        window.addEventListener('keydown', this._key);
        window.addEventListener('keyup', this._keyUp);
        window.addEventListener('pagehide', this._flush);
        window.addEventListener('beforeunload', this._flush);
        document.addEventListener('visibilitychange', this._hide);
        loadEmojis().then((list) => { this.emojis = list; });
        this._refreshSam2CacheFlag();

        if (this.hosted) {
            if (this.source?.pages?.length) {
                this._loadHostedSource(this.source);
            }
            return;
        }
        if (this.embedded) { // a scratch book for the host; it is never stored
            let b;
            if (this.source?.pages?.length) { // editing an illustration page made earlier
                b = JSON.parse(JSON.stringify(this.source));
                b.page ||= {w: 210, h: 297};
            } else {
                b = newBook('Illustration');
                const z = this.pageSize;
                if (z?.w > 0 && z?.h > 0) { b.page = {w: round1(z.w), h: round1(z.h)}; b.size = 'custom'; }
            }
            this._open(b);
            return;
        }
        const id = lastBookId();
        let b = id ? await getBook(id).catch(() => null) : null;
        if (!b) { b = newBook(); this._starter(b); }
        this._open(b);
    }

    updated(changed) {
        if (this.hosted && changed.has('source')) {
            if (!this.source) {
                this.book = null; this.sel = null; this.also = []; this.cur = 0; this._lastSourceRef = null;
            } else if (this.source !== this._lastSourceRef) {
                this._loadHostedSource(this.source);
            }
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener('pointermove', this._move);
        window.removeEventListener('pointerup', this._up);
        window.removeEventListener('keydown', this._key);
        window.removeEventListener('keyup', this._keyUp);
        window.removeEventListener('pagehide', this._flush);
        window.removeEventListener('beforeunload', this._flush);
        document.removeEventListener('visibilitychange', this._hide);
        this._narrator.stop();
        if (!this.embedded && !this.hosted && !this.saved && this.book) saveBook(this.book);
    }

    _loadHostedSource(src) {
        this._lastSourceRef = src;
        const sameBook = this.book && this.book.id === src.id;
        const copy = JSON.parse(JSON.stringify(src));
        copy.page ||= {w: 210, h: 297};
        copy.sounds ||= {};
        copy.guides ||= [];
        this._wandCache = null;
        if (sameBook) {
            // Host updated metadata/pages on the same book (e.g. OCR text or appended PDF pages)
            this.book = copy;
            this.cur = Math.min(this.cur, Math.max(0, copy.pages.length - 1));
            if (this.sel && !this.page?.items?.some((i) => i.id === this.sel)) this.sel = null;
            this.also = this.also.filter((id) => this.page?.items?.some((i) => i.id === id));
            this.requestUpdate();
        } else {
            this._open(copy);
        }
    }

    /** Public helper for hosts to jump to a specific page or select an item. */
    selectPage(idx) {
        if (!this.book) return;
        const next = Math.max(0, Math.min(this.book.pages.length - 1, idx));
        this._narrator.stop();
        this._clearDrawing();
        this.cur = next;
        this._setSel(null);
        this._emitPage();
    }

    _starter(b) {
        b.pages[0].items.push({id: rid('it'), type: 'text', x: b.page.w * 0.1, y: b.page.h * 0.08, w: b.page.w * 0.8, rot: 0, md: '# My picture book\n\nTap a text to edit it, add stickers and pictures from the left, or draw interactive zones.', size: 20, font: 'round', align: 'center', color: '#222'});
    }

    // ------------------------------------------------------------------ state ------------------
    get page() { return this.book?.pages?.[this.cur] || null; }
    get ps() { return pageSize(this.book, this.page); }
    get item() { return this.page?.items?.find((i) => i.id === this.sel) || null; }
    /** Everything selected: the primary element first, then the ones added with Shift-click. */
    get picked() { return [this.item, ...this.also.map((id) => this.page?.items?.find((i) => i.id === id))].filter(Boolean); }
    _isPicked(id) { return id === this.sel || this.also.includes(id); }

    _setSel(id, also = []) {
        const prev = this.sel;
        this.sel = id || null;
        this.also = also;
        if (prev !== this.sel) this._emitSelection();
    }

    _emitSelection() {
        this.dispatchEvent(new CustomEvent('selection-change', {
            bubbles: true, composed: true,
            detail: {item: this.item, pageIndex: this.cur, book: this.book},
        }));
    }

    _emitPage() {
        this.dispatchEvent(new CustomEvent('page-change', {
            bubbles: true, composed: true,
            detail: {pageIndex: this.cur, page: this.page, book: this.book},
        }));
    }

    _toggle(id) {
        if (!this.sel) { this._setSel(id); return; }
        if (id === this.sel) { this._setSel(this.also[0] || null, this.also.slice(1)); }
        else this.also = this.also.includes(id) ? this.also.filter((x) => x !== id) : [...this.also, id];
    }

    _clearDrawing() {
        this.draftRect = null;
        this.polyPts = [];
        this.polyCursor = null;
        this.markerPts = [];
        this.markerCursor = null;
        this.snapLines = null;
    }

    setTool(tool) {
        this._clearDrawing();
        this.tool = tool;
        if (tool !== 'select' && this.mode !== 'edit') this.setMode('edit');
    }

    _open(b) {
        this._narrator.stop();
        b.sounds ||= {}; b.guides ||= [];
        this.mode = 'edit'; this.also = []; this._clearDrawing(); this._wandCache = null;
        this.book = b; this.cur = 0; this.sel = null; this._undo = []; this._redo = []; this._sync(); this.saved = true;
        if (!this.embedded && !this.hosted) localStorage.setItem('picture-book:last', b.id);
        this._emitPage();
        this._emitSelection();
    }

    _sync() { this.canUndo = this._undo.length > 0; this.canRedo = this._redo.length > 0; }

    /** Everything an undo has to bring back: pages, guides (with their locks), paper size and the title. Images and sounds are not in it: they only ever grow. */
    _snapshot() { return JSON.stringify({p: this.book.pages, g: this.book.guides, s: this.book.size, pg: this.book.page, t: this.book.title}); }

    _restore(st) {
        this.book.pages = st.p; this.book.guides = st.g; this.book.size = st.s; this.book.page = st.pg; this.book.title = st.t;
    }

    /** One undo step per burst of typing, not per keystroke. Call before mutating. */
    _burst() {
        if (!this._typing) this._push();
        clearTimeout(this._typing);
        this._typing = setTimeout(() => { this._typing = 0; }, 800);
    }

    /** Remember the state before a change. Call this BEFORE mutating. */
    _push() {
        this._undo.push(this._snapshot());
        if (this._undo.length > 100) this._undo.shift();
        this._redo = [];
        this._sync();
    }

    _changed({emitNow = false} = {}) {
        this._wandCache = null;
        if (this.book) this.book.updated = new Date().toISOString();
        if (this.hosted) {
            this.requestUpdate();
            clearTimeout(this._timer);
            const fire = () => {
                const snap = JSON.parse(JSON.stringify(this.book));
                this._lastSourceRef = snap;
                this.dispatchEvent(new CustomEvent('book-change', {
                    bubbles: true, composed: true,
                    detail: {book: snap, pageIndex: this.cur},
                }));
            };
            if (emitNow) fire();
            else this._timer = setTimeout(fire, 180);
            return;
        }
        if (this.embedded) { this.requestUpdate(); return; } // nothing to store: the host takes the result
        this.saved = false;
        this.requestUpdate();
        clearTimeout(this._timer);
        this._timer = setTimeout(async () => { try { await saveBook(this.book); this.saved = true; } catch (e) { this.error = `Could not save: ${e.message}`; } }, 300);
    }

    _swap(from, to) {
        if (!from.length) return;
        to.push(this._snapshot());
        this._restore(JSON.parse(from.pop()));
        this.cur = Math.min(this.cur, this.book.pages.length - 1);
        if (!this.item) { this._setSel(null); }
        this.also = this.also.filter((id) => this.page.items.some((i) => i.id === id));
        this._sync(); this._changed({emitNow: true});
    }

    undo() { this._swap(this._undo, this._redo); }
    redo() { this._swap(this._redo, this._undo); }

    _syncMarkerMod(e) {
        if (this.tool !== 'marker') return;
        const next = e.altKey ? 'sub' : (e.ctrlKey || e.metaKey) ? 'add' : '';
        if (next !== this.markerMod) this.markerMod = next;
    }

    _activeMarkerOp(e = null) {
        if (e?.altKey) return 'sub';
        if (e?.ctrlKey || e?.metaKey) return 'add';
        if (this.markerMod) return this.markerMod;
        return this.markerOp || 'new';
    }

    async _refreshSam2CacheFlag() {
        try {
            if (typeof caches === 'undefined') return;
            const cache = await caches.open('transformers-cache');
            const keys = await cache.keys();
            this.sam2Cached = keys.some((req) => req.url.includes('sam2.1-hiera-tiny-ONNX') && req.url.includes('.onnx'));
        } catch { /* ignore */ }
    }

    _hasSam2Consent() {
        try { return localStorage.getItem('picture-book:sam2-consent') === '1'; } catch { return false; }
    }

    _requestSam2Consent(pendingAction = null) {
        if (this._hasSam2Consent()) {
            this.markerSmart = true;
            if (pendingAction) pendingAction();
            return;
        }
        this._pendingMarkerAction = pendingAction;
        this.dlg = 'sam2-consent';
    }

    _acceptSam2Consent() {
        try { localStorage.setItem('picture-book:sam2-consent', '1'); } catch { /* ignore */ }
        this.markerSmart = true;
        const next = this._pendingMarkerAction;
        this._pendingMarkerAction = null;
        this.dlg = '';
        if (typeof next === 'function') next();
    }

    _declineSam2Consent() {
        this.markerSmart = false;
        this._pendingMarkerAction = null;
        this.dlg = '';
    }

    _isTextInput(el) {
        if (!el) return false;
        if (el.isContentEditable) return true;
        const tag = el.tagName;
        if (tag === 'TEXTAREA') return true;
        if (tag === 'INPUT') {
            const t = (el.type || 'text').toLowerCase();
            return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'].includes(t);
        }
        return false;
    }

    _onKey(e) {
        this._syncMarkerMod(e);
        if (e.key === 'Escape' && this.dlg) {
            e.preventDefault();
            if (this.dlg === 'sam2-consent') this._declineSam2Consent();
            else this.dlg = '';
            return;
        }
        const target = e.composedPath()[0];
        if (!this.book || this._isTextInput(target) || this.dlg) return;
        if (this.tool === 'poly' && this.polyPts.length) {
            if (e.key === 'Enter' && this.polyPts.length >= 3) { e.preventDefault(); this._finishPolygon(); return; }
            if (e.key === 'Escape') { e.preventDefault(); this._clearDrawing(); return; }
            if (e.key === 'Backspace') { e.preventDefault(); this.polyPts = this.polyPts.slice(0, -1); return; }
        }
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (this._drag?.mode === 'marker' || this.markerPts.length) {
                this._drag = null;
                this.markerPts = [];
                return;
            }
            e.shiftKey ? this.redo() : this.undo();
        }
        else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
        else if (mod && e.key.toLowerCase() === 'd' && this.item) { e.preventDefault(); this.duplicate(); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && this.item) { e.preventDefault(); this.remove(); }
        else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); const ids = this.page.items.map((i) => i.id); this._setSel(ids[0] || null, ids.slice(1)); }
        else if (e.key === 'Escape') { this._clearDrawing(); if (this.tool !== 'select') this.tool = 'select'; else this._setSel(null); }
        else if (this.item && e.key.startsWith('Arrow')) {
            e.preventDefault(); this._push();
            const d = e.shiftKey ? 5 : 1;
            for (const it of this.picked) {
                if (e.key === 'ArrowLeft') it.x -= d; if (e.key === 'ArrowRight') it.x += d;
                if (e.key === 'ArrowUp') it.y -= d; if (e.key === 'ArrowDown') it.y += d;
            }
            this._changed();
        }
    }

    // ------------------------------------------------------------------ items ------------------
    _place(it, {prefix = 'it', emitCreated = true} = {}) {
        this._push();
        const {w: W, h: H} = this.ps;
        const n = this.page.items.length;
        it.id ||= rid(prefix); it.rot ??= 0;
        it.x ??= (W - it.w) / 2 + (n % 5) * 4;
        it.y ??= (H - (it.h || it.w * 0.3)) / 2 + (n % 5) * 4;
        this.page.items.push(it);
        this.sel = it.id;
        this.also = [];
        this._changed({emitNow: true});
        this._emitSelection();
        if (emitCreated) {
            this.dispatchEvent(new CustomEvent('item-created', {
                bubbles: true, composed: true,
                detail: {item: it, pageIndex: this.cur, book: this.book},
            }));
        }
        return it;
    }

    addEmoji(char) { const w = this.ps.w * 0.22; this._place({type: 'emoji', char, w, h: w}); }

    addText(p = TEXT_PRESETS[1]) {
        const dark = bgIsDark(this.page.bg);
        this._place({type: 'text', md: p.md, size: p.size, font: p.font, align: p.align, w: this.ps.w * p.w, color: dark ? '#ffffff' : '#222222', y: this.ps.h * 0.08 + (this.page.items.length % 6) * 14});
        if (this.dlg === '') this.updateComplete.then(() => this.renderRoot.querySelector('#md')?.focus({preventScroll: true}));
    }

    addZone({x, y, w, h, points = null, label = ''} = {}) {
        const {w: W, h: H} = this.ps;
        const spotNum = this.page.items.filter((i) => i.type === 'hotspot').length + 1;
        const zw = round1(w ?? Math.min(48, W * 0.26));
        const zh = round1(h ?? Math.min(36, H * 0.18));
        const zx = round1(x ?? Math.max(0, (W - zw) / 2));
        const zy = round1(y ?? Math.max(0, (H - zh) / 2));
        const item = {
            id: rid('hs'),
            type: 'hotspot',
            label: label || `Zone ${spotNum}`,
            x: zx,
            y: zy,
            w: zw,
            h: zh,
            rot: 0,
            narr: {text: '', lang: this._lang(), sound: ''},
        };
        if (Array.isArray(points) && points.length >= 3) item.points = points;
        return this._place(item, {prefix: 'hs'});
    }

    async addPicture(src, name = '') {
        const a = await toAsset(src);
        const id = rid('as');
        this.book.assets[id] = {src: a.src, w: a.w, h: a.h, name};
        this._addImageItem(id, a.w, a.h, name);
    }

    _addImageItem(asset, pw, ph, name = '') {
        const {w: W, h: H} = this.ps;
        const maxW = W * 0.6, maxH = H * 0.5;
        const k = Math.min(maxW / pw, maxH / ph);
        this._place({type: 'image', asset, w: pw * k, h: ph * k, alt: name.replace(/\.[a-z0-9]+$/i, '')});
    }

    async _files(files) {
        this.error = '';
        const list = [...(files || [])].filter(Boolean);
        const pdfs = list.filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
        const imgs = list.filter((f) => f.type.startsWith('image/'));
        if (pdfs.length) {
            await this.importBackgroundFiles(pdfs);
        }
        for (const f of imgs) {
            try { await this.addPicture(f, f.name); } catch (e) { this.error = `Cannot read ${f.name}: ${e.message}`; }
        }
    }

    /** Import PDF pages or scanned drawings as full-bleed background pages (preserving exact aspect ratio per page). */
    async importBackgroundFiles(files) {
        const list = [...(files || [])].filter(Boolean);
        if (!list.length) return;
        this.error = '';
        this.busy = 'Importing pages…';
        try {
            const res = await importPagesFromFiles(list, {
                book: this.book,
                title: this.book?.title || list[0].name.replace(/\.[^.]+$/, '') || 'Illustrated pages',
                onProgress: (msg) => { this.busy = msg; },
            });
            if (!res.addedCount) {
                this.error = 'No supported PDF or image files found.';
                return;
            }
            this._push();
            this.book = res.book;
            this.cur = Math.min(res.firstAddedIndex, this.book.pages.length - 1);
            this._setSel(null);
            this._clearDrawing();
            this._changed({emitNow: true});
            this._emitPage();
            this.note = `Imported ${res.addedCount} page${res.addedCount === 1 ? '' : 's'} at true aspect ratio.`;
            setTimeout(() => { this.note = ''; }, 3500);
        } catch (e) {
            this.error = `Import failed: ${e.message}`;
        } finally {
            this.busy = '';
        }
    }

    async addLibSticker() {
        const s = this.libSticker;
        if (!s) return;
        try { await this.addPicture(s.dataUrl, s.name || 'sticker'); } catch (e) { this.error = `Cannot use this sticker: ${e.message}`; }
    }

    duplicate() {
        this._push();
        const copies = this.picked.map((it) => { const c = JSON.parse(JSON.stringify(it)); c.id = rid(it.type === 'hotspot' ? 'hs' : 'it'); c.x += 5; c.y += 5; this.page.items.push(c); return c.id; });
        this._setSel(copies[0], copies.slice(1));
        this._changed({emitNow: true});
    }

    remove() {
        this._push();
        const ids = new Set(this.picked.map((i) => i.id));
        this.page.items = this.page.items.filter((i) => !ids.has(i.id));
        this._setSel(null);
        this._changed({emitNow: true});
    }

    layer(dir) {
        const items = this.page.items, i = items.findIndex((x) => x.id === this.sel), j = dir === 'up' ? i + 1 : i - 1;
        if (i < 0 || j < 0 || j >= items.length) return;
        this._push(); [items[i], items[j]] = [items[j], items[i]]; this._changed({emitNow: true});
    }

    set(prop, value) { this._push(); this.item[prop] = value; this._changed({emitNow: true}); }

    /** Typing in a field: one undo step per burst, not per keystroke. */
    typing(prop, value) {
        if (!this._typing) this._push();
        clearTimeout(this._typing);
        this._typing = setTimeout(() => { this._typing = 0; }, 800);
        this.item[prop] = value; this._changed();
    }

    wrap(before, after = before) {
        const ta = this.renderRoot.querySelector('#md');
        if (!ta) return;
        const {selectionStart: a, selectionEnd: b, value} = ta;
        const mid = value.slice(a, b) || 'text';
        this._push();
        this.item.md = value.slice(0, a) + before + mid + after + value.slice(b);
        this._changed();
        this.updateComplete.then(() => { ta.focus(); ta.setSelectionRange(a + before.length, a + before.length + mid.length); });
    }

    linePrefix(prefix) {
        const ta = this.renderRoot.querySelector('#md');
        if (!ta) return;
        const a = ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
        this._push();
        this.item.md = ta.value.slice(0, a) + prefix + ta.value.slice(a);
        this._changed();
    }

    // ------------------------------------------------------------------ narration -------------
    _lang() { return localStorage.getItem('picture-book:lang') || getPreferredBcp47('en-US'); }

    /** Narration settings of an element (created on first edit). */
    setNarr(prop, value) {
        if (prop === 'lang') localStorage.setItem('picture-book:lang', value);
        if (!this._typing) this._push();
        clearTimeout(this._typing);
        this._typing = setTimeout(() => { this._typing = 0; }, 800);
        this.item.narr = {text: '', lang: this._lang(), sound: '', ...(this.item.narr || {}), [prop]: value};
        this._changed();
    }

    /** Say what an element says (fills the narrator's entries just before, so edits are always current). */
    narrate(id) {
        const latest = narrationEntries(this.book);
        Object.assign(this._entries, latest);
        for (const k of Object.keys(this._entries)) if (!(k in latest)) delete this._entries[k];
        return this._narrator.play(id);
    }

    /** Read the whole page: every narrated element, top to bottom, left to right. */
    readPage() {
        const latest = narrationEntries(this.book);
        Object.assign(this._entries, latest);
        const ids = this.page.items.filter(hasNarration).sort((a, b) => (a.y - b.y) || (a.x - b.x)).map((i) => i.id);
        if (!ids.length) { this.note = 'Nothing on this page has a narration yet.'; setTimeout(() => { this.note = ''; }, 3000); return; }
        this._narrator.playAll(ids);
    }

    setMode(mode, {silent = false} = {}) {
        if (this.mode === mode) return;
        this._narrator.stop();
        this._clearDrawing();
        this.mode = mode;
        if (mode === 'read') this._setSel(null);
        if (!silent) {
            this.dispatchEvent(new CustomEvent('mode-change', {bubbles: true, composed: true, detail: {mode}}));
        }
    }

    async _storeSound(blob, name) {
        const {wav, secs} = await toWav(blob);
        const id = rid('sd');
        this.book.sounds[id] = {src: await bytesToDataUrl(wav), secs, name};
        this.setNarr('sound', id);
    }

    async toggleRecord() {
        this.error = '';
        if (this.recording) {
            const r = this.recording; this.recording = null;
            try { await this._storeSound(await r.stop(), 'recording'); } catch (e) { this.error = `Recording failed: ${e.message}`; }
            return;
        }
        try { this.recording = await startRecording(); } catch (e) { this.error = `Microphone not available: ${e.message}`; }
    }

    async narrationFile(file) {
        this.error = '';
        try { await this._storeSound(file, file.name); } catch (e) { this.error = `Cannot read ${file.name}: ${e.message}`; }
    }

    // ------------------------------------------------------------------ pointer & zoom ---------
    setZoom(z) {
        this.zoom = Math.round(Math.max(0.1, z) * 100) / 100;
    }

    zoomBy(delta) {
        const steps = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16];
        if (delta > 0) {
            const next = steps.find((s) => s > this.zoom + 0.01);
            this.setZoom(next ?? this.zoom * 1.35);
        } else {
            const prev = [...steps].reverse().find((s) => s < this.zoom - 0.01);
            this.setZoom(prev ?? Math.max(0.1, this.zoom / 1.35));
        }
    }

    _onStageWheel(e) {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.setZoom(this.zoom * factor);
    }

    _stage() { return this.renderRoot.querySelector('.stage'); }

    _pointerToMm(e, {clamp = false} = {}) {
        const stage = this._stage();
        if (!stage || !this.book) return null;
        const r = stage.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        const {w: W, h: H} = this.ps;
        let rx = (e.clientX - r.left) / r.width;
        let ry = (e.clientY - r.top) / r.height;
        if (clamp) {
            rx = Math.max(0, Math.min(1, rx));
            ry = Math.max(0, Math.min(1, ry));
        }
        return {x: rx * W, y: ry * H, rx, ry, k: W / r.width};
    }

    /** Bounding boxes (mm, page coordinates, including rotation) of elements currently on the stage. */
    _bboxes(ids) {
        const stage = this._stage(), sr = stage.getBoundingClientRect(), k = this.ps.w / sr.width, out = {};
        for (const id of ids) {
            const el = stage.querySelector(`.it[data-id="${id}"]`);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            out[id] = {l: (r.left - sr.left) * k, t: (r.top - sr.top) * k, r: (r.right - sr.left) * k, b: (r.bottom - sr.top) * k};
        }
        return out;
    }

    /** Where things may snap to: page edges and centre, the guides, and the other elements' edges and centres. */
    _targets(excludeIds) {
        const {w: W, h: H} = this.ps;
        const tx = [0, 10, W / 2, W - 10, W], ty = [0, 10, H / 2, H - 10, H];
        for (const g of this.book.guides) (g.axis === 'x' ? tx : ty).push(g.pos);
        const others = this.page.items.filter((i) => !excludeIds.includes(i.id)).map((i) => i.id);
        for (const bb of Object.values(this._bboxes(others))) { tx.push(bb.l, (bb.l + bb.r) / 2, bb.r); ty.push(bb.t, (bb.t + bb.b) / 2, bb.b); }
        return {tx, ty};
    }

    _snapAxis(points, targets, thr) {
        let best = null;
        for (const pt of points) for (const t of targets) { const d = t - pt; if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = {d, at: t}; }
        return best;
    }

    _snapPointMm(x, y, {altKey = false, thr = 3.2} = {}) {
        if (!this.snapOn || altKey || !this.book) return {x, y, sx: null, sy: null};
        const {tx, ty} = this._targets([]);
        const sx = this._snapAxis([x], tx, thr);
        const sy = this._snapAxis([y], ty, thr);
        return {x: sx ? x + sx.d : x, y: sy ? y + sy.d : y, sx: sx ? sx.at : null, sy: sy ? sy.at : null};
    }

    _stageDown(e) {
        if (this.mode === 'read') {
            this._narrator.stop();
            return;
        }
        if (this.tool === 'select') {
            this._setSel(null);
            return;
        }
        const pt = this._pointerToMm(e);
        if (!pt) return;
        e.preventDefault();
        // Release focus from toolbar selects / brush slider so Ctrl+Z / Delete / Esc always work
        const focused = this.renderRoot?.activeElement;
        if (focused && !this._isTextInput(focused)) focused.blur?.();

        if (this.tool === 'wand') {
            if (pt.rx < 0 || pt.rx > 1 || pt.ry < 0 || pt.ry > 1) return;
            this._runWandAt(pt.rx, pt.ry);
            return;
        }

        if (this.tool === 'marker') {
            const p0 = {x: pt.x, y: pt.y};
            const op = this._activeMarkerOp(e);
            this.markerMod = e.altKey ? 'sub' : (e.ctrlKey || e.metaKey) ? 'add' : '';
            this.markerPts = [p0];
            this.markerCursor = p0;
            this._drag = {mode: 'marker', op, pts: [p0]};
            return;
        }

        if (this.tool === 'poly') {
            const sn = this._snapPointMm(pt.x, pt.y, {altKey: e.altKey, thr: Math.max(2.5, 6 * pt.k)});
            const p = {x: round1(sn.x), y: round1(sn.y)};
            if (this.polyPts.length >= 3) {
                const first = this.polyPts[0];
                if (Math.hypot(p.x - first.x, p.y - first.y) <= Math.max(5, 10 * pt.k)) {
                    this._finishPolygon();
                    return;
                }
            }
            this.polyPts = [...this.polyPts, p];
            this.polyCursor = p;
            this.snapLines = (sn.sx != null || sn.sy != null) ? {x: sn.sx, y: sn.sy} : null;
            return;
        }

        if (this.tool === 'box') {
            const {w: W, h: H} = this.ps;
            const sn = this._snapPointMm(pt.x, pt.y, {altKey: e.altKey, thr: Math.max(2.5, 6 * pt.k)});
            this._drag = {mode: 'drawBox', x0: sn.x, y0: sn.y, curX: sn.x, curY: sn.y, k: pt.k};
            this.draftRect = {x: (sn.x / W) * 100, y: (sn.y / H) * 100, w: 0, h: 0};
            this.snapLines = (sn.sx != null || sn.sy != null) ? {x: sn.sx, y: sn.sy} : null;
        }
    }

    _stageDblClick(e) {
        if (this.mode === 'edit' && this.tool === 'poly' && this.polyPts.length >= 3) {
            e.preventDefault();
            this._finishPolygon();
        }
    }

    _finishPolygon() {
        if (!this.book || this.polyPts.length < 3) return;
        const pts = [...this.polyPts];
        if (pts.length > 3) {
            const a = pts[pts.length - 1], b = pts[pts.length - 2];
            if (Math.hypot(a.x - b.x, a.y - b.y) < 1.5) pts.pop();
        }
        this._clearDrawing();
        if (pts.length < 3) return;

        const minX = Math.min(...pts.map((p) => p.x));
        const maxX = Math.max(...pts.map((p) => p.x));
        const minY = Math.min(...pts.map((p) => p.y));
        const maxY = Math.max(...pts.map((p) => p.y));
        const w = Math.max(10, maxX - minX);
        const h = Math.max(10, maxY - minY);
        const relPts = pts.map((p) => [
            Math.max(0, Math.min(1, (p.x - minX) / w)),
            Math.max(0, Math.min(1, (p.y - minY) / h)),
        ]);
        this.addZone({x: minX, y: minY, w, h, points: relPts});
    }

    async _runWandAt(rx, ry) {
        if (!this.book || !this.page) return;
        this.error = '';
        try {
            const cacheKey = `${this.book.id}:${this.page.id}:${this.book.updated || ''}`;
            if (!this._wandCache || this._wandCache.key !== cacheKey) {
                this.busy = 'Analyzing page for Magic Wand…';
                const raster = await rasterizePageForWand(this.book, this.page, 640);
                this._wandCache = {key: cacheKey, raster};
            }
            const res = runMagicWand(this._wandCache.raster, this.book, rx, ry, {
                page: this.page,
                kind: this.wandKind,
                tolerance: this.wandTol,
                gap: this.wandGap,
            });
            if (res.error) {
                this.note = res.error;
                setTimeout(() => { this.note = ''; }, 3500);
                return;
            }
            this.note = this.wandKind === 'text'
                ? `Selected text zone (${Math.round(res.w)}×${Math.round(res.h)} mm).`
                : `Traced ${res.points?.length || 4}-point zone (${Math.round(res.w)}×${Math.round(res.h)} mm).`;
            setTimeout(() => { this.note = ''; }, 3000);
            this.addZone(res);
        } catch (err) {
            this.error = `Magic Wand failed: ${err.message}`;
        } finally {
            this.busy = '';
        }
    }

    /** Pick the target hotspot for Ctrl-Add / Alt-Subtract: selected hotspot, else topmost intersecting hotspot on this page. */
    _findMarkerTargetZone(pts) {
        if (!this.page) return null;
        if (this.item?.type === 'hotspot') return this.item;
        const r = this.markerRadius || 12;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of pts) {
            if (p.x - r < minX) minX = p.x - r;
            if (p.x + r > maxX) maxX = p.x + r;
            if (p.y - r < minY) minY = p.y - r;
            if (p.y + r > maxY) maxY = p.y + r;
        }
        for (let i = this.page.items.length - 1; i >= 0; i--) {
            const it = this.page.items[i];
            if (it.type !== 'hotspot') continue;
            const ix0 = Number(it.x) || 0, iy0 = Number(it.y) || 0;
            const ix1 = ix0 + (Number(it.w) || 10), iy1 = iy0 + (Number(it.h) || Number(it.w) || 10);
            if (ix0 <= maxX && ix1 >= minX && iy0 <= maxY && iy1 >= minY) return it;
        }
        return null;
    }

    async _finishMarker(pts, op = 'new') {
        if (!this.book || !this.page || !pts?.length) return;
        this.error = '';
        if (this.markerSmart && !this._hasSam2Consent()) {
            this._requestSam2Consent(() => this._finishMarker(pts, op));
            return;
        }
        const target = (op === 'add' || op === 'sub') ? this._findMarkerTargetZone(pts) : null;
        if (op === 'sub' && !target) {
            this.note = 'Hold Alt over an existing zone (or select one first) to subtract from it.';
            setTimeout(() => { this.note = ''; }, 3500);
            return;
        }
        const effectiveOp = target ? op : 'new';
        try {
            const res = await runMarkerSelect(this.book, this.page, pts, this.markerRadius, {
                smartAi: this.markerSmart,
                granularity: this.markerGranularity,
                op: effectiveOp,
                baseZone: target,
                onStatus: (msg) => { this.busy = msg; },
            });
            if (res.error) {
                this.note = res.error;
                setTimeout(() => { this.note = ''; }, 3500);
                return;
            }
            if (res.usedAi && !this.sam2Cached) this.sam2Cached = true;
            const verb = effectiveOp === 'add' ? 'Added to' : effectiveOp === 'sub' ? 'Subtracted from' : 'Traced';
            const tag = this.markerSmart
                ? (res.usedAi ? `✨ SAM 2.1 (${res.backend || 'AI'})` : '🖍 Marker')
                : '🖍 Marker';
            if (target && effectiveOp !== 'new') {
                this._push();
                target.x = round1(res.x);
                target.y = round1(res.y);
                target.w = round1(res.w);
                target.h = round1(res.h);
                if (Array.isArray(res.points) && res.points.length >= 3) target.points = res.points;
                else delete target.points;
                this._setSel(target.id);
                this._changed({emitNow: true});
                this.note = `${tag} · ${verb} “${labelOf(target)}” (${res.points?.length || 4} pts, ${Math.round(res.w)}×${Math.round(res.h)} mm).`;
                setTimeout(() => { this.note = ''; }, 3500);
            } else {
                this.note = `${tag} · ${verb} ${res.points?.length || 4}-point zone (${Math.round(res.w)}×${Math.round(res.h)} mm).`;
                setTimeout(() => { this.note = ''; }, 3500);
                this.addZone(res);
            }
        } catch (err) {
            this.error = `Marker selection failed: ${err.message}`;
        } finally {
            this.busy = '';
        }
    }

    _down(e, it, mode) {
        e.stopPropagation(); e.preventDefault();
        if (this.mode === 'read') {
            const ev = new CustomEvent('item-tap', {
                bubbles: true, composed: true, cancelable: true,
                detail: {item: it, pageIndex: this.cur, book: this.book},
            });
            this.dispatchEvent(ev);
            if (!ev.defaultPrevented) this.narrate(it.id);
            return;
        }
        if (this.tool !== 'select') return;
        if (mode === 'move' && e.shiftKey) { this._toggle(it.id); return; }
        if (mode !== 'move' || !this._isPicked(it.id)) { this._setSel(it.id); }
        const r = this._stage().getBoundingClientRect();
        const el = e.currentTarget.closest('.it');
        const b = el.getBoundingClientRect();
        const group = mode === 'move' ? this.picked : [it];
        const bbs = this._bboxes(group.map((i) => i.id));
        const bb = {l: Infinity, t: Infinity, r: -Infinity, b: -Infinity};
        for (const v of Object.values(bbs)) { bb.l = Math.min(bb.l, v.l); bb.t = Math.min(bb.t, v.t); bb.r = Math.max(bb.r, v.r); bb.b = Math.max(bb.b, v.b); }
        const k = this.ps.w / r.width;
        this._drag = {mode, id: it.id, sx: e.clientX, sy: e.clientY, k, x0: it.x, y0: it.y, w0: it.w, h0: it.h || it.w, cx: b.left + b.width / 2, cy: b.top + b.height / 2, pushed: false,
            group: group.map((i) => ({id: i.id, x0: i.x, y0: i.y})), bb, thr: 6 * k, ...(this.snapOn ? this._targets(group.map((i) => i.id)) : {})};
    }

    _onMove(e) {
        if (this.mode === 'edit' && this.tool === 'marker') {
            this._syncMarkerMod(e);
            const pt = this._pointerToMm(e);
            if (pt) {
                this.markerCursor = {x: pt.x, y: pt.y};
                if (this._drag?.mode === 'marker') {
                    const last = this._drag.pts[this._drag.pts.length - 1];
                    const minStep = Math.max(0.15, Math.min(1.2, this.markerRadius * 0.25));
                    if (Math.hypot(pt.x - last.x, pt.y - last.y) >= minStep) {
                        const np = {x: pt.x, y: pt.y};
                        this._drag.pts.push(np);
                        this.markerPts = [...this._drag.pts];
                    }
                }
            }
            return;
        }
        if (this.mode === 'edit' && this.tool === 'poly' && this.polyPts.length) {
            const pt = this._pointerToMm(e);
            if (pt) {
                const sn = this._snapPointMm(pt.x, pt.y, {altKey: e.altKey, thr: Math.max(2.5, 6 * pt.k)});
                this.polyCursor = {x: sn.x, y: sn.y};
                this.snapLines = (sn.sx != null || sn.sy != null) ? {x: sn.sx, y: sn.sy} : null;
            }
            return;
        }
        const d = this._drag;
        if (!d) return;
        if (d.mode === 'guide') return this._moveGuide(e, d);
        if (d.mode === 'drawBox') {
            const pt = this._pointerToMm(e);
            if (!pt) return;
            const {w: W, h: H} = this.ps;
            const sn = this._snapPointMm(pt.x, pt.y, {altKey: e.altKey, thr: Math.max(2.5, 6 * pt.k)});
            d.curX = sn.x; d.curY = sn.y;
            const x0 = Math.min(d.x0, sn.x), y0 = Math.min(d.y0, sn.y);
            const w = Math.abs(sn.x - d.x0), h = Math.abs(sn.y - d.y0);
            this.draftRect = {x: (x0 / W) * 100, y: (y0 / H) * 100, w: (w / W) * 100, h: (h / H) * 100};
            this.snapLines = (sn.sx != null || sn.sy != null) ? {x: sn.sx, y: sn.sy} : null;
            return;
        }
        const it = this.page?.items?.find((i) => i.id === d.id);
        if (!it) return;
        if (!d.pushed) { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 3) return; this._push(); d.pushed = true; }
        let dx = (e.clientX - d.sx) * d.k, dy = (e.clientY - d.sy) * d.k;
        const snapping = d.tx && !e.altKey;
        this.snapLines = null;
        if (d.mode === 'move') {
            if (snapping) {
                const c = {l: d.bb.l + dx, r: d.bb.r + dx, t: d.bb.t + dy, b: d.bb.b + dy};
                const sx = this._snapAxis([c.l, (c.l + c.r) / 2, c.r], d.tx, d.thr), sy = this._snapAxis([c.t, (c.t + c.b) / 2, c.b], d.ty, d.thr);
                if (sx) dx += sx.d;
                if (sy) dy += sy.d;
                this.snapLines = {x: sx ? sx.at : null, y: sy ? sy.at : null};
            }
            for (const g of d.group) { const m = this.page.items.find((i) => i.id === g.id); if (m) { m.x = g.x0 + dx; m.y = g.y0 + dy; } }
        } else if (d.mode === 'resize') {
            let sx = null, sy = null;
            if (snapping && !it.rot) {
                sx = this._snapAxis([d.bb.r + dx], d.tx, d.thr);
                if (sx) dx += sx.d;
                if (it.type === 'hotspot' && !e.shiftKey) {
                    sy = this._snapAxis([d.bb.b + dy], d.ty, d.thr);
                    if (sy) dy += sy.d;
                }
                this.snapLines = {x: sx ? sx.at : null, y: sy ? sy.at : null};
            }
            const w = Math.max(6, d.w0 + dx);
            it.w = w;
            if (it.type === 'hotspot') {
                it.h = e.shiftKey ? Math.max(6, w * (d.h0 / d.w0)) : Math.max(6, d.h0 + dy);
            } else if (it.type !== 'text') {
                it.h = w * (d.h0 / d.w0);
            }
        } else {
            let a = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI + 90;
            if (e.shiftKey) a = Math.round(a / 15) * 15;
            it.rot = Math.round(((a % 360) + 360) % 360 * 10) / 10;
        }
        this._changed();
    }

    _onUp() {
        const d = this._drag;
        this._drag = null;
        this.snapLines = null;
        if (d?.mode === 'marker') {
            const pts = d.pts;
            const op = d.op || 'new';
            this.markerPts = [];
            this._finishMarker(pts, op);
            return;
        }
        if (d?.mode === 'drawBox') {
            const draft = this.draftRect;
            this.draftRect = null;
            if (!draft || !this.book) return;
            const {w: W, h: H} = this.ps;
            let xMm = (draft.x / 100) * W, yMm = (draft.y / 100) * H;
            let wMm = (draft.w / 100) * W, hMm = (draft.h / 100) * H;
            if (wMm < 6 && hMm < 6) {
                wMm = 24; hMm = 24;
                xMm = xMm - wMm / 2;
                yMm = yMm - hMm / 2;
            } else {
                wMm = Math.max(8, wMm);
                hMm = Math.max(8, hMm);
            }
            this.addZone({x: xMm, y: yMm, w: wMm, h: hMm});
            return;
        }
        if (d?.mode === 'guide' && d.outside) { this.book.guides = this.book.guides.filter((g) => g.id !== d.gid); this._changed({emitNow: true}); return; }
        if (d?.pushed) this._changed({emitNow: true});
    }

    // ------------------------------------------------------------------ guides ------------------
    _addGuide(axis, pos) {
        const {w: W, h: H} = this.ps;
        const g = {id: rid('gd'), axis, pos: Math.round((pos ?? (axis === 'x' ? W : H) / 2) * 2) / 2};
        this.book.guides.push(g);
        return g;
    }

    addGuide(axis) { this._push(); this._addGuide(axis); this._changed({emitNow: true}); }

    addMargins(m = 10) {
        const {w: W, h: H} = this.ps;
        this._push();
        for (const [axis, pos] of [['x', m], ['x', W - m], ['y', m], ['y', H - m]]) {
            if (!this.book.guides.some((g) => g.axis === axis && Math.abs(g.pos - pos) < 0.01)) this._addGuide(axis, pos);
        }
        this._changed({emitNow: true});
    }

    setGuide(g, pos) { if (g.locked) return; this._push(); g.pos = Math.round(pos * 2) / 2; this._changed({emitNow: true}); }
    delGuide(g) { if (g.locked) return; this._push(); this.book.guides = this.book.guides.filter((x) => x !== g); this._changed({emitNow: true}); }
    lockGuide(g, locked) { this._push(); g.locked = locked; this._changed({emitNow: true}); }
    lockAll(locked) { this._push(); for (const g of this.book.guides) g.locked = locked; this._changed({emitNow: true}); }

    /** Pointer down on a guide line, or on a ruler (which creates a new guide and drags it). */
    _guideDown(e, g, axis) {
        e.stopPropagation(); e.preventDefault();
        if (this.mode !== 'edit' || g?.locked) return;
        const r = this._stage().getBoundingClientRect();
        this._push();
        if (!g) { g = this._addGuide(axis, 0); this._changed(); }
        this._drag = {mode: 'guide', gid: g.id, k: this.ps.w / r.width, pushed: true, outside: false};
        this._moveGuide(e, this._drag);
    }

    _moveGuide(e, d) {
        const g = this.book.guides.find((x) => x.id === d.gid);
        if (!g || g.locked) return;
        const r = this._stage().getBoundingClientRect();
        const pos = g.axis === 'x' ? (e.clientX - r.left) * d.k : (e.clientY - r.top) * d.k;
        const max = g.axis === 'x' ? this.ps.w : this.ps.h;
        d.outside = pos < -1 || pos > max + 1;
        g.pos = Math.round(Math.min(max, Math.max(0, pos)) * 2) / 2;
        this._changed();
    }

    // ------------------------------------------------------------------ alignment ---------------
    /** Align the selection: to the page when one element is selected (or "to page" is on), else to the selection's own bounds. */
    align(kind) {
        const items = this.picked;
        if (!items.length) return;
        const {w: W, h: H} = this.ps;
        const bbs = this._bboxes(items.map((i) => i.id));
        let frame = {l: 0, t: 0, r: W, b: H};
        if (items.length > 1 && !this.toPage) {
            frame = {l: Infinity, t: Infinity, r: -Infinity, b: -Infinity};
            for (const v of Object.values(bbs)) { frame.l = Math.min(frame.l, v.l); frame.t = Math.min(frame.t, v.t); frame.r = Math.max(frame.r, v.r); frame.b = Math.max(frame.b, v.b); }
        }
        this._push();
        for (const it of items) {
            const bb = bbs[it.id];
            if (!bb) continue;
            if (kind === 'left') it.x += frame.l - bb.l;
            else if (kind === 'hcenter') it.x += (frame.l + frame.r) / 2 - (bb.l + bb.r) / 2;
            else if (kind === 'right') it.x += frame.r - bb.r;
            else if (kind === 'top') it.y += frame.t - bb.t;
            else if (kind === 'vcenter') it.y += (frame.t + frame.b) / 2 - (bb.t + bb.b) / 2;
            else if (kind === 'bottom') it.y += frame.b - bb.b;
        }
        this._changed({emitNow: true});
    }

    /** Equal gaps between three or more elements, keeping the outermost ones where they are. */
    distribute(axis) {
        const items = this.picked;
        if (items.length < 3) return;
        const bbs = this._bboxes(items.map((i) => i.id));
        const lo = axis === 'x' ? 'l' : 't', hi = axis === 'x' ? 'r' : 'b';
        const sorted = items.filter((i) => bbs[i.id]).sort((a, b) => bbs[a.id][lo] - bbs[b.id][lo]);
        const first = bbs[sorted[0].id], last = bbs[sorted[sorted.length - 1].id];
        const total = sorted.reduce((sum, i) => sum + (bbs[i.id][hi] - bbs[i.id][lo]), 0);
        const gap = (last[hi] - first[lo] - total) / (sorted.length - 1);
        this._push();
        let at = first[lo];
        for (const it of sorted) {
            const bb = bbs[it.id];
            it[axis] += at - bb[lo];
            at += bb[hi] - bb[lo] + gap;
        }
        this._changed({emitNow: true});
    }

    // ------------------------------------------------------------------ pages ------------------
    addPage() { this._push(); this.book.pages.splice(this.cur + 1, 0, newPage(this.page.bg)); this.cur++; this._setSel(null); this._clearDrawing(); this._changed({emitNow: true}); this._emitPage(); }
    dupPage() { this._push(); const p = JSON.parse(JSON.stringify(this.page)); p.id = rid('pg'); p.items.forEach((i) => { i.id = rid(i.type === 'hotspot' ? 'hs' : 'it'); }); this.book.pages.splice(this.cur + 1, 0, p); this.cur++; this._setSel(null); this._clearDrawing(); this._changed({emitNow: true}); this._emitPage(); }
    delPage() {
        if (this.book.pages.length < 2) { this.error = 'A book needs at least one page.'; return; }
        if (this.page.items.length && !confirm('Delete this page?')) return;
        this._push(); this.book.pages.splice(this.cur, 1); this.cur = Math.min(this.cur, this.book.pages.length - 1); this._setSel(null); this._clearDrawing(); this._changed({emitNow: true}); this._emitPage();
    }
    movePage(d) {
        const j = this.cur + d;
        if (j < 0 || j >= this.book.pages.length) return;
        this._push(); const p = this.book.pages; [p[this.cur], p[j]] = [p[j], p[this.cur]]; this.cur = j; this._changed({emitNow: true}); this._emitPage();
    }

    setSize(id) {
        const s = PAGE_SIZES.find((x) => x.id === id);
        if (!s) return;
        this.setPageDims(s.w, s.h, {allPages: true, presetId: s.id});
    }

    /**
     * Remap a page's items/zones when its page size changes from (oldW, oldH) to (newW, newH).
     * When the page has a background image (`bgAsset`, rendered via `object-fit: contain`), every
     * selector/item tracks the exact contain-fitted image rect so zones stay pixel-locked to the artwork.
     * On plain pages without `bgAsset`, items scale uniformly and stay centered on the new sheet.
     */
    _reflowPageItems(pg, oldW, oldH, newW, newH) {
        if (!pg?.items?.length || (Math.abs(oldW - newW) < 0.05 && Math.abs(oldH - newH) < 0.05)) return;
        const containRect = (srcW, srcH, dstW, dstH) => {
            const s = Math.min(dstW / srcW, dstH / srcH);
            const rw = srcW * s, rh = srcH * s;
            return {x: (dstW - rw) / 2, y: (dstH - rh) / 2, w: rw, h: rh};
        };
        const bg = pg.bgAsset && this.book?.assets?.[pg.bgAsset];
        const hasBg = !!(bg?.w > 0 && bg?.h > 0);
        const oldRect = hasBg ? containRect(bg.w, bg.h, oldW, oldH) : {x: 0, y: 0, w: oldW, h: oldH};
        const newRect = hasBg ? containRect(bg.w, bg.h, newW, newH) : containRect(oldW, oldH, newW, newH);
        const k = oldRect.w > 0 ? (newRect.w / oldRect.w) : 1;

        for (const it of pg.items) {
            it.x = round1(newRect.x + ((Number(it.x) || 0) - oldRect.x) * k);
            it.y = round1(newRect.y + ((Number(it.y) || 0) - oldRect.y) * k);
            if (it.w != null) it.w = round1(Math.max(4, Number(it.w) * k));
            if (it.h != null) it.h = round1(Math.max(4, Number(it.h) * k));
            if (it.type === 'text' && it.size != null) {
                it.size = round1(Math.max(5, Math.min(120, Number(it.size) * k)));
            }
        }
    }

    /** Change page dimensions (mm) for the current page, or all pages when `allPages` is true. */
    setPageDims(w, h, {allPages = false, presetId = ''} = {}) {
        const nw = round1(Math.max(20, Math.min(1000, Number(w) || 210)));
        const nh = round1(Math.max(20, Math.min(1000, Number(h) || 297)));
        const match = presetId || (PAGE_SIZES.find((s) => Math.abs(s.w - nw) < 0.5 && Math.abs(s.h - nh) < 0.5)?.id || 'custom');
        this._push();
        if (allPages || this.book.pages.length === 1) {
            const targets = allPages ? this.book.pages : [this.page];
            for (const pg of targets) {
                const prev = pageSize(this.book, pg);
                this._reflowPageItems(pg, prev.w, prev.h, nw, nh);
                delete pg.page;
            }
            this.book.page = {w: nw, h: nh};
            this.book.size = match;
        } else {
            const prev = pageSize(this.book, this.page);
            this._reflowPageItems(this.page, prev.w, prev.h, nw, nh);
            this.page.page = {w: nw, h: nh};
        }
        this._changed({emitNow: true});
    }

    swapPageOrientation() {
        const {w, h} = this.ps;
        if (Math.abs(w - h) < 0.1) return;
        this.setPageDims(h, w, {allPages: this.book.pages.length === 1});
    }

    // ------------------------------------------------------------------ pictures: cutout -------
    async cutout() {
        const it = this.item;
        const a = this.book.assets[it.asset];
        this.busy = 'Removing the background (first time loads a 4 MB model)…'; this.error = '';
        try {
            const out = await removeBackground(a.src, {soft: true});
            const id = rid('as');
            this._push();
            this.book.assets[id] = {src: out, w: a.w, h: a.h, name: a.name, orig: a.orig || it.asset};
            it.asset = id;
            this._changed({emitNow: true});
        } catch (e) { this.error = `Background removal failed: ${e.message}`; } finally { this.busy = ''; }
    }

    restoreOriginal() { const a = this.book.assets[this.item.asset]; if (a?.orig) this.set('asset', a.orig); }

    async toLibrary() {
        const a = this.book.assets[this.item.asset];
        await saveSticker({name: a.name || this.item.alt || 'picture-book', dataUrl: a.src, originalUrl: a.src});
        this.note = 'Saved to “My stickers”.'; setTimeout(() => { this.note = ''; }, 3000);
    }

    // ------------------------------------------------------------------ books / export ---------
    async openBooks() { this.books = await listBooks(); this.dlg = 'books'; }

    async switchTo(id) { const b = await getBook(id); if (b) { await saveBook(this.book); this._open(b); this.dlg = ''; } }

    async newBookNow() {
        await saveBook(this.book);
        const b = newBook(); this._starter(b); await saveBook(b); this._open(b); this.dlg = '';
    }

    async removeBook(id) {
        if (!confirm('Delete this book for good?')) return;
        await deleteBook(id);
        if (id === this.book.id) { const b = newBook(); this._starter(b); await saveBook(b); this._open(b); this.dlg = ''; } else this.books = await listBooks();
    }

    async importJson(file) {
        try { const b = parseBookJson(await file.text()); if (await getBook(b.id)) b.id = rid('pb'); await saveBook(this.book); await saveBook(b); this._open(b); this.dlg = ''; } catch (e) { this.error = e.message; }
    }

    async exportAs(kind) {
        this.busy = `Preparing ${kind.toUpperCase()}…`; this.error = '';
        try {
            const b = this.book;
            await saveBook(b);
            if (kind === 'html') download(htmlBlob(b), fileName(b, 'html'));
            else if (kind === 'json') download(jsonBlob(b), fileName(b, 'book.json'));
            else if (kind === 'manifest') download(manifestBlob(b), fileName(b, 'manifest.json'));
            else if (kind === 'pptx') { const {pptxBlob} = await import('./pptx.js'); download(await pptxBlob(b, {onProgress: (i, n) => { this.busy = `Building page ${Math.min(i + 1, n)} of ${n}…`; }}), fileName(b, 'pptx')); }
            else download(await pdfBlob(b, {dpi: 150, onProgress: (i, n) => { this.busy = `Rendering page ${Math.min(i + 1, n)} of ${n}…`; }}), fileName(b, 'pdf'));
        } catch (e) { this.error = `Export failed: ${e.message}`; } finally { this.busy = ''; }
    }

    /** Embedded: hand the pages to the host as a PDF (or raw book JSON when `bookOnly` is set). */
    async finish() {
        this.error = '';
        const bookCopy = JSON.parse(JSON.stringify(this.book));
        if (this.bookOnly) {
            this.dispatchEvent(new CustomEvent('illustration-save', {
                bubbles: true, composed: true,
                detail: {book: bookCopy, pages: this.book.pages.length, size: {...this.book.page}},
            }));
            return;
        }
        this.busy = 'Rendering…';
        try {
            const pdf = await pdfBlob(this.book, {dpi: 150, onProgress: (i, n) => { this.busy = `Rendering page ${Math.min(i + 1, n)} of ${n}…`; }});
            this.dispatchEvent(new CustomEvent('illustration-save', {bubbles: true, composed: true, detail: {pdf, book: bookCopy, pages: this.book.pages.length, size: {...this.book.page}, sources: this._pageSources()}}));
        } catch (e) { this.error = `Could not render: ${e.message}`; } finally { this.busy = ''; }
    }

    /**
     * One self-contained, editable source (a one-page book as JSON) per page, so the host can keep it next to the rendered page
     * and open it again later. Only the pictures that page uses are included (plus the originals behind cutouts).
     */
    _pageSources() {
        const b = this.book;
        return b.pages.map((p) => {
            const assets = {};
            if (p.bgAsset && b.assets[p.bgAsset]) assets[p.bgAsset] = b.assets[p.bgAsset];
            for (const it of p.items) {
                if (it.type !== 'image' || !b.assets[it.asset]) continue;
                assets[it.asset] = b.assets[it.asset];
                const o = b.assets[it.asset].orig;
                if (o && b.assets[o]) assets[o] = b.assets[o];
            }
            const ps = pageSize(b, p);
            return JSON.stringify({format: 'picture-book/1', id: rid('pb'), title: 'Illustration', size: b.size, page: {w: ps.w, h: ps.h}, assets, sounds: {}, guides: b.guides, pages: [p], created: b.created, updated: new Date().toISOString()});
        });
    }

    cancel() { this.dispatchEvent(new CustomEvent('illustration-close', {bubbles: true, composed: true})); }

    // ------------------------------------------------------------------ views ------------------
    _zonesTab() {
        const items = this.page?.items || [];
        const badges = this.badges || {};
        return html`
            <div class="row">
                <button class="sm ${this.tool === 'select' ? 'primary' : 'ghost'}" title="Select, move, resize and rotate items" @click=${() => this.setTool('select')}>✋ Select</button>
                <button class="sm ${this.tool === 'box' ? 'primary' : 'ghost'}" title="Drag on the page to draw a rectangular clickable zone" @click=${() => this.setTool('box')}>⬜ Box</button>
                <button class="sm ${this.tool === 'poly' ? 'primary' : 'ghost'}" title="Click points around any shape; click the pink start dot or double-click to close" @click=${() => this.setTool('poly')}>⬡ Polygon</button>
                <button class="sm ${this.tool === 'wand' ? 'primary' : 'ghost'}" title="Click a colored shape or text block to auto-trace a zone" @click=${() => this.setTool('wand')}>🪄 Wand</button>
                <button class="sm ${this.tool === 'marker' ? 'primary' : 'ghost'}" title="Paint or click over an object — SAM 2.1 AI snaps the zone to its outline" @click=${() => this.setTool('marker')}>🖍 Marker</button>
            </div>
            <div class="row" style="margin-top:6px">
                <button class="sm ghost" @click=${() => { this.setTool('select'); this.addZone(); }}>＋ Centered zone</button>
                <label><button class="sm ghost" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📄 Import PDF / Scan</button>
                    <input type="file" accept=".pdf,application/pdf,image/*" multiple hidden @change=${(e) => { const f = [...e.target.files]; e.target.value = ''; this.importBackgroundFiles(f); }}></label>
            </div>
            <p class="muted" style="margin:6px 0">Draw clickable zones over drawings or imported PDFs. In <b>▶ Read</b> &amp; exported <b>HTML</b>, zones stay invisible until tapped or hovered.</p>
            <h3>On page ${this.cur + 1} (${items.length})</h3>
            <div class="zlist">
                ${!items.length ? html`<span class="muted">No zones or items yet.</span>` : items.map((it) => {
                    const hb = badges[it.id];
                    const icon = it.type === 'hotspot' ? (it.points?.length ? '⬡ ' : '🎯 ') : it.type === 'emoji' ? `${it.char} ` : it.type === 'text' ? '🔤 ' : '🖼 ';
                    return html`<div class="zrow ${it.id === this.sel ? 'on' : ''}" @click=${() => {
                        this.setTool('select');
                        this._setSel(it.id);
                    }}>
                        <span class="zlbl">${icon}${labelOf(it)}</span>
                        ${hb ? html`<span class="zpill bound ${hb.kind || ''}">${hb.text}</span>`
                            : hasNarration(it) ? html`<span class="zpill bound">🔊</span>`
                            : html`<span class="zpill">${it.type === 'hotspot' ? 'zone' : it.type}</span>`}
                    </div>`;
                })}
            </div>`;
    }

    _palette() {
        const tabs = [
            ...(this.embedded && !this.hosted ? [] : [['zones', '🎯 Zones']]),
            ['emoji', '😀 Emoji'], ['pictures', '🖼 Pictures'], ['mine', '⭐ My stickers'], ['text', '🔤 Text'],
        ];
        return html`<div class="panel left">
            <div class="edit-only">
            <div class="tabs">${tabs.map(([id, l]) => html`<button class=${this.tab === id ? 'on' : ''} @click=${() => { this.tab = id; }}>${l}</button>`)}</div>
            ${this.tab === 'zones' ? this._zonesTab() : nothing}
            ${this.tab === 'emoji' ? this._emojiTab() : nothing}
            ${this.tab === 'pictures' ? html`
                <div class="row">
                    <label><button class="primary" @click=${(e) => e.currentTarget.nextElementSibling.click()}>＋ Add pictures</button>
                        <input type="file" accept="image/*" multiple hidden @change=${(e) => { const f = [...e.target.files]; e.target.value = ''; this._files(f); }}></label>
                    <label><button class="ghost" title="Import a PDF or full-page scan as page background(s) at true aspect ratio" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📄 PDF / Scan bg</button>
                        <input type="file" accept=".pdf,application/pdf,image/*" multiple hidden @change=${(e) => { const f = [...e.target.files]; e.target.value = ''; this.importBackgroundFiles(f); }}></label>
                </div>
                <p class="muted">Drop images onto the page as stickers, or drop a PDF to add pages. Select a picture to cut out its background.</p>
                ${Object.keys(this.book.assets).length ? html`<h3>In this book</h3><div class="assets">${Object.entries(this.book.assets).map(([id, a]) => html`<img src=${a.src} title=${a.name || id} @click=${() => this._addImageItem(id, a.w, a.h, a.name || '')}>`)}</div>` : nothing}` : nothing}
            ${this.tab === 'mine' ? html`
                <p class="muted">Your sticker library, shared with the other tools. Upload a picture there, crop it and use “AI Remove Background” to make a cutout.</p>
                <button class="primary" ?disabled=${!this.libSticker} @click=${this.addLibSticker}>＋ Add the selected sticker</button>
                <tc-sticker-manager @sticker-change=${(e) => { this.libSticker = e.detail.sticker; }}></tc-sticker-manager>` : nothing}
            ${this.tab === 'text' ? html`
                <div class="row">${TEXT_PRESETS.map((p) => html`<button @click=${() => this.addText(p)}>＋ ${p.label}</button>`)}</div>
                <p class="muted">Select a text on the page to edit it. Formatting is Markdown: <code>**bold**</code>, <code>*italic*</code>, <code># heading</code>, <code>- list</code>, <code>&gt; quote</code>.</p>` : nothing}
            </div>
            <slot name="palette-bottom"></slot>
        </div>`;
    }

    _emojiTab() {
        const q = this.emojiQ.trim().toLowerCase();
        const groups = [...new Set(this.emojis.map((e) => e.group))];
        let list = this.emojis;
        if (this.emojiGroup) list = list.filter((e) => e.group === this.emojiGroup);
        if (q) list = list.filter((e) => e.name.includes(q) || e.keywords.some((k) => k.toLowerCase().includes(q)));
        return html`
            <input type="search" placeholder="Search (English): cat, house, star…" .value=${this.emojiQ} @input=${(e) => { this.emojiQ = e.target.value; }} style="width:100%">
            <select style="width:100%;margin-top:6px" .value=${this.emojiGroup} @change=${(e) => { this.emojiGroup = e.target.value; }}>
                <option value="">All groups</option>${groups.map((g) => html`<option value=${g} ?selected=${g === this.emojiGroup}>${g}</option>`)}</select>
            <div class="egrid">${list.slice(0, 240).map((e) => html`<button title=${e.name} @click=${() => this.addEmoji(e.char)}>${e.char}</button>`)}</div>
            ${list.length > 240 ? html`<p class="muted">${list.length - 240} more: narrow the search.</p>` : nothing}`;
    }

    _renderPolyOverlay(W, H) {
        if (this.mode !== 'edit' || this.tool !== 'poly' || !this.polyPts.length) return nothing;
        const all = this.polyCursor ? [...this.polyPts, this.polyCursor] : this.polyPts;
        const linePts = all.map((p) => `${(p.x / W) * 100},${(p.y / H) * 100}`).join(' ');
        const first = this.polyPts[0];
        const closeReady = this.polyPts.length >= 3 && this.polyCursor && Math.hypot(this.polyCursor.x - first.x, this.polyCursor.y - first.y) <= 6;
        return html`
            <svg class="poly-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
                <polyline points=${linePts} fill="rgba(0,201,167,0.16)" stroke="#00C9A7" stroke-width="2" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"></polyline>
                ${this.polyPts.map((p, idx) => svg`
                    <circle cx=${(p.x / W) * 100} cy=${(p.y / H) * 100} r=${idx === 0 && closeReady ? 1.8 : 1.1}
                            fill=${idx === 0 ? '#ff5ca8' : '#00C9A7'} stroke="#002" stroke-width="0.3"></circle>
                `)}
            </svg>`;
    }

    _renderMarkerOverlay(W, H) {
        if (this.mode !== 'edit' || this.tool !== 'marker') return nothing;
        const pts = this.markerPts || [];
        const cur = this.markerCursor;
        if (!pts.length && !cur) return nothing;
        const d = pts.length > 1
            ? pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
            : '';
        const op = this._drag?.mode === 'marker' ? this._drag.op : this._activeMarkerOp();
        const strokeColor = op === 'sub' ? 'rgba(255, 92, 92, 0.48)'
            : op === 'add' ? 'rgba(34, 197, 94, 0.48)'
            : this.markerSmart ? 'rgba(255, 92, 168, 0.45)' : 'rgba(0, 201, 167, 0.45)';
        const ringColor = op === 'sub' ? '#ff5c5c'
            : op === 'add' ? '#22c55e'
            : this.markerSmart ? '#ff5ca8' : '#00C9A7';
        const r = this.markerRadius;
        const cross = Math.max(0.3, r * 0.42);
        return html`
            <svg class="marker-overlay" viewBox="0 0 ${W} ${H}">
                ${pts.length === 1 ? svg`<circle cx=${pts[0].x} cy=${pts[0].y} r=${r} fill=${strokeColor}></circle>` : nothing}
                ${d ? svg`<path d=${d} fill="none" stroke=${strokeColor} stroke-width=${r * 2} stroke-linecap="round" stroke-linejoin="round"></path>` : nothing}
                ${cur ? svg`
                    <circle cx=${cur.x} cy=${cur.y} r=${r} fill=${strokeColor} fill-opacity="0.22" stroke=${ringColor} stroke-width="1.8" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"></circle>
                    ${op === 'add' ? svg`<path d="M${cur.x - cross} ${cur.y} H${cur.x + cross} M${cur.x} ${cur.y - cross} V${cur.y + cross}" stroke=${ringColor} stroke-width="2" vector-effect="non-scaling-stroke"></path>` : nothing}
                    ${op === 'sub' ? svg`<path d="M${cur.x - cross} ${cur.y} H${cur.x + cross}" stroke=${ringColor} stroke-width="2" vector-effect="non-scaling-stroke"></path>` : nothing}
                ` : nothing}
            </svg>`;
    }

    _toolSubbar() {
        if (this.mode !== 'edit' || (this.embedded && !this.hosted)) return nothing;
        if (this.tool === 'marker') {
            const effOp = this._activeMarkerOp();
            return html`<div class="subbar">
                <b>🖍 Marker</b>
                <select style="font-size:12px;padding:3px 6px" .value=${this.markerSmart ? 'ai' : 'free'}
                        @change=${(e) => {
                            const wantAi = e.target.value === 'ai';
                            if (wantAi && !this._hasSam2Consent()) {
                                e.target.value = 'free';
                                this._requestSam2Consent();
                            } else {
                                this.markerSmart = wantAi;
                            }
                            e.target.blur();
                        }}>
                    <option value="free" ?selected=${!this.markerSmart}>🖍 Freehand paint (offline)</option>
                    <option value="ai" ?selected=${this.markerSmart}>${this.sam2Cached ? '✨ Smart AI (SAM 2.1 · cached offline)' : '✨ Smart AI (SAM 2.1 · HF download)'}</option>
                </select>
                ${this.markerSmart ? html`
                    <select style="font-size:12px;padding:3px 6px" title="Choose whether SAM 2.1 snaps to whole figures or small sub-parts" .value=${this.markerGranularity}
                            @change=${(e) => { this.markerGranularity = e.target.value; e.target.blur(); }}>
                        <option value="whole" ?selected=${this.markerGranularity === 'whole'}>Whole object</option>
                        <option value="detail" ?selected=${this.markerGranularity === 'detail'}>Fine detail</option>
                    </select>` : nothing}
                <span class="zoom-grp" title="Mode: normal = New, hold Ctrl = Add (+), hold Alt = Subtract (−)">
                    <button class="sm ${effOp === 'new' ? 'primary' : 'ghost'}" @click=${() => { this.markerOp = 'new'; }}>New</button>
                    <button class="sm ${effOp === 'add' ? 'primary' : 'ghost'}" style=${effOp === 'add' ? 'background:#22c55e;border-color:#22c55e;color:#021' : ''} title="Add to selected or intersecting zone (hold Ctrl)" @click=${() => { this.markerOp = 'add'; }}>＋ Add (Ctrl)</button>
                    <button class="sm ${effOp === 'sub' ? 'primary' : 'ghost'}" style=${effOp === 'sub' ? 'background:#ff5c5c;border-color:#ff5c5c;color:#fff' : ''} title="Subtract from selected or intersecting zone (hold Alt)" @click=${() => { this.markerOp = 'sub'; }}>− Sub (Alt)</button>
                </span>
                <label class="row muted" style="flex-wrap:nowrap">Brush
                    <input type="range" min="0.5" max="35" step="0.5" style="width:96px;accent-color:var(--accent)"
                           .value=${String(this.markerRadius)} @input=${(e) => { this.markerRadius = +e.target.value; }}>
                    <span style="display:inline-block;min-width:44px;font-variant-numeric:tabular-nums">${this.markerRadius} mm</span>
                </label>
                <button class="sm ghost" style="margin-left:auto" @click=${() => this.setTool('select')}>Done</button>
            </div>`;
        }
        if (this.tool === 'wand') {
            return html`<div class="subbar">
                <b>🪄 Magic Wand</b>
                <select style="font-size:12px;padding:3px 6px" .value=${this.wandKind} @change=${(e) => { this.wandKind = e.target.value; }}>
                    <option value="color" ?selected=${this.wandKind === 'color'}>🎨 Color shape (traced polygon)</option>
                    <option value="text" ?selected=${this.wandKind === 'text'}>📝 Text block (tight box)</option>
                </select>
                ${this.wandKind === 'color' ? html`
                    <label class="row muted" style="flex-wrap:nowrap">Tolerance
                        <input type="range" min="10" max="80" step="2" style="width:96px;accent-color:var(--accent)" .value=${String(this.wandTol)} @input=${(e) => { this.wandTol = +e.target.value; }}>
                        <span style="display:inline-block;min-width:24px;font-variant-numeric:tabular-nums">${this.wandTol}</span>
                    </label>` : html`
                    <label class="row muted" style="flex-wrap:nowrap">Merge
                        <select style="font-size:12px;padding:3px 6px" .value=${this.wandGap} @change=${(e) => { this.wandGap = e.target.value; }}>
                            <option value="tight">Tight (line / word)</option>
                            <option value="normal">Normal (block)</option>
                            <option value="paragraph">Wide (paragraph)</option>
                        </select>
                    </label>`}
                <span class="muted sub-hint">Click directly on a ${this.wandKind === 'text' ? 'text block' : 'colored shape'} on the page.</span>
                <button class="sm ghost" style="margin-left:auto" @click=${() => this.setTool('select')}>Done</button>
            </div>`;
        }
        if (this.tool === 'poly') {
            return html`<div class="subbar">
                <b>⬡ Polygon zone</b>
                <span class="muted sub-hint">${this.polyPts.length === 0 ? 'Click around any shape to place points.' : `${this.polyPts.length} pt${this.polyPts.length === 1 ? '' : 's'} — click pink start dot, double-click, or Enter to close (Backspace = undo, Esc = cancel).`}</span>
                ${this.polyPts.length >= 3 ? html`<button class="sm primary" @click=${() => this._finishPolygon()}>✓ Close shape</button>` : nothing}
                ${this.polyPts.length > 0 ? html`<button class="sm ghost" @click=${() => { this.polyPts = this.polyPts.slice(0, -1); }}>↩ Undo pt</button>` : nothing}
                ${this.polyPts.length > 0 ? html`<button class="sm ghost" @click=${() => this._clearDrawing()}>✕ Cancel</button>` : nothing}
                <button class="sm ghost" style="margin-left:auto" @click=${() => this.setTool('select')}>Done</button>
            </div>`;
        }
        if (this.tool === 'box') {
            return html`<div class="subbar">
                <b>⬜ Box zone</b>
                <span class="muted sub-hint">Drag on the page to draw a rectangular zone (or click to place a 24×24 mm zone). Hold Alt to skip snapping.</span>
                <button class="sm ghost" style="margin-left:auto" @click=${() => this.setTool('select')}>Done</button>
            </div>`;
        }
        return html`<div class="subbar">
            <b>✋ Select</b>
            <span class="muted sub-hint">Drag elements to move, resize or rotate — or pick <b>⬜ Box</b>, <b>⬡ Poly</b>, <b>🪄 Wand</b> or <b>🖍 Marker</b> above to trace zones.</span>
        </div>`;
    }

    _stageView() {
        const b = this.book, p = this.page;
        const {w: W, h: H} = this.ps;
        const badges = this.badges || {};
        const isRead = this.mode === 'read';
        return html`<div class="stage-wrap"><div class="stagebox"
            @wheel=${(e) => this._onStageWheel(e)}
            @dragover=${(e) => { e.preventDefault(); this.renderRoot.querySelector('.stage')?.classList.add('over'); }}
            @dragleave=${() => this.renderRoot.querySelector('.stage')?.classList.remove('over')}
            @drop=${(e) => { e.preventDefault(); this.renderRoot.querySelector('.stage')?.classList.remove('over'); this._files([...e.dataTransfer.files]); }}>
            <div class="stage-pad" @pointerdown=${(e) => { if (e.target === e.currentTarget && this.tool === 'select') this._setSel(null); }}>
            <div class="stage ${this.mode === 'edit' ? `tool-${this.tool}` : ''}" style="--ar:${W / H};--zoom:${this.zoom}"
                 @pointerdown=${(e) => this._stageDown(e)}
                 @pointerleave=${() => { if (!this._drag) this.markerCursor = null; }}
                 @dblclick=${(e) => this._stageDblClick(e)}>
                ${this.mode === 'edit' && this.guidesOn ? html`<div class="ruler t" title="Drag down to make a horizontal guide" @pointerdown=${(e) => this._guideDown(e, null, 'y')}></div><div class="ruler l" title="Drag right to make a vertical guide" @pointerdown=${(e) => this._guideDown(e, null, 'x')}></div>` : nothing}
                <div class="pb-page ${isRead ? `pb-digital${this.showZones ? ' pb-show-zones' : ''}` : ''}" style="background:${bgCss(p.bg)};position:absolute;inset:0;width:100%;height:100%">
                    ${p.bgAsset && b.assets[p.bgAsset] ? html`<img class="pb-bg" src=${b.assets[p.bgAsset].src} alt="" draggable="false">` : nothing}
                    ${p.items.map((it) => {
                        const hb = badges[it.id];
                        const tappable = isRead && (hasNarration(it) || !!hb);
                        return html`<div class="pb-item it ${it.id === this.sel ? 'sel' : ''} ${this.also.includes(it.id) ? 'also' : ''} ${it.id === this.speaking ? 'speaking' : ''} ${hb?.active ? 'host-active' : ''} ${tappable ? 'pb-tap' : ''}"
                            data-id=${it.id} title=${hb?.title || ''}
                            style=${itemBox(b, it, p, {clip: isRead})}
                            @pointerdown=${(e) => this._down(e, it, 'move')}
                            @dblclick=${() => { if (this.mode === 'edit' && this.tool === 'select' && it.type === 'text') this.updateComplete.then(() => this.renderRoot.querySelector('#md')?.focus({preventScroll: true})); }}>
                            ${unsafeHTML(itemInner(b, it, p))}
                            ${hasNarration(it) && !hb ? html`<span class="badge" title="Says something when tapped">🔊</span>` : nothing}
                            ${hb ? html`<span class="host-badge ${hb.kind || ''}">${hb.text}</span>` : nothing}
                            ${it.id === this.sel && !this.also.length && this.mode === 'edit' && this.tool === 'select' ? html`<span class="h rs" title=${it.type === 'hotspot' ? 'Drag to resize (Shift keeps aspect ratio)' : 'Drag to resize'} @pointerdown=${(e) => this._down(e, it, 'resize')}></span><span class="h rot" @pointerdown=${(e) => this._down(e, it, 'rotate')}></span>` : nothing}
                        </div>`;
                    })}
                </div>
                ${this.draftRect ? html`<div class="draft-box" style="left:${this.draftRect.x}%;top:${this.draftRect.y}%;width:${this.draftRect.w}%;height:${this.draftRect.h}%"></div>` : nothing}
                ${this._renderPolyOverlay(W, H)}
                ${this._renderMarkerOverlay(W, H)}
                ${this.mode === 'edit' && this.guidesOn ? b.guides.map((g) => html`<div class="guide ${g.axis} ${g.locked ? 'locked' : ''}" style=${g.axis === 'x' ? `left:${(g.pos / W) * 100}%` : `top:${(g.pos / H) * 100}%`} title="${g.pos} mm${g.locked ? ' (locked)' : ': drag to move, drag off the page to delete'}" @pointerdown=${(e) => this._guideDown(e, g)}><i></i></div>`) : nothing}
                ${this.snapLines?.x != null ? html`<div class="snapline x" style="left:${(this.snapLines.x / W) * 100}%"></div>` : nothing}
                ${this.snapLines?.y != null ? html`<div class="snapline y" style="top:${(this.snapLines.y / H) * 100}%"></div>` : nothing}
            </div></div></div>
            ${this.busy || this.error || this.note ? html`
                <div class="stage-toasts" aria-live="polite">
                    ${this.busy ? html`<div class="toast-pill busy">⏳ ${this.busy}</div>` : nothing}
                    ${this.error ? html`<div class="toast-pill err"><span>⚠ ${this.error}</span><button class="x" title="Dismiss" @click=${() => { this.error = ''; }}>✕</button></div>` : nothing}
                    ${this.note ? html`<div class="toast-pill note"><span>${this.note}</span><button class="x" title="Dismiss" @click=${() => { this.note = ''; }}>✕</button></div>` : nothing}
                </div>` : nothing}
        </div>`;
    }

    _inspector() {
        const b = this.book, p = this.page, it = this.item;
        const {w: W, h: H} = this.ps;
        const num = (label, prop, step = 1) => html`<label class="f">${label}<input type="number" step=${step} .value=${String(round1(it[prop] || 0))} @change=${(e) => this.set(prop, parseFloat(e.target.value) || 0)}></label>`;
        return html`<div class="panel">
            ${it ? html`<slot name="inspector-item"></slot>` : html`<slot name="inspector-empty"></slot>`}
            ${it ? html`
                <h3 style=${this.hosted ? 'margin-top:10px' : 'margin-top:0'}>${it.type === 'text' ? 'Text' : it.type === 'image' ? 'Picture' : it.type === 'hotspot' ? (it.points?.length ? `Zone (⬡ ${it.points.length} pts)` : 'Zone') : 'Sticker'}</h3>
                ${it.type === 'hotspot' ? html`<label class="f">Zone name<input .value=${it.label || ''} placeholder="e.g. Sun, Door, Paragraph 1" @input=${(e) => this.typing('label', e.target.value)}></label>` : nothing}
                ${it.type === 'text' ? html`
                    <div class="tb"><button title="Bold" @click=${() => this.wrap('**')}><b>B</b></button><button title="Italic" @click=${() => this.wrap('*')}><i>I</i></button>
                        <button title="Heading" @click=${() => this.linePrefix('# ')}>H</button><button title="List" @click=${() => this.linePrefix('- ')}>•</button><button title="Quote" @click=${() => this.linePrefix('> ')}>❝</button></div>
                    <textarea id="md" rows="5" .value=${it.md} @input=${(e) => this.typing('md', e.target.value)}></textarea>
                    <div class="row" style="margin-top:6px">
                        <label class="f">Font<select .value=${it.font} @change=${(e) => this.set('font', e.target.value)}>${FONTS.map((f) => html`<option value=${f.id} ?selected=${f.id === it.font}>${f.label}</option>`)}</select></label>
                        <label class="f">Size (pt)<input type="number" min="5" max="120" style="width:70px" .value=${String(it.size)} @change=${(e) => this.set('size', Math.max(5, Math.min(120, parseFloat(e.target.value) || 12)))}></label>
                        <label class="f">Colour<input type="color" .value=${it.color || '#222222'} @input=${(e) => this.set('color', e.target.value)} style="width:44px;padding:0;height:30px"></label>
                    </div>
                    <div class="row" style="margin-top:6px">${['left', 'center', 'right'].map((a) => html`<button class="ghost" style=${it.align === a ? 'border-color:var(--accent)' : ''} @click=${() => this.set('align', a)}>${a === 'left' ? '⇤' : a === 'center' ? '↔' : '⇥'}</button>`)}</div>` : nothing}
                ${it.type === 'emoji' ? html`<label class="f">Character<input .value=${it.char} @change=${(e) => this.set('char', e.target.value.trim() || it.char)}></label>` : nothing}
                ${it.type === 'image' ? html`
                    <label class="f">Description (for screen readers)<input .value=${it.alt || ''} @input=${(e) => this.typing('alt', e.target.value)}></label>
                    <div class="row" style="margin-top:6px">
                        <button class="sm" @click=${this.cutout} ?disabled=${!!this.busy}>✂ Remove background</button>
                        ${this.book.assets[it.asset]?.orig ? html`<button class="sm ghost" @click=${this.restoreOriginal}>↩ Original</button>` : nothing}
                        <button class="sm ghost" @click=${this.toLibrary}>⭐ Save to my stickers</button></div>` : nothing}
                ${this.embedded || this.hosted ? nothing : html`<h3>Narration (tap to hear)</h3>${this._narrationUi(it)}`}
                <h3>Position (mm)</h3>
                <div class="nums">${num('X', 'x')}${num('Y', 'y')}${num('Width', 'w')}${it.type === 'hotspot' ? num('Height', 'h') : nothing}${num('Turn °', 'rot')}</div>
                <div class="row" style="margin-top:8px">
                    <button class="sm ghost" title="Bring forward" @click=${() => this.layer('up')}>⬆</button><button class="sm ghost" title="Send backward" @click=${() => this.layer('down')}>⬇</button>
                    <button class="sm ghost" @click=${this.duplicate}>⧉ Duplicate</button><button class="sm ghost" @click=${this.remove}>🗑 Delete</button></div>
                <h3>${this.picked.length > 1 ? `${this.picked.length} elements selected` : 'Align'}</h3>
                <div class="al">
                    <button title="Align left" @click=${() => this.align('left')}>⇤</button><button title="Centre horizontally" @click=${() => this.align('hcenter')}>↔</button><button title="Align right" @click=${() => this.align('right')}>⇥</button>
                    <button title="Align top" @click=${() => this.align('top')}>⤒</button><button title="Centre vertically" @click=${() => this.align('vcenter')}>↕</button><button title="Align bottom" @click=${() => this.align('bottom')}>⤓</button></div>
                ${this.picked.length > 1 ? html`<div class="row" style="margin-top:6px">
                    <label class="muted"><input type="checkbox" .checked=${this.toPage} @change=${(e) => { this.toPage = e.target.checked; }}> to the page</label>
                    <button class="sm ghost" ?disabled=${this.picked.length < 3} title="Equal gaps, left to right" @click=${() => this.distribute('x')}>⇹ Spread</button>
                    <button class="sm ghost" ?disabled=${this.picked.length < 3} title="Equal gaps, top to bottom" @click=${() => this.distribute('y')}>⇳ Spread</button></div>` : nothing}
            ` : nothing}

            <h3 style=${!it && !this.hosted ? 'margin-top:0' : ''}>Page ${this.cur + 1} of ${b.pages.length} <span style="font-weight:400;text-transform:none">(${W}×${H} mm)</span></h3>
            <label class="f">Page name (optional)<input .value=${p.title || ''} @input=${(e) => { this._burst(); p.title = e.target.value; this._changed(); }}></label>
            ${(() => {
                const curPreset = PAGE_SIZES.find((s) => Math.abs(s.w - W) < 0.5 && Math.abs(s.h - H) < 0.5)?.id || 'custom';
                return html`
                    <label class="f" style="margin-top:6px">Page size
                        <select .value=${curPreset} @change=${(e) => {
                            const s = PAGE_SIZES.find((x) => x.id === e.target.value);
                            if (s) this.setPageDims(s.w, s.h, {allPages: b.pages.length === 1, presetId: s.id});
                        }}>
                            ${curPreset === 'custom' ? html`<option value="custom" selected>Custom (${W}×${H} mm)</option>` : nothing}
                            ${PAGE_SIZES.map((s) => html`<option value=${s.id} ?selected=${s.id === curPreset}>${s.label} (${s.w}×${s.h})</option>`)}
                        </select>
                    </label>
                    <div class="pg-dims">
                        <label class="f">W (mm)<input type="number" min="20" max="1000" step="1" .value=${String(round1(W))} @change=${(e) => this.setPageDims(parseFloat(e.target.value), H)}></label>
                        <label class="f">H (mm)<input type="number" min="20" max="1000" step="1" .value=${String(round1(H))} @change=${(e) => this.setPageDims(W, parseFloat(e.target.value))}></label>
                        <button class="sm ghost" title="Swap portrait / landscape" @click=${() => this.swapPageOrientation()}>⇄</button>
                    </div>
                    ${b.pages.length > 1 ? html`<div class="row" style="margin-top:5px">
                        <button class="sm ghost" title="Apply ${W}×${H} mm to every page in this book" @click=${() => this.setPageDims(W, H, {allPages: true})}>Apply to all ${b.pages.length} pages</button>
                    </div>` : nothing}`;
            })()}
            <h3>Background</h3>
            ${p.bgAsset ? html`<div class="row" style="margin-bottom:6px"><span class="muted">📄 Imported PDF / scan page</span><button class="sm ghost" @click=${() => { this._push(); delete p.bgAsset; delete p.page; this._changed({emitNow: true}); }}>✕ Clear</button></div>` : nothing}
            <div class="swatches">${BACKGROUNDS.map((bg) => html`<button class="sw ${p.bg === bg.id ? 'on' : ''}" title=${bg.label} style="background:${bg.css}" @click=${() => { this._push(); p.bg = bg.id; this._changed({emitNow: true}); }}></button>`)}
                <input type="color" title="Own colour" value=${p.bg.startsWith('#') ? p.bg : '#ffffff'} @input=${(e) => { p.bg = e.target.value; this._changed(); }} style="width:34px;padding:0;height:28px"></div>
            <h3>Guides</h3>
            <div class="row"><button class="sm ghost" @click=${() => this.addGuide('x')} title="A vertical line in the middle">＋ |</button><button class="sm ghost" @click=${() => this.addGuide('y')} title="A horizontal line in the middle">＋ ―</button><button class="sm ghost" @click=${() => this.addMargins()} title="Four guides, 10 mm from the edges">＋ Margins</button></div>
            ${b.guides.map((g) => html`<div class="gl"><span>${g.axis === 'x' ? '│ x' : '─ y'}</span><input type="number" step="0.5" ?disabled=${g.locked} .value=${String(g.pos)} @change=${(e) => this.setGuide(g, parseFloat(e.target.value) || 0)}> mm
                <button class="sm ghost" style="padding:0 6px" title=${g.locked ? 'Locked: click to unlock' : 'Click to lock so it cannot be moved'} @click=${() => this.lockGuide(g, !g.locked)}>${g.locked ? '🔒' : '🔓'}</button>
                <button class="sm ghost" style="padding:0 6px" ?disabled=${g.locked} @click=${() => this.delGuide(g)}>🗑</button></div>`)}
            ${b.guides.length ? html`<div class="row" style="margin-top:6px"><button class="sm ghost" @click=${() => this.lockAll(!b.guides.every((g) => g.locked))}>${b.guides.every((g) => g.locked) ? '🔓 Unlock all' : '🔒 Lock all'}</button></div>` : nothing}
            ${!it ? html`<p class="muted" style="margin-top:10px">Select an element to edit it, or use <b>⬜ Box</b> / <b>⬡ Polygon</b> / <b>🪄 Wand</b> to draw interactive zones.</p>` : nothing}
        </div>`;
    }

    _narrationUi(it) {
        const n = it.narr || {};
        const snd = n.sound ? this.book.sounds[n.sound] : null;
        const LANGS = [['de-DE', 'Deutsch'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['fr-FR', 'Français'], ['es-ES', 'Español'], ['it-IT', 'Italiano'], ['ro-RO', 'Română'], ['pt-PT', 'Português'], ['nl-NL', 'Nederlands']];
        const lang = n.lang || this._lang();
        return html`
            ${it.type !== 'hotspot' ? html`<label class="f">Name of this element<input .value=${it.label || ''} placeholder=${it.type === 'emoji' ? it.char : it.type === 'image' ? (it.alt || 'picture') : 'text'} @input=${(e) => this.typing('label', e.target.value)}></label>` : nothing}
            <label class="f" style="margin-top:6px">What it says<textarea rows="3" .value=${n.text || ''} placeholder="Spoken by the browser's voice, unless you record it" @input=${(e) => this.setNarr('text', e.target.value)}></textarea></label>
            <div class="row" style="margin-top:6px">
                ${it.type === 'text' ? html`<button class="sm ghost" @click=${() => this.setNarr('text', mdToText(it.md))}>Use the text</button>` : nothing}
                <select .value=${lang} @change=${(e) => this.setNarr('lang', e.target.value)} aria-label="Language of the voice">${LANGS.map(([c, l]) => html`<option value=${c} ?selected=${c === lang}>${l}</option>`)}</select></div>
            <div class="row" style="margin-top:6px">
                <button class="sm ${this.recording ? 'rec' : ''}" @click=${this.toggleRecord}>${this.recording ? '■ Stop' : '● Record'}</button>
                <label><button class="sm ghost" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📁 Audio file</button>
                    <input type="file" accept="audio/*" hidden @change=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.narrationFile(f); }}></label>
                <button class="sm ghost" ?disabled=${!hasNarration(it)} @click=${() => this.narrate(it.id)}>▶ Listen</button>
                ${snd ? html`<button class="sm ghost" title="Remove the recording" @click=${() => this.setNarr('sound', '')}>🗑</button>` : nothing}</div>
            <p class="muted">${snd ? `Recording: ${snd.secs.toFixed(1)} s (${snd.name}). It is played instead of the text.` : 'No recording: the text is spoken.'}</p>`;
    }

    _strip() {
        const b = this.book;
        return html`<div class="strip">
            ${b.pages.map((p, i) => html`<div class="thumb ${i === this.cur ? 'on' : ''}" @click=${() => this.selectPage(i)}>
                <div class="pv">${unsafeHTML(pageHtml(b, p, {id: false}))}</div>${i + 1}${p.title ? ` · ${p.title.slice(0, 10)}` : ''}</div>`)}
            <div class="row" style="flex:none;align-self:center">
                <button class="sm" @click=${this.addPage}>＋ Page</button><button class="sm ghost" @click=${this.dupPage}>⧉</button>
                <button class="sm ghost" title="Move left" @click=${() => this.movePage(-1)}>◀</button><button class="sm ghost" title="Move right" @click=${() => this.movePage(1)}>▶</button>
                <button class="sm ghost" title="Delete page" @click=${this.delPage}>🗑</button></div></div>`;
    }

    _dialog() {
        if (this.dlg === 'sam2-consent') {
            return html`<div class="dlg" @click=${(e) => { if (e.target === e.currentTarget) this._declineSam2Consent(); }}><div>
                <div class="row" style="margin-bottom:8px">
                    <b style="flex:1;font-size:15px">✨ Download SAM 2.1 AI Model? (Privacy / DSGVO)</b>
                    <button class="sm ghost" @click=${() => this._declineSam2Consent()}>✕</button>
                </div>
                <p style="margin:0 0 8px;line-height:1.5">
                    <b>Smart Marker</b> uses <b>SAM 2.1 Hiera-Tiny</b> (Apache-2.0, Meta AI, ~45–100 MB), downloaded once directly from
                    <b>Hugging Face</b> (<code>huggingface.co</code>, USA) and cached locally in your browser (<code>Cache API</code>).
                </p>
                <p class="muted" style="margin:0 0 12px;line-height:1.5">
                    During download, your browser connects directly to Hugging Face and transmits your IP address
                    (see <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style="color:var(--accent)">Privacy Policy / DSGVO</a>).
                    Afterwards segmentation runs <b>100 % locally</b> — your pages and images never leave your device.
                </p>
                <div class="row" style="justify-content:flex-end">
                    <button class="ghost" @click=${() => this._declineSam2Consent()}>🖍 Stay Offline (Freehand)</button>
                    <button class="primary" @click=${() => this._acceptSam2Consent()}>✓ Download &amp; Enable Smart AI</button>
                </div>
            </div></div>`;
        }
        if (this.dlg !== 'books') return nothing;
        return html`<div class="dlg" @click=${(e) => { if (e.target === e.currentTarget) this.dlg = ''; }}><div>
            <div class="row"><b style="flex:1">My books</b><button class="primary" @click=${this.newBookNow}>＋ New book</button>
                <label><button class="ghost" @click=${(e) => e.currentTarget.nextElementSibling.click()}>⬆ Import .book.json</button>
                    <input type="file" accept=".json,application/json" hidden @change=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.importJson(f); }}></label>
                <button class="ghost" @click=${() => { this.dlg = ''; }}>Close</button></div>
            ${this.books.map((k) => html`<div class="bk"><b>${k.title}${k.id === this.book.id ? ' (open)' : ''}<br><span class="muted">${k.id} · ${k.pages} page${k.pages === 1 ? '' : 's'}</span></b>
                ${k.id === this.book.id ? nothing : html`<button @click=${() => this.switchTo(k.id)}>Open</button>`}<button class="ghost" @click=${() => this.removeBook(k.id)}>🗑</button></div>`)}
        </div></div>`;
    }

    render() {
        if (!this.book) return html`<p class="muted">Loading…</p>`;
        const b = this.book;
        const {w: W, h: H} = this.ps;
        const hasZones = b.pages.some((p) => p.items.some((i) => i.type === 'hotspot'));
        const showDrawTools = !this.embedded || this.hosted;
        const isCustomSize = !PAGE_SIZES.some((s) => s.id === b.size);
        return html`
            <div class="top">
                ${this.hosted ? html`
                    <span class="muted" style="font-weight:600;color:var(--text)">🎨 ${b.title || 'Illustrator'}</span>
                    <span class="muted">${W}×${H} mm</span>
                ` : this.embedded ? html`
                    <b>🎨 ${this.source ? 'Edit illustration page' : 'New illustration page'}${b.pages.length > 1 ? 's' : ''}</b>
                    <span class="muted">${W} × ${H} mm</span>
                ` : html`
                    <a class="chip" href="/" title="All tools" style="text-decoration:none;cursor:pointer">←</a>
                    <input class="title" .value=${b.title} @input=${(e) => { this._burst(); b.title = e.target.value; this._changed(); }} aria-label="Book title">
                    <span class="chip" title="The book's id: copy it to pair this book with something else" @click=${() => navigator.clipboard?.writeText(b.id)}>${b.id} ⧉</span>
                    <select .value=${isCustomSize ? 'custom' : b.size} @change=${(e) => this.setSize(e.target.value)} aria-label="Page size">
                        ${isCustomSize ? html`<option value="custom" selected>Custom (${b.page.w}×${b.page.h} mm)</option>` : nothing}
                        ${PAGE_SIZES.map((s) => html`<option value=${s.id} ?selected=${s.id === b.size}>${s.label}</option>`)}
                    </select>
                `}
                <button class="sm ghost" ?disabled=${!this.canUndo} @click=${this.undo} title="Undo (Ctrl+Z)">↶</button>
                <button class="sm ghost" ?disabled=${!this.canRedo} @click=${this.redo} title="Redo (Ctrl+Y)">↷</button>
                <button class="sm ${this.snapOn ? 'primary' : 'ghost'}" title="Snap to guides, the page and other elements (hold Alt to skip)" aria-label="Snap" @click=${() => { this.snapOn = !this.snapOn; localStorage.setItem('picture-book:snap', this.snapOn ? '1' : '0'); }}>🧲</button>
                <button class="sm ${this.guidesOn ? 'primary' : 'ghost'}" title="Show rulers and guides" aria-label="Show rulers and guides" @click=${() => { this.guidesOn = !this.guidesOn; localStorage.setItem('picture-book:guides', this.guidesOn ? '1' : '0'); }}>📏</button>
                <span class="zoom-grp" title="Zoom page (or Ctrl+scroll over page)">
                    <button class="sm ghost" ?disabled=${this.zoom <= 0.1} @click=${() => this.zoomBy(-1)} aria-label="Zoom out">−</button>
                    <button class="sm zoom-pct ${this.zoom !== 1 ? 'primary' : 'ghost'}" @click=${() => this.setZoom(1)} title="Reset zoom to fit">${Math.round(this.zoom * 100)}%</button>
                    <button class="sm ghost" @click=${() => this.zoomBy(1)} aria-label="Zoom in">＋</button>
                </span>

                ${showDrawTools && this.mode === 'edit' ? html`
                    <span class="sep"></span>
                    <button class="sm ${this.tool === 'select' ? 'primary' : 'ghost'}" title="Select, move, resize & rotate" @click=${() => this.setTool('select')}>✋ Select</button>
                    <button class="sm ${this.tool === 'box' ? 'primary' : 'ghost'}" title="Draw a rectangular interactive zone" @click=${() => this.setTool('box')}>⬜ Box</button>
                    <button class="sm ${this.tool === 'poly' ? 'primary' : 'ghost'}" title="Draw a polygon interactive zone around any shape" @click=${() => this.setTool('poly')}>⬡ Poly</button>
                    <button class="sm ${this.tool === 'wand' ? 'primary' : 'ghost'}" title="Magic Wand: click a colored shape or text block to trace a zone" @click=${() => this.setTool('wand')}>🪄 Wand</button>
                    <button class="sm ${this.tool === 'marker' ? 'primary' : 'ghost'}" title="Magic Marker: click or paint over any object — SAM 2.1 AI snaps the zone to its outline" @click=${() => this.setTool('marker')}>🖍 Marker</button>
                ` : nothing}

                ${this.hosted ? html`
                    <span class="spacer"></span>
                    <slot name="top-tools"></slot>
                    <button class="sm ${this.mode === 'read' ? 'primary' : 'ghost'}" title="Tap linked zones/items to test playback" @click=${() => this.setMode(this.mode === 'read' ? 'edit' : 'read')}>${this.mode === 'read' ? '✎ Edit' : '👆 Tap test'}</button>
                    ${this.mode === 'read' && hasZones ? html`<button class="sm ${this.showZones ? 'primary' : 'ghost'}" @click=${() => { this.showZones = !this.showZones; }}>👁 Zones</button>` : nothing}
                ` : this.embedded ? html`
                    <span class="spacer"></span>
                    <button class="ghost" @click=${this.cancel}>Cancel</button>
                    <button class="primary" ?disabled=${!!this.busy} @click=${this.finish}>${this.source ? '✓ Save' : '✓ Add'} ${b.pages.length} page${b.pages.length === 1 ? '' : 's'}${this.source ? '' : ' to the PDF'}</button>
                ` : html`
                    <span class="muted save-state">${this.saved ? 'Saved' : 'Saving…'}</span>
                    <span class="spacer"></span>
                    <button class="sm ${this.mode === 'read' ? 'primary' : 'ghost'}" title="Try the book like a reader: tap an element or zone to hear it" @click=${() => this.setMode(this.mode === 'read' ? 'edit' : 'read')}>${this.mode === 'read' ? '✎ Edit' : '▶ Read'}</button>
                    ${this.mode === 'read' && hasZones ? html`<button class="sm ${this.showZones ? 'primary' : 'ghost'}" title="Reveal invisible clickable zones" @click=${() => { this.showZones = !this.showZones; }}>👁 Zones</button>` : nothing}
                    ${this.mode === 'read' ? html`<button class="sm" @click=${this.readPage}>🔊 Read page</button><button class="sm ghost" @click=${() => this._narrator.stop()}>■</button>` : nothing}
                    <button class="sm ghost" @click=${this.openBooks}>📚 Books</button>
                    <button class="sm primary" ?disabled=${!!this.busy} @click=${() => this.exportAs('pdf')}>⬇ PDF</button>
                    <button class="sm" ?disabled=${!!this.busy} @click=${() => this.exportAs('html')}>⬇ HTML</button>
                    <details style="position:relative"><summary class="muted" style="cursor:pointer;list-style:none;padding:5px">⋯</summary>
                        <div style="position:absolute;right:0;z-index:5;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;display:grid;gap:6px;min-width:210px">
                            <button class="ghost" title="Pages as slides with ◀ ▶ buttons, a contents slide and tap-to-play sound. Click does not advance." @click=${() => this.exportAs('pptx')}>PowerPoint book (.pptx)</button>
                            <button class="ghost" @click=${() => this.exportAs('json')}>Backup (.book.json, with images)</button>
                            <button class="ghost" @click=${() => this.exportAs('manifest')}>Pairing manifest (ids + texts)</button></div></details>
                `}
            </div>
            ${this._toolSubbar()}
            <div class="work ${this.mode}">${this._palette()}${this._stageView()}${this._inspector()}</div>
            ${this._strip()}${this._dialog()}`;
    }
}

if (!customElements.get('tc-picture-book')) customElements.define('tc-picture-book', TcPictureBook);
