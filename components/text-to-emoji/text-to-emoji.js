import {css, html, LitElement} from 'lit';
import {embed, loadEmbeddingDataset, findClosest, onModelStatus} from '/components/embedding-search/embedding-search.js';

export class TextToEmoji extends LitElement {
    static get styles() {
        return css`
            #fieldset {
                display: grid;
                max-width: 480px;
            }
            #status {
                font-size: 0.85em;
                color: gray;
                min-height: 1.2em;
            }
            #output {
                font-size: 1.5em;
                min-height: 1.5em;
                letter-spacing: 0.1em;
            }
        `;
    }

    static properties = {
        result: {state: true},
        status: {state: true},
    };

    constructor() {
        super();
        this.result = '';
        this.status = '';
        this._dataset = null;
    }

    async firstUpdated() {
        this.status = 'Loading emoji embeddings...';
        this._dataset = await loadEmbeddingDataset(
            '/shared-assets/models/emoji-embeddings.bin',
            '/emoji/emoji-chars.json',
        );
        this.status = 'Ready — type something in any language!';
    }

    render() {
        return html`
            <form @submit=${e => e.preventDefault()}>
                <fieldset id="fieldset">
                    <legend>Text to emoji (AI-powered, multilingual):</legend>
                    <label for="input">Text:</label>
                    <input id="input" @change=${this.convertText} placeholder="e.g. I love pizza">
                    <br/>
                    <div id="status">${this.status}</div>
                    <div id="output">${this.result}</div>
                </fieldset>
            </form>
        `;
    }

    async convertText(event) {
        const text = event.target.value.trim();
        if (!text) {
            this.result = '';
            return;
        }

        onModelStatus((s) => { this.status = s; });
        const words = text.split(/\s+/);

        this.status = 'Converting...';
        performance.mark('find-emojis:start');

        const vecs = await embed(words);

        this.result = words.map((word, i) => {
            const [{label, score}] = findClosest(vecs[i], this._dataset, 1);
            return score > 0.5 ? label : word;
        }).join(' ');

        performance.mark('find-emojis:end');
        performance.measure('find-emojis', 'find-emojis:start', 'find-emojis:end');
        const dur = performance.getEntriesByName('find-emojis').pop().duration;
        this.status = `Done in ${dur.toFixed(0)}ms`;
    }
}

if (!customElements.get('tc-text-to-emoji')) {
    customElements.define('tc-text-to-emoji', TextToEmoji);
}
