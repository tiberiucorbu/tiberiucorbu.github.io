import {LitElement, css, html} from 'lit';
import '/website-commons/js/button.js';
import {
  MODEL_PRESETS, downloadModel, hasLocalModel, resetBrain,
  getSavedModelId, saveSelectedModelId, onBrainStatus,
  getGpuPreference, saveGpuPreference, clearBrainCache, pickRootDirectory,
  checkChromeAIAvailability,
  diagnoseChromeAI
} from './brain.js';

export class BrainSelector extends LitElement {
  static properties = {
    _preset: {state: true},
    _customId: {state: true},
    _modelId: {state: true},
    _hasLocal: {state: true},
    _status: {state: true},
    _progress: {state: true},
    _busy: {state: true},
    _hfToken: {state: true},
    _ollamaEndpoint: {state: true},
    _ollamaModel: {state: true},
    _claudeKey: {state: true},
    _geminiKey: {state: true},
    _geminiModel: {state: true},
    _useGpu: {state: true},
    _gpuMemory: {state: true},
    _chromeAiStatus: {state: true},
    _chromeAiDiag: {state: true},
    disabled: {type: Boolean},
    compact: {type: Boolean},
  };

  constructor() {
    super();
    this._preset = 'deepseek-r1';
    this._customId = '';
    this._modelId = MODEL_PRESETS['deepseek-r1'].id;
    this._hasLocal = false;
    this._status = '';
    this._progress = -1;
    this._busy = false;
    this._gpuMemory = 'Unknown GPU Limits';
    this._detectGpu();

    // 1. Helper for migration and loading
    const getStored = (newKey, oldKey) => {
      const existing = localStorage.getItem(newKey);
      if (existing !== null) return existing;
      const legacy = localStorage.getItem(oldKey);
      if (legacy !== null) {
        localStorage.setItem(newKey, legacy);
        // localStorage.removeItem(oldKey); // Keep for safety for now
        return legacy;
      }
      return null;
    };

    // 2. Load and migrate all keys
    this._hfToken = getStored('brain-hf-token', 'hf-token') || '';
    this._ollamaEndpoint = getStored('brain-ollama-endpoint', 'ollama-endpoint') || 'http://localhost:11434/api/generate';
    this._ollamaModel = getStored('brain-ollama-model', 'ollama-model') || 'deepseek-r1:1.5b';
    this._ramalamaEndpoint = getStored('brain-ramalama-endpoint', 'ramalama-endpoint') || 'http://localhost:8080/v1/chat/completions';
    this._ramalamaModel = getStored('brain-ramalama-model', 'ramalama-model') || 'qwen2.5vl:3b';
    this._claudeKey = getStored('brain-claude-key', 'claude-api-key') || '';
    this._geminiKey = getStored('brain-gemini-key', 'gemini-api-key') || '';
    
    let savedGeminiModel = getStored('brain-gemini-model', 'gemini-model');
    if (!savedGeminiModel || savedGeminiModel === 'gemini-1.5-flash-latest' || savedGeminiModel === 'gemini-1.5-pro') {
      savedGeminiModel = 'gemini-flash-latest';
      localStorage.setItem('brain-gemini-model', savedGeminiModel);
    }
    this._geminiModel = savedGeminiModel;

    this._useGpu = getGpuPreference();
    this._chromeAiStatus = 'unknown';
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
    if (!this._hfToken) {
      try {
        const resp = await fetch('/models/hf-token');
        if (resp.ok) {
          const t = (await resp.text()).trim();
          if (t && t.startsWith('hf_')) {
            this._hfToken = t;
            localStorage.setItem('brain-hf-token', t);
          }
        }
      } catch (e) {}
    }

    let saved = null;
    try {
      saved = await getSavedModelId();
    } catch (e) {
      console.warn('Could not restore saved brain model:', e);
    }
    if (saved) {
      const match = Object.entries(MODEL_PRESETS).find(([, v]) => v.id === saved);
      if (match) { this._preset = match[0]; this._modelId = saved; }
      else { this._preset = 'custom'; this._customId = saved; this._modelId = saved; }
    }
    try {
      if (this._preset === 'chrome-ai') {
        this._chromeAiStatus = await checkChromeAIAvailability();
      }
      this._hasLocal = await hasLocalModel(this._modelId);
    } catch (e) {
      console.warn('Could not check brain model availability:', e);
    }
    this._emitChange();
  }

