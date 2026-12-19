import {css, html, LitElement, nothing} from 'lit';
import '/website-commons/js/sticker-manager.js';
import {aiSearch, keywordSearch, loadEmojis} from './emoji-search.js';
import {emojiGlyph, fileGlyph, imageGlyph} from './glyph.js';

/**
 * Modal that lets the user choose a glyph (the picture dithered under an OID code):
 * an emoji (search or browse), a sticker from their own library (tc-sticker-manager) or an uploaded image.
 *
 *   const glyph = await picker.pick({query: 'Hund'});   // {png, preview, name} or null
 */
export class DotspeakGlyphPicker extends LitElement {
    static properties = {
        _tab: {state: true},
        _query: {state: true},
        _group: {state: true},
        _results: {state: true},
        _status: {state: true},
        _busy: {state: true},
        _lib: {state: true},
        _sticker: {state: true},
    };

    static styles = css`
        :host { --accent: #00C9A7; --surface: #1e1e1e; --surface2: #2a2a2a; --border: #3a3a3a; --text: #e8e8e8; --muted: #9a9a9a; }
        dialog {
            width: min(720px, 94vw); max-height: 88vh; padding: 0; border: 1px solid var(--border);
            border-radius: 12px; background: var(--surface); color: var(--text); overflow: hidden;
        }
        dialog::backdrop { background: rgba(0, 0, 0, .6); }
        .wrap { display: flex; flex-direction: column; max-height: 88vh; }
        header { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid var(--border); }
        header h3 { margin: 0; font-size: 16px; }
        .tabs { display: flex; gap: 6px; padding: 10px 16px 0; }
        .tab { background: transparent; border: 1px solid var(--border); color: var(--muted); border-radius: 8px 8px 0 0; padding: 6px 14px; cursor: pointer; font: inherit; }
        .tab[aria-selected="true"] { color: var(--text); background: var(--surface2); border-bottom-color: var(--surface2); }
        .body { padding: 14px 16px; overflow: auto; background: var(--surface2); min-height: 320px; }
        input[type=search], input[type=text] {
            width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
            background: var(--surface); color: var(--text); font: inherit; box-sizing: border-box;
        }
        .bar { display: flex; gap: 8px; margin-bottom: 10px; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 6px 12px; }
        button.primary { background: var(--accent); color: #002; }
        button:disabled { opacity: .45; cursor: default; }
        .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        .chip { padding: 3px 10px; font-size: 12px; border-color: var(--border); color: var(--muted); }
        .chip[aria-pressed="true"] { border-color: var(--accent); color: var(--accent); }
        .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(52px, 1fr)); gap: 6px; }
        .emo { font-size: 30px; line-height: 1; padding: 8px 0; border: 1px solid var(--border); background: var(--surface); border-radius: 8px; color: inherit; }
        .emo:hover { border-color: var(--accent); }
        .status { font-size: 12px; color: var(--muted); min-height: 1.4em; margin: 6px 0; }
        .hint { font-size: 13px; color: var(--muted); margin: 0 0 10px; }
        footer { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--border); }
        .drop { display: block; border: 2px dashed var(--border); border-radius: 10px; padding: 28px; text-align: center; color: var(--muted); cursor: pointer; }
        .drop:hover { border-color: var(--accent); color: var(--accent); }
    `;

    constructor() {
        super();
        this._tab = 'emoji';
        this._query = '';
        this._group = '';
        this._results = [];
        this._status = '';
        this._busy = false;
        this._lib = null;
        this._sticker = null;
        this._resolve = null;
    }

    async connectedCallback() {
        super.connectedCallback();
        try {
            this._lib = await loadEmojis();
        } catch (e) {
            this._status = `Emoji list unavailable: ${e.message}`;
        }
    }

    /** Open the picker. Resolves with {png, preview, name} or null when cancelled. */
    pick({query = ''} = {}) {
        this._query = query;
        this._results = [];
        this._status = '';
        this._sticker = null;
        this._tab = 'emoji';
        this._group = '';
        this._runKeyword();
        this.updateComplete.then(() => this.renderRoot.querySelector('dialog').showModal());
        return new Promise((resolve) => { this._resolve = resolve; });
    }

    _finish(glyph) {
        const r = this._resolve;
        this._resolve = null;
        this.renderRoot.querySelector('dialog')?.close();
        r?.(glyph);
    }

    _runKeyword() {
        if (!this._lib) return;
        if (!this._query.trim()) {
            this._results = [];
            return;
        }
        this._results = keywordSearch(this._lib, this._query);
        this._status = this._results.length ? '' : 'No keyword match. Try the AI search (works in any language).';
    }

