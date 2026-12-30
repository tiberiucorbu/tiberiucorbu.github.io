import {css, html, LitElement, nothing} from 'lit';
import {getPreferredLang, onPreferredLangChange} from '/website-commons/lang.js';
import {ENGINES, engineById, supports} from './engines/index.js';
import {DEFAULT_TTS_PARAMS, isDefaultTtsParams, loadTtsParams, normalizeTtsParams, saveTtsParams} from './params.js';
import {encodeWav} from './wav.js';
import {encodeOggVorbis} from './ogg.js';
import {applyPitchAndSpeed} from './dsp.js';
import {applyGainDb, drawWaveform, fadeEdges, normalizePcm, padSilence, slicePcm, trimSilence} from './audio-edit.js';
import {sampleTextForLang} from './samples.js';
import {
    DEFAULT_BROWSER_PROFILE,
    deleteLocalProfile,
    exportProfilesPayload,
    getActiveProfileId,
    importProfilesPayload,
    listBrowserVoices,
    mergeProfiles,
    onProfilesChange,
    setActiveProfileId,
    speakWithBrowserTts,
    upsertLocalProfile,
} from './profiles.js';

const EMOJI_PRESETS = ['🗣️', '🎙️', '📖', '👩', '👨', '👧', '👦', '🧙', '🤖', '🐻', '🦊', '🎵'];

