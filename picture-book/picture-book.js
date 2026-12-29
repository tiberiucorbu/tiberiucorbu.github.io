import {css, html, LitElement, nothing, unsafeCSS} from 'lit';
import {unsafeHTML} from '/node_modules/lit-html/directives/unsafe-html.js';
import {getPreferredBcp47} from '/website-commons/lang.js';
import '/website-commons/js/sticker-manager.js';
import {removeBackground} from '/website-commons/js/cutout.js';
import {saveSticker} from '/website-commons/js/sticker-store.js';
import {bytesToDataUrl, startRecording, toWav} from '/website-commons/js/wav.js';
import {createNarrator, hasNarration, narrationEntries} from './narrate.js';
import {mdToText} from './markdown.js';
import {BACKGROUNDS, FONTS, PAGE_SIZES, TEXT_PRESETS, bgCss, bgIsDark, newBook, newPage, rid} from './model.js';
import {PAGE_CSS, itemBox, itemInner, pageHtml} from './render.js';
import {deleteBook, getBook, lastBookId, listBooks, saveBook} from './store.js';
import {download, fileName, htmlBlob, jsonBlob, manifestBlob, parseBookJson, pdfBlob} from './export.js';

const MAX_IMG = 1600; // longest side kept for pictures, to keep a book light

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
        embedded: {type: Boolean}, bookOnly: {type: Boolean}, pageSize: {type: Object}, source: {type: Object},
        book: {state: true}, cur: {state: true}, sel: {state: true}, also: {state: true}, snapLines: {state: true}, snapOn: {state: true}, guidesOn: {state: true}, toPage: {state: true}, tab: {state: true}, books: {state: true}, dlg: {state: true},
        emojiQ: {state: true}, emojiGroup: {state: true}, emojis: {state: true}, libSticker: {state: true},
        mode: {state: true}, speaking: {state: true}, recording: {state: true}, busy: {state: true}, note: {state: true}, error: {state: true}, canUndo: {state: true}, canRedo: {state: true}, saved: {state: true},
    };

    static styles = [unsafeCSS(PAGE_CSS), css`
        :host { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 8px; background: #121212; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        * { box-sizing: border-box; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 5px 10px; }
        button.primary { background: var(--accent); color: #002; }
        button.ghost { border-color: var(--border); color: var(--text); }
        button:disabled { opacity: .4; cursor: default; }
        input, select, textarea { font: inherit; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 5px 8px; max-width: 100%; }
        textarea { width: 100%; resize: vertical; }
        label.f { display: flex; flex-direction: column; gap: 2px; font-size: 12px; color: var(--muted); }
        h3 { margin: 12px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        .row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
        .muted { color: var(--muted); font-size: 12.5px; }
        .error { color: #ff6b6b; font-size: 13px; }
        .top, .strip { flex: none; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 8px 10px; }
        .top { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; }
        .title { font-size: 17px; font-weight: 600; background: transparent; border-color: transparent; width: 240px; }
        .title:hover, .title:focus { border-color: var(--border); background: var(--surface2); }
        .chip { font-size: 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 999px; padding: 2px 10px; color: var(--muted); cursor: copy; }
        .spacer { flex: 1; }
        .work { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(220px, 280px) 1fr minmax(250px, 300px); gap: 10px; }
        @media (max-width: 900px) { :host { overflow: auto; padding-bottom: 34px; } .work { flex: none; height: auto; grid-template-columns: 1fr; } .stagebox { height: 110vw; max-height: 80vh; } .panel { max-height: 360px; } }
        .panel { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 10px; overflow: auto; min-height: 0; }
        .tabs { display: flex; gap: 4px; margin-bottom: 8px; flex-wrap: wrap; }
        .tabs button { padding: 3px 8px; font-size: 13px; border-color: var(--border); color: var(--text); }
        .tabs button.on { border-color: var(--accent); color: var(--accent); }
        .egrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(38px, 1fr)); gap: 3px; margin-top: 8px; }
        .egrid button { font-size: 22px; padding: 2px; border-color: transparent; line-height: 1.2; }
        .egrid button:hover { background: var(--surface2); border-color: var(--border); }
        .assets { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
        .assets img { width: 52px; height: 52px; object-fit: contain; background: repeating-conic-gradient(#333 0 25%, #2a2a2a 0 50%) 0 0 / 12px 12px; border-radius: 6px; cursor: pointer; border: 1px solid var(--border); }
        .stagebox { container-type: size; background: #101010; border: 1px solid var(--border); border-radius: 10px; display: flex; align-items: center; justify-content: center; min-height: 0; overflow: hidden; }
        .stage { position: relative; width: min(100cqw - 56px, (100cqh - 56px) * var(--ar)); aspect-ratio: var(--ar); box-shadow: 0 4px 24px #000a; user-select: none; touch-action: none; }
        .stage.over { outline: 3px dashed var(--accent); }
        .it { cursor: move; }
        .work.read { grid-template-columns: 1fr; }
        .work.read .panel { display: none; }
        .work.read .it { cursor: default; }
        .work.read .it.pb-tap { cursor: pointer; }
        .work.read .it.pb-tap:hover { filter: drop-shadow(0 0 1cqw rgba(0, 201, 167, .8)); }
        .badge { position: absolute; left: 0; top: 0; font-size: 11px; background: #00C9A7; color: #002; border-radius: 999px; padding: 0 4px; line-height: 16px; pointer-events: none; transform: translate(-30%, -30%); }
        .work.read .badge { display: none; }
        .rec { color: #ff6b6b; border-color: #ff6b6b; }
        .it.sel { outline: 2px solid var(--accent); outline-offset: 1px; }
        .it.also { outline: 2px dashed var(--accent); outline-offset: 1px; }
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
        .h { position: absolute; width: 16px; height: 16px; border-radius: 50%; background: var(--accent); border: 2px solid #002; touch-action: none; }
        .h.rs { right: 2px; bottom: 2px; cursor: nwse-resize; }
        .h.rot { left: calc(50% - 8px); top: 2px; cursor: grab; }
        .strip { display: flex; gap: 10px; margin-top: 10px; overflow-x: auto; align-items: flex-end; }
        .thumb { flex: none; width: 74px; cursor: pointer; text-align: center; font-size: 11px; color: var(--muted); }
        .thumb .pv { border: 2px solid var(--border); border-radius: 3px; pointer-events: none; }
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
        this.embedded = false; this.bookOnly = false; this.pageSize = null; this.source = null;
        this.book = null; this.cur = 0; this.sel = null; this.tab = 'emoji'; this.books = []; this.dlg = '';
        this.emojiQ = ''; this.emojiGroup = ''; this.emojis = []; this.libSticker = null;
        this.busy = ''; this.note = ''; this.error = ''; this.canUndo = false; this.canRedo = false; this.saved = true;
        this.also = []; this.snapLines = null; this.toPage = true;
        this.snapOn = localStorage.getItem('picture-book:snap') !== '0'; this.guidesOn = localStorage.getItem('picture-book:guides') !== '0';
        this.mode = 'edit'; this.speaking = ''; this.recording = null;
        this._entries = {};
        this._narrator = createNarrator(this._entries, {onStart: (id) => { this.speaking = id; }, onEnd: () => { this.speaking = ''; }});
        this._undo = []; this._redo = []; this._drag = null; this._timer = 0;
        this._move = (e) => this._onMove(e);
        this._up = () => this._onUp();
        this._key = (e) => this._onKey(e);
        this._flush = () => { if (this.book && !this.saved) { clearTimeout(this._timer); saveBook(this.book).then(() => { this.saved = true; }).catch(() => {}); } };
        this._hide = () => { if (document.visibilityState === 'hidden') this._flush(); };
    }

    async connectedCallback() {
        super.connectedCallback();
        window.addEventListener('pointermove', this._move);
        window.addEventListener('pointerup', this._up);
        window.addEventListener('keydown', this._key);
        window.addEventListener('pagehide', this._flush);
        window.addEventListener('beforeunload', this._flush);
        document.addEventListener('visibilitychange', this._hide);
        loadEmojis().then((list) => { this.emojis = list; });
        if (this.embedded) { // a scratch book for the host; it is never stored
            let b;
            if (this.source?.pages?.length) { // editing an illustration page made earlier
                b = JSON.parse(JSON.stringify(this.source));
                b.page ||= {w: 210, h: 297};
            } else {
                b = newBook('Illustration');
                const z = this.pageSize;
                if (z?.w > 0 && z?.h > 0) { b.page = {w: Math.round(z.w * 10) / 10, h: Math.round(z.h * 10) / 10}; b.size = 'custom'; }
            }
            this._open(b);
            return;
        }
        const id = lastBookId();
        let b = id ? await getBook(id).catch(() => null) : null;
        if (!b) { b = newBook(); this._starter(b); }
        this._open(b);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener('pointermove', this._move);
        window.removeEventListener('pointerup', this._up);
        window.removeEventListener('keydown', this._key);
        window.removeEventListener('pagehide', this._flush);
        window.removeEventListener('beforeunload', this._flush);
        document.removeEventListener('visibilitychange', this._hide);
        this._narrator.stop();
        if (!this.saved) saveBook(this.book);
    }

    _starter(b) {
        b.pages[0].items.push({id: rid('it'), type: 'text', x: b.page.w * 0.1, y: b.page.h * 0.08, w: b.page.w * 0.8, rot: 0, md: '# My picture book\n\nTap a text to edit it, add stickers and pictures from the left.', size: 20, font: 'round', align: 'center', color: '#222'});
    }

    // ------------------------------------------------------------------ state ------------------
    get page() { return this.book.pages[this.cur]; }
    get item() { return this.page.items.find((i) => i.id === this.sel) || null; }
    /** Everything selected: the primary element first, then the ones added with Shift-click. */
    get picked() { return [this.item, ...this.also.map((id) => this.page.items.find((i) => i.id === id))].filter(Boolean); }
    _isPicked(id) { return id === this.sel || this.also.includes(id); }

    _toggle(id) {
        if (!this.sel) { this.sel = id; return; }
        if (id === this.sel) { this.sel = this.also[0] || null; this.also = this.also.slice(1); }
        else this.also = this.also.includes(id) ? this.also.filter((x) => x !== id) : [...this.also, id];
    }

    _open(b) {
        this._narrator.stop(); b.sounds ||= {}; b.guides ||= []; this.mode = 'edit'; this.also = [];
        this.book = b; this.cur = 0; this.sel = null; this._undo = []; this._redo = []; this._sync(); this.saved = true;
        if (!this.embedded) localStorage.setItem('picture-book:last', b.id);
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

    _changed() {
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
        if (!this.item) { this.sel = null; this.also = []; }
        this.also = this.also.filter((id) => this.page.items.some((i) => i.id === id));
        this._sync(); this._changed();
    }

    undo() { this._swap(this._undo, this._redo); }
    redo() { this._swap(this._redo, this._undo); }

    _onKey(e) {
        if (!this.book || /INPUT|TEXTAREA|SELECT/.test(e.composedPath()[0]?.tagName || '') || this.dlg) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
        else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); }
        else if (mod && e.key.toLowerCase() === 'd' && this.item) { e.preventDefault(); this.duplicate(); }
        else if ((e.key === 'Delete' || e.key === 'Backspace') && this.item) { e.preventDefault(); this.remove(); }
        else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); const ids = this.page.items.map((i) => i.id); this.sel = ids[0] || null; this.also = ids.slice(1); }
        else if (e.key === 'Escape') { this.sel = null; this.also = []; }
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
    _place(it) {
        this._push();
        const {w: W, h: H} = this.book.page;
        const n = this.page.items.length;
        it.id = rid('it'); it.rot ??= 0;
        it.x ??= (W - it.w) / 2 + (n % 5) * 4;
        it.y ??= (H - (it.h || it.w * 0.3)) / 2 + (n % 5) * 4;
        this.page.items.push(it);
        this.sel = it.id;
        this._changed();
    }

    addEmoji(char) { const w = this.book.page.w * 0.22; this._place({type: 'emoji', char, w, h: w}); }

    addText(p = TEXT_PRESETS[1]) {
        const dark = bgIsDark(this.page.bg);
        this._place({type: 'text', md: p.md, size: p.size, font: p.font, align: p.align, w: this.book.page.w * p.w, color: dark ? '#ffffff' : '#222222', y: this.book.page.h * 0.08 + (this.page.items.length % 6) * 14});
        if (this.dlg === '') this.updateComplete.then(() => this.renderRoot.querySelector('#md')?.focus());
    }

    async addPicture(src, name = '') {
        const a = await toAsset(src);
        const id = rid('as');
        this.book.assets[id] = {src: a.src, w: a.w, h: a.h, name};
        this._addImageItem(id, a.w, a.h, name);
    }

    _addImageItem(asset, pw, ph, name = '') {
        const maxW = this.book.page.w * 0.6, maxH = this.book.page.h * 0.5;
        const k = Math.min(maxW / pw, maxH / ph);
        this._place({type: 'image', asset, w: pw * k, h: ph * k, alt: name.replace(/\.[a-z0-9]+$/i, '')});
    }

    async _files(files) {
        this.error = '';
        for (const f of files) {
            if (!f.type.startsWith('image/')) continue;
            try { await this.addPicture(f, f.name); } catch (e) { this.error = `Cannot read ${f.name}: ${e.message}`; }
        }
    }

    async addLibSticker() {
        const s = this.libSticker;
        if (!s) return;
        try { await this.addPicture(s.dataUrl, s.name || 'sticker'); } catch (e) { this.error = `Cannot use this sticker: ${e.message}`; }
    }

    duplicate() {
        this._push();
        const copies = this.picked.map((it) => { const c = JSON.parse(JSON.stringify(it)); c.id = rid('it'); c.x += 5; c.y += 5; this.page.items.push(c); return c.id; });
        this.sel = copies[0]; this.also = copies.slice(1);
        this._changed();
    }

    remove() {
        this._push();
        const ids = new Set(this.picked.map((i) => i.id));
        this.page.items = this.page.items.filter((i) => !ids.has(i.id));
        this.sel = null; this.also = [];
        this._changed();
    }

    layer(dir) {
        const items = this.page.items, i = items.findIndex((x) => x.id === this.sel), j = dir === 'up' ? i + 1 : i - 1;
        if (i < 0 || j < 0 || j >= items.length) return;
        this._push(); [items[i], items[j]] = [items[j], items[i]]; this._changed();
    }

    set(prop, value) { this._push(); this.item[prop] = value; this._changed(); }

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
        Object.assign(this._entries, narrationEntries(this.book));
        for (const k of Object.keys(this._entries)) if (!(k in narrationEntries(this.book))) delete this._entries[k];
        return this._narrator.play(id);
    }

    /** Read the whole page: every narrated element, top to bottom, left to right. */
    readPage() {
        Object.assign(this._entries, narrationEntries(this.book));
        const ids = this.page.items.filter(hasNarration).sort((a, b) => (a.y - b.y) || (a.x - b.x)).map((i) => i.id);
        if (!ids.length) { this.note = 'Nothing on this page has a narration yet.'; setTimeout(() => { this.note = ''; }, 3000); return; }
        this._narrator.playAll(ids);
    }

    setMode(mode) {
        this._narrator.stop();
        this.mode = mode;
        this.sel = null;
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

    // ------------------------------------------------------------------ pointer ----------------
    _stage() { return this.renderRoot.querySelector('.stage'); }

    /** Bounding boxes (mm, page coordinates, including rotation) of elements currently on the stage. */
    _bboxes(ids) {
        const stage = this._stage(), sr = stage.getBoundingClientRect(), k = this.book.page.w / sr.width, out = {};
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
        const {w: W, h: H} = this.book.page;
        const tx = [0, W / 2, W], ty = [0, H / 2, H];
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

    _down(e, it, mode) {
        e.stopPropagation(); e.preventDefault();
        if (this.mode === 'read') { this.narrate(it.id); return; }
        if (mode === 'move' && e.shiftKey) { this._toggle(it.id); return; }
        if (mode !== 'move' || !this._isPicked(it.id)) { this.sel = it.id; this.also = []; }
        const r = this._stage().getBoundingClientRect();
        const el = e.currentTarget.closest('.it');
        const b = el.getBoundingClientRect();
        const group = mode === 'move' ? this.picked : [it];
        const bbs = this._bboxes(group.map((i) => i.id));
        const bb = {l: Infinity, t: Infinity, r: -Infinity, b: -Infinity};
        for (const v of Object.values(bbs)) { bb.l = Math.min(bb.l, v.l); bb.t = Math.min(bb.t, v.t); bb.r = Math.max(bb.r, v.r); bb.b = Math.max(bb.b, v.b); }
        const k = this.book.page.w / r.width;
        this._drag = {mode, id: it.id, sx: e.clientX, sy: e.clientY, k, x0: it.x, y0: it.y, w0: it.w, h0: it.h, cx: b.left + b.width / 2, cy: b.top + b.height / 2, pushed: false,
            group: group.map((i) => ({id: i.id, x0: i.x, y0: i.y})), bb, thr: 6 * k, ...(this.snapOn ? this._targets(group.map((i) => i.id)) : {})};
    }

    _onMove(e) {
        const d = this._drag;
        if (!d) return;
        if (d.mode === 'guide') return this._moveGuide(e, d);
        const it = this.page.items.find((i) => i.id === d.id);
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
            if (snapping && !it.rot) {
                const sx = this._snapAxis([d.bb.r + dx], d.tx, d.thr);
                if (sx) { dx += sx.d; this.snapLines = {x: sx.at, y: null}; }
            }
            const w = Math.max(6, d.w0 + dx);
            it.w = w;
            if (it.type !== 'text') it.h = w * (d.h0 / d.w0);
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
        if (d?.mode === 'guide' && d.outside) { this.book.guides = this.book.guides.filter((g) => g.id !== d.gid); this._changed(); }
    }

    // ------------------------------------------------------------------ guides ------------------
    _addGuide(axis, pos) {
        const {w: W, h: H} = this.book.page;
        const g = {id: rid('gd'), axis, pos: Math.round((pos ?? (axis === 'x' ? W : H) / 2) * 2) / 2};
        this.book.guides.push(g);
        return g;
    }

    addGuide(axis) { this._push(); this._addGuide(axis); this._changed(); }

    addMargins(m = 10) {
        const {w: W, h: H} = this.book.page;
        this._push();
        for (const [axis, pos] of [['x', m], ['x', W - m], ['y', m], ['y', H - m]]) {
            if (!this.book.guides.some((g) => g.axis === axis && Math.abs(g.pos - pos) < 0.01)) this._addGuide(axis, pos);
        }
        this._changed();
    }

    setGuide(g, pos) { if (g.locked) return; this._push(); g.pos = Math.round(pos * 2) / 2; this._changed(); }
    delGuide(g) { if (g.locked) return; this._push(); this.book.guides = this.book.guides.filter((x) => x !== g); this._changed(); }
    lockGuide(g, locked) { this._push(); g.locked = locked; this._changed(); }
    lockAll(locked) { this._push(); for (const g of this.book.guides) g.locked = locked; this._changed(); }

    /** Pointer down on a guide line, or on a ruler (which creates a new guide and drags it). */
    _guideDown(e, g, axis) {
        e.stopPropagation(); e.preventDefault();
        if (this.mode !== 'edit' || g?.locked) return;
        const r = this._stage().getBoundingClientRect();
        this._push();
        if (!g) { g = this._addGuide(axis, 0); this._changed(); }
        this._drag = {mode: 'guide', gid: g.id, k: this.book.page.w / r.width, pushed: true, outside: false};
        this._moveGuide(e, this._drag);
    }

    _moveGuide(e, d) {
        const g = this.book.guides.find((x) => x.id === d.gid);
        if (!g || g.locked) return;
        const r = this._stage().getBoundingClientRect();
        const pos = g.axis === 'x' ? (e.clientX - r.left) * d.k : (e.clientY - r.top) * d.k;
        const max = g.axis === 'x' ? this.book.page.w : this.book.page.h;
        d.outside = pos < -1 || pos > max + 1;
        g.pos = Math.round(Math.min(max, Math.max(0, pos)) * 2) / 2;
        this._changed();
    }

    // ------------------------------------------------------------------ alignment ---------------
    /** Align the selection: to the page when one element is selected (or "to page" is on), else to the selection's own bounds. */
    align(kind) {
        const items = this.picked;
        if (!items.length) return;
        const {w: W, h: H} = this.book.page;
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
        this._changed();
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
        this._changed();
    }

    // ------------------------------------------------------------------ pages ------------------
    addPage() { this._push(); this.book.pages.splice(this.cur + 1, 0, newPage(this.page.bg)); this.cur++; this.sel = null; this._changed(); }
    dupPage() { this._push(); const p = JSON.parse(JSON.stringify(this.page)); p.id = rid('pg'); p.items.forEach((i) => { i.id = rid('it'); }); this.book.pages.splice(this.cur + 1, 0, p); this.cur++; this.sel = null; this._changed(); }
    delPage() {
        if (this.book.pages.length < 2) { this.error = 'A book needs at least one page.'; return; }
        if (this.page.items.length && !confirm('Delete this page?')) return;
        this._push(); this.book.pages.splice(this.cur, 1); this.cur = Math.min(this.cur, this.book.pages.length - 1); this.sel = null; this._changed();
    }
    movePage(d) {
        const j = this.cur + d;
        if (j < 0 || j >= this.book.pages.length) return;
        this._push(); const p = this.book.pages; [p[this.cur], p[j]] = [p[j], p[this.cur]]; this.cur = j; this._changed();
    }

    setSize(id) {
        const s = PAGE_SIZES.find((x) => x.id === id);
        if (!s || s.id === this.book.size) return;
        if (this.book.pages.some((p) => p.items.length) && !confirm(`Change every page to ${s.label}? Items keep their position in millimetres.`)) return;
        this._push(); this.book.size = s.id; this.book.page = {w: s.w, h: s.h}; this._changed();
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
            this._changed();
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
            return JSON.stringify({format: 'picture-book/1', id: rid('pb'), title: 'Illustration', size: b.size, page: b.page, assets, sounds: {}, guides: b.guides, pages: [p], created: b.created, updated: new Date().toISOString()});
        });
    }

    cancel() { this.dispatchEvent(new CustomEvent('illustration-close', {bubbles: true, composed: true})); }

    // ------------------------------------------------------------------ views ------------------
    _palette() {
        const tabs = [['emoji', '😀 Emoji'], ['pictures', '🖼 Pictures'], ['mine', '⭐ My stickers'], ['text', '🔤 Text']];
        return html`<div class="panel">
            <div class="tabs">${tabs.map(([id, l]) => html`<button class=${this.tab === id ? 'on' : ''} @click=${() => { this.tab = id; }}>${l}</button>`)}</div>
            ${this.tab === 'emoji' ? this._emojiTab() : nothing}
            ${this.tab === 'pictures' ? html`
                <label><button class="primary" @click=${(e) => e.currentTarget.nextElementSibling.click()}>＋ Add pictures</button>
                    <input type="file" accept="image/*" multiple hidden @change=${(e) => { const f = [...e.target.files]; e.target.value = ''; this._files(f); }}></label>
                <p class="muted">Or drop image files onto the page. Select a picture to cut out its background.</p>
                ${Object.keys(this.book.assets).length ? html`<h3>In this book</h3><div class="assets">${Object.entries(this.book.assets).filter(([, a]) => !a.orig || true).map(([id, a]) => html`<img src=${a.src} title=${a.name || id} @click=${() => this._addImageItem(id, a.w, a.h, a.name || '')}>`)}</div>` : nothing}` : nothing}
            ${this.tab === 'mine' ? html`
                <p class="muted">Your sticker library, shared with the other tools. Upload a picture there, crop it and use “AI Remove Background” to make a cutout.</p>
                <button class="primary" ?disabled=${!this.libSticker} @click=${this.addLibSticker}>＋ Add the selected sticker</button>
                <tc-sticker-manager @sticker-change=${(e) => { this.libSticker = e.detail.sticker; }}></tc-sticker-manager>` : nothing}
            ${this.tab === 'text' ? html`
                <div class="row">${TEXT_PRESETS.map((p) => html`<button @click=${() => this.addText(p)}>＋ ${p.label}</button>`)}</div>
                <p class="muted">Select a text on the page to edit it. Formatting is Markdown: <code>**bold**</code>, <code>*italic*</code>, <code># heading</code>, <code>- list</code>, <code>&gt; quote</code>.</p>` : nothing}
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

    _stageView() {
        const b = this.book, p = this.page;
        const {w: W, h: H} = b.page;
        return html`<div class="stagebox"
            @dragover=${(e) => { e.preventDefault(); this.renderRoot.querySelector('.stage')?.classList.add('over'); }}
            @dragleave=${() => this.renderRoot.querySelector('.stage')?.classList.remove('over')}
            @drop=${(e) => { e.preventDefault(); this.renderRoot.querySelector('.stage')?.classList.remove('over'); this._files([...e.dataTransfer.files]); }}>
            <div class="stage" style="--ar:${W / H}" @pointerdown=${() => { this.sel = null; this.also = []; if (this.mode === 'read') this._narrator.stop(); }}>
                ${this.mode === 'edit' && this.guidesOn ? html`<div class="ruler t" title="Drag down to make a horizontal guide" @pointerdown=${(e) => this._guideDown(e, null, 'y')}></div><div class="ruler l" title="Drag right to make a vertical guide" @pointerdown=${(e) => this._guideDown(e, null, 'x')}></div>` : nothing}
                <div class="pb-page" style="aspect-ratio:${W}/${H};background:${bgCss(p.bg)};position:absolute;inset:0">
                    ${p.bgAsset && b.assets[p.bgAsset] ? html`<img class="pb-bg" src=${b.assets[p.bgAsset].src} alt="" draggable="false">` : nothing}
                    ${p.items.map((it) => html`<div class="pb-item it ${it.id === this.sel ? 'sel' : ''} ${this.also.includes(it.id) ? 'also' : ''} ${it.id === this.speaking ? 'speaking' : ''} ${this.mode === 'read' && hasNarration(it) ? 'pb-tap' : ''}" data-id=${it.id} style=${itemBox(b, it)} @pointerdown=${(e) => this._down(e, it, 'move')}
                        @dblclick=${() => { if (it.type === 'text') this.updateComplete.then(() => this.renderRoot.querySelector('#md')?.focus()); }}>
                        ${unsafeHTML(itemInner(b, it))}
                        ${hasNarration(it) ? html`<span class="badge" title="Says something when tapped">🔊</span>` : nothing}
                        ${it.id === this.sel && !this.also.length && this.mode === 'edit' ? html`<span class="h rs" @pointerdown=${(e) => this._down(e, it, 'resize')}></span><span class="h rot" @pointerdown=${(e) => this._down(e, it, 'rotate')}></span>` : nothing}
                    </div>`)}
                </div>
                ${this.mode === 'edit' && this.guidesOn ? b.guides.map((g) => html`<div class="guide ${g.axis} ${g.locked ? 'locked' : ''}" style=${g.axis === 'x' ? `left:${(g.pos / W) * 100}%` : `top:${(g.pos / H) * 100}%`} title="${g.pos} mm${g.locked ? ' (locked)' : ': drag to move, drag off the page to delete'}" @pointerdown=${(e) => this._guideDown(e, g)}><i></i></div>`) : nothing}
                ${this.snapLines?.x != null ? html`<div class="snapline x" style="left:${(this.snapLines.x / W) * 100}%"></div>` : nothing}
                ${this.snapLines?.y != null ? html`<div class="snapline y" style="top:${(this.snapLines.y / H) * 100}%"></div>` : nothing}
            </div></div>`;
    }

    _inspector() {
        const b = this.book, p = this.page, it = this.item;
        const num = (label, prop, step = 1) => html`<label class="f">${label}<input type="number" step=${step} .value=${String(Math.round(it[prop] * 10) / 10)} @change=${(e) => this.set(prop, parseFloat(e.target.value) || 0)}></label>`;
        return html`<div class="panel">
            <h3 style="margin-top:0">Page ${this.cur + 1} of ${b.pages.length}</h3>
            <label class="f">Page name (optional)<input .value=${p.title || ''} @input=${(e) => { this._burst(); p.title = e.target.value; this._changed(); }}></label>
            <h3>Background</h3>
            ${p.bgAsset ? html`<div class="row" style="margin-bottom:6px"><span class="muted">📄 Imported PDF / scan page</span><button class="ghost" @click=${() => { this._push(); delete p.bgAsset; this._changed(); }}>✕ Clear</button></div>` : nothing}
            <div class="swatches">${BACKGROUNDS.map((bg) => html`<button class="sw ${p.bg === bg.id ? 'on' : ''}" title=${bg.label} style="background:${bg.css}" @click=${() => { this._push(); p.bg = bg.id; this._changed(); }}></button>`)}
                <input type="color" title="Own colour" value=${p.bg.startsWith('#') ? p.bg : '#ffffff'} @input=${(e) => { p.bg = e.target.value; this._changed(); }} style="width:34px;padding:0;height:28px"></div>
            <h3>Guides</h3>
            <div class="row"><button class="ghost" @click=${() => this.addGuide('x')} title="A vertical line in the middle">＋ |</button><button class="ghost" @click=${() => this.addGuide('y')} title="A horizontal line in the middle">＋ ―</button><button class="ghost" @click=${() => this.addMargins()} title="Four guides, 10 mm from the edges">＋ Margins</button></div>
            ${b.guides.map((g) => html`<div class="gl"><span>${g.axis === 'x' ? '│ x' : '─ y'}</span><input type="number" step="0.5" ?disabled=${g.locked} .value=${String(g.pos)} @change=${(e) => this.setGuide(g, parseFloat(e.target.value) || 0)}> mm
                <button class="ghost" style="padding:0 6px" title=${g.locked ? 'Locked: click to unlock' : 'Click to lock so it cannot be moved'} @click=${() => this.lockGuide(g, !g.locked)}>${g.locked ? '🔒' : '🔓'}</button>
                <button class="ghost" style="padding:0 6px" ?disabled=${g.locked} @click=${() => this.delGuide(g)}>🗑</button></div>`)}
            ${b.guides.length ? html`<div class="row" style="margin-top:6px"><button class="ghost" @click=${() => this.lockAll(!b.guides.every((g) => g.locked))}>${b.guides.every((g) => g.locked) ? '🔓 Unlock all' : '🔒 Lock all'}</button></div>` : nothing}
            <p class="muted">Drag from the rulers around the page to add a guide; drag it off the page to remove it. A locked 🔒 guide cannot be moved or deleted, but elements still snap to it. Elements snap to guides, the page and each other (Alt = no snap). Guides apply to every page and are never exported.</p>
            ${it ? html`
                <h3>${this.picked.length > 1 ? `${this.picked.length} elements selected` : 'Align'}</h3>
                <div class="al">
                    <button title="Align left" @click=${() => this.align('left')}>⇤</button><button title="Centre horizontally" @click=${() => this.align('hcenter')}>↔</button><button title="Align right" @click=${() => this.align('right')}>⇥</button>
                    <button title="Align top" @click=${() => this.align('top')}>⤒</button><button title="Centre vertically" @click=${() => this.align('vcenter')}>↕</button><button title="Align bottom" @click=${() => this.align('bottom')}>⤓</button></div>
                ${this.picked.length > 1 ? html`<div class="row" style="margin-top:6px">
                    <label class="muted"><input type="checkbox" .checked=${this.toPage} @change=${(e) => { this.toPage = e.target.checked; }}> to the page</label>
                    <button class="ghost" ?disabled=${this.picked.length < 3} title="Equal gaps, left to right" @click=${() => this.distribute('x')}>⇹ Spread</button>
                    <button class="ghost" ?disabled=${this.picked.length < 3} title="Equal gaps, top to bottom" @click=${() => this.distribute('y')}>⇳ Spread</button></div>` : html`<p class="muted">Aligns to the page. Shift+click adds more elements.</p>`}
                <h3>${it.type === 'text' ? 'Text' : it.type === 'image' ? 'Picture' : it.type === 'hotspot' ? 'OID Hotspot' : 'Sticker'}</h3>
                ${it.type === 'hotspot' ? html`<label class="f">Hotspot label<input .value=${it.label || ''} @input=${(e) => this.typing('label', e.target.value)}></label>` : nothing}
                ${it.type === 'text' ? html`
                    <div class="tb"><button title="Bold" @click=${() => this.wrap('**')}><b>B</b></button><button title="Italic" @click=${() => this.wrap('*')}><i>I</i></button>
                        <button title="Heading" @click=${() => this.linePrefix('# ')}>H</button><button title="List" @click=${() => this.linePrefix('- ')}>•</button><button title="Quote" @click=${() => this.linePrefix('> ')}>❝</button></div>
                    <textarea id="md" rows="6" .value=${it.md} @input=${(e) => this.typing('md', e.target.value)}></textarea>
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
                        <button @click=${this.cutout} ?disabled=${!!this.busy}>✂ Remove background</button>
                        ${this.book.assets[it.asset]?.orig ? html`<button class="ghost" @click=${this.restoreOriginal}>↩ Original</button>` : nothing}
                        <button class="ghost" @click=${this.toLibrary}>⭐ Save to my stickers</button></div>` : nothing}
                ${this.embedded ? nothing : html`<h3>Narration (tap to hear)</h3>${this._narrationUi(it)}`}
                <h3>Position (mm)</h3>
                <div class="nums">${num('X', 'x')}${num('Y', 'y')}${num('Width', 'w')}${it.type === 'hotspot' ? num('Height', 'h') : nothing}${num('Turn °', 'rot')}</div>
                <div class="row" style="margin-top:8px">
                    <button class="ghost" title="Bring forward" @click=${() => this.layer('up')}>⬆</button><button class="ghost" title="Send backward" @click=${() => this.layer('down')}>⬇</button>
                    <button class="ghost" @click=${this.duplicate}>⧉ Duplicate</button><button class="ghost" @click=${this.remove}>🗑 Delete</button></div>` : html`<p class="muted" style="margin-top:14px">Select something on the page to edit it. Drag to move, the round handles resize and turn (hold Shift to snap the turn).</p>`}
        </div>`;
    }

    _narrationUi(it) {
        const n = it.narr || {};
        const snd = n.sound ? this.book.sounds[n.sound] : null;
        const LANGS = [['de-DE', 'Deutsch'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['fr-FR', 'Français'], ['es-ES', 'Español'], ['it-IT', 'Italiano'], ['ro-RO', 'Română'], ['pt-PT', 'Português'], ['nl-NL', 'Nederlands']];
        const lang = n.lang || this._lang();
        return html`
            <label class="f">Name of this element<input .value=${it.label || ''} placeholder=${it.type === 'emoji' ? it.char : it.type === 'image' ? (it.alt || 'picture') : 'text'} @input=${(e) => this.typing('label', e.target.value)}></label>
            <label class="f" style="margin-top:6px">What it says<textarea rows="3" .value=${n.text || ''} placeholder="Spoken by the browser's voice, unless you record it" @input=${(e) => this.setNarr('text', e.target.value)}></textarea></label>
            <div class="row" style="margin-top:6px">
                ${it.type === 'text' ? html`<button class="ghost" @click=${() => this.setNarr('text', mdToText(it.md))}>Use the text</button>` : nothing}
                <select .value=${lang} @change=${(e) => this.setNarr('lang', e.target.value)} aria-label="Language of the voice">${LANGS.map(([c, l]) => html`<option value=${c} ?selected=${c === lang}>${l}</option>`)}</select></div>
            <div class="row" style="margin-top:6px">
                <button class=${this.recording ? 'rec' : ''} @click=${this.toggleRecord}>${this.recording ? '■ Stop' : '● Record'}</button>
                <label><button class="ghost" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📁 Audio file</button>
                    <input type="file" accept="audio/*" hidden @change=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) this.narrationFile(f); }}></label>
                <button class="ghost" ?disabled=${!hasNarration(it)} @click=${() => this.narrate(it.id)}>▶ Listen</button>
                ${snd ? html`<button class="ghost" title="Remove the recording" @click=${() => this.setNarr('sound', '')}>🗑</button>` : nothing}</div>
            <p class="muted">${snd ? `Recording: ${snd.secs.toFixed(1)} s (${snd.name}). It is played instead of the text.` : 'No recording: the text is spoken.'}</p>`;
    }

    _strip() {
        const b = this.book;
        return html`<div class="strip">
            ${b.pages.map((p, i) => html`<div class="thumb ${i === this.cur ? 'on' : ''}" @click=${() => { this._narrator.stop(); this.cur = i; this.sel = null; }}>
                <div class="pv">${unsafeHTML(pageHtml(b, p, {id: false}))}</div>${i + 1}${p.title ? ` · ${p.title.slice(0, 10)}` : ''}</div>`)}
            <div class="row" style="flex:none;align-self:center">
                <button @click=${this.addPage}>＋ Page</button><button class="ghost" @click=${this.dupPage}>⧉</button>
                <button class="ghost" title="Move left" @click=${() => this.movePage(-1)}>◀</button><button class="ghost" title="Move right" @click=${() => this.movePage(1)}>▶</button>
                <button class="ghost" title="Delete page" @click=${this.delPage}>🗑</button></div></div>`;
    }

    _dialog() {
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
        return html`
            <div class="top">
                ${this.embedded ? html`<b>🎨 ${this.source ? 'Edit illustration page' : 'New illustration page'}${b.pages.length > 1 ? 's' : ''}</b><span class="muted">${b.page.w} × ${b.page.h} mm</span>` : html`<a class="chip" href="/" title="All tools" style="text-decoration:none;cursor:pointer">←</a>
                <input class="title" .value=${b.title} @input=${(e) => { this._burst(); b.title = e.target.value; this._changed(); }} aria-label="Book title">
                <span class="chip" title="The book's id: copy it to pair this book with something else" @click=${() => navigator.clipboard?.writeText(b.id)}>${b.id} ⧉</span>
                <select .value=${b.size} @change=${(e) => this.setSize(e.target.value)} aria-label="Page size">${PAGE_SIZES.map((s) => html`<option value=${s.id} ?selected=${s.id === b.size}>${s.label}</option>`)}</select>
`}
                <button class="ghost" ?disabled=${!this.canUndo} @click=${this.undo} title="Undo (Ctrl+Z)">↶</button>
                <button class="ghost" ?disabled=${!this.canRedo} @click=${this.redo} title="Redo (Ctrl+Y)">↷</button>
                <button class=${this.snapOn ? 'primary' : 'ghost'} title="Snap to guides, the page and other elements (hold Alt to skip)" aria-label="Snap" @click=${() => { this.snapOn = !this.snapOn; localStorage.setItem('picture-book:snap', this.snapOn ? '1' : '0'); }}>🧲</button>
                <button class=${this.guidesOn ? 'primary' : 'ghost'} title="Show rulers and guides" aria-label="Show rulers and guides" @click=${() => { this.guidesOn = !this.guidesOn; localStorage.setItem('picture-book:guides', this.guidesOn ? '1' : '0'); }}>📏</button>
                ${this.embedded ? html`<span class="spacer"></span><button class="ghost" @click=${this.cancel}>Cancel</button><button class="primary" ?disabled=${!!this.busy} @click=${this.finish}>${this.source ? '✓ Save' : '✓ Add'} ${b.pages.length} page${b.pages.length === 1 ? '' : 's'}${this.source ? '' : ' to the PDF'}</button>` : html`
                <span class="muted">${this.saved ? 'Saved' : 'Saving…'}</span>
                <span class="spacer"></span>
                <button class=${this.mode === 'read' ? 'primary' : 'ghost'} title="Try the book like a reader: tap an element to hear it" @click=${() => this.setMode(this.mode === 'read' ? 'edit' : 'read')}>${this.mode === 'read' ? '✎ Edit' : '▶ Read'}</button>
                ${this.mode === 'read' ? html`<button @click=${this.readPage}>🔊 Read this page</button><button class="ghost" @click=${() => this._narrator.stop()}>■</button>` : nothing}
                <button class="ghost" @click=${this.openBooks}>📚 Books</button>
                <button class="primary" ?disabled=${!!this.busy} @click=${() => this.exportAs('pdf')}>⬇ PDF</button>
                <button ?disabled=${!!this.busy} @click=${() => this.exportAs('html')}>⬇ HTML</button>
                <details style="position:relative"><summary class="muted" style="cursor:pointer;list-style:none;padding:5px">⋯</summary>
                    <div style="position:absolute;right:0;z-index:5;background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:8px;display:grid;gap:6px;min-width:210px">
                        <button class="ghost" title="Pages as slides with ◀ ▶ buttons, a contents slide and tap-to-play sound. Click does not advance." @click=${() => this.exportAs('pptx')}>PowerPoint book (.pptx)</button>
                        <button class="ghost" @click=${() => this.exportAs('json')}>Backup (.book.json, with images)</button>
                        <button class="ghost" @click=${() => this.exportAs('manifest')}>Pairing manifest (ids + texts)</button></div></details>
`}
            </div>
            ${this.busy ? html`<div class="muted">⏳ ${this.busy}</div>` : nothing}${this.error ? html`<div class="error">${this.error}</div>` : nothing}${this.note ? html`<div class="muted">${this.note}</div>` : nothing}
            <div class="work ${this.mode}">${this._palette()}${this._stageView()}${this._inspector()}</div>
            ${this._strip()}${this._dialog()}`;
    }
}

if (!customElements.get('tc-picture-book')) customElements.define('tc-picture-book', TcPictureBook);
