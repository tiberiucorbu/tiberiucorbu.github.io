import {css, html, LitElement} from 'lit';
import './book.js';

/** Page shell: the book workspace and the credits. Everything else lives in book.js. */
export class Dotspeak extends LitElement {
    static styles = css`
        :host { display: block; --accent: #00C9A7; --muted: #9a9a9a; --border: #383838; color: #e8e8e8; }
        .foot { font-size: 12.5px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 14px; margin-top: 8px; }
        .foot a { color: var(--accent); }
    `;

    render() {
        return html`
            <tc-dotspeak-book></tc-dotspeak-book>
            <div class="foot">
                <p><b>Vibe coded</b> with Claude Code, <b>inspired by <a href="https://github.com/entropia/tip-toi-reveng" target="_blank" rel="noopener noreferrer">tttool</a></b> (MIT, Joachim Breitner and contributors):
                    the GME file format, the OID code table and the dot layout come from that project's reverse engineering. Dotspeak is a Go rewrite/port of parts of it;
                    the original MIT notice is in <a href="/dotspeak/NOTICE-tttool.txt">NOTICE-tttool.txt</a>.</p>
                <p>Not affiliated with or endorsed by Ravensburger. tiptoi® is a trademark of Ravensburger Verlag GmbH and is named here only to say which pens the files work with.
                    Everything runs locally in your browser by default; optional TTS model downloads, browser speech-to-text, or cloud AI brains only contact external servers when you enable them.
                    Generated TTS speech is AI-synthesized audio (EU AI Act Art. 50). No warranty: test with your own pen and printer.</p>
            </div>`;
    }
}

if (!customElements.get('tc-dotspeak')) {
    customElements.define('tc-dotspeak', Dotspeak);
}