  _emitChange() {
    const preset = Object.values(MODEL_PRESETS).find(p => p.id === this._modelId);
    this.dispatchEvent(new CustomEvent('model-change', {
      detail: { modelId: this._modelId, preset: this._preset, hasLocal: this._hasLocal, visual: preset?.visual || false },
      bubbles: true, composed: true,
    }));
  }

  async _onPresetChange(e) {
    const preset = e.target.value;
    this._preset = preset;
    if (preset === 'custom') return;
    await this._switch(MODEL_PRESETS[preset].id);
  }

  async _applyCustom() {
    const id = this._customId.trim();
    if (id) await this._switch(id);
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
      this._hasLocal = this._chromeAiStatus === 'readily' || this._chromeAiStatus === 'available';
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

  async _detectGpu() {
    if (!navigator.gpu) { this._gpuMemory = 'WebGPU not supported'; return; }
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) { this._gpuMemory = 'No GPU found'; return; }
      const maxBuffer = adapter.limits.maxBufferSize || 0;
      this._gpuMemory = maxBuffer > 0 ? `GPU Buffer Limit: ${(maxBuffer / 1024 / 1024).toFixed(0)} MB` : 'Unknown GPU limits';
      this.requestUpdate();
    } catch (e) {
      this._gpuMemory = 'GPU access denied';
    }
  }

  async _load() {
    this._busy = true;
    try {
      this.dispatchEvent(new CustomEvent('load-model', { detail: { modelId: this._modelId }, bubbles: true, composed: true }));
    } finally { this._busy = false; }
  }

  async _download() {
    this._busy = true;
    this.dispatchEvent(new CustomEvent('download-start', { bubbles: true, composed: true }));
    try {
      await downloadModel(this._modelId, {hfToken: this._hfToken});
      this._hasLocal = true;
      this._emitChange();
    } catch (err) {
      this._status = `Download failed: ${err.message}`;
    } finally { 
      this._busy = false; 
      this.dispatchEvent(new CustomEvent('download-end', { bubbles: true, composed: true }));
    }
  }

  async _pickRoot() {
    try {
      await pickRootDirectory();
      this._hasLocal = await hasLocalModel(this._modelId);
      this._status = 'Models root updated';
    } catch (err) { console.error(err); }
  }

  _onTokenChange(e) {
    this._hfToken = e.target.value.trim();
    localStorage.setItem('brain-hf-token', this._hfToken);
  }

  _onGpuToggle(e) {
    this._useGpu = e.target.checked;
    saveGpuPreference(this._useGpu);
    resetBrain();
    this._emitChange();
  }

  _onOllamaEndpointChange(e) {
    this._ollamaEndpoint = e.target.value.trim();
    localStorage.setItem('brain-ollama-endpoint', this._ollamaEndpoint);
  }

  _onOllamaModelChange(e) {
    this._ollamaModel = e.target.value.trim();
    localStorage.setItem('brain-ollama-model', this._ollamaModel);
  }

  _onRamalamaEndpointChange(e) {
    this._ramalamaEndpoint = e.target.value.trim();
    localStorage.setItem('brain-ramalama-endpoint', this._ramalamaEndpoint);
  }

  _onRamalamaModelChange(e) {
    this._ramalamaModel = e.target.value.trim();
    localStorage.setItem('brain-ramalama-model', this._ramalamaModel);
  }

  _onClaudeKeyChange(e) {
    this._claudeKey = e.target.value.trim();
    localStorage.setItem('brain-claude-key', this._claudeKey);
  }

  _onGeminiKeyChange(e) {
    this._geminiKey = e.target.value.trim();
    localStorage.setItem('brain-gemini-key', this._geminiKey);
  }

  _onGeminiModelChange(e) {
    this._geminiModel = e.target.value.trim();
    localStorage.setItem('brain-gemini-model', this._geminiModel);
  }

  render() {
    const locked = this.disabled || this._busy;
    const preset = MODEL_PRESETS[this._preset];
    const isRemote = !!preset?.remote;
    const isBuiltin = !!preset?.builtin;

    return html`
      <div class="row">
        ${!isRemote && !isBuiltin ? html`
          <tc-button variant="icon" @click=${this._pickRoot} ?disabled=${locked} title="Select Models Root Folder">📁</tc-button>
        ` : ''}
        
        <select .value=${this._preset} @change=${this._onPresetChange} ?disabled=${locked}>
          ${Object.entries(MODEL_PRESETS).map(([k, {label}]) => html`
            <option value=${k} ?selected=${this._preset === k}>${label}</option>`)}
          <option value="custom" ?selected=${this._preset === 'custom'}>Custom…</option>
        </select>

        ${this._preset === 'custom' ? html`
          <input type="text" placeholder="org/model-name" .value=${this._customId} @input=${e => this._customId = e.target.value} ?disabled=${locked}>
          <tc-button variant="primary" @click=${this._applyCustom} ?disabled=${locked || !this._customId.trim()}>Apply</tc-button>
        ` : ''}

        ${this._preset === 'ollama' ? html`
          <input type="text" placeholder="http://localhost:11434/api/generate" .value=${this._ollamaEndpoint} @input=${this._onOllamaEndpointChange} ?disabled=${locked}>
          <input type="text" placeholder="model (e.g. llama3)" .value=${this._ollamaModel} @input=${this._onOllamaModelChange} ?disabled=${locked}>
        ` : ''}

        ${this._preset === 'ramalama' ? html`
          <input type="text" placeholder="http://localhost:8080/v1/chat/completions" .value=${this._ramalamaEndpoint} @input=${this._onRamalamaEndpointChange} ?disabled=${locked} style="width: 250px">
          <input type="text" placeholder="model (e.g. llama3.2-vision)" .value=${this._ramalamaModel} @input=${this._onRamalamaModelChange} ?disabled=${locked}>
        ` : ''}

        ${this._preset === 'claude' ? html`
          <input type="password" placeholder="Claude API Key" .value=${this._claudeKey} @input=${this._onClaudeKeyChange} ?disabled=${locked}>
        ` : ''}

        ${this._preset === 'gemini' ? html`
          <input type="password" placeholder="Gemini API Key" .value=${this._geminiKey} @input=${this._onGeminiKeyChange} ?disabled=${locked}>
          <input type="text" placeholder="gemini-1.5-pro" .value=${this._geminiModel} @input=${this._onGeminiModelChange} ?disabled=${locked} style="max-width:120px">
        ` : ''}

        ${isBuiltin ? html`
          ${this._chromeAiStatus === 'readily' || this._chromeAiStatus === 'available' || this._hasLocal ? html`
            <tc-button variant="primary" @click=${this._load} ?disabled=${locked}>🚀 Connect to Gemini Nano</tc-button>
            <span style="color:#00C9A7; font-size:11px">⚡ Gemini Nano Ready</span>
          ` : (this._chromeAiStatus === 'after-download' || this._chromeAiStatus === 'downloadable' || this._chromeAiStatus === 'downloading') ? html`
            <tc-button variant="secondary" @click=${this._download} ?disabled=${locked}>⬇ Trigger Download (~1.5GB)</tc-button>
            <span style="color:#2196F3; font-size:11px">Status: ${this._chromeAiStatus}</span>
          ` : html`
            <span style="color:#ff9800; font-size:11px" title="Requires desktop Chrome 148+ (Prompt API)">⚠️ ${this._chromeAiStatus || 'Needs Chrome with Prompt API'}</span>
            <tc-button variant="secondary" @click=${this._checkChrome} ?disabled=${locked}>🔄 Check</tc-button>
          `}
        ` : !isRemote ? html`
          <input type="password" placeholder="HF Token" .value=${this._hfToken} @input=${this._onTokenChange} ?disabled=${locked} class="token-input">
          
          <label class="gpu-label" ?disabled=${locked} title=${this._gpuMemory}>
            <input type="checkbox" .checked=${this._useGpu} @change=${this._onGpuToggle} ?disabled=${locked}> GPU
            <span style="opacity: 0.6; font-size: 10px; margin-left: 2px;">(${this._gpuMemory})</span>
          </label>

          ${this._hasLocal ? html`
            <tc-button variant="primary" @click=${this._load} ?disabled=${locked}>🚀 Load Model</tc-button>
          ` : html`
            <tc-button variant="secondary" @click=${this._download} ?disabled=${locked}>⬇ Download to Disk</tc-button>
          `}
        ` : html`
          <tc-button variant="primary" @click=${this._load} ?disabled=${locked}>🚀 Test Connection</tc-button>
        `}
        
        <tc-button variant="danger" @click=${() => clearBrainCache()} ?disabled=${locked} title="Clear temporary browser cache">🗑 Clear Cache</tc-button>
        ${this._status && !this.compact ? html`
          <div class="status-row">
            <span class="status-text">${this._status}</span>
            ${this._progress >= 0 ? html`<div class="progress-bar"><div class="progress-fill" style="width:${this._progress}%"></div></div>` : ''}
          </div>
        ` : ''}

        ${isRemote && (this._preset === 'claude' || this._preset === 'gemini') ? html`
          <div class="privacy-warning" style="width: 100%; font-size: 11px; color: #ff9800; margin-top: 4px;">
            ⚠️ <b>Third-Party Cloud Notice:</b> Prompts and attached data are sent directly from your browser to ${this._preset === 'claude' ? 'Anthropic (api.anthropic.com)' : 'Google (generativelanguage.googleapis.com)'} using your own API key. See <a href="/privacy.html" target="_blank" rel="noopener" style="color:#00C9A7">Privacy Policy</a>.
          </div>
        ` : ''}

        ${!isRemote && !isBuiltin && !this._hasLocal ? html`
          <div style="width: 100%; font-size: 11px; color: #aaa; margin-top: 4px;">
            ℹ️ <b>Model Download Notice:</b> Clicking “Download to Disk” fetches model files directly from <code>huggingface.co</code> into your local storage; once saved, inference runs 100 % locally.
          </div>
        ` : ''}

        ${isBuiltin && this._chromeAiStatus !== 'available' && !this._hasLocal ? html`
          <div style="width: 100%; font-size: 11px; color: #ffb74d; margin-top: 4px;">
            ℹ️ <b>Chrome Built-in AI Requirements:</b> desktop Chrome <b>148+</b> (Windows 10/11, macOS 13+, Linux).
            No <code>chrome://flags</code> are needed on current builds, so check <code>chrome://version</code> first.
            The first use downloads the model (needs ~22&nbsp;GB free, a GPU with &gt;4&nbsp;GB VRAM or 16&nbsp;GB RAM + 4 cores, unmetered connection);
            progress is shown at <code>chrome://on-device-internals</code>.
            Status: <code>${this._chromeAiStatus}</code>${this._chromeAiDiag ? html` (${this._chromeAiDiag.vendor} ${this._chromeAiDiag.chrome ?? '?'}, API ${this._chromeAiDiag.hasApi ? 'present' : 'missing'}${Object.entries(this._chromeAiDiag.results).map(([k, v]) => `, ${k}: ${v}`).join('')})` : ''}. <i>Android / iOS Chrome is not supported.</i>
          </div>
        ` : ''}
      </div>
    `;
  }

  static styles = css`
    :host { display: block; font-family: system-ui, sans-serif; --accent: #00C9A7; }
    .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    select, input { padding: 6px 8px; border: 1px solid #333; border-radius: 6px; background: #111; color: #eee; font-size: 13px; outline: none; }
    .token-input { max-width: 100px; }
    input:focus, select:focus { border-color: var(--accent); }
    .gpu-label { display: flex; gap: 4px; align-items: center; font-size: 12px; color: #ccc; cursor: pointer; user-select: none; }
    .status-row { margin-top: 8px; display: flex; align-items: center; gap: 10px; font-size: 12px; color: #888; }
    .progress-bar { flex: 1; height: 4px; background: #333; border-radius: 2px; overflow: hidden; }
    .progress-fill { height: 100%; background: var(--accent); transition: width 0.3s; }
  `;
}
customElements.get('tc-brain-selector') || customElements.define('tc-brain-selector', BrainSelector);
