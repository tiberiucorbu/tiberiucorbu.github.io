import {LitElement, css, html} from 'lit';
import '/website-commons/js/button.js';
import {
  MODEL_PRESETS, downloadModel, hasLocalModel, resetBrain,
  getSavedModelId, saveSelectedModelId, onBrainStatus,
  checkChromeAIAvailability, diagnoseChromeAI,
} from './brain.js';

export class BrainSelector extends LitElement {
  static properties = {
    _preset: {state: true},
    _modelId: {state: true},
    _hasLocal: {state: true},
    _status: {state: true},
    _progress: {state: true},
    _busy: {state: true},
    _byoEndpoint: {state: true},
    _byoModel: {state: true},
    _byoKey: {state: true},
    _chromeAiStatus: {state: true},
    _chromeAiDiag: {state: true},
    disabled: {type: Boolean},
    compact: {type: Boolean},
  };

  constructor() {
    super();
    this._preset = 'chrome-ai';
    this._modelId = MODEL_PRESETS['chrome-ai'].id;
    this._hasLocal = false;
    this._status = '';
    this._progress = -1;
    this._busy = false;
    this._byoEndpoint = localStorage.getItem('brain-byo-endpoint') || '';
    this._byoModel = localStorage.getItem('brain-byo-model') || '';
    this._byoKey = localStorage.getItem('brain-byo-key') || '';
    this._chromeAiStatus = 'unknown';
    this._chromeAiDiag = null;
    this.disabled = false;
    this.compact = false;

    onBrainStatus((msg, progress) => {
      this._status = msg;
      this._progress = typeof progress === 'number' ? progress : -1;
    });
  }

  async connectedCallback() {
    super.connectedCallback();
    await this._restore();
  }

  async _restore() {
    let saved = 'chrome-ai';
    try {
      saved = await getSavedModelId();
    } catch (e) {
      console.warn('Could not restore saved brain model:', e);
    }
    const match = Object.entries(MODEL_PRESETS).find(([, v]) => v.id === saved);
    if (match) {
      this._preset = match[0];
      this._modelId = match[1].id;
    } else {
      this._preset = 'chrome-ai';
      this._modelId = MODEL_PRESETS['chrome-ai'].id;
    }
    try {
      if (this._preset === 'chrome-ai') {
        this._chromeAiStatus = await checkChromeAIAvailability();
      }
      this._hasLocal = await hasLocalModel(this._modelId);
    } catch (e) {
      console.warn('Could not check brain availability:', e);
    }
    this._emitChange();
  }

  _emitChange() {
    this.dispatchEvent(new CustomEvent('model-change', {
      detail: {modelId: this._modelId, preset: this._preset, hasLocal: this._hasLocal, visual: false},
      bubbles: true, composed: true,
    }));
  }

  async _onPresetChange(e) {
    const preset = e.target.value;
    if (!MODEL_PRESETS[preset]) return;
    this._preset = preset;
    await this._switch(MODEL_PRESETS[preset].id);
  }

  async _switch(newId) {
    resetBrain();
    this._modelId = newId;
    await saveSelectedModelId(newId);
    if (this._preset === 'chrome-ai') {
      this._chromeAiStatus = await checkChromeAIAvailability();
    }
    this._hasLocal = await hasLocalModel(newId);
    this._emitChange();
  }

  async _checkChrome() {
    this._busy = true;
    try {
      this._chromeAiStatus = await checkChromeAIAvailability();
      this._hasLocal = this._chromeAiStatus === 'available';
      this._status = `Gemini Nano status: ${this._chromeAiStatus}`;
      this._chromeAiDiag = null;
      if (this._chromeAiStatus === 'unavailable') {
        this._chromeAiDiag = await diagnoseChromeAI();
        console.info('[Brain] Chrome AI diagnosis', this._chromeAiDiag);
        this._status = `Gemini Nano unavailable: ${this._chromeAiDiag.hint}`;
      }
      this._emitChange();
    } finally {
      this._busy = false;
    }
  }

  async _load() {
    this._busy = true;
    try {
      this._hasLocal = await hasLocalModel(this._modelId);
      this.dispatchEvent(new CustomEvent('load-model', {detail: {modelId: this._modelId}, bubbles: true, composed: true}));
    } finally {
      this._busy = false;
    }
  }

  async _download() {
    this._busy = true;
    this.dispatchEvent(new CustomEvent('download-start', {bubbles: true, composed: true}));
    try {
      await downloadModel(this._modelId);
      this._chromeAiStatus = await checkChromeAIAvailability();
      this._hasLocal = this._chromeAiStatus === 'available';
      this._emitChange();
    } catch (err) {
      this._status = `Download failed: ${err.message}`;
    } finally {
      this._busy = false;
      this.dispatchEvent(new CustomEvent('download-end', {bubbles: true, composed: true}));
    }
  }

  _onByoEndpointChange(e) {
    this._byoEndpoint = e.target.value.trim();
    localStorage.setItem('brain-byo-endpoint', this._byoEndpoint);
    this._hasLocal = Boolean(this._byoEndpoint && this._byoModel);
    this._emitChange();
  }

