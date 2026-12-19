import {css, html, LitElement, nothing, unsafeCSS} from 'lit';
import {unsafeHTML} from '/node_modules/lit-html/directives/unsafe-html.js';
import {PAGE_CSS, pageHtml} from '../picture-book/render.js';
import {labelOf, newBook} from '../picture-book/model.js';
import {getBook, listBooks, saveBook} from '../picture-book/store.js';
import {parseBookJson} from '../picture-book/export.js';
import {hasNarration} from '../picture-book/narrate.js';
import {codeName} from './labels.js';

let editorPromise = null;
const loadEditor = () => (editorPromise ||= import('../picture-book/picture-book.js').catch((e) => { editorPromise = null; throw e; }));

/**
 * <tc-dotspeak-picture-preview> — live interactive Picture Book preview inside Dotspeak.
 *
 * Lets you pair any Picture Book (from IndexedDB or a .book.json file), edit it via the embedded
 * illustration editor (<tc-picture-book embedded bookOnly>), bind elements to Dotspeak OID codes,
 * and tap illustrated pictures/text directly to trigger Dotspeak's simulated pen.
 */
export class DotspeakPicturePreview extends LitElement {
    static properties = {
        bookId: {type: String},
        links: {type: Object},
        codes: {type: Array},
        labels: {type: Object},
        selectedOid: {type: Number},
        activeOid: {type: Number},
        busy: {type: Boolean},
        _books: {state: true},
        _book: {state: true},
        _pageIdx: {state: true},
        _mode: {state: true},     // 'tap' | 'bind'
        _pickedId: {state: true}, // element id selected in bind mode
        _editing: {state: true},
        _error: {state: true},
    };

    static styles = [unsafeCSS(PAGE_CSS), css`
        :host { display: block; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        * { box-sizing: border-box; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 5px 10px; font-size: 13px; }
        button.primary { background: var(--accent); color: #002; }
        button.subtle { border-color: var(--border); color: var(--muted); font-size: 12px; padding: 4px 9px; }
        button.on { background: var(--accent); color: #002; }
        button:disabled { opacity: .4; cursor: default; }
        select { font: inherit; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 5px 8px; font-size: 13px; }
        .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .muted { font-size: 12.5px; color: var(--muted); }
        .err { color: #ff6b6b; font-size: 12.5px; margin-top: 6px; }
        .layout { display: grid; grid-template-columns: minmax(260px, 520px) 1fr; gap: 16px; margin-top: 12px; align-items: start; }
        @media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
        .stage-wrap { background: #111; border: 1px solid var(--border); border-radius: 10px; padding: 12px; }
        .stage { position: relative; max-width: 100%; margin: 0 auto; box-shadow: 0 4px 20px #0006; border-radius: 4px; overflow: hidden; }
        .stage .pb-item { cursor: pointer; transition: outline-color .15s, filter .15s; }
        .stage .pb-item[data-oid]::after {
            content: '#' attr(data-oid);
            position: absolute; top: 2px; right: 2px;
            background: rgba(0, 201, 167, .92); color: #002;
            font: 700 10px/1.2 system-ui, sans-serif;
            padding: 1px 5px; border-radius: 999px;
            pointer-events: none; box-shadow: 0 1px 4px #0006;
        }
        .stage.tap .pb-item[data-oid]:hover { outline: 2px solid var(--accent); outline-offset: 2px; }
        .stage.tap .pb-item:not([data-oid]) { opacity: .92; }
        .stage.bind .pb-item:hover { outline: 2px dashed #e6c15c; outline-offset: 2px; }
        .stage .pb-item.picked { outline: 2px solid var(--accent); outline-offset: 2px; }
        .stage .pb-item.active { animation: pb-pulse .85s ease-in-out infinite; outline: 2px solid var(--accent); }
        .strip { display: flex; gap: 8px; overflow-x: auto; margin-top: 10px; padding-bottom: 4px; }
        .thumb { flex: none; width: 64px; cursor: pointer; text-align: center; font-size: 11px; color: var(--muted); }
        .thumb .pv { border: 2px solid var(--border); border-radius: 3px; overflow: hidden; pointer-events: none; }
        .thumb.on .pv { border-color: var(--accent); }
        .thumb.on { color: var(--accent); font-weight: 600; }
        .side { background: var(--surface2); border: 1px solid var(--border); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
        .elist { display: flex; flex-direction: column; gap: 5px; max-height: 360px; overflow: auto; }
        .erow { display: flex; gap: 6px; align-items: center; padding: 5px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); font-size: 12.5px; cursor: pointer; }
        .erow.picked { border-color: var(--accent); }
        .erow .elbl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .pill { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--border); color: var(--muted); }
        .pill.bound { border-color: var(--accent); color: var(--accent); background: rgba(0, 201, 167, .12); }
        .modal { position: fixed; inset: 0; background: #000c; z-index: 60; display: flex; align-items: center; justify-content: center; padding: 14px; }
        .modal > tc-picture-book { width: min(1240px, 100%); height: min(92vh, 92dvh); border-radius: 12px; border: 1px solid var(--border); overflow: hidden; }
    `];

