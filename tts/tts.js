import {css, html, LitElement, nothing} from 'lit';
import {ENGINES, engineById, supports} from './engines/index.js';
import {DEFAULT_TTS_PARAMS, isDefaultTtsParams, loadTtsParams, normalizeTtsParams, saveTtsParams} from './params.js';
import {encodeWav} from './wav.js';

/**
 * <tc-tts> — offline sample-producing text to speech as a reusable element, in the same shape as <tc-pdf-adjust>:
 *   in:   .text  .lang  .voiceClip (optional, for engines that clone)  .embedded  .engine
 *   out:  `tts-save`  detail {wav: Uint8Array, rate, text, lang, engine, voice, params}   (bubbles, composed)
 *         `tts-close` (embedded mode only: the host closes its dialog)
 * Engines are pluggable (see engines/index.js); the element picks the best one that can speak the language.
 */
export class TcTts extends LitElement {
    static properties = {
        text: {type: String}, lang: {type: String}, voiceClip: {type: Object}, embedded: {type: Boolean}, engine: {type: String},
        voice: {type: String}, params: {type: Object},
        _setup: {state: true}, _info: {state: true}, _voices: {state: true}, _voice: {state: true}, _packs: {state: true},
        _params: {state: true}, _busy: {state: true}, _status: {state: true}, _error: {state: true}, _result: {state: true}, _url: {state: true},
    };

    static styles = css`
        :host { display: block; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        * { box-sizing: border-box; }
        .box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        :host([embedded]) .box { border: 0; border-radius: 0; }
        h2 { margin: 0 0 10px; font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        textarea, select { font: inherit; width: 100%; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 9px; }
        textarea { min-height: 90px; resize: vertical; }
        label.f { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--muted); }
        .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-top: 10px; }
        .row > label.f { flex: 1 1 160px; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 6px 12px; }
        button.primary { background: var(--accent); color: #002; }
        button.small { padding: 3px 9px; font-size: 12px; }
        button:disabled { opacity: .4; cursor: default; }
        .note { font-size: 12.5px; color: var(--muted); margin: 8px 0 0; }
        .warn { font-size: 12.5px; color: #e6c15c; background: #2a2616; border: 1px solid #4a4020; border-radius: 8px; padding: 8px 10px; margin-top: 10px; }
        .error { color: #ff6b6b; font-size: 13px; margin-top: 8px; }
        .status { color: var(--muted); font-size: 13px; margin-top: 8px; }
        audio { width: 100%; margin-top: 12px; }
        details.setup, details.tuning { margin-top: 12px; border-top: 1px solid var(--border); padding-top: 10px; font-size: 13px; }
        details.setup summary, details.tuning summary { cursor: pointer; color: var(--muted); display: flex; align-items: center; gap: 8px; list-style: none; }
        details.setup summary::before, details.tuning summary::before { content: '▸'; font-size: 11px; }
        details.setup[open] summary::before, details.tuning[open] summary::before { content: '▾'; }
        .tuning-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px 14px; margin-top: 10px; }
        .slider-f { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
        .slider-f .sh { display: flex; justify-content: space-between; gap: 6px; }
        .slider-f .sv { color: var(--text); font-variant-numeric: tabular-nums; }
        .slider-f input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; }
        .srow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
        .packs { display: flex; flex-direction: column; gap: 6px; margin: 6px 0 6px 12px; padding-left: 10px; border-left: 2px solid var(--border); }
        .pack { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12.5px; }
        .pack button { padding: 3px 9px; font-size: 12px; }
        .pack .name { flex: 1 1 200px; }
        code { background: var(--surface2); border: 1px solid var(--border); border-radius: 6px; padding: 3px 7px; font-size: 12px; }
        .ok { color: var(--accent); }
        .muted { color: var(--muted); }
    `;

