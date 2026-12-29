import {css, html, LitElement} from 'lit';
import {getPreferredLang, onPreferredLangChange, setPreferredLang, SITE_LANGS} from '/website-commons/lang.js';

/**
 * Site-wide preferred language picker.
 * Styled to match <tc-theme-toggle>; supports `compact` attribute for tool footers.
 */
export class LangPicker extends LitElement {
    static properties = {
        compact: {type: Boolean, reflect: true},
        lang: {state: true},
    };

    static styles = css`
      :host {
        display: inline-block;
      }

      .wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 2.5rem;
        padding: 0 0.7rem;
        border-radius: 999px;
        background: var(--tc-bg-surface, #1e1e1e);
        color: var(--tc-text, #e0e0e0);
        border: 1px solid var(--tc-border, #333);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        font: 600 0.82rem/1 var(--tc-font-body, system-ui, sans-serif);
        transition: border-color 0.15s, transform 0.15s;
      }

      .wrap:hover, .wrap:focus-within {
        border-color: var(--tc-accent, #cc52ff);
      }

      :host([compact]) .wrap {
        height: auto;
        padding: 2px 8px;
        font-size: 11.5px;
        box-shadow: none;
        background: transparent;
        border-color: var(--tc-border, #383838);
      }

      select {
        appearance: none;
        -webkit-appearance: none;
        background: transparent;
        color: inherit;
        border: 0;
        font: inherit;
        padding: 0 12px 0 2px;
        cursor: pointer;
        outline: none;
      }

      select option {
        background: var(--tc-bg-surface, #1e1e1e);
        color: var(--tc-text, #e0e0e0);
      }

      .caret {
        position: absolute;
        right: 9px;
        pointer-events: none;
        font-size: 0.68em;
        opacity: 0.75;
      }

      :host([compact]) .caret {
        right: 7px;
      }
    `;

    constructor() {
        super();
        this.compact = false;
        this.lang = getPreferredLang('en');
    }

    connectedCallback() {
        super.connectedCallback();
        this._unsub = onPreferredLangChange((l) => { this.lang = l; });
        this._onDom = (e) => { if (e.detail?.lang) this.lang = e.detail.lang; };
        window.addEventListener('tc-language-change', this._onDom);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unsub?.();
        window.removeEventListener('tc-language-change', this._onDom);
    }

    _onChange(e) {
        this.lang = setPreferredLang(e.target.value);
    }

    render() {
        const cur = SITE_LANGS.find((l) => l.code === this.lang) || SITE_LANGS[0];
        return html`
            <label class="wrap" title="Preferred website language (preselected in TTS, Picture Book, and games)">
                <span aria-hidden="true">${cur.flag}</span>
                <select aria-label="Preferred language" .value=${this.lang} @change=${(e) => this._onChange(e)}>
                    ${SITE_LANGS.map((l) => html`<option value=${l.code} ?selected=${l.code === this.lang}>${this.compact ? l.short : `${l.label} (${l.short})`}</option>`)}
                </select>
                <span class="caret" aria-hidden="true">▾</span>
            </label>`;
    }
}

customElements.get('tc-lang-picker') || customElements.define('tc-lang-picker', LangPicker);
