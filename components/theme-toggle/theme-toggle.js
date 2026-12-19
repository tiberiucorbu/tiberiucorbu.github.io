import {css, html, LitElement} from 'lit';
import {getTheme, toggleTheme} from '/website-commons/theme.js';

/** Sun/moon switch. Place it anywhere; the choice applies to every page on the site. */
export class ThemeToggle extends LitElement {
    static properties = {theme: {state: true}};

    static styles = css`
      :host {
        display: inline-block;
      }

      button {
        all: unset;
        box-sizing: border-box;
        display: grid;
        place-items: center;
        width: 2.5rem;
        height: 2.5rem;
        border-radius: 50%;
        cursor: pointer;
        font-size: 1.2rem;
        background: var(--tc-bg-surface, #1e1e1e);
        color: var(--tc-text, #e0e0e0);
        border: 1px solid var(--tc-border, #333);
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
        transition: transform 0.15s, border-color 0.15s;
      }

      button:hover {
        transform: scale(1.08);
        border-color: var(--tc-accent, #cc52ff);
      }

      button:focus-visible {
        outline: 2px solid var(--tc-accent, #cc52ff);
        outline-offset: 2px;
      }
    `;

    constructor() {
        super();
        this.theme = getTheme();
        this._sync = e => this.theme = e.detail;
    }

    connectedCallback() {
        super.connectedCallback();
        window.addEventListener('tc-theme-change', this._sync);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener('tc-theme-change', this._sync);
    }

    render() {
        const dark = this.theme === 'dark';
        return html`
            <button type="button" @click=${() => toggleTheme()}
                    aria-label=${dark ? 'Switch to light theme' : 'Switch to dark theme'}
                    title=${dark ? 'Switch to light theme' : 'Switch to dark theme'}>
                ${dark ? '☀️' : '🌙'}
            </button>`;
    }
}

customElements.get('tc-theme-toggle') || customElements.define('tc-theme-toggle', ThemeToggle);