    constructor() {
        super();
        this.text = ''; this.lang = 'en'; this.embedded = false; this.engine = ''; this.voice = ''; this.params = null;
        this._setup = ''; this._info = {}; this._voices = []; this._voice = ''; this._packs = {};
        this._params = loadTtsParams();
        this._busy = false; this._status = ''; this._error = '';
        this._result = null; this._url = '';
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.embedded) this.setAttribute('embedded', '');
        if (this.voice) this._voice = this.voice;
        if (this.params) this._params = normalizeTtsParams(this.params);
        this._probe();
    }

    updated(changed) {
        if (changed.has('voice') && this.voice) this._voice = this.voice;
        if (changed.has('params') && this.params) this._params = normalizeTtsParams(this.params);
        if (changed.has('lang') || changed.has('engine')) this._refreshVoices();
    }

    async _probe() {
        const info = {};
        for (const e of ENGINES) info[e.id] = await e.available();
        this._info = info;
        this._pickEngine();
        await this._refreshVoices();
    }

    /** The first engine that works for this language wins, unless the host named one. */
    _pickEngine() {
        const usable = (e) => this._info[e.id]?.ok && supports(e, this.lang);
        if (this.engine && engineById(this.engine) && usable(engineById(this.engine))) return;
        this.engine = (ENGINES.find(usable) || {id: ''}).id;
    }

    async _refreshVoices() {
        const e = engineById(this.engine);
        this._voices = e && this._info[e.id]?.ok ? await e.voices(this.lang).catch(() => []) : [];
        if (!this._voices.some((v) => v.id === this._voice)) this._voice = this._voices[0]?.id || '';
        const packs = {};
        for (const x of ENGINES) {
            if (x.packs && this._info[x.id]?.ok) {
                packs[x.id] = await x.packs(this.lang).catch(() => []);
            }
        }
        this._packs = packs;
    }

    async _recheck() {
        this._setup = 'Checking…';
        await this._probe();
        this._setup = '';
    }

    async _prepare(e, {voice = ''} = {}) {
        this._error = '';
        this._busy = true;
        try {
            const targetLang = supports(e, this.lang) ? this.lang : (e.languages[0] || 'en');
            const targetVoice = voice || (this.engine === e.id ? this._voice : '');
            const selectedVoice = await e.prepare((s) => { this._setup = s; }, {lang: targetLang, voice: targetVoice});
            if (!supports(e, this.lang) && !e.languages.includes('*') && e.languages.length) {
                this.lang = e.languages[0];
            }
            this.engine = e.id;
            await this._probe();
            const want = selectedVoice || targetVoice;
            if (want && this._voices.some((v) => v.id === want)) this._voice = want;
            this._setup = `${e.label} is ready.`;
        } catch (err) {
            this._error = err.message;
            this._setup = '';
        } finally {
            this._busy = false;
        }
    }

    async _removeCached(e, modelId) {
        if (!e?.removeCached || !modelId) return;
        this._error = '';
        try {
            await e.removeCached(modelId);
            await this._refreshVoices();
            this._setup = `Removed cached voice ${modelId}.`;
        } catch (err) {
            this._error = err.message;
        }
    }

    _usePack(e, firstVoiceId) {
        this.engine = e.id;
        this._refreshVoices().then(() => {
            if (firstVoiceId && this._voices.some((v) => v.id === firstVoiceId)) this._voice = firstVoiceId;
        });
    }

    _setEngine(id) {
        const e = engineById(id);
        if (!e || !this._info[id]?.ok) return;
        if (!supports(e, this.lang) && !e.languages.includes('*') && e.languages.length) {
            this.lang = e.languages[0];
        }
        this.engine = id;
        this._refreshVoices();
    }

    _setParam(key, value) {
        this._params = saveTtsParams({...this._params, [key]: Number(value)});
    }

    _resetParams(ev) {
        ev?.stopPropagation();
        this._params = saveTtsParams({...DEFAULT_TTS_PARAMS});
    }

    _tuningPanel(e) {
        const supported = new Set(e?.params || ['speed', 'pitch']);
        const p = this._params;
        const custom = !isDefaultTtsParams(p);
        const pitchLabel = `${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1).replace(/\.0$/, '')} st`;
        return html`<details class="tuning" ?open=${custom}>
            <summary>
                <span>Voice settings (${p.speed.toFixed(2)}×, ${pitchLabel}${custom ? ' · customized' : ''})</span>
                ${custom ? html`<button class="small" @click=${(ev) => this._resetParams(ev)}>Reset</button>` : nothing}
            </summary>
            <div class="tuning-grid">
                ${supported.has('speed') ? html`<label class="slider-f">
                    <span class="sh"><span>Speed</span><span class="sv">${p.speed.toFixed(2)}×</span></span>
                    <input type="range" min="0.5" max="2.0" step="0.05" .value=${String(p.speed)}
                           @input=${(ev) => this._setParam('speed', ev.target.value)}>
                </label>` : nothing}
                ${supported.has('pitch') ? html`<label class="slider-f">
                    <span class="sh"><span>Pitch</span><span class="sv">${pitchLabel}</span></span>
                    <input type="range" min="-6" max="6" step="0.5" .value=${String(p.pitch)}
                           @input=${(ev) => this._setParam('pitch', ev.target.value)}>
                </label>` : nothing}
                ${supported.has('noiseScale') ? html`<label class="slider-f">
                    <span class="sh"><span>Expressiveness</span><span class="sv">${p.noiseScale.toFixed(2)}</span></span>
                    <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseScale)}
                           @input=${(ev) => this._setParam('noiseScale', ev.target.value)}>
                </label>` : nothing}
                ${supported.has('noiseW') ? html`<label class="slider-f">
                    <span class="sh"><span>Rhythm variation</span><span class="sv">${p.noiseW.toFixed(2)}</span></span>
                    <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseW)}
                           @input=${(ev) => this._setParam('noiseW', ev.target.value)}>
                </label>` : nothing}
                ${supported.has('sentenceSilence') ? html`<label class="slider-f">
                    <span class="sh"><span>Sentence pause</span><span class="sv">${p.sentenceSilence.toFixed(2)} s</span></span>
                    <input type="range" min="0" max="0.8" step="0.05" .value=${String(p.sentenceSilence)}
                           @input=${(ev) => this._setParam('sentenceSilence', ev.target.value)}>
                </label>` : nothing}
            </div>
        </details>`;
    }

    /** Offline voices manager: supports downloading and managing multiple voices per language. */
    _setupPanel() {
        const rows = ENGINES.filter((x) => x.prepare || this._info[x.id]?.hint);
        if (!rows.length) return nothing;
        const activeEngine = engineById(this.engine);
        const needsDownload = activeEngine?.prepare && !activeEngine.prepared?.({lang: this.lang, voice: this._voice});
        return html`<details class="setup" ?open=${rows.some((x) => !this._info[x.id]?.ok) || needsDownload}>
            <summary>Offline voices</summary>
            ${rows.map((x) => {
                const i = this._info[x.id] || {};
                const packs = this._packs[x.id] || [];
                if (x.perVoiceDownload && i.ok) {
                    const cachedCount = packs.filter((p) => p.cached).length;
                    const activeModel = this.engine === x.id ? String(this._voice || '').split('#')[0] : '';
                    return html`
                        <div class="srow">
                            <b>${x.label}</b>
                            <span class="ok">${cachedCount ? `${cachedCount} ${this.lang.toUpperCase()} voice${cachedCount > 1 ? 's' : ''} downloaded` : `no ${this.lang.toUpperCase()} voice downloaded yet`}</span>
                            <button class="small" ?disabled=${this._busy} @click=${this._recheck}>Check again</button>
                        </div>
                        <div class="packs">
                            ${packs.map((p) => html`
                                <div class="pack">
                                    <span class="name">${p.cached ? '✓ ' : ''}${p.label} <span class="muted">(${p.mb} MB${p.speakers > 1 ? `, ${p.speakers} voices` : ''})</span></span>
                                    ${p.cached ? html`
                                        ${activeModel === p.id ? html`<span class="ok">active</span>` : html`<button ?disabled=${this._busy} @click=${() => this._usePack(x, p.firstVoiceId)}>Use</button>`}
                                        <button ?disabled=${this._busy} title="Remove cached voice from browser storage" @click=${() => this._removeCached(x, p.id)}>🗑</button>`
                                        : html`<button ?disabled=${this._busy} @click=${() => this._prepare(x, {voice: p.id})}>⬇ Download</button>`}
                                </div>`)}
                        </div>`;
                }
                const ready = x.prepared?.({lang: this.lang});
                return html`<div class="srow"><b>${x.label}</b>
                    ${i.ok ? html`
                        <span class="ok">${ready ? 'ready ✓' : 'available'}</span>
                        ${x.prepare && !ready ? html`<button class="small" ?disabled=${this._busy} @click=${() => this._prepare(x)}>⬇ Download the model now</button>` : nothing}`
                           : html`<span class="muted">unavailable: ${i.reason || 'checking…'}</span>
                                  ${i.hint ? html`<code>${i.hint}</code><button class="small" @click=${() => navigator.clipboard?.writeText(i.hint)}>Copy command</button>` : nothing}`}
                    <button class="small" ?disabled=${this._busy} @click=${this._recheck}>Check again</button></div>`;
            })}
            <p class="note">External download notice: downloading a voice connects your browser directly to third-party model hosts (<code>huggingface.co</code> &amp; <code>cdn.jsdelivr.net</code> for Piper; <code>phonon-wasm.fusor.build</code> for Phonon if not self-hosted). Once cached in browser storage, synthesis runs 100 % offline. See <a style="color:var(--accent)" href="/privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</p>
            ${this._setup ? html`<div class="status">${this._setup}</div>` : nothing}
        </details>`;
    }

    _setLang(lang) {
        this.lang = lang;
        this._pickEngine();
        this._refreshVoices();
    }

    async _generate() {
        const e = engineById(this.engine);
        if (!e || !this.text.trim()) return;
        this._abort = new AbortController();
        this._busy = true; this._error = ''; this._status = ''; this._result = null;
        try {
            const out = await e.speak(this.text.trim(), {
                lang: this.lang,
                voice: this._voice,
                clip: this.voiceClip,
                signal: this._abort.signal,
                ...this._params,
                onStatus: (s) => { this._status = s; },
            });
            const wav = encodeWav(out.pcm, out.rate);
            this._result = {wav, rate: out.rate};
            if (this._url) URL.revokeObjectURL(this._url);
            this._url = URL.createObjectURL(new Blob([wav], {type: 'audio/wav'}));
            this._status = `Done: ${(out.pcm.length / out.rate).toFixed(1)} s.`;
            if (e.prepare || e.perVoiceDownload) await this._refreshVoices();
        } catch (err) {
            if (err.name !== 'AbortError') this._error = err.message;
            this._status = '';
        } finally {
            this._busy = false;
        }
    }

    _save() {
        if (!this._result) return;
        this.dispatchEvent(new CustomEvent('tts-save', {
            bubbles: true, composed: true,
            detail: {wav: this._result.wav, rate: this._result.rate, text: this.text.trim(), lang: this.lang, engine: this.engine, voice: this._voice, params: {...this._params}},
        }));
    }

    render() {
        const e = engineById(this.engine);
        const none = !e;
        return html`
            <div class="box">
                ${this.embedded ? nothing : html`<h2>Text to speech</h2>`}
                <p class="note" style="margin:0;">🤖 AI-synthesized voice audio (EU AI Act Art. 50) — runs locally in your browser after optional model download.</p>
                <label class="f">Text
                    <textarea .value=${this.text} @input=${(ev) => { this.text = ev.target.value; this._result = null; }}
                              placeholder="What should it say?"></textarea></label>
                <div class="row">
                    <label class="f">Language
                        <select .value=${this.lang} @change=${(ev) => this._setLang(ev.target.value)}>
                            ${[['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'], ['ro', 'Română'], ['pt', 'Português'], ['nl', 'Nederlands']]
                                .map(([c, n]) => html`<option value=${c} ?selected=${c === this.lang}>${n}</option>`)}
                        </select></label>
                    <label class="f">Engine
                        <select .value=${this.engine} @change=${(ev) => this._setEngine(ev.target.value)}>
                            ${ENGINES.map((x) => {
                                const avail = !!this._info[x.id]?.ok;
                                const langOk = supports(x, this.lang);
                                const suffix = !avail ? ' — unavailable' : !langOk ? ` — ${x.languages.join('/')} only (switches language)` : '';
                                return html`<option value=${x.id} ?disabled=${!avail} ?selected=${x.id === this.engine}>${x.label}${suffix}</option>`;
                            })}
                        </select></label>
                    <label class="f">Voice
                        <select .value=${this._voice} @change=${(ev) => { this._voice = ev.target.value; }}>
                            ${this._voices.length ? this._voices.map((v) => html`<option value=${v.id} ?selected=${v.id === this._voice}>${v.label}</option>`) : html`<option value="">default</option>`}
                        </select></label>
                </div>
                ${none ? html`<div class="warn">No engine can speak “${this.lang}” here. ${ENGINES.map((x) => this._info[x.id]?.reason || (!supports(x, this.lang) ? `${x.label}: not ${this.lang}.` : '')).filter(Boolean).join(' ')}</div>` : html`<p class="note">${e.note}</p>`}
                ${e ? this._tuningPanel(e) : nothing}
                <div class="row">
                    <button class="primary" ?disabled=${none || !this.text.trim() || this._busy} @click=${this._generate}>${this._busy ? 'Working…' : '🗣 Generate'}</button>
                    ${this._busy ? html`<button @click=${() => this._abort?.abort()}>Cancel</button>` : nothing}
                    ${this._result ? html`<button class="primary" @click=${this._save}>Use this sound</button>` : nothing}
                    ${this.embedded ? html`<button @click=${() => this.dispatchEvent(new CustomEvent('tts-close', {bubbles: true, composed: true}))}>Close</button>` : nothing}
                </div>
                ${this._setupPanel()}
                ${this._status ? html`<div class="status">${this._status}</div>` : nothing}
                ${this._error ? html`<div class="error">${this._error}</div>` : nothing}
                ${this._url ? html`<audio controls src=${this._url}></audio>` : nothing}
                ${this._url ? html`<p class="note"><a style="color:var(--accent)" href=${this._url} download="speech.wav">⬇ Download the WAV</a> · AI-synthesized audio</p>` : nothing}
            </div>`;
    }
}

if (!customElements.get('tc-tts')) customElements.define('tc-tts', TcTts);
