import {css, html, LitElement} from 'lit';
import '/components/copy-button/copy-button.js'
import '/website-commons/js/button.js'

/** Removes the indent shared by all non-blank lines, keeping relative nesting. */
const dedent = s => {
    const indents = s.split('\n').filter(l => l.trim()).map(l => l.match(/^[ \t]*/)[0].length);
    const n = indents.length ? Math.min(...indents) : 0;
    return n ? s.replace(new RegExp(`^[ \\t]{0,${n}}`, 'gm'), '') : s;
};

/**
 * Joins lines that a console hard-wrapped. The widest line is taken as the console width; a line
 * break is a wrap (not a real newline) when the line is nearly that wide AND the first word of the
 * next line would not have fit on it. Anything shorter than that was a real newline.
 */
const unwrap = s => {
    const lines = s.replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/[ \t]+$/, ''));
    const width = Math.max(0, ...lines.map(l => l.length));
    if (width < 40) return s;
    const item = /^\s*(?:[-*+•]\s|\d+[.)]\s|#{1,6}\s|>|```)/;
    const out = [];
    lines.forEach((line, i) => {
        const prev = out.length - 1;
        const joinable = i > 0 && lines[i - 1].trim() && line.trim() && !item.test(line);
        if (joinable) {
            const before = lines[i - 1];
            const word = line.trim().split(/\s+/)[0];
            if (before.length >= width * 0.75 && before.length + 1 + word.length > width) {
                out[prev] += ' ' + line.trim();
                return;
            }
        }
        out.push(line);
    });
    return out.join('\n');
};