    constructor() {
        super();
        this.bookId = '';
        this.links = {};
        this.codes = [];
        this.labels = {codes: {}, sounds: {}};
        this.selectedOid = 0;
        this.activeOid = 0;
        this.busy = false;
        this._books = [];
        this._book = null;
        this._pageIdx = 0;
        this._mode = 'tap';
        this._pickedId = '';
        this._editing = false;
        this._error = '';
    }

    connectedCallback() {
        super.connectedCallback();
        this.refreshBooks();
    }

    updated(changed) {
        if (changed.has('bookId') && this.bookId !== (this._book?.id || '')) {
            this._loadBook(this.bookId);
        }
        if (changed.has('links') || changed.has('activeOid') || changed.has('_pickedId') || changed.has('_book') || changed.has('_pageIdx')) {
            this._decorateStage();
        }
    }

    async refreshBooks() {
        try {
            this._books = await listBooks();
            if (this.bookId) {
                await this._loadBook(this.bookId);
            } else if (!this._book && this._books.length) {
                await this._loadBook(this._books[0].id);
            }
        } catch (e) {
            this._error = `Could not read Picture Books: ${e.message}`;
        }
    }

    async _loadBook(id) {
        if (!id) { this._book = null; this._pageIdx = 0; this._pickedId = ''; return; }
        try {
            const b = await getBook(id);
            this._book = b || null;
            this._pageIdx = b ? Math.min(this._pageIdx, Math.max(0, b.pages.length - 1)) : 0;
            this._pickedId = '';
            this._error = '';
        } catch (e) {
            this._error = e.message;
        }
    }

    async _pickBook(id) {
        await this._loadBook(id);
        this.dispatchEvent(new CustomEvent('pb-select-book', {bubbles: true, composed: true, detail: {bookId: id}}));
    }

    async _importJson(file) {
        if (!file) return;
        this._error = '';
        try {
            const b = parseBookJson(await file.text());
            await saveBook(b);
            this._books = await listBooks();
            await this._pickBook(b.id);
        } catch (e) {
            this._error = e.message;
        }
    }

    async _openEditor({fresh = false} = {}) {
        this._error = '';
        try {
            await loadEditor();
            if (fresh) {
                const b = newBook('Dotspeak picture book');
                this._book = b;
                this._pageIdx = 0;
            }
            this._editing = true;
        } catch (e) {
            this._error = `Could not open illustration editor: ${e.message}`;
        }
    }

    async _editorSaved(e) {
        const updated = e.detail?.book;
        this._editing = false;
        if (!updated) return;
        try {
            await saveBook(updated);
            this._book = updated;
            this._pageIdx = Math.min(this._pageIdx, Math.max(0, updated.pages.length - 1));
            this._books = await listBooks();
            this.dispatchEvent(new CustomEvent('pb-select-book', {bubbles: true, composed: true, detail: {bookId: updated.id}}));
        } catch (err) {
            this._error = `Could not save edited book: ${err.message}`;
        }
    }

    _decorateStage() {
        const stage = this.renderRoot?.querySelector('.stage');
        if (!stage) return;
        const links = this.links || {};
        stage.querySelectorAll('.pb-item[data-id]').forEach((el) => {
            const id = el.dataset.id;
            const oid = links[id];
            if (oid) {
                el.setAttribute('data-oid', String(oid));
                const c = this.codes.find((x) => x.oid === oid);
                const nm = c ? codeName(this.labels, c).text : '';
                el.title = `Code #${oid}${nm ? ` — ${nm}` : ''}`;
            } else {
                el.removeAttribute('data-oid');
                el.title = this._mode === 'bind' ? 'Click to assign a Dotspeak code' : 'Not linked to a Dotspeak code yet (switch to Bind codes)';
            }
            el.classList.toggle('picked', id === this._pickedId);
            el.classList.toggle('active', !!(oid && oid === this.activeOid));
        });
    }

