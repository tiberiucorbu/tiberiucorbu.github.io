/**
 * Title extraction component using text2text-generation models.
 *
 * Supports two models selectable at runtime:
 *   - Xenova/flan-t5-small  (~80 MB q8, best instruction following)
 *   - Xenova/multilingual-t5-small (~300 MB q8, native multilingual)
 *
 * Models load from HuggingFace CDN and are cached in IndexedDB.
 * If local files exist under /components/title-extractor/model/ they are used first.
 */

import {css, html, LitElement} from 'lit';
import '/website-commons/js/button.js';

const MODELS = {
    'flan-t5-small': {
        id: 'Xenova/flan-t5-small',
        label: 'Flan-T5 Small',
        size: '~80 MB',
        description: 'Best at following instructions, English-centric',
    },
    'mt5-small': {
        id: 'Xenova/multilingual-t5-small',
        label: 'mT5 Small',
        size: '~300 MB',
        description: 'Native multilingual (DE / EN / RO)',
    },
};

const _generators = {};

async function ensureModel(modelKey, statusFn) {
    if (_generators[modelKey]) return _generators[modelKey];

    const model = MODELS[modelKey];
    if (statusFn) statusFn(`Loading ${model.label} (${model.size}, cached after first use)…`);

    const {pipeline, env} = await import('@huggingface/transformers');

    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    env.localModelPath = '/components/title-extractor/model/';
    env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';

    _generators[modelKey] = await pipeline('text2text-generation', model.id, {
        dtype: 'q8',
    });

    if (statusFn) statusFn('Model ready');
    return _generators[modelKey];
}

export class TitleExtractor extends LitElement {

    static properties = {
        _status: {state: true},
        _result: {state: true},
        _loading: {state: true},
        _selectedModel: {state: true},
    };

    static styles = css`
        :host {
            display: block;
            max-width: 720px;
            margin: 0 auto;
        }

        .model-select {
            display: flex;
            gap: 8px;
            margin-bottom: 12px;
        }

        .model-option {
            flex: 1;
            padding: 10px 12px;
            border: 2px solid #333;
            border-radius: 6px;
            background: var(--bg-secondary, #1a1a1a);
            color: var(--text-primary, #eee);
            cursor: pointer;
            text-align: left;
        }

        .model-option[aria-checked="true"] {
            border-color: var(--accent, #4a9eff);
        }

        .model-option .name {
            font-weight: 600;
        }

        .model-option .meta {
            font-size: 0.8rem;
            color: #888;
            margin-top: 2px;
        }

        textarea {
            width: 100%;
            min-height: 200px;
            padding: 12px;
            font-family: inherit;
            font-size: 1rem;
            border: 1px solid #444;
            border-radius: 6px;
            background: var(--bg-secondary, #1a1a1a);
            color: var(--text-primary, #eee);
            resize: vertical;
            box-sizing: border-box;
        }

        textarea::placeholder {
            color: #888;
        }

        .status {
            margin-top: 8px;
            font-size: 0.85rem;
            color: #999;
        }

        .result {
            margin-top: 16px;
            padding: 16px;
            border: 1px solid #333;
            border-radius: 6px;
            background: var(--bg-secondary, #1a1a1a);
        }

        .result-label {
            font-size: 0.8rem;
            text-transform: uppercase;
            color: #888;
            margin-bottom: 4px;
        }

        .result-text {
            font-size: 1.2rem;
            font-weight: 600;
        }
    `;

    constructor() {
        super();
        this._status = '';
        this._result = '';
        this._loading = false;
        this._selectedModel = 'flan-t5-small';
    }

    render() {
        return html`
            <div class="model-select">
                ${Object.entries(MODELS).map(([key, m]) => html`
                    <div class="model-option"
                         role="radio"
                         aria-checked=${key === this._selectedModel}
                         @click=${() => this._selectedModel = key}>
                        <div class="name">${m.label}</div>
                        <div class="meta">${m.size} — ${m.description}</div>
                    </div>
                `)}
            </div>
            <textarea
                id="input"
                placeholder="Paste your text here…"
                @keydown=${this._onKeydown}
            ></textarea>
            <tc-button variant="primary" @click=${this._extract} ?disabled=${this._loading}>
                ${this._loading ? 'Extracting…' : 'Extract Title'}
            </tc-button>
            ${this._status ? html`<div class="status">${this._status}</div>` : ''}
            ${this._result ? html`
                <div class="result">
                    <div class="result-label">Extracted title</div>
                    <div class="result-text">${this._result}</div>
                </div>
            ` : ''}
        `;
    }

    _onKeydown(e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            this._extract();
        }
    }

    async _extract() {
        const textarea = this.shadowRoot.getElementById('input');
        const text = textarea.value.trim();
        if (!text) return;

        this._loading = true;
        this._result = '';

        try {
            const generator = await ensureModel(this._selectedModel, msg => this._status = msg);
            this._status = 'Generating title…';

            const prompt = `extract title: ${text}`;
            const output = await generator(prompt, {
                max_new_tokens: 64,
            });

            this._result = output[0].generated_text;
            this._status = '';
        } catch (err) {
            this._status = `Error: ${err.message}`;
        } finally {
            this._loading = false;
        }
    }
}

customElements.get('tc-title-extractor') || customElements.define('tc-title-extractor', TitleExtractor);