const fmtSize = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${(n / 1024).toFixed(1)} KB`;

const BASE_LANGS = [
    ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'],
    ['it', 'Italiano'], ['ro', 'Română'], ['pt', 'Português'], ['nl', 'Nederlands'],
];

/**
 * <tc-tts> — unified Voice Profile & offline text-to-speech element (standalone or embedded).
 *   in:   .text .lang .voiceClip .embedded .engine .voice .params .format
 *   out:  `tts-save`  detail {wav, ogg, bytes, format, mime, ext, rate, text, lang, engine, voice, params, profile}
 *         `tts-close` (embedded mode only)
 */
export class TcTts extends LitElement {
    static properties = {
        text: {type: String}, lang: {type: String}, voiceClip: {type: Object}, embedded: {type: Boolean}, engine: {type: String},
        voice: {type: String}, params: {type: Object}, format: {type: String},
        _profiles: {state: true}, _activeProfileId: {state: true}, _editorOpen: {state: true}, _editingNew: {state: true},
        _draftEmoji: {state: true}, _draftName: {state: true},
        _testText: {state: true}, _testBusy: {state: true}, _testStatus: {state: true}, _testUrl: {state: true},
        _setup: {state: true}, _info: {state: true}, _voices: {state: true}, _voice: {state: true}, _packs: {state: true},
        _params: {state: true}, _busy: {state: true}, _status: {state: true}, _error: {state: true}, _result: {state: true},
        _url: {state: true}, _wavUrl: {state: true}, _oggUrl: {state: true},
        _trimStart: {state: true}, _trimEnd: {state: true}, _editHistory: {state: true},
    };

    static styles = css`
        :host { display: block; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        * { box-sizing: border-box; }
        .box { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        :host([embedded]) .box { border: 0; border-radius: 0; }
        h2 { margin: 0 0 10px; font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        textarea, select, input[type="text"] { font: inherit; width: 100%; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 7px 9px; }
        textarea { min-height: 86px; resize: vertical; }
        label.f { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--muted); }
        .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; margin-top: 10px; }
        .row > label.f { flex: 1 1 150px; }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 6px 12px; }
        button.primary { background: var(--accent); color: #002; font-weight: 600; }
        button.small { padding: 4px 10px; font-size: 12px; }
        button.danger { border-color: #ff6b6b; color: #ff6b6b; }
        button:disabled { opacity: .4; cursor: default; }
        .profiles-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 10px 0 6px; }
        .pchip { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--text); font-size: 12.5px; cursor: pointer; }
        .pchip.active { border-color: var(--accent); background: rgba(0, 201, 167, 0.14); color: var(--accent); font-weight: 600; }
        .pchip .tag { font-size: 10.5px; color: var(--muted); }
        .profile-editor { margin-top: 10px; padding: 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 10px; }
        .pe-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 12.5px; color: var(--muted); }
        .pe-ident { display: flex; gap: 8px; align-items: flex-end; }
        .pe-emoji { width: 58px !important; text-align: center; font-size: 18px; padding: 4px 6px !important; }
        .emoji-bar { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
        .emoji-btn { border: 1px solid var(--border); background: var(--surface); border-radius: 6px; padding: 2px 6px; font-size: 14px; color: var(--text); line-height: 1.2; }
        .emoji-btn:hover { border-color: var(--accent); }
        .text-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; margin: 10px 0 4px; font-size: 12px; color: var(--muted); }
        .text-bar .tb-btns { display: flex; flex-wrap: wrap; gap: 5px; }
        .audio-editor { margin-top: 10px; padding: 10px 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 8px; }
        .audio-editor .ae-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); margin-bottom: 6px; }
        canvas.wave { width: 100%; height: 58px; display: block; border-radius: 6px; border: 1px solid var(--border); }
        .trim-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; margin-top: 8px; }
        .ae-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .file-btn { display: inline-flex; align-items: center; gap: 5px; font: inherit; font-size: 12px; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); color: var(--accent); padding: 4px 10px; }
        .file-btn input { display: none; }
        .test-box { margin-top: 10px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; }
        .test-box .tb-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12px; color: var(--muted); }
        .test-box textarea { min-height: 54px; font-size: 13px; }
        .test-box audio { margin-top: 8px; height: 34px; }
        .note { font-size: 12.5px; color: var(--muted); margin: 8px 0 0; }
        .warn { font-size: 12.5px; color: #e6c15c; background: #2a2616; border: 1px solid #4a4020; border-radius: 8px; padding: 8px 10px; margin-top: 10px; }
        .error { color: #ff6b6b; font-size: 13px; margin-top: 8px; }
        .status { color: var(--muted); font-size: 13px; margin-top: 8px; }
        audio { width: 100%; margin-top: 12px; }
        details.setup { margin-top: 12px; border-top: 1px solid var(--border); padding-top: 10px; font-size: 13px; }
        details.setup summary { cursor: pointer; color: var(--muted); display: flex; align-items: center; gap: 8px; list-style: none; }
        details.setup summary::before { content: '▸'; font-size: 11px; }
        details.setup[open] summary::before { content: '▾'; }
        .tuning-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 10px 14px; margin-top: 10px; }
        .slider-f { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
        .slider-f .sh { display: flex; justify-content: space-between; gap: 6px; }
        .slider-f .sv { color: var(--text); font-variant-numeric: tabular-nums; }
        .slider-f input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; }
        .srow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
        .packs { display: flex; flex-direction: column; gap: 6px; margin: 6px 0 6px 12px; padding-left: 10px; border-left: 2px solid var(--border); }
        .pack { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12.5px; }
        .pack button { padding: 3px 9px; font-size: 12px; }
        .pack .name { flex: 1 1 200px; }
        code { background: var(--surface); border: 1px solid var(--border); border-radius: 6px; padding: 3px 7px; font-size: 12px; }
        .ok { color: var(--accent); }
        .muted { color: var(--muted); }
    `;

    constructor() {
        super();
        const prefLang = getPreferredLang('en');
        this.text = ''; this.lang = prefLang; this.embedded = false; this.engine = ''; this.voice = ''; this.params = null;
        this.format = localStorage.getItem('tc-tts-format') === 'wav' ? 'wav' : 'ogg';
        this._profiles = mergeProfiles([], prefLang);
        this._activeProfileId = getActiveProfileId();
        this._editorOpen = false;
        this._editingNew = false;
        this._draftEmoji = '🗣️';
        this._draftName = '';
        this._testText = sampleTextForLang(prefLang);
        this._testTextCustom = false;
        this._testBusy = false;
        this._testStatus = '';
        this._testUrl = '';
        this._setup = ''; this._info = {}; this._voices = []; this._voice = ''; this._packs = {};
        this._params = loadTtsParams();
        this._busy = false; this._status = ''; this._error = '';
        this._result = null; this._url = ''; this._wavUrl = ''; this._oggUrl = '';
        this._trimStart = 0; this._trimEnd = 0; this._editHistory = [];
        this._hostProvidedEngine = false;
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unsubProfiles?.();
        this._unsubLang?.();
        if (this._wavUrl) { URL.revokeObjectURL(this._wavUrl); this._wavUrl = ''; }
        if (this._oggUrl) { URL.revokeObjectURL(this._oggUrl); this._oggUrl = ''; }
        if (this._testUrl) { URL.revokeObjectURL(this._testUrl); this._testUrl = ''; }
        this._testAbort?.abort();
        this._url = '';
    }

    connectedCallback() {
        super.connectedCallback();
        if (this.embedded) this.setAttribute('embedded', '');
        this._hostProvidedEngine = Boolean(this.engine);
        if (this.voice) this._voice = this.voice;
        if (this.params) this._params = normalizeTtsParams(this.params);
        this._unsubProfiles = onProfilesChange(() => this._reloadProfiles());
        this._unsubLang = onPreferredLangChange((l) => {
            if (!this.embedded && !this._editorOpen) {
                this._setLang(l);
                this._reloadProfiles();
            }
        });
        if (typeof window !== 'undefined' && window.speechSynthesis) {
            window.speechSynthesis.addEventListener?.('voiceschanged', () => {
                if (this.engine === 'browser') this._refreshVoices();
            });
        }
        this._probe();
    }

    willUpdate(changed) {
        if (changed.has('lang') && !this._testTextCustom) {
            this._testText = sampleTextForLang(this.lang);
        }
    }

    updated(changed) {
        if (changed.has('voice') && this.voice) this._voice = this.voice;
        if (changed.has('params') && this.params) this._params = normalizeTtsParams(this.params);
        if (changed.has('lang') || changed.has('engine')) this._refreshVoices();
        if (changed.has('_result') || changed.has('_trimStart') || changed.has('_trimEnd')) {
            this._drawOutputWave();
        }
    }

    _drawOutputWave() {
        const canvas = this.renderRoot?.querySelector('canvas.out-wave');
        if (!canvas || !this._result?.pcm?.length) return;
        const dur = this._result.pcm.length / this._result.rate;
        drawWaveform(canvas, this._result.pcm, {
            trimStartRatio: dur > 0 ? this._trimStart / dur : 0,
            trimEndRatio: dur > 0 ? this._trimEnd / dur : 1,
        });
    }

    _reloadProfiles() {
        this._profiles = mergeProfiles([], this.lang || 'en');
        if (!this._profiles.some((p) => p.id === this._activeProfileId)) {
            this._activeProfileId = DEFAULT_BROWSER_PROFILE.id;
        }
    }

    async _probe() {
        const info = {};
        for (const e of ENGINES) info[e.id] = await e.available();
        this._info = info;
        this._reloadProfiles();

        if (this._hostProvidedEngine && this.engine) {
            this._pickEngine();
        } else if (this.embedded) {
            // Embedded hosts need exportable audio files: prefer active exportable profile, else offline engine
            const active = this._profiles.find((p) => p.id === this._activeProfileId);
            if (active && active.engine !== 'browser' && this._info[active.engine]?.ok) {
                this._applyProfile(active, {persist: false});
            } else {
                this._pickEngine();
            }
        } else {
            // Standalone: default to first-citizen active profile (Browser Default by default!)
            const active = this._profiles.find((p) => p.id === this._activeProfileId) || this._profiles[0];
            this._applyProfile(active, {persist: false});
        }
        await this._refreshVoices();
    }

    /** Pick first offline file-producing engine for `this.lang` (or fall back to browser). */
    _pickEngine() {
        const usable = (e) => this._info[e.id]?.ok && supports(e, this.lang);
        if (this.engine === 'browser') return;
        if (this.engine && engineById(this.engine) && usable(engineById(this.engine))) return;
        const found = ENGINES.find(usable);
        this.engine = found ? found.id : 'browser';
    }

    _applyProfile(profile, {persist = true} = {}) {
        if (!profile) return;
        this._activeProfileId = profile.id;
        this._editingNew = false;
        this._draftEmoji = profile.emoji || '🗣️';
        this._draftName = profile.name || '';
        if (persist) setActiveProfileId(profile.id);

        if (profile.lang) this.lang = profile.lang;
        if (profile.engine === 'browser' || this._info[profile.engine]?.ok) {
            this.engine = profile.engine;
        } else {
            this._pickEngine();
        }
        this._voice = profile.voice || '';
        this._params = saveTtsParams(normalizeTtsParams(profile.params || DEFAULT_TTS_PARAMS));
        this._result = null;
        this._refreshVoices();
    }

    _openNewProfile() {
        this._editingNew = true;
        this._editorOpen = true;
        this._draftEmoji = '🗣️';
        this._draftName = '';
        this.lang = getPreferredLang(this.lang || 'en');
        this._testTextCustom = false;
        this._testText = sampleTextForLang(this.lang);
        this._clearTestAudio();
        // Public default for new profiles: Chrome / Browser built-in TTS
        this.engine = 'browser';
        this._voice = '';
        this._params = {...DEFAULT_TTS_PARAMS};
        this._error = '';
        this._refreshVoices();
    }

    _toggleEditProfile() {
        if (this._editorOpen && !this._editingNew) {
            this._editorOpen = false;
            return;
        }
        const active = this._profiles.find((p) => p.id === this._activeProfileId) || this._profiles[0];
        this._editingNew = false;
        this._draftEmoji = active?.emoji || '🗣️';
        this._draftName = active?.builtin ? '' : (active?.name || '');
        this._testTextCustom = false;
        this._testText = sampleTextForLang(this.lang);
        this._clearTestAudio();
        this._editorOpen = true;
        this._error = '';
    }

    _saveProfile({asCopy = false} = {}) {
        const name = (this._draftName || '').trim();
        if (!name) {
            this._error = 'Enter a profile name first.';
            return;
        }
        const active = this._profiles.find((p) => p.id === this._activeProfileId);
        const keepId = !asCopy && !this._editingNew && active && !active.builtin ? active.id : undefined;
        const saved = upsertLocalProfile({
            id: keepId,
            emoji: (this._draftEmoji || '🗣️').trim() || '🗣️',
            name,
            lang: this.lang,
            engine: this.engine || 'browser',
            voice: this._voice || '',
            params: {...this._params},
        });
        this._reloadProfiles();
        this._applyProfile(saved);
        this._editorOpen = false;
        this._status = `Saved profile "${saved.emoji} ${saved.name}".`;
        this.dispatchEvent(new CustomEvent('tts-profile-saved', {
            bubbles: true, composed: true,
            detail: {profile: saved},
        }));
    }

    _deleteProfile() {
        const active = this._profiles.find((p) => p.id === this._activeProfileId);
        if (!active || active.builtin) return;
        if (!confirm(`Delete profile "${active.name}"?`)) return;
        deleteLocalProfile(active.id);
        this._reloadProfiles();
        this._applyProfile(this._profiles[0]);
        this._editorOpen = false;
        this._status = `Deleted profile "${active.name}".`;
        this.dispatchEvent(new CustomEvent('tts-profile-deleted', {
            bubbles: true, composed: true,
            detail: {profile: active},
        }));
    }

    async _refreshVoices() {
        if (this.engine === 'browser') {
            this._voices = listBrowserVoices(this.lang);
            if (!this._voices.some((v) => v.id === this._voice)) this._voice = this._voices[0]?.id || '';
        } else {
            const e = engineById(this.engine);
            this._voices = e && this._info[e.id]?.ok ? await e.voices(this.lang).catch(() => []) : [];
            if (!this._voices.some((v) => v.id === this._voice)) this._voice = this._voices[0]?.id || '';
        }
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
        if (id === 'browser') {
            this.engine = 'browser';
            this._voice = '';
            this._refreshVoices();
            return;
        }
        const e = engineById(id);
        if (!e || !this._info[id]?.ok) return;
        if (!supports(e, this.lang) && !e.languages.includes('*') && e.languages.length) {
            this.lang = e.languages[0];
        }
        this.engine = id;
        this._refreshVoices();
    }

    _setLang(lang) {
        this.lang = lang;
        if (this.engine !== 'browser') {
            const e = engineById(this.engine);
            if (!e || !supports(e, lang)) this._pickEngine();
        }
        this._refreshVoices();
    }

    _setParam(key, value) {
        this._params = saveTtsParams({...this._params, [key]: Number(value)});
    }

    _resetParams(ev) {
        ev?.stopPropagation();
        this._params = saveTtsParams({...DEFAULT_TTS_PARAMS});
    }

    async _setFormat(fmt) {
        const next = fmt === 'wav' ? 'wav' : 'ogg';
        this.format = next;
        localStorage.setItem('tc-tts-format', next);
        if (!this._result) return;
        if (next === 'ogg' && !this._result.ogg) {
            this._busy = true;
            this._status = 'Encoding OGG Vorbis (22 kHz)…';
            try {
                const enc = await encodeOggVorbis(this._result.pcm, this._result.rate);
                this._result = {...this._result, ogg: enc.ogg, oggRate: enc.rate};
                if (this._oggUrl) URL.revokeObjectURL(this._oggUrl);
                this._oggUrl = URL.createObjectURL(new Blob([enc.ogg], {type: 'audio/ogg'}));
            } catch (err) {
                this._error = `OGG encode failed: ${err.message}`;
                this.format = 'wav';
                return;
            } finally {
                this._busy = false;
            }
        }
        this._url = this.format === 'ogg' && this._oggUrl ? this._oggUrl : this._wavUrl;
        this._updateResultStatus();
    }

    _updateResultStatus() {
        if (!this._result) return;
        const secs = (this._result.pcm.length / this._result.rate).toFixed(1);
        if (this.format === 'ogg' && this._result.ogg) {
            this._status = `Done: ${secs} s · ${fmtSize(this._result.ogg.length)} OGG (vs ${fmtSize(this._result.wav.length)} WAV).`;
        } else {
            this._status = `Done: ${secs} s · ${fmtSize(this._result.wav.length)} WAV.`;
        }
    }

    async _generate() {
        if (!this.text.trim()) return;
        this._abort = new AbortController();
        this._busy = true; this._error = ''; this._status = ''; this._result = null;

        if (this.engine === 'browser') {
            try {
                this._status = 'Speaking via Chrome / browser TTS…';
                await speakWithBrowserTts(this.text.trim(), {
                    lang: this.lang,
                    voice: this._voice,
                    speed: this._params.speed,
                    pitch: this._params.pitch,
                    signal: this._abort.signal,
                });
                this._status = 'Finished speaking (Browser TTS is live-only; choose Piper or Phonon to export OGG/WAV).';
            } catch (err) {
                if (err.name !== 'AbortError') this._error = err.message;
                this._status = '';
            } finally {
                this._busy = false;
            }
            return;
        }

        const e = engineById(this.engine);
        if (!e) { this._busy = false; return; }
        if (e.prepare && !e.prepared?.({lang: this.lang, voice: this._voice})) {
            const host = e.id === 'phonon'
                ? 'phonon-wasm.fusor.build (~46 MB)'
                : 'huggingface.co & cdn.jsdelivr.net (~35–65 MB)';
            const ok = window.confirm(
                `Download offline voice model for "${e.label}"?\n\n`
                + `Your browser will connect once to ${host} (transmitting your IP address) and cache the model locally. Afterwards synthesis runs 100 % offline.`
            );
            if (!ok) {
                this._busy = false;
                this._status = 'Download cancelled — switch to Browser TTS or download a voice below.';
                return;
            }
        }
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
            let ogg = null;
            let oggRate = out.rate;
            if (this.format === 'ogg') {
                this._status = 'Encoding OGG Vorbis (22 kHz)…';
                const enc = await encodeOggVorbis(out.pcm, out.rate);
                ogg = enc.ogg;
                oggRate = enc.rate;
            }
        this._result = {pcm: out.pcm, rawPcm: out.pcm.slice(), wav, ogg, rate: out.rate, oggRate};
            this._editHistory = [];
            this._trimStart = 0;
            this._trimEnd = out.pcm.length / out.rate;
            if (this._wavUrl) URL.revokeObjectURL(this._wavUrl);
            if (this._oggUrl) URL.revokeObjectURL(this._oggUrl);
            this._wavUrl = URL.createObjectURL(new Blob([wav], {type: 'audio/wav'}));
            this._oggUrl = ogg ? URL.createObjectURL(new Blob([ogg], {type: 'audio/ogg'})) : '';
            this._url = this.format === 'ogg' && this._oggUrl ? this._oggUrl : this._wavUrl;
            this._updateResultStatus();
            if (e.prepare || e.perVoiceDownload) await this._refreshVoices();
        } catch (err) {
            if (err.name !== 'AbortError') this._error = err.message;
            this._status = '';
        } finally {
            this._busy = false;
        }
    }

    async _commitEditedPcm(nextPcm, label = 'Edited') {
        if (!this._result || !nextPcm?.length) return;
        const rate = this._result.rate;
        const prev = this._result.pcm;
        this._editHistory = [...this._editHistory.slice(-11), prev];
        await this._replaceResultPcm(nextPcm, rate, label);
    }

    async _replaceResultPcm(pcm, rate, label = '') {
        this._busy = true;
        this._error = '';
        try {
            const wav = encodeWav(pcm, rate);
            let ogg = null;
            let oggRate = rate;
            if (this.format === 'ogg') {
                this._status = 'Re-encoding OGG Vorbis…';
                const enc = await encodeOggVorbis(pcm, rate);
                ogg = enc.ogg;
                oggRate = enc.rate;
            }
            const rawPcm = this._result?.rawPcm || pcm.slice();
            this._result = {pcm, rawPcm, wav, ogg, rate, oggRate};
            this._trimStart = 0;
            this._trimEnd = pcm.length / rate;
            if (this._wavUrl) URL.revokeObjectURL(this._wavUrl);
            if (this._oggUrl) URL.revokeObjectURL(this._oggUrl);
            this._wavUrl = URL.createObjectURL(new Blob([wav], {type: 'audio/wav'}));
            this._oggUrl = ogg ? URL.createObjectURL(new Blob([ogg], {type: 'audio/ogg'})) : '';
            this._url = this.format === 'ogg' && this._oggUrl ? this._oggUrl : this._wavUrl;
            this._updateResultStatus();
            if (label) this._status = `${label} · ${this._status}`;
        } catch (err) {
            this._error = `Audio edit failed: ${err.message || err}`;
        } finally {
            this._busy = false;
        }
    }

    async _undoAudioEdit() {
        if (!this._result || !this._editHistory.length) return;
        const prev = this._editHistory[this._editHistory.length - 1];
        this._editHistory = this._editHistory.slice(0, -1);
        await this._replaceResultPcm(prev, this._result.rate, 'Undid edit');
    }

    async _resetAudioEdit() {
        if (!this._result?.rawPcm) return;
        this._editHistory = [...this._editHistory.slice(-11), this._result.pcm];
        await this._replaceResultPcm(this._result.rawPcm.slice(), this._result.rate, 'Restored original');
    }

    _exportProfiles() {
        const payload = exportProfilesPayload(this._profiles);
        const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], {type: 'application/json'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'profiles.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        this._status = `Exported ${payload.profiles.length} profile${payload.profiles.length === 1 ? '' : 's'} to profiles.json (usable by CLI).`;
    }

    async _onImportProfiles(ev) {
        const file = ev.target.files?.[0];
        ev.target.value = '';
        if (!file) return;
        this._error = '';
        try {
            const parsed = JSON.parse(await file.text());
            const res = importProfilesPayload(parsed);
            this._reloadProfiles();
            this._status = `Imported profiles.json (${res.added} added, ${res.updated} updated).`;
        } catch (err) {
            this._error = `Import failed: ${err.message || err}`;
        }
    }

    _renderAudioEditor() {
        if (!this._result?.pcm?.length) return nothing;
        const rate = this._result.rate;
        const dur = this._result.pcm.length / rate;
        const selDur = Math.max(0, this._trimEnd - this._trimStart);
        const hasSelection = this._trimStart > 0.02 || this._trimEnd < dur - 0.02;
        return html`<div class="audio-editor">
            <div class="ae-head">
                <b>✂️ Edit output audio</b>
                <span>Length: ${dur.toFixed(2)} s${hasSelection ? ` · Selection: ${this._trimStart.toFixed(2)}–${this._trimEnd.toFixed(2)} s (${selDur.toFixed(2)} s)` : ''}</span>
            </div>
            <canvas class="wave out-wave"></canvas>
            <div class="trim-row">
                <label class="slider-f">
                    <span class="sh"><span>Trim start</span><span class="sv">${this._trimStart.toFixed(2)} s</span></span>
                    <input type="range" min="0" max=${dur.toFixed(2)} step="0.02" .value=${String(this._trimStart)}
                           ?disabled=${this._busy}
                           @input=${(ev) => { const v = Number(ev.target.value); this._trimStart = Math.min(v, Math.max(0, this._trimEnd - 0.08)); }}>
                </label>
                <label class="slider-f">
                    <span class="sh"><span>Trim end</span><span class="sv">${this._trimEnd.toFixed(2)} s</span></span>
                    <input type="range" min="0" max=${dur.toFixed(2)} step="0.02" .value=${String(this._trimEnd)}
                           ?disabled=${this._busy}
                           @input=${(ev) => { const v = Number(ev.target.value); this._trimEnd = Math.max(v, Math.min(dur, this._trimStart + 0.08)); }}>
                </label>
            </div>
            <div class="ae-actions">
                <button type="button" class="small" ?disabled=${this._busy || !hasSelection}
                        @click=${() => this._commitEditedPcm(slicePcm(this._result.pcm, rate, this._trimStart, this._trimEnd), 'Cropped')}>✂️ Crop selection</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(trimSilence(this._result.pcm, rate), 'Trimmed silence')}>✂️ Trim silence</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(normalizePcm(this._result.pcm), 'Normalized')}>🔊 Normalize</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(applyGainDb(this._result.pcm, -3), 'Gain -3 dB')}>🔉 −3 dB</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(applyGainDb(this._result.pcm, 3), 'Gain +3 dB')}>🔊 +3 dB</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(fadeEdges(this._result.pcm, rate), 'Faded edges')}>🌅 Fade edges</button>
                <button type="button" class="small" ?disabled=${this._busy}
                        @click=${() => this._commitEditedPcm(padSilence(this._result.pcm, rate, {afterSec: 0.3}), 'Added 0.3 s pause')}>⏸ +0.3s pause</button>
                <button type="button" class="small" ?disabled=${this._busy || isDefaultTtsParams(this._params)}
                        title="Apply current Speed & Pitch tuning directly to the generated audio without regenerating"
                        @click=${() => this._commitEditedPcm(applyPitchAndSpeed(this._result.pcm, rate, this._params), 'Applied speed/pitch')}>🎛 Apply speed/pitch</button>
                <button type="button" class="small" ?disabled=${this._busy || !this._editHistory.length}
                        @click=${() => this._undoAudioEdit()}>↩️ Undo</button>
                <button type="button" class="small" ?disabled=${this._busy || !this._editHistory.length}
                        @click=${() => this._resetAudioEdit()}>↺ Original</button>
            </div>
        </div>`;
    }

    _save() {
        if (!this._result) return;
        const useOgg = this.format === 'ogg' && Boolean(this._result.ogg);
        const bytes = useOgg ? this._result.ogg : this._result.wav;
        const active = this._profiles.find((p) => p.id === this._activeProfileId) || null;
        this.dispatchEvent(new CustomEvent('tts-save', {
            bubbles: true, composed: true,
            detail: {
                wav: this._result.wav,
                ogg: this._result.ogg || null,
                bytes,
                format: useOgg ? 'ogg' : 'wav',
                mime: useOgg ? 'audio/ogg' : 'audio/wav',
                ext: useOgg ? 'ogg' : 'wav',
                rate: useOgg ? this._result.oggRate : this._result.rate,
                text: this.text.trim(),
                lang: this.lang,
                engine: this.engine,
                voice: this._voice,
                params: {...this._params},
                profile: active,
            },
        }));
    }

    _renderTuningSliders() {
        const e = this.engine === 'browser' ? {params: ['speed', 'pitch']} : engineById(this.engine);
        const supported = new Set(e?.params || ['speed', 'pitch']);
        const p = this._params;
        const custom = !isDefaultTtsParams(p);
        const pitchLabel = `${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1).replace(/\.0$/, '')} st`;
        return html`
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
            ${custom ? html`<div style="margin-top:6px"><button class="small" @click=${(ev) => this._resetParams(ev)}>Reset tuning</button></div>` : nothing}
        `;
    }

    _clearTestAudio() {
        this._testAbort?.abort();
        this._testAbort = null;
        this._testBusy = false;
        this._testStatus = '';
        if (this._testUrl) { URL.revokeObjectURL(this._testUrl); this._testUrl = ''; }
    }

    async _testProfileVoice() {
        const text = (this._testText || '').trim() || sampleTextForLang(this.lang);
        if (!text) return;
        this._clearTestAudio();
        this._testAbort = new AbortController();
        this._testBusy = true;
        this._error = '';

        if (this.engine === 'browser') {
            try {
                this._testStatus = 'Speaking test sample via browser TTS…';
                await speakWithBrowserTts(text, {
                    lang: this.lang,
                    voice: this._voice,
                    speed: this._params.speed,
                    pitch: this._params.pitch,
                    signal: this._testAbort.signal,
                });
                this._testStatus = 'Test finished ✓';
            } catch (err) {
                if (err.name !== 'AbortError') this._error = err.message;
                this._testStatus = '';
            } finally {
                this._testBusy = false;
            }
            return;
        }

        const e = engineById(this.engine);
        if (!e) { this._testBusy = false; return; }
        try {
            this._testStatus = 'Synthesizing test sample…';
            const out = await e.speak(text, {
                lang: this.lang,
                voice: this._voice,
                clip: this.voiceClip,
                signal: this._testAbort.signal,
                ...this._params,
                onStatus: (s) => { this._testStatus = s; },
            });
            const wav = encodeWav(out.pcm, out.rate);
            this._testUrl = URL.createObjectURL(new Blob([wav], {type: 'audio/wav'}));
            this._testStatus = `Test ready (${(out.pcm.length / out.rate).toFixed(1)} s) ✓`;
            await this.updateComplete;
            const audioEl = this.renderRoot.querySelector('.test-box audio');
            if (audioEl) { audioEl.load(); audioEl.play().catch(() => {}); }
            if (e.prepare || e.perVoiceDownload) await this._refreshVoices();
        } catch (err) {
            if (err.name !== 'AbortError') this._error = err.message;
            this._testStatus = '';
        } finally {
            this._testBusy = false;
        }
    }

    _renderProfileTestBox() {
        const langEntry = BASE_LANGS.find(([c]) => c === this.lang);
        const langLabel = langEntry ? langEntry[1] : this.lang.toUpperCase();
        return html`<div class="test-box">
            <div class="tb-head">
                <b>Test voice (${langLabel} — tricky sound groups)</b>
                <button type="button" class="small" ?disabled=${this._testBusy}
                        title="Reset to default phonetically rich sample for ${langLabel}"
                        @click=${() => { this._testTextCustom = false; this._testText = sampleTextForLang(this.lang); }}>↺ Reset sample</button>
            </div>
            <textarea .value=${this._testText}
                      @input=${(ev) => { this._testText = ev.target.value; this._testTextCustom = true; }}
                      placeholder=${sampleTextForLang(this.lang)}></textarea>
            <div class="row" style="margin-top:8px;align-items:center">
                <button type="button" class="small" ?disabled=${this._busy || this._testBusy || !this._testText.trim()}
                        @click=${() => this._testProfileVoice()}>${this._testBusy ? '⏳ Testing…' : '▶ Test voice'}</button>
                ${this._testBusy ? html`<button type="button" class="small" @click=${() => this._testAbort?.abort()}>Stop</button>` : nothing}
                ${this._testStatus ? html`<span class="note" style="margin:0;color:var(--accent)">${this._testStatus}</span>` : nothing}
            </div>
            ${this._testUrl ? html`<audio controls src=${this._testUrl}></audio>` : nothing}
        </div>`;
    }

    _renderProfileEditor() {
        if (!this._editorOpen) return nothing;
        const active = this._profiles.find((p) => p.id === this._activeProfileId);
        const canUpdate = !this._editingNew && active && !active.builtin;
        const isBrowser = this.engine === 'browser';
        const e = isBrowser ? null : engineById(this.engine);

        return html`<div class="profile-editor">
            <div class="pe-head">
                <b>${this._editingNew ? 'New Voice Profile' : (active?.builtin ? 'Configure / Save as New Profile' : `Edit Profile: ${active?.name}`)}</b>
                <button class="small" @click=${() => { this._editorOpen = false; this._editingNew = false; }}>✕ Close</button>
            </div>
            <div class="pe-ident">
                <label class="f" style="flex:0 0 auto">Emoji
                    <input class="pe-emoji" type="text" .value=${this._draftEmoji} @input=${(ev) => { this._draftEmoji = ev.target.value; }}>
                </label>
                <label class="f" style="flex:1">Profile name
                    <input type="text" .value=${this._draftName} @input=${(ev) => { this._draftName = ev.target.value; }}
                           placeholder="e.g. Narrator, Storyteller, German Reader">
                </label>
            </div>
            <div class="emoji-bar">
                ${EMOJI_PRESETS.map((em) => html`<button type="button" class="emoji-btn" @click=${() => { this._draftEmoji = em; }}>${em}</button>`)}
            </div>
            <div class="row">
                <label class="f">Language
                    <select .value=${this.lang} @change=${(ev) => this._setLang(ev.target.value)}>
                        ${BASE_LANGS.map(([c, n]) => html`<option value=${c} ?selected=${c === this.lang}>${n}</option>`)}
                    </select></label>
                <label class="f">Model / Engine
                    <select .value=${this.engine} @change=${(ev) => this._setEngine(ev.target.value)}>
                        <option value="browser" ?selected=${this.engine === 'browser'}>Browser Default (Chrome TTS · live)</option>
                        ${ENGINES.map((x) => {
                            const avail = !!this._info[x.id]?.ok;
                            const langOk = supports(x, this.lang);
                            const suffix = !avail ? ' — unavailable' : !langOk ? ` — ${x.languages.join('/')} only` : '';
                            return html`<option value=${x.id} ?disabled=${!avail} ?selected=${x.id === this.engine}>${x.label}${suffix}</option>`;
                        })}
                    </select></label>
                <label class="f">Voice
                    <select .value=${this._voice} @change=${(ev) => { this._voice = ev.target.value; }}>
                        ${this._voices.length ? this._voices.map((v) => html`<option value=${v.id} ?selected=${v.id === this._voice}>${v.label}</option>`) : html`<option value="">default</option>`}
                    </select></label>
            </div>
            ${isBrowser
                ? html`<p class="note">Uses your browser's built-in speech (zero download, live playback only). Switch Model to Piper or Phonon to export OGG/WAV files.</p>`
                : (e ? html`<p class="note">${e.note}</p>` : nothing)}
            ${this._renderTuningSliders()}
            ${this._renderProfileTestBox()}
            <div class="row">
                <button class="small primary" ?disabled=${this._busy || !this._draftName.trim()} @click=${() => this._saveProfile({asCopy: false})}>
                    ${canUpdate ? '💾 Save profile' : '💾 Create profile'}
                </button>
                ${canUpdate ? html`<button class="small" ?disabled=${this._busy || !this._draftName.trim()} @click=${() => this._saveProfile({asCopy: true})}>📋 Save as copy</button>` : nothing}
                ${canUpdate ? html`<button class="small danger" ?disabled=${this._busy} @click=${() => this._deleteProfile()}>🗑 Delete</button>` : nothing}
            </div>
        </div>`;
    }

    _setupPanel() {
        const rows = ENGINES.filter((x) => x.prepare || this._info[x.id]?.hint);
        if (!rows.length) return nothing;
        const activeEngine = engineById(this.engine);
        const needsDownload = activeEngine?.prepare && !activeEngine.prepared?.({lang: this.lang, voice: this._voice});
        return html`<details class="setup" ?open=${needsDownload}>
            <summary>Offline models &amp; downloads</summary>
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

    render() {
        const isBrowser = this.engine === 'browser';
        const e = isBrowser ? null : engineById(this.engine);
        const none = !isBrowser && !e;
        const activeProf = this._profiles.find((p) => p.id === this._activeProfileId);

        return html`
            <div class="box">
                ${this.embedded ? nothing : html`<h2>Text to speech</h2>`}
                <p class="note" style="margin:0;">🤖 AI-synthesized voice audio (EU AI Act Art. 50) — runs locally in your browser.</p>

                <div class="profiles-bar">
                    ${this._profiles.map((p) => html`
                        <button class="pchip ${!this._editingNew && p.id === this._activeProfileId ? 'active' : ''}"
                                @click=${() => this._applyProfile(p)}>
                            <span>${p.emoji}</span>
                            <span>${p.name}</span>
                            <span class="tag">${p.engine === 'browser' ? 'Chrome' : p.engine} · ${p.lang.toUpperCase()}</span>
                        </button>
                    `)}
                    <button class="small primary" ?disabled=${this._busy} @click=${() => this._openNewProfile()}>+ New profile</button>
                    <button class="small" ?disabled=${this._busy} @click=${() => this._toggleEditProfile()}>${this._editorOpen && !this._editingNew ? 'Hide details' : '✏️ Edit'}</button>
                    <button class="small" ?disabled=${this._busy} title="Export saved profiles as profiles.json (usable by the local CLI too)" @click=${() => this._exportProfiles()}>⬇ Export</button>
                    <label class="file-btn" title="Import profiles from a profiles.json file">⬆ Import<input type="file" accept=".json,application/json" @change=${(ev) => this._onImportProfiles(ev)}></label>
                </div>

                ${this._renderProfileEditor()}

                <div class="text-bar">
                    <span>Text · ${this.text.trim() ? `${this.text.trim().split(/\s+/).length} words · ${this.text.length} chars · ~${Math.max(1, Math.round(this.text.trim().length / (14 * (this._params.speed || 1))))} s` : '0 chars'}</span>
                    <span class="tb-btns">
                        <button type="button" class="small" @click=${() => { this.text = (this.text ? `${this.text.trimEnd()} ... ` : '... '); this._result = null; }}>⏸ Pause</button>
                        <button type="button" class="small" ?disabled=${!this.text} @click=${() => { this.text = this.text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); this._result = null; }}>🧹 Clean</button>
                        <button type="button" class="small" ?disabled=${!this.text} @click=${() => { this.text = ''; this._result = null; }}>✕ Clear</button>
                    </span>
                </div>
                <textarea .value=${this.text} @input=${(ev) => { this.text = ev.target.value; this._result = null; }}
                          placeholder="What should it say?"></textarea>

                <div class="row">
                    <button class="primary" ?disabled=${none || !this.text.trim() || this._busy} @click=${this._generate}>
                        ${this._busy ? 'Working…' : (isBrowser ? '▶ Speak' : '🗣 Generate')}
                    </button>
                    ${!isBrowser ? html`
                        <label class="f" style="flex:0 1 230px">Format
                            <select .value=${this.format} ?disabled=${this._busy} @change=${(ev) => this._setFormat(ev.target.value)}>
                                <option value="ogg" ?selected=${this.format === 'ogg'}>OGG Vorbis (22 kHz · compact)</option>
                                <option value="wav" ?selected=${this.format === 'wav'}>WAV (PCM, lossless)</option>
                            </select></label>
                    ` : nothing}
                    ${this._busy ? html`<button @click=${() => this._abort?.abort()}>Cancel</button>` : nothing}
                    ${this._result ? html`<button class="primary" @click=${this._save}>Use this sound</button>` : nothing}
                    ${this.embedded ? html`<button @click=${() => this.dispatchEvent(new CustomEvent('tts-close', {bubbles: true, composed: true}))}>Close</button>` : nothing}
                </div>

                ${this.embedded && isBrowser ? html`<div class="warn">Browser TTS plays live only. Click <b>✏️ Edit</b> or <b>+ New profile</b> and choose <b>Piper</b> or <b>Phonon</b> to generate an OGG/WAV file for your book.</div>` : nothing}
                ${activeProf && !this._editorOpen ? html`<p class="note">Active profile: <b>${activeProf.emoji} ${activeProf.name}</b> (${this.engine} · ${this.lang.toUpperCase()} · ${this._params.speed.toFixed(2)}×)</p>` : nothing}

                ${this._setupPanel()}
                ${this._status ? html`<div class="status">${this._status}</div>` : nothing}
                ${this._error ? html`<div class="error">${this._error}</div>` : nothing}
                ${this._url ? html`<audio controls src=${this._url}></audio>` : nothing}
                ${this._renderAudioEditor()}
                ${this._result ? html`<p class="note">
                    ${this._oggUrl ? html`<a style="color:var(--accent)" href=${this._oggUrl} download="speech.ogg">⬇ Download OGG (${fmtSize(this._result.ogg.length)})</a> · ` : nothing}
                    ${this._wavUrl ? html`<a style="color:var(--accent)" href=${this._wavUrl} download="speech.wav">⬇ Download WAV (${fmtSize(this._result.wav.length)})</a>` : nothing}
                    · AI-synthesized audio</p>` : nothing}
            </div>`;
    }
}

if (!customElements.get('tc-tts')) customElements.define('tc-tts', TcTts);