  _onByoModelChange(e) {
    this._byoModel = e.target.value.trim();
    localStorage.setItem('brain-byo-model', this._byoModel);
    this._hasLocal = Boolean(this._byoEndpoint && this._byoModel);
    this._emitChange();
  }

  _onByoKeyChange(e) {
    this._byoKey = e.target.value.trim();
    localStorage.setItem('brain-byo-key', this._byoKey);
  }

  render() {
    const locked = this.disabled || this._busy;
    const isBuiltin = this._preset === 'chrome-ai';
    const isByo = this._preset === 'byo-openai';

    return html`
      <div class="row">
        <select .value=${this._preset} @change=${this._onPresetChange} ?disabled=${locked}>
          ${Object.entries(MODEL_PRESETS).map(([k, {label}]) => html`
            <option value=${k} ?selected=${this._preset === k}>${label}</option>`)}
        </select>

        ${isByo ? html`
          <input type="text" placeholder="https://.../v1/chat/completions" .value=${this._byoEndpoint} @input=${this._onByoEndpointChange} ?disabled=${locked} style="min-width:220px">
          <input type="text" placeholder="model (e.g. gpt-4o-mini)" .value=${this._byoModel} @input=${this._onByoModelChange} ?disabled=${locked} style="max-width:160px">
          <input type="password" placeholder="API key (optional)" .value=${this._byoKey} @input=${this._onByoKeyChange} ?disabled=${locked} style="max-width:150px">
          <tc-button variant="primary" @click=${this._load} ?disabled=${locked || !this._byoEndpoint || !this._byoModel}>🚀 Connect</tc-button>
        ` : ''}

        ${isBuiltin ? html`
          ${this._chromeAiStatus === 'available' || this._hasLocal ? html`
            <tc-button variant="primary" @click=${this._load} ?disabled=${locked}>🚀 Connect to Gemini Nano</tc-button>
            <span style="color:#00C9A7; font-size:11px">⚡ Gemini Nano Ready</span>
          ` : (this._chromeAiStatus === 'downloadable' || this._chromeAiStatus === 'downloading') ? html`
            <tc-button variant="secondary" @click=${this._download} ?disabled=${locked}>⬇ Trigger Download (~1.5 GB)</tc-button>
            <span style="color:#2196F3; font-size:11px">Status: ${this._chromeAiStatus}</span>
          ` : html`
            <span style="color:#ff9800; font-size:11px" title="Requires desktop Chrome 148+ (Prompt API)">⚠️ ${this._chromeAiStatus || 'Needs Chrome with Prompt API'}</span>
            <tc-button variant="secondary" @click=${this._checkChrome} ?disabled=${locked}>🔄 Check</tc-button>
          `}
        ` : ''}

        ${this._status && !this.compact ? html`
          <div class="status-row">
            <span class="status-text">${this._status}</span>
            ${this._progress >= 0 ? html`<div class="progress-bar"><div class="progress-fill" style="width:${this._progress}%"></div></div>` : ''}
          </div>
        ` : ''}

        ${isByo ? html`
          <div style="width: 100%; font-size: 11px; color: #ff9800; margin-top: 4px;">
            ⚠️ <b>Bring Your Own API:</b> Requests go directly from your browser to the endpoint you configure using your own key (saved only in your browser's <code>localStorage</code>).
          </div>
        ` : ''}

        ${isBuiltin && this._chromeAiStatus !== 'available' && !this._hasLocal ? html`
          <div style="width: 100%; font-size: 11px; color: #ffb74d; margin-top: 4px;">
            ℹ️ <b>Chrome Built-in AI Requirements:</b> desktop Chrome <b>148+</b> (Windows 10/11, macOS 13+, Linux), ~22&nbsp;GB free disk, &gt;4&nbsp;GB VRAM (or 16&nbsp;GB RAM + 4 cores), unmetered connection for first download.
            Status: <code>${this._chromeAiStatus}</code>${this._chromeAiDiag ? html` (${this._chromeAiDiag.vendor} ${this._chromeAiDiag.chrome ?? '?'}, API ${this._chromeAiDiag.hasApi ? 'present' : 'missing'})` : ''}. Or switch to <b>Bring Your Own</b> above.
          </div>
        ` : ''}
      </div>
    `;
  }

  static styles = css`
    :host { display: block; font-family: system-ui, sans-serif; --accent: #00C9A7; }
    .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    select, input { padding: 6px 8px; border: 1px solid #333; border-radius: 6px; background: #111; color: #eee; font-size: 13px; outline: none; }
    input:focus, select:focus { border-color: var(--accent); }
    .status-row { width: 100%; margin-top: 6px; display: flex; align-items: center; gap: 10px; font-size: 12px; color: #888; }
    .progress-bar { flex: 1; height: 4px; background: #333; border-radius: 2px; overflow: hidden; }
    .progress-fill { height: 100%; background: var(--accent); transition: width 0.3s; }
  `;
}
customElements.get('tc-brain-selector') || customElements.define('tc-brain-selector', BrainSelector);