/** Each rule is a pure string -> string function. Order matters; whitespace runs last. */
export const RULES = [
    {
        key: 'citations', label: 'Citations & source markers', on: true,
        hint: '[1], [^2], 【4†source】, oaicite, turn0search1, utm_source=chatgpt.com',
        fn: s => s
            .replace(/:contentReference\[oaicite:\d+\]\{[^}]*\}/g, '')
            .replace(/【[^】]*】/g, '')
            .replace(/[\s\S]*?/g, '')
            .replace(/[-]/g, '')
            .replace(/[ \t]?\[\^?\d+(?:\s*[,\-–]\s*\^?\d+)*\]/g, '')
            .replace(/\[citation needed\]/gi, '')
            .replace(/[ \t]?\(?\bturn\d+(?:search|view|news|image)\d+\)?/g, '')
            .replace(/([?&])utm_source=[^&\s)]+&?/g, (m, p) => m.endsWith('&') ? p : '')
            .replace(/[?&](?=[\s)]|$)/g, '')
    },
    {
        key: 'gutter', label: 'Quote bars at line start', on: true,
        hint: '▎ │ ┃ markers (and the indent before them) copied from chat UIs and terminals',
        fn: s => s.replace(/^[ \t]*(?:[│┃▏▎▍▌▕][ \t]?)+/gm, '')
    },
    {
        key: 'unwrap', label: 'Join console line wraps', on: true,
        hint: 'lines cut at the console width are joined; real newlines (short lines) stay',
        fn: unwrap
    },
    {
        key: 'links', label: 'Markdown links to plain text', on: true,
        hint: '[text](https://...) becomes text',
        fn: s => s.replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^)]*\))+(?:\s+"[^"]*")?\)/g, '$1')
    },
    {
        key: 'markdown', label: 'Bold, italic, headings, code ticks, rules', on: true,
        hint: '**bold**, *italic*, ~~strike~~, # Heading, `code`, ---, > quotes',
        fn: s => s
            .replace(/^[ \t]{0,3}(`{3,}|~{3,}).*$/gm, '')
            .replace(/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, '')
            .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
            .replace(/^[ \t]{0,3}>[ \t]?/gm, '')
            .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
            .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?![\w*])/g, '$1$2')
            .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
            .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
            .replace(/`([^`\n]+)`/g, '$1')
            .replace(/^([ \t]*)[*+•◦▪‣][ \t]+/gm, '$1- ')
    },
    {
        key: 'invisible', label: 'Invisible & odd spaces', on: true,
        hint: 'zero-width chars, soft hyphens, BOM, non-breaking spaces',
        fn: s => s
            .replace(/[​-‏⁠-⁤﻿­‪-‮⁦-⁩]/g, '')
            .replace(/[   -   　]/g, ' ')
    },
    {
        key: 'typography', label: 'Smart quotes, dashes, ellipsis, arrows', on: true,
        hint: 'curly quotes, em/en dashes, ellipsis and arrows become what you would type',
        fn: s => s
            .replace(/[‘’‚‛′]/g, "'")
            .replace(/[“”„‟″]/g, '"')
            .replace(/[ \t]*[—―][ \t]*/g, ' - ')
            .replace(/[–‐‑‒−]/g, '-')
            .replace(/…/g, '...')
            .replace(/[→⟶➔➜➡]/g, '->').replace(/[←⟵]/g, '<-').replace(/⇒/g, '=>')
            .replace(/×/g, 'x')
    },
    {
        key: 'emoji', label: 'Emoji & pictographs', on: false,
        hint: 'checkmarks, rockets and friends',
        fn: s => s.replace(/[\p{Extended_Pictographic}️⃣]/gu, '')
    },
    {
        key: 'parens', label: 'Parenthetical asides', on: false,
        hint: 'removes (text like this) entirely, brackets included',
        fn: s => s.replace(/[ \t]*\([^()\n]*\)/g, '')
    },
    {
        key: 'emptyParens', label: 'Empty brackets left behind', on: true,
        hint: 'removes () [] and ( , ) leftovers',
        fn: s => s.replace(/[ \t]?\([\s,;]*\)/g, '').replace(/[ \t]?\[\s*\]/g, '')
    },
    {
        key: 'whitespace', label: 'Excess whitespace', on: true,
        hint: 'trailing and repeated spaces, runs of blank lines, leading/trailing blank space',
        fn: s => s
            .replace(/\r\n?/g, '\n')
            .replace(/[ \t]+$/gm, '')
            .replace(/^(?:[ \t]*\n)+/, '')
            .replace(/^(?:[ \t]*\n)+/, '')
            .replace(/^[\s\S]*$/, dedent)
            .replace(/(\S)[ \t]{2,}(?=\S)/g, '$1 ')
            .replace(/[ \t]+([,.;:!?])(?=\s|$)/g, '$1')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
    }
];

const DEFAULTS = () => new Set(RULES.filter(r => r.on).map(r => r.key));

export const clean = (text, enabled = DEFAULTS()) =>
    RULES.reduce((out, rule) => enabled.has(rule.key) ? rule.fn(out) : out, text ?? '');

export class TextCleaner extends LitElement {
    static properties = {
        input: {state: true},
        enabled: {state: true}
    };

    static styles = css`
      :host {
        display: block;
        margin: 2em auto;
        max-width: 1000px;
        padding: 0 1em;
        color: var(--tc-color, #eee);
      }

      .options {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        gap: 6px 16px;
        margin-bottom: 1em;
      }

      label {
        display: flex;
        gap: 8px;
        align-items: baseline;
        cursor: pointer;
        font-size: 0.95em;
      }

      label small {
        color: #999;
      }

      input[type=checkbox] {
        accent-color: #00C9A7;
      }

      .panes {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
      }

      @media (max-width: 700px) {
        .panes {
          grid-template-columns: 1fr;
        }
      }

      .pane {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      textarea {
        min-height: 360px;
        resize: vertical;
        padding: 0.8em;
        font: 0.95em/1.4 ui-monospace, Consolas, monospace;
        color: var(--tc-color, #eee);
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid #444;
        border-radius: 8px;
      }

      textarea:focus {
        outline: 2px solid #00C9A7;
      }

      .bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        min-height: 2.4em;
      }

      .stats {
        font-size: 0.85em;
        color: #999;
      }
    `;

    constructor() {
        super();
        this.input = '';
        this.enabled = DEFAULTS();
    }

    toggle(key, on) {
        const next = new Set(this.enabled);
        on ? next.add(key) : next.delete(key);
        this.enabled = next;
    }

    render() {
        const out = clean(this.input, this.enabled);
        const removed = this.input.length - out.length;
        return html`
            <div class="options">
                ${RULES.map(r => html`
                    <label title=${r.hint}>
                        <input type="checkbox" .checked=${this.enabled.has(r.key)}
                               @change=${e => this.toggle(r.key, e.target.checked)}>
                        <span>${r.label}<br><small>${r.hint}</small></span>
                    </label>`)}
            </div>
            <div class="panes">
                <div class="pane">
                    <div class="bar"><strong>Paste AI text</strong>
                        <tc-button variant="secondary" @click=${() => this.input = ''}>Clear</tc-button>
                    </div>
                    <textarea .value=${this.input} placeholder="Paste text here..."
                              @input=${e => this.input = e.target.value}></textarea>
                    <span class="stats">${this.input.length} characters</span>
                </div>
                <div class="pane">
                    <div class="bar"><strong>Cleaned</strong>
                        <tc-copy .value=${out}><tc-button variant="primary">✂ Copy</tc-button></tc-copy>
                    </div>
                    <textarea readonly .value=${out}></textarea>
                    <span class="stats">${out.length} characters${removed > 0 ? html` · ${removed} removed` : ''}</span>
                </div>
            </div>
        `;
    }
}

customElements.define('tc-text-cleaner', TextCleaner);