    _onStageClick(e) {
        const el = e.target.closest?.('.pb-item[data-id]');
        if (!el) { this._pickedId = ''; return; }
        const id = el.dataset.id;
        this._pickedId = id;
        const oid = this.links?.[id];
        if (this._mode === 'tap') {
            if (oid) {
                this.dispatchEvent(new CustomEvent('pb-tap', {bubbles: true, composed: true, detail: {oid, elementId: id}}));
            }
        }
    }

    _link(elementId, oid) {
        this.dispatchEvent(new CustomEvent('pb-link', {bubbles: true, composed: true, detail: {elementId, oid: oid ? +oid : 0}}));
    }

    _createFromElement(it) {
        if (!this._book || !it) return;
        this.dispatchEvent(new CustomEvent('pb-create-code', {bubbles: true, composed: true, detail: {element: it, book: this._book}}));
    }

    _syncAll() {
        if (!this._book) return;
        this.dispatchEvent(new CustomEvent('pb-sync-all', {bubbles: true, composed: true, detail: {book: this._book}}));
    }

    render() {
        const b = this._book;
        const page = b?.pages?.[this._pageIdx] || null;
        const items = page?.items || [];
        const picked = items.find((i) => i.id === this._pickedId) || null;
        const links = this.links || {};
        const boundCount = b ? b.pages.reduce((n, p) => n + p.items.filter((i) => links[i.id]).length, 0) : 0;
        const unboundNarrated = b ? b.pages.reduce((n, p) => n + p.items.filter((i) => !links[i.id] && hasNarration(i)).length, 0) : 0;

        return html`
            <div class="row">
                <select title="Choose a Picture Book saved in this browser" .value=${b?.id || ''}
                        @change=${(e) => this._pickBook(e.target.value)}>
                    <option value="">${this._books.length ? '— choose a picture book —' : '— no saved picture books yet —'}</option>
                    ${this._books.map((bk) => html`<option value=${bk.id} ?selected=${bk.id === b?.id}>${bk.title} (${bk.pages} p.)</option>`)}
                </select>
                <label><button class="subtle" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📂 Import .book.json</button>
                    <input type="file" accept=".json" hidden @change=${(e) => { const f = e.target.files[0]; e.target.value = ''; this._importJson(f); }}></label>
                ${b ? html`<button class="subtle" @click=${() => this._openEditor({fresh: false})}>🎨 Edit illustrations</button>` : nothing}
                <button class="subtle" @click=${() => this._openEditor({fresh: true})}>＋ New picture book</button>
                <a href="/picture-book/" target="_blank" rel="noopener" class="muted" style="margin-left:auto;color:var(--accent)">Open full Picture Book ↗</a>
            </div>
            ${this._error ? html`<div class="err">${this._error}</div>` : nothing}

            ${!b ? html`
                <p class="muted" style="margin-top:10px">
                    Illustrate pages in <b>Picture Book</b> (or click <b>＋ New picture book</b> above) to preview your talking book visually, tap pictures like a real OID pen, and bind elements directly to Dotspeak codes.
                </p>` : html`
                <div class="row" style="margin-top:10px;justify-content:space-between">
                    <div class="row">
                        <button class=${this._mode === 'tap' ? 'on' : 'subtle'} @click=${() => { this._mode = 'tap'; }}>👆 Tap preview (Pen)</button>
                        <button class=${this._mode === 'bind' ? 'on' : 'subtle'} @click=${() => { this._mode = 'bind'; }}>🔗 Bind codes (${boundCount})</button>
                    </div>
                    <div class="row">
                        <button class="subtle" ?disabled=${this._pageIdx <= 0} @click=${() => { this._pageIdx--; this._pickedId = ''; }}>◀</button>
                        <span class="muted">Page ${this._pageIdx + 1} / ${b.pages.length}${page?.title ? ` · ${page.title}` : ''}</span>
                        <button class="subtle" ?disabled=${this._pageIdx >= b.pages.length - 1} @click=${() => { this._pageIdx++; this._pickedId = ''; }}>▶</button>
                        ${unboundNarrated > 0 ? html`
                            <button class="primary" ?disabled=${this.busy} title="Create & bind Dotspeak codes for every narrated element in this picture book"
                                    @click=${() => this._syncAll()}>⚡ Import ${unboundNarrated} narrated element${unboundNarrated > 1 ? 's' : ''}</button>` : nothing}
                    </div>
                </div>

                <div class="layout">
                    <div class="stage-wrap">
                        <div class="stage ${this._mode}" @click=${(e) => this._onStageClick(e)}>
                            ${page ? unsafeHTML(pageHtml(b, page, {id: true, narr: false})) : nothing}
                        </div>
                        ${b.pages.length > 1 ? html`
                            <div class="strip">
                                ${b.pages.map((p, i) => html`
                                    <div class="thumb ${i === this._pageIdx ? 'on' : ''}" @click=${() => { this._pageIdx = i; this._pickedId = ''; }}>
                                        <div class="pv">${unsafeHTML(pageHtml(b, p, {id: false, narr: false}))}</div>
                                        <div>${i + 1}</div>
                                    </div>`)}
                            </div>` : nothing}
                    </div>

                    <div class="side">
                        <div class="row" style="justify-content:space-between">
                            <b style="font-size:13px">Page ${this._pageIdx + 1} elements (${items.length})</b>
                            <span class="muted">${this._mode === 'tap' ? 'Tap a linked element to hear it' : 'Select an element to link its OID code'}</span>
                        </div>
                        ${picked ? html`
                            <div style="border:1px solid var(--accent);border-radius:8px;padding:8px;background:var(--surface)">
                                <div class="row" style="justify-content:space-between;margin-bottom:6px">
                                    <b>${labelOf(picked)}</b>
                                    <span class="pill">${picked.type}</span>
                                </div>
                                ${picked.narr?.text ? html`<div class="muted" style="margin-bottom:6px">Narration: “${picked.narr.text}”</div>` : nothing}
                                <div class="row">
                                    <select style="flex:1" .value=${String(links[picked.id] || '')}
                                            @change=${(e) => this._link(picked.id, e.target.value)}>
                                        <option value="">— not linked to a code —</option>
                                        ${this.codes.map((c) => {
                                            const nm = codeName(this.labels, c).text;
                                            return html`<option value=${c.oid} ?selected=${links[picked.id] === c.oid}>#${c.oid}${nm ? ` · ${nm}` : ''}</option>`;
                                        })}
                                    </select>
                                    ${this.selectedOid && links[picked.id] !== this.selectedOid ? html`
                                        <button class="subtle" title="Link to the code currently open in the editor"
                                                @click=${() => this._link(picked.id, this.selectedOid)}>Link #${this.selectedOid}</button>` : nothing}
                                    ${links[picked.id] ? html`
                                        <button class="primary" @click=${() => this.dispatchEvent(new CustomEvent('pb-tap', {bubbles: true, composed: true, detail: {oid: links[picked.id], elementId: picked.id}}))}>▶ Play</button>`
                                        : html`<button class="primary" ?disabled=${this.busy} @click=${() => this._createFromElement(picked)}>＋ New code</button>`}
                                </div>
                            </div>` : nothing}
                        <div class="elist">
                            ${!items.length ? html`<span class="muted">This page has no elements yet — click “Edit illustrations” to add pictures, emojis or text.</span>`
                                : items.map((it) => {
                                    const oid = links[it.id];
                                    const c = oid ? this.codes.find((x) => x.oid === oid) : null;
                                    const nm = c ? codeName(this.labels, c).text : '';
                                    return html`<div class="erow ${it.id === this._pickedId ? 'picked' : ''}"
                                                     @click=${() => {
                                                         this._pickedId = it.id;
                                                         if (this._mode === 'tap' && oid) {
                                                             this.dispatchEvent(new CustomEvent('pb-tap', {bubbles: true, composed: true, detail: {oid, elementId: it.id}}));
                                                         }
                                                     }}>
                                        <span class="elbl">${labelOf(it)}</span>
                                        ${oid ? html`<span class="pill bound">#${oid}${nm ? ` ${nm.slice(0, 14)}` : ''}</span>`
                                            : html`<span class="pill">${hasNarration(it) ? '💬 narrated' : 'unlinked'}</span>`}
                                    </div>`;
                                })}
                        </div>
                    </div>
                </div>`}

            ${this._editing ? html`
                <div class="modal" @click=${(e) => { if (e.target === e.currentTarget) this._editing = false; }}>
                    <tc-picture-book embedded bookOnly .source=${this._book}
                                     @illustration-save=${(e) => this._editorSaved(e)}
                                     @illustration-close=${() => { this._editing = false; }}></tc-picture-book>
                </div>` : nothing}`;
    }
}

if (!customElements.get('tc-dotspeak-picture-preview')) {
    customElements.define('tc-dotspeak-picture-preview', DotspeakPicturePreview);
}