    async _runAi() {
        if (!this._lib || !this._query.trim()) return;
        this._busy = true;
        this._status = 'Searching…';
        try {
            this._results = await aiSearch(this._lib, this._query, (s) => { this._status = s; });
            this._status = this._results.length ? 'AI results (closest meaning first)' : 'Nothing found';
        } catch (e) {
            this._status = `AI search failed: ${e.message}`;
        } finally {
            this._busy = false;
        }
    }

    async _chooseEmoji(entry) {
        const g = await emojiGlyph(entry.char);
        this._finish({...g, name: entry.name, char: entry.char});
    }

    async _useSticker() {
        if (!this._sticker?.dataUrl) return;
        const g = await imageGlyph(this._sticker.dataUrl);
        this._finish({...g, name: this._sticker.name || 'sticker'});
    }

    async _onFile(e) {
        const f = e.target.files[0];
        if (!f) return;
        try {
            const g = await fileGlyph(f);
            this._finish({...g, name: f.name});
        } catch (err) {
            this._status = err.message;
        }
    }

    _groupEntries() {
        if (!this._lib) return [];
        const g = this._group || this._lib.groups.find((x) => /animals/i.test(x)) || this._lib.groups[0];
        return this._lib.entries.filter((e) => e.group === g);
    }

    _emojiTab() {
        const showing = this._results.length ? this._results : (this._query.trim() ? [] : this._groupEntries());
        const activeGroup = this._group || this._lib?.groups.find((x) => /animals/i.test(x)) || '';
        return html`
            <div class="bar">
                <input type="search" placeholder="Search emoji (e.g. dog, Hund, pizza)" .value=${this._query}
                       @input=${(e) => { this._query = e.target.value; this._runKeyword(); }}
                       @keydown=${(e) => e.key === 'Enter' && this._runAi()}>
                <button ?disabled=${this._busy || !this._query.trim()} @click=${() => this._runAi()}
                        title="Semantic search in any language. Loads an AI model on first use (cached afterwards).">AI search</button>
            </div>
            ${!this._query.trim() && this._lib ? html`
                <div class="chips">
                    ${this._lib.groups.map((g) => html`
                        <button class="chip" aria-pressed=${g === activeGroup ? 'true' : 'false'}
                                @click=${() => { this._group = g; this._results = []; }}>${g}</button>`)}
                </div>` : nothing}
            <div class="status">${this._status}</div>
            <div class="grid">
                ${showing.map((e) => html`<button class="emo" title=${e.name} @click=${() => this._chooseEmoji(e)}>${e.char}</button>`)}
            </div>`;
    }

    _libraryTab() {
        return html`
            <p class="hint">Your sticker library (stored in this browser). Add pictures, cut them out, then select one.</p>
            <tc-sticker-manager @sticker-change=${(e) => { this._sticker = e.detail.sticker; }}></tc-sticker-manager>`;
    }

    _uploadTab() {
        return html`
            <label class="drop">Choose an image (PNG, JPG, WebP, SVG)
                <input type="file" accept="image/*" hidden @change=${this._onFile}>
            </label>
            <div class="status">${this._status}</div>`;
    }

    render() {
        const tabs = [['emoji', '😀 Emoji'], ['library', '🖼️ My stickers'], ['upload', '⬆️ Upload']];
        return html`
            <dialog @cancel=${() => this._finish(null)} @click=${(e) => e.target.tagName === 'DIALOG' && this._finish(null)}>
                <div class="wrap">
                    <header><h3>Choose a glyph</h3><button @click=${() => this._finish(null)}>✕</button></header>
                    <div class="tabs" role="tablist">
                        ${tabs.map(([id, label]) => html`
                            <button class="tab" role="tab" aria-selected=${this._tab === id ? 'true' : 'false'}
                                    @click=${() => { this._tab = id; this._status = ''; }}>${label}</button>`)}
                    </div>
                    <div class="body">
                        ${this._tab === 'emoji' ? this._emojiTab() : nothing}
                        ${this._tab === 'library' ? this._libraryTab() : nothing}
                        ${this._tab === 'upload' ? this._uploadTab() : nothing}
                    </div>
                    <footer>
                        ${this._tab === 'library' ? html`<button class="primary" ?disabled=${!this._sticker} @click=${() => this._useSticker()}>Use selected sticker</button>` : nothing}
                        <button @click=${() => this._finish(null)}>Cancel</button>
                    </footer>
                </div>
            </dialog>`;
    }
}

if (!customElements.get('tc-dotspeak-glyph-picker')) {
    customElements.define('tc-dotspeak-glyph-picker', DotspeakGlyphPicker);
}
