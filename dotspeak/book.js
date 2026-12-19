import {css, html, LitElement, nothing} from 'lit';
import './glyph-picker.js';
import {download, loadEngine} from './engine.js';
import {playBytes, toPenWav} from './audio.js';
import {onPlayback, playSequence, stopPlayback} from './playback.js';
import './trim.js';
import {speechRecognitionSupported, startRecording} from './recorder.js';
import {brain, checkChromeAIAvailability, getSavedModelId} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';
import {keywordSearch, loadEmojis} from './emoji-search.js';
import {emojiGlyph} from './glyph.js';
import {KNOWN_PRODUCT_IDS, suggestProductId} from './known-ids.js';
import {bookKey, codeName, exportCsv, loadLabels, parseCsv, saveLabels} from './labels.js';
import {copyGlyphs, deleteGlyph, getGlyphs, putGlyph} from './glyph-store.js';
import {textPng} from './text-image.js';
import {
    CHAR_LANGS, createCharacter, defaultVoiceFor, loadTtsEngines, normalizeCharacters,
    parseDialogueLines, synthesizeCharacterWav, synthesizeDigits,
} from './characters.js';
import {DEFAULT_TTS_PARAMS} from '../tts/params.js';
import './picture-preview.js';
import {labelOf} from '../picture-book/model.js';
import {hasNarration} from '../picture-book/narrate.js';

// <tc-tts> is shared with other tools and loaded only when someone asks for a spoken sound.
let ttsPromise = null;
const loadTts = () => (ttsPromise ||= import('../tts/tts.js').catch((e) => { ttsPromise = null; throw e; }));

const MIME = {ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac'};
const SHOWN_CODES = 150;
const AUDIO_ACCEPT = 'audio/*,.ogg,.wav,.mp3,.flac,.m4a';
const STORAGE_KEY = 'dotspeak-print-settings-v1';
const STT_STORAGE_KEY = 'dotspeak-stt-v1';
const SHEET_VERSION = 2;
const STT_LANGS = [
    ['de-DE', 'Deutsch'], ['en-US', 'English (US)'], ['en-GB', 'English (UK)'],
    ['fr-FR', 'Français'], ['es-ES', 'Español'], ['it-IT', 'Italiano'],
    ['ro-RO', 'Română'], ['pt-PT', 'Português'], ['nl-NL', 'Nederlands'],
];
const DEFAULTS = {
    dpi: 600, px: 2, shape: 'circle', sizeMM: 25, page: 'a4',
    mode: 'fs', maxBlack: 25, keepout: 1, cell: 1, candidates: false, contrast: 1, brightness: 0,
};
const CALIBRATED_KEYS = new Set(['mode', 'maxBlack', 'keepout', 'cell', 'candidates', 'contrast']);
const MODE_LABELS = {fs: 'Floyd–Steinberg', atkinson: 'Atkinson', bayer: 'Bayer 4×4', thr: 'Threshold'};
const slug = (t, fallback) => t.trim().replace(/[^\w-]+/g, '_') || fallback;

function clampMaxBlack(v) {
    const n = Math.round(Number(v));
    if (Number.isNaN(n)) return DEFAULTS.maxBlack;
    return Math.max(0, Math.min(70, n));
}

function loadSavedState() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {s: {...DEFAULTS}, patch: null};
        const parsed = JSON.parse(raw);
        const saved = parsed?.s || {};
        if (saved.maxBlack == null && typeof saved.tone === 'number') {
            saved.maxBlack = Math.round((1 - saved.tone) * 100);
        }
        const s = {...DEFAULTS, ...saved};
        s.maxBlack = clampMaxBlack(s.maxBlack);
        delete s.tone;
        const patch = parsed?.sheetVersion === SHEET_VERSION && Number.isInteger(parsed?.patch) ? parsed.patch : null;
        return {s, patch};
    } catch {
        return {s: {...DEFAULTS}, patch: null};
    }
}

function saveState(s, patch) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({s, patch, sheetVersion: SHEET_VERSION}));
    } catch {
        // ignore storage quota / private-mode errors
    }
}

/** Extract a calibration patch number from input such as "18", "#18", or a pasted legend line. */
function parsePatchInput(raw) {
    const t = String(raw || '').trim();
    if (!t) return null;
    const m = t.match(/^#?\s*(\d+)\b/);
    if (!m) return NaN;
    return parseInt(m[1], 10);
}

function engineOpts(s) {
    return {...s, tone: Math.round(100 - s.maxBlack) / 100};
}

function loadSttPrefs() {
    const defLang = (typeof navigator !== 'undefined' && navigator.language && STT_LANGS.some(([c]) => c.toLowerCase() === navigator.language.toLowerCase()))
        ? STT_LANGS.find(([c]) => c.toLowerCase() === navigator.language.toLowerCase())[0]
        : 'de-DE';
    try {
        const p = JSON.parse(localStorage.getItem(STT_STORAGE_KEY) || '{}');
        return {
            sttEnabled: p.sttEnabled ?? false,
            sttLang: p.sttLang || defLang,
            brainEmojiEnabled: p.brainEmojiEnabled ?? false,
            autoTts: p.autoTts ?? false,
        };
    } catch {
        return {sttEnabled: false, sttLang: defLang, brainEmojiEnabled: false, autoTts: false};
    }
}

function saveSttPrefs(prefs) {
    try { localStorage.setItem(STT_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}

/** Trim spoken text into a concise sticker code name (keeps short phrases intact). */
function shortLabel(text) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (clean.length <= 40) return clean;
    const cut = clean.slice(0, 40).replace(/\s+\S*$/, '');
    return (cut || clean.slice(0, 40)) + '…';
}

/** Extract up to 4 unique emoji graphemes from a brain response. */
function extractEmojis(text) {
    const raw = String(text || '');
    const out = [];
    const seen = new Set();
    const isEmoji = (s) => /\p{Extended_Pictographic}/u.test(s);
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        const seg = new Intl.Segmenter('en', {granularity: 'grapheme'});
        for (const {segment} of seg.segment(raw)) {
            if (isEmoji(segment) && !seen.has(segment)) {
                seen.add(segment);
                out.push(segment);
                if (out.length >= 4) break;
            }
        }
    } else {
        for (const m of raw.matchAll(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu)) {
            if (!seen.has(m[0])) {
                seen.add(m[0]);
                out.push(m[0]);
                if (out.length >= 4) break;
            }
        }
    }
    return out;
}

/**
 * The one workspace of Dotspeak. A book is created or opened (a .gme, or a project .zip), then edited the same way:
 * codes with a glyph, a name and sounds; print the stickers, download the .gme, try it in a simulated pen, or make an
 * alternate version of it. Creating a book is just editing an empty one.
 */
export class DotspeakBook extends LitElement {
    static properties = {
        engineReady: {state: true}, info: {state: true}, fileName: {state: true}, productId: {state: true}, dirty: {state: true},
        status: {state: true}, error: {state: true}, over: {state: true},
        codes: {state: true}, mediaList: {state: true}, filter: {state: true}, sel: {state: true},
        note: {state: true}, editError: {state: true}, rec: {state: true}, recTranscript: {state: true}, seq: {state: true},
        sttEnabled: {state: true}, sttLang: {state: true}, brainEmojiEnabled: {state: true}, brainEmojis: {state: true},
        autoTts: {state: true}, charVoices: {state: true}, charBusy: {state: true}, charStatus: {state: true},
        soundBusy: {state: true}, quickText: {state: true}, quickChar: {state: true}, quickChain: {state: true},
        dialogueText: {state: true}, dialogueBusy: {state: true}, dialogueStatus: {state: true},
        tts: {state: true}, trim: {state: true}, labels: {state: true}, glyphs: {state: true}, s: {state: true}, sheet: {state: true}, preview: {state: true},
        newId: {state: true}, newCodeDraft: {state: true}, playing: {state: true}, shown: {state: true}, showScripts: {state: true},
        // player
        penState: {state: true}, penLog: {state: true}, penCoverage: {state: true}, penFilter: {state: true}, penCode: {state: true},
        // alternate version
        alt: {state: true}, altLabel: {state: true}, altId: {state: true}, altSilent: {state: true}, focusSound: {state: true},
        // printing tools
        codeTool: {state: true}, calibration: {state: true}, reader: {state: true},
        _calSheet: {state: true}, _calInput: {state: true}, _calNotice: {state: true}, _calUseGlyph: {state: true}, _appliedPatch: {state: true},
        _calSpoken: {state: true}, _calTtsLang: {state: true}, _calTtsBusy: {state: true}, _calTtsStatus: {state: true},
        _pbActiveOid: {state: true}, _pbBusy: {state: true}, _pbStatus: {state: true},
        // mini book
        mini: {state: true},
    };

    static styles = css`
        :host { display: block; --accent: #00C9A7; --surface: #1e1e1e; --surface2: #262626; --border: #383838; --text: #e8e8e8; --muted: #9a9a9a; color: var(--text); }
        * { box-sizing: border-box; }
        .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 18px; margin-bottom: 16px; }
        h2 { margin: 0 0 6px; font-size: 14px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
        h3 { margin: 14px 0 6px; font-size: 13px; color: var(--muted); font-weight: 600; }
        p.sub { margin: 0 0 12px; font-size: 13px; color: var(--muted); }
        button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--accent); background: transparent; color: var(--accent); padding: 6px 12px; }
        button.primary { background: var(--accent); color: #002; }
        button.subtle { border-color: var(--border); color: var(--muted); font-size: 12px; padding: 4px 10px; }
        button:disabled { opacity: .4; cursor: default; }
        input, textarea, select { font: inherit; background: var(--surface2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; min-width: 0; }
        label.f { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--muted); }
        label.chk { font-size: 12.5px; color: var(--muted); display: inline-flex; gap: 5px; align-items: center; }
        .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
        .bar { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; align-items: center; }
        .status { font-size: 13px; color: var(--muted); }
        .error { color: #ff6b6b; font-size: 13px; }
        .ok { color: var(--accent); font-size: 13px; }
        .warn { font-size: 12.5px; color: #e6c15c; background: #2a2616; border: 1px solid #4a4020; border-radius: 8px; padding: 8px 10px; margin: 0 0 12px; }
        .badge { font-size: 12px; padding: 2px 9px; border-radius: 999px; border: 1px solid var(--accent); color: var(--accent); background: rgba(0, 201, 167, .1); }
        pre { font: 12px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; word-break: break-word; margin: 0; }
        .scroll { max-height: 320px; overflow: auto; background: var(--surface2); border-radius: 8px; padding: 10px; }
        details > summary { cursor: pointer; color: var(--muted); font-size: 13px; margin: 6px 0; }
        /* calibration */
        .cal-box { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; background: rgba(255, 255, 255, .02); margin-top: 8px; }
        .cal-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
        .cal-step { border-top: 1px solid var(--border); padding-top: 10px; margin-top: 10px; }
        .cal-step:first-of-type { border-top: 0; padding-top: 0; margin-top: 6px; }
        .cal-apply { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
        .cal-apply input { width: 220px; }
        .cal-preview { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--surface2); border: 1px solid var(--border); font-size: 13px; color: var(--text); }
        .cal-preview.warn { border-color: #d4a72c; color: #f0c96a; margin-bottom: 0; }
        .cal-grid { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
        .cal-grid th, .cal-grid td { border: 1px solid var(--border); padding: 5px; text-align: center; }
        .cal-grid th { color: var(--muted); font-weight: 600; background: var(--surface2); }
        .cal-grid td.rdesc { text-align: left; color: var(--muted); }
        .patch-btn { padding: 3px 7px; min-width: 40px; font-size: 12px; border-color: var(--border); color: var(--text); background: var(--surface2); }
        .patch-btn:hover { border-color: var(--accent); color: var(--accent); }
        .patch-btn.active { background: var(--accent); color: #002; border-color: var(--accent); font-weight: 700; }
        /* start */
        .start { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        @media (max-width: 760px) { .start { grid-template-columns: 1fr; } }
        .drop { display: block; border: 2px dashed var(--border); border-radius: 10px; padding: 26px 12px; text-align: center; color: var(--muted); cursor: pointer; }
        .drop.over, .drop:hover { border-color: var(--accent); color: var(--accent); }
        /* book bar */
        .title { font-size: 18px; font-weight: 600; background: transparent; border-color: transparent; padding: 2px 6px; width: 260px; }
        .title:hover, .title:focus { border-color: var(--border); background: var(--surface2); }
        .pill { font-size: 12px; background: var(--surface2); border: 1px solid var(--border); border-radius: 999px; padding: 2px 10px; color: var(--muted); }
        .settings { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin-top: 10px; }
        .pages { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
        .pages img { width: 200px; background: #fff; border: 1px solid var(--border); }
        .pv { display: flex; gap: 14px; align-items: flex-start; margin-top: 12px; }
        .pv img { width: 180px; background: #fff; border: 1px solid var(--border); }
        .pv.one img { width: auto; max-width: none; image-rendering: pixelated; }
        .pvbox { overflow: auto; max-width: 100%; max-height: 420px; }
        /* editor */
        .edit { display: grid; grid-template-columns: 300px 1fr; gap: 16px; }
        @media (max-width: 760px) { .edit { grid-template-columns: 1fr; } }
        .codes { max-height: 420px; overflow: auto; display: flex; flex-direction: column; gap: 3px; margin-top: 8px; }
        .crow { display: flex; gap: 3px; }
        .crow .code { flex: 1; min-width: 0; }
        .code { text-align: left; font-size: 13px; padding: 3px 8px; border-color: var(--border); color: var(--text); background: var(--surface2); display: flex; justify-content: space-between; align-items: center; gap: 6px; }
        .code.on { border-color: var(--accent); color: var(--accent); }
        .code small { color: var(--muted); white-space: nowrap; }
        .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: flex; align-items: center; gap: 6px; }
        .th { width: 26px; height: 26px; object-fit: contain; background: #fff; border-radius: 4px; flex: none; }
        .th.blank { background: var(--surface); border: 1px dashed var(--border); }
        .auto { color: var(--muted); font-style: italic; }
        [data-pk] { position: relative; overflow: hidden; }
        [data-pk]::after { content: ''; position: absolute; left: 0; bottom: 0; height: 3px; width: calc(var(--p, 0) * 100%); background: var(--accent); }
        [data-pk][data-on] { box-shadow: inset 0 0 0 1px var(--accent); }
        .listen { padding: 2px 9px; border-color: var(--border); background: var(--surface2); }
        .head { display: grid; grid-template-columns: 72px 1fr auto; gap: 12px; align-items: start; margin-bottom: 10px; }
        .glyph { width: 72px; height: 72px; padding: 0; border-color: var(--border); background: #fff; display: grid; place-items: center; overflow: hidden; color: #888; font-size: 26px; }
        .glyph img { width: 100%; height: 100%; object-fit: contain; }
        .chips { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
        .emo { font-size: 20px; padding: 0 6px; border-color: var(--border); background: var(--surface2); line-height: 1.5; }
        .line { background: var(--surface2); border: 1px solid var(--border); border-radius: 8px; padding: 10px; margin-bottom: 10px; }
        .line code { font: 12.5px/1.5 ui-monospace, Consolas, monospace; display: block; margin-bottom: 8px; word-break: break-word; }
        .snd { display: inline-flex; }
        .snd button { padding: 3px 7px; font-size: 12.5px; border-color: var(--border); color: var(--text); background: var(--surface); border-radius: 0; border-left-width: 0; }
        .snd button:first-child { border-radius: 8px 0 0 8px; border-left-width: 1px; }
        .snd button:last-child { border-radius: 0 8px 8px 0; }
        .snd.focus button { border-color: var(--accent); color: var(--accent); }
        /* per-audio rows & characters */
        .audio-list { display: flex; flex-direction: column; gap: 6px; }
        .arow { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 6px 8px; }
        .arow.focus { border-color: var(--accent); }
        .arow .aplay { padding: 3px 8px; font-size: 12.5px; border-color: var(--border); color: var(--text); background: var(--surface2); white-space: nowrap; }
        .arow .achar { font-size: 12px; padding: 4px 6px; max-width: 155px; }
        .arow .atext { flex: 1 1 200px; font-size: 13px; padding: 4px 8px; }
        .arow .aacts { display: inline-flex; gap: 3px; align-items: center; }
        .arow .aacts button { padding: 3px 6px; font-size: 12px; border-color: var(--border); color: var(--text); background: var(--surface2); }
        .arow .aacts button:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
        .quick-tts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
        .quick-tts input[type="text"] { flex: 1 1 200px; }
        .char-grid { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
        .char-card { background: var(--surface2); border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; }
        .char-top { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .char-emoji { width: 46px; text-align: center; font-size: 16px; padding: 4px; }
        .char-name { flex: 1 1 120px; font-weight: 600; }
        .char-voice { flex: 2 1 190px; }
        .char-sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); gap: 6px 12px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
        .cslider { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; color: var(--muted); }
        .cslider .sh { display: flex; justify-content: space-between; }
        .cslider .sv { color: var(--text); font-variant-numeric: tabular-nums; }
        .cslider input[type="range"] { width: 100%; accent-color: var(--accent); margin: 0; }
        .auto-pill { border-color: var(--accent); color: var(--accent); background: rgba(0, 201, 167, .12); }
        textarea { width: 100%; min-height: 110px; font: 12.5px/1.5 ui-monospace, Consolas, monospace; }
        .steps { margin: 0 0 10px; padding-left: 20px; font-size: 13.5px; } .steps li { margin-bottom: 10px; }
        /* player */
        .reg { font: 12.5px ui-monospace, Consolas, monospace; background: var(--surface2); border: 1px solid var(--border); border-radius: 6px; padding: 1px 7px; }
        .logentry { border-bottom: 1px solid var(--border); padding: 6px 0; font-size: 13px; } .logentry:last-child { border-bottom: 0; }
        .exe { font: 12px ui-monospace, Consolas, monospace; color: var(--muted); }
        .ev { margin: 2px 0 0 14px; font-size: 12.5px; white-space: pre-wrap; }
        .ev.warn { color: #e6c15c; } .ev.game { color: #c9a0ff; } .ev.note { color: var(--muted); }
        .mini { padding: 0 6px; font-size: 12px; border-color: var(--border); color: var(--text); }
        .media { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
        .media button { text-align: left; font-size: 12.5px; padding: 5px 8px; border-color: var(--border); color: var(--text); background: var(--surface2); }
    `;

    constructor() {
        super();
        const saved = loadSavedState();
        const stt = loadSttPrefs();
        this.engineReady = false; this.info = null; this.fileName = ''; this.productId = 0; this.dirty = false;
        this.status = ''; this.error = ''; this.over = false;
        this.codes = []; this.mediaList = []; this.filter = ''; this.sel = null;
        this.note = ''; this.editError = ''; this.rec = null; this.recTranscript = ''; this.seq = false;
        this.sttEnabled = stt.sttEnabled; this.sttLang = stt.sttLang; this.brainEmojiEnabled = stt.brainEmojiEnabled;
        this.autoTts = stt.autoTts;
        this.brainEmojis = {};
        this.charVoices = {}; this.charBusy = {}; this.charStatus = {};
        this.soundBusy = {}; this.quickText = ''; this.quickChar = ''; this.quickChain = true;
        this.dialogueText = ''; this.dialogueBusy = false; this.dialogueStatus = '';
        this.labels = {codes: {}, sounds: {}, pages: {}, pageTitles: {}, characters: normalizeCharacters(null, stt.sttLang), soundChars: {}, pbBookId: '', pbLinks: {}, embed: false};
        this.labelKey = ''; this.glyphs = {};
        this.s = saved.s; this.sheet = null; this.preview = null;
        this.newId = String(suggestProductId());
        this.playing = -1; this.shown = 100; this.showScripts = false;
        this.penState = {regs: [], timerMs: 0}; this.penLog = []; this.penCoverage = null; this.penFilter = ''; this.penCode = '';
        this.alt = null; this.altLabel = 'Papa'; this.altId = ''; this.altSilent = true; this.focusSound = -1;
        this.codeTool = {code: 1001, mm: 30, art: true}; this.calibration = '';
        this._calSheet = null; this._appliedPatch = saved.patch; this._calInput = saved.patch ? String(saved.patch) : '';
        this._calNotice = ''; this._calUseGlyph = false;
        this._calSpoken = true; this._calTtsLang = (stt.sttLang || 'de').split('-')[0]; this._calTtsBusy = false; this._calTtsStatus = '';
        this._pbActiveOid = 0; this._pbBusy = false; this._pbStatus = '';
        this.reader = {voice: false, from: 1000, to: 14999, id: String(suggestProductId([919])), digits: Array(10).fill(null)};
        this.mini = {cols: 2, rows: 3, off: new Set(), art: true, sheets: null, layout: null};
        this._timer = null; this._pvTimer = null; this._pvOne = false; this._emoji = null;
        loadEmojis().then((lib) => { this._emoji = lib; this.requestUpdate(); }).catch(() => {});
        loadEngine().then((api) => {
            this.engineReady = true;
            if (typeof api.oidSheetVariants === 'function') {
                this._calSheet = api.oidSheetVariants({productId: this.productId || 920});
            }
        }).catch((e) => { this.error = `Engine failed to load: ${e.message}`; });
    }

    // ================================================================ opening and creating ============
    async _openFile(file) {
        if (!file) return;
        const bytes = new Uint8Array(await file.arrayBuffer());
        await this.loadBytes(bytes, file.name, /\.zip$/i.test(file.name));
    }

    /** Opens a .gme (or a project .zip) from bytes. Also used by other components. */
    async loadBytes(bytes, name = 'book.gme', isProject = false) {
        this.error = '';
        this.status = `Reading ${name}…`;
        await new Promise((r) => setTimeout(r, 30));
        try {
            const api = await loadEngine();
            const res = isProject ? api.loadProject(bytes) : api.load(bytes);
            if (res.error) throw new Error(res.error);
            await this._adopt(res, name.replace(/\.(gme|zip)$/i, ''), null, isProject);
            this.status = '';
        } catch (e) {
            this.status = '';
            this.error = e.message;
        }
    }

    async _newBook() {
        const id = +this.newId;
        this.error = '';
        try {
            const api = await loadEngine();
            const res = api.newBook(id);
            if (res.error) throw new Error(res.error);
            await this._adopt(res, 'my-book', `new-${Date.now()}`, false);
            await this._addCode();
        } catch (e) {
            this.error = e.message;
        }
    }

    async _adopt(res, name, key, fromProject) {
        const api = await loadEngine();
        clearInterval(this._timer);
        stopPlayback();
        this.info = res; this.fileName = name; this.productId = res.productId; this.dirty = false;
        this.alt = null; this.focusSound = -1; this.sel = null; this.note = this.editError = ''; this.penLog = [];
        this.sheet = null; this.preview = null;
        this._refresh(api);
        this.labelKey = key || bookKey(res.productId, this.codes.map((c) => c.oid));
        const emb = JSON.parse(api.getLabels()); // from the project zip, or hidden inside the .gme
        const baseLang = (this.sttLang || 'de').split('-')[0];
        const embedded = {
            codes: emb.codes || {}, sounds: emb.sounds || {}, pages: emb.pages || {}, pageTitles: emb.pageTitles || {},
            characters: Array.isArray(emb.characters) ? emb.characters : null,
            soundChars: emb.soundChars || {},
            pbBookId: emb.pbBookId || '',
            pbLinks: emb.pbLinks || {},
            embed: !!emb.embed,
        };
        if (fromProject) {
            this.labels = {...embedded, characters: normalizeCharacters(embedded.characters, baseLang)};
        } else {
            const local = loadLabels(this.labelKey);
            const rawChars = embedded.characters || local.characters;
            this.labels = {
                codes: {...local.codes, ...embedded.codes},
                sounds: {...local.sounds, ...embedded.sounds},
                pages: {...local.pages, ...embedded.pages},
                pageTitles: {...local.pageTitles, ...embedded.pageTitles},
                characters: normalizeCharacters(rawChars, baseLang),
                soundChars: {...local.soundChars, ...embedded.soundChars},
                pbBookId: embedded.pbBookId || local.pbBookId || '',
                pbLinks: {...(local.pbLinks || {}), ...(embedded.pbLinks || {})},
                embed: embedded.embed || local.embed,
            };
        }
        this.quickChar = this.labels.characters[0]?.id || '';
        api.setLabels(JSON.stringify(this.labels));
        this.glyphs = await getGlyphs(this.labelKey);
        if (fromProject) { // glyphs saved inside the project win over whatever this browser remembers
            const inZip = api.getGlyphs();
            for (const [oid, png] of Object.entries(inZip)) {
                const preview = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsDataURL(new Blob([png], {type: 'image/png'})); });
                this.glyphs[oid] = {png, preview, name: 'glyph'};
                putGlyph(this.labelKey, oid, this.glyphs[oid]);
            }
            this.glyphs = {...this.glyphs};
        }
        this.altId = String(suggestProductId([res.productId]));
        await this._powerOn(false);
        if (this.codes.length) this._selectCode(this.codes[0].oid);
        this._schedulePreview();
    }

    _refresh(api = window.dotspeak) {
        this.codes = api.codes();
        this.mediaList = api.mediaList();
        if (this.sel) {
            const s = api.script(this.sel.oid);
            this.sel = s.error ? null : s;
        }
    }

    /** Runs an edit, then refreshes the lists. fn returns a note or throws. */
    async _edit(fn) {
        this.note = this.editError = '';
        try {
            const api = await loadEngine();
            const note = await fn(api);
            this.dirty = true;
            this.note = note || 'Done.';
            this._refresh(api);
        } catch (e) {
            this.editError = e.message;
        }
    }

    _call(res) {
        if (res && res.error) throw new Error(res.error);
        return res;
    }

    // ================================================================ names, glyphs ===================
    _storeNames() {
        saveLabels(this.labelKey, this.labels);
        window.dotspeak.setLabels(JSON.stringify(this.labels)); // so the project .zip carries them
        this.labels = {...this.labels};
    }

    _name(oid) {
        const c = this.codes.find((x) => x.oid === oid);
        return c ? codeName(this.labels, c).text : '';
    }

    _setName(oid, text) {
        const codes = {...this.labels.codes};
        if (text.trim()) codes[oid] = text.trim();
        else delete codes[oid];
        this.labels = {...this.labels, codes};
        this._storeNames();
    }

    _setSoundLabel(index, text) {
        const sounds = {...this.labels.sounds};
        if (text && text.trim()) sounds[index] = text.trim();
        else delete sounds[index];
        this.labels = {...this.labels, sounds};
        this._storeNames();
    }

    _setSoundText(index) {
        const t = window.prompt(`What does sound #${index} say?`, this.labels.sounds[index] || '');
        if (t === null) return;
        this._setSoundLabel(index, t);
    }

    async _importCsv(file) {
        if (!file) return;
        const r = parseCsv(await file.text());
        if (!r.count) { this.editError = 'No "number;text" lines found in that file.'; return; }
        this.labels = {...this.labels, codes: {...this.labels.codes, ...r.codes}, sounds: {...this.labels.sounds, ...r.sounds}};
        this._storeNames();
        this.editError = '';
        this.note = r.kind === 'sounds' ? `Imported what ${r.count} sounds say; codes are named after their first sound.` : `Imported ${r.count} code names.`;
    }

    _exportNames() {
        download(new TextEncoder().encode(exportCsv(this.labels, this.codes)), `${this.fileName || 'book'}-names.csv`, 'text/csv');
    }

    _setGlyph(oid, g) {
        this.glyphs = {...this.glyphs, [oid]: g};
        putGlyph(this.labelKey, oid, g);
        this._schedulePreview();
    }

    async _pickGlyph(oid) {
        const g = await this.renderRoot.querySelector('tc-dotspeak-glyph-picker').pick({query: this._name(oid)});
        if (g) this._setGlyph(oid, g);
    }

    async _emojiGlyph(oid, entry) {
        this._setGlyph(oid, {...(await emojiGlyph(entry.char)), name: entry.name, char: entry.char});
    }

    _clearGlyph(oid) {
        const {[oid]: _, ...rest} = this.glyphs;
        this.glyphs = rest;
        deleteGlyph(this.labelKey, oid);
        this._schedulePreview();
    }

    // ================================================================ codes ==========================
    _selectCode(oid) {
        const s = window.dotspeak.script(oid);
        this.sel = s.error ? null : s;
        this.note = this.editError = '';
    }

    _nextFreeOid() {
        const used = new Set(this.codes.map((c) => c.oid));
        let oid = Math.max(1000, ...used) + 1;
        if (oid > 14999) for (oid = 1000; used.has(oid); oid++);
        return oid;
    }

    async _addCode() {
        const oid = this._nextFreeOid();
        await this._edit(async (api) => {
            this._call(api.newCode(oid));
            this.sel = api.script(oid);
            return `Code ${oid} created. Give it a name and a glyph, then add its sounds.`;
        });
        await this.updateComplete;
        this.renderRoot.querySelector('#codename')?.focus();
    }

    async _cloneSel() {
        const src = this.sel.oid, oid = this._nextFreeOid();
        await this._edit(async (api) => {
            this._call(api.cloneCode(src, oid));
            this.sel = api.script(oid);
            const n = this.labels.codes[src];
            if (n) this._setName(oid, `${n} (copy)`);
            if (this.glyphs[src]) this._setGlyph(oid, this.glyphs[src]);
            return `Code ${oid} now behaves like code ${src}.`;
        });
    }

    async _deleteSel() {
        const oid = this.sel.oid;
        if (!window.confirm(`Delete code ${oid}${this._name(oid) ? ` (${this._name(oid)})` : ''}? Its stickers will stop working.`)) return;
        await this._edit(async (api) => {
            this._call(api.deleteCode(oid));
            this._setName(oid, '');
            this._clearGlyph(oid);
            this.sel = null;
            return `Code ${oid} deleted.`;
        });
    }

    async _addSounds(oid, line, wavs, transcript = '', {charId = '', chain = null} = {}) {
        const added = [];
        const useSeq = chain !== null ? !!chain : (this.sel?.simple === 'sequence' ? true : this.seq);
        await this._edit(async (api) => {
            let note = '';
            for (const w of wavs) {
                const res = this._call(api.addSound(oid, line, w, useSeq));
                note = res.note;
                if (typeof res.media === 'number') added.push(res.media);
            }
            return `${wavs.length} sound${wavs.length > 1 ? 's' : ''} added: ${note}.`;
        });
        const lastIdx = added.length ? added[added.length - 1] : -1;
        if (charId && lastIdx >= 0) this._setSoundChar(lastIdx, charId);
        if (transcript && transcript.trim()) {
            const clean = transcript.trim();
            if (lastIdx >= 0) this._setSoundLabel(lastIdx, clean);
            this.note = `Audio #${lastIdx} labeled: “${clean}”`;
            if (this.brainEmojiEnabled && !this.glyphs[oid]) {
                this._suggestBrainEmoji(oid, this.labels.codes[oid] || clean, {autoApply: true, silent: true});
            }
        }
        return lastIdx;
    }

    async _setSounds(oid, sounds, order) {
        await this._edit(async (api) => {
            this._call(api.setSounds(oid, sounds, order));
            if (order === 'sequence') return 'All sounds now play chained in order on one tap.';
            return order === 'cycle' ? 'Each tap now plays the next sound.' : 'Each tap now plays one of the sounds at random.';
        });
    }

    async _moveSound(oid, sounds, fromIdx, delta, order) {
        const toIdx = fromIdx + delta;
        if (toIdx < 0 || toIdx >= sounds.length) return;
        const next = [...sounds];
        [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
        await this._setSounds(oid, next, order);
    }

    async _playAll(indices) {
        if (!indices?.length) return;
        const api = await loadEngine();
        const items = [];
        for (const i of indices) {
            const bytes = api.media(i);
            if (bytes) items.push({bytes, type: MIME[this.mediaList[i]?.ext] || 'audio/wav', key: `m${i}`});
        }
        if (items.length) await playSequence(items);
    }

    async _replace(index, wavs, transcript = '', {charId = ''} = {}) {
        await this._edit(async (api) => {
            this._call(api.replaceMedia(index, wavs[0]));
            if (this.alt) { this.alt.replaced.add(index); this.alt = {...this.alt}; }
            return `Sound ${index} replaced everywhere it is used.`;
        });
        if (charId) this._setSoundChar(index, charId);
        if (transcript && transcript.trim()) {
            const clean = transcript.trim();
            this._setSoundLabel(index, clean);
            const oid = this.sel?.oid;
            this.note = `Replaced & labeled sound #${index}: “${clean}”`;
            if (oid && this.brainEmojiEnabled && !this.glyphs[oid]) {
                this._suggestBrainEmoji(oid, this.labels.codes[oid] || clean, {autoApply: true, silent: true});
            }
        }
    }

    // ================================================================ characters & per-audio TTS =====
    _characters() {
        const list = this.labels.characters;
        return Array.isArray(list) && list.length ? list : normalizeCharacters(null, (this.sttLang || 'de').split('-')[0]);
    }

    _charById(id) {
        return this._characters().find((c) => c.id === id) || null;
    }

    _charForSound(index) {
        const id = this.labels.soundChars?.[index];
        return (id && this._charById(id)) || null;
    }

    _setSoundChar(index, charId) {
        const soundChars = {...(this.labels.soundChars || {})};
        if (charId) soundChars[index] = charId;
        else delete soundChars[index];
        this.labels = {...this.labels, soundChars};
        this._storeNames();
    }

    _setCharacters(next) {
        this.labels = {...this.labels, characters: next};
        this.dirty = true;
        this._storeNames();
    }

    _addCharacter() {
        const chars = this._characters();
        if (chars.length >= 8) return;
        const lang = chars[0]?.lang || (this.sttLang || 'de').split('-')[0];
        const created = createCharacter(chars, lang);
        this._setCharacters([...chars, created]);
        this._refreshCharVoices();
    }

    _removeCharacter(id) {
        const chars = this._characters();
        if (chars.length <= 1) return;
        const next = chars.filter((c) => c.id !== id);
        const soundChars = {...(this.labels.soundChars || {})};
        for (const [k, v] of Object.entries(soundChars)) {
            if (v === id) delete soundChars[k];
        }
        this.labels = {...this.labels, characters: next, soundChars};
        if (this.quickChar === id) this.quickChar = next[0]?.id || '';
        this.dirty = true;
        this._storeNames();
    }

    _updateCharacter(id, patch) {
        const chars = this._characters().map((c, i) => {
            if (c.id !== id) return c;
            const next = {...c, ...patch};
            if (patch.lang && patch.lang !== c.lang) {
                if (next.engine === 'phonon' && patch.lang !== 'en') next.engine = 'piper';
                next.voice = defaultVoiceFor(patch.lang, i);
            }
            if (patch.engine && patch.engine !== c.engine) {
                const key = `${patch.engine}:${next.lang}`;
                const list = this.charVoices[key] || [];
                next.voice = list[0]?.id || (patch.engine === 'piper' ? defaultVoiceFor(next.lang, i) : '');
            }
            return next;
        });
        this._setCharacters(chars);
        if (patch.lang || patch.engine) this._refreshCharVoices();
    }

    _updateCharParam(id, key, val) {
        const chars = this._characters().map((c) => c.id === id
            ? {...c, params: {...DEFAULT_TTS_PARAMS, ...c.params, [key]: Number(val)}}
            : c);
        this._setCharacters(chars);
    }

    _resetCharParams(id) {
        const chars = this._characters().map((c) => c.id === id ? {...c, params: {...DEFAULT_TTS_PARAMS}} : c);
        this._setCharacters(chars);
    }

    async _refreshCharVoices() {
        try {
            const {engineById, avail} = await loadTtsEngines();
            const map = {...this.charVoices};
            const needed = new Set();
            for (const c of this._characters()) {
                needed.add(`piper:${c.lang}`);
                if (c.lang === 'en' && avail.phonon?.ok) needed.add('phonon:en');
            }
            map.__phononOk = !!avail.phonon?.ok;
            for (const key of needed) {
                const [engId, lang] = key.split(':');
                const e = engineById(engId);
                if (e && avail[engId]?.ok) {
                    map[key] = await e.voices(lang).catch(() => []);
                }
            }
            this.charVoices = map;
        } catch { /* ignore */ }
    }

    async _downloadCharVoice(char) {
        this.charBusy = {...this.charBusy, [char.id]: true};
        this.charStatus = {...this.charStatus, [char.id]: 'Downloading voice…'};
        this.editError = '';
        try {
            const {engineById} = await loadTtsEngines();
            const e = engineById(char.engine || 'piper');
            await e.prepare((s) => { this.charStatus = {...this.charStatus, [char.id]: s}; }, {lang: char.lang, voice: char.voice});
            await this._refreshCharVoices();
            this.charStatus = {...this.charStatus, [char.id]: 'Ready ✓'};
        } catch (err) {
            this.charStatus = {...this.charStatus, [char.id]: ''};
            this.editError = `Download failed for ${char.name}: ${err.message}`;
        } finally {
            this.charBusy = {...this.charBusy, [char.id]: false};
        }
    }

    async _testCharacter(char) {
        this.charBusy = {...this.charBusy, [char.id]: true};
        this.charStatus = {...this.charStatus, [char.id]: 'Synthesizing…'};
        this.editError = '';
        try {
            const sample = char.lang === 'de'
                ? `Hallo! Ich bin ${char.name}.`
                : char.lang === 'fr' ? `Bonjour ! Je suis ${char.name}.`
                : char.lang === 'es' ? `¡Hola! Soy ${char.name}.`
                : `Hello! I am ${char.name}.`;
            const {wav} = await synthesizeCharacterWav(sample, char, {
                onStatus: (s) => { this.charStatus = {...this.charStatus, [char.id]: s}; },
            });
            await this._refreshCharVoices();
            this.charStatus = {...this.charStatus, [char.id]: ''};
            await playBytes(wav, 'audio/wav', `char-${char.id}`);
        } catch (err) {
            this.charStatus = {...this.charStatus, [char.id]: ''};
            this.editError = `Could not test ${char.name}: ${err.message}`;
        } finally {
            this.charBusy = {...this.charBusy, [char.id]: false};
        }
    }

    /** Synthesize (or re-synthesize) a single audio clip using its assigned character & per-audio text. */
    async _regenSoundTts(index) {
        const text = (this.labels.sounds[index] || '').trim();
        if (!text) {
            this.editError = `Enter text for audio #${index} first.`;
            return;
        }
        const char = this._charForSound(index) || this._characters()[0];
        this.soundBusy = {...this.soundBusy, [index]: 'Synthesizing…'};
        this.editError = '';
        try {
            const {wav} = await synthesizeCharacterWav(text, char, {
                onStatus: (s) => { this.soundBusy = {...this.soundBusy, [index]: s}; },
            });
            await this._replace(index, [wav], text, {charId: char.id});
            await this._refreshCharVoices();
            this.note = `Generated #${index} as ${char.emoji} ${char.name}.`;
        } catch (err) {
            this.editError = `TTS failed for audio #${index}: ${err.message}`;
        } finally {
            const next = {...this.soundBusy};
            delete next[index];
            this.soundBusy = next;
        }
    }

    async _onSoundTextChange(index, value) {
        const prev = (this.labels.sounds[index] || '').trim();
        const next = String(value || '').trim();
        this._setSoundLabel(index, next);
        if (this.autoTts && next && next !== prev) {
            await this._regenSoundTts(index);
        }
    }

    async _onSoundCharChange(index, charId) {
        this._setSoundChar(index, charId);
        if (this.autoTts && charId && (this.labels.sounds[index] || '').trim()) {
            await this._regenSoundTts(index);
        }
    }

    /** Quick-add a single spoken audio line to the current code using the chosen character. */
    async _quickAddTts(oid, line = 0) {
        const text = (this.quickText || '').trim();
        if (!text || !oid) return;
        const char = this._charById(this.quickChar) || this._characters()[0];
        this.dialogueBusy = true;
        this.dialogueStatus = `Generating as ${char.emoji} ${char.name}…`;
        this.editError = '';
        try {
            const {wav} = await synthesizeCharacterWav(text, char, {
                onStatus: (s) => { this.dialogueStatus = `${char.emoji} ${char.name}: ${s}`; },
            });
            const chain = this.sel?.simple ? (this.sel.simple === 'sequence' || this.quickChain) : this.seq;
            await this._addSounds(oid, line, [wav], text, {charId: char.id, chain});
            await this._refreshCharVoices();
            this.quickText = '';
            this.note = `Added audio spoken by ${char.emoji} ${char.name}.`;
        } catch (err) {
            this.editError = `TTS failed: ${err.message}`;
        } finally {
            this.dialogueBusy = false;
            this.dialogueStatus = '';
        }
    }

    /** Regenerate every audio clip in the selected code that has text using its assigned character. */
    async _regenAllForCode() {
        const sel = this.sel;
        if (!sel) return;
        const indices = [...new Set(sel.simple ? (sel.sounds || []) : sel.lines.flatMap((l) => l.playlist))]
            .filter((idx) => (this.labels.sounds[idx] || '').trim());
        if (!indices.length) {
            this.editError = 'No audios in this code have text yet.';
            return;
        }
        this.dialogueBusy = true;
        this.editError = '';
        try {
            for (let i = 0; i < indices.length; i++) {
                const idx = indices[i];
                const char = this._charForSound(idx) || this._characters()[0];
                this.dialogueStatus = `Regenerating ${i + 1}/${indices.length} (#${idx} · ${char.emoji} ${char.name})…`;
                await this._regenSoundTts(idx);
            }
            this.note = `Regenerated ${indices.length} audio${indices.length === 1 ? '' : 's'} with character voices.`;
        } finally {
            this.dialogueBusy = false;
            this.dialogueStatus = '';
        }
    }

    /** Parse a multi-character paragraph ("Character: line") and chain all generated audios on this code. */
    async _buildDialogue(oid) {
        const chars = this._characters();
        const items = parseDialogueLines(this.dialogueText, chars, this.quickChar || chars[0]?.id);
        if (!items.length) {
            this.editError = 'Enter one line per spoken audio (optionally prefixed with "CharacterName: …").';
            return;
        }
        this.dialogueBusy = true;
        this.editError = '';
        try {
            const generated = [];
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                const char = this._charById(it.charId) || chars[0];
                this.dialogueStatus = `Synthesizing ${i + 1}/${items.length} (${char.emoji} ${char.name})…`;
                const {wav} = await synthesizeCharacterWav(it.text, char, {
                    onStatus: (s) => { this.dialogueStatus = `${i + 1}/${items.length} (${char.emoji} ${char.name}): ${s}`; },
                });
                generated.push({wav, text: it.text, charId: char.id});
            }
            const existing = this.sel?.simple ? [...(this.sel.sounds || [])] : [];
            const addedIndices = [];
            await this._edit(async (api) => {
                for (const g of generated) {
                    const idx = api.addMedia(g.wav);
                    addedIndices.push(idx);
                }
                const combined = [...existing, ...addedIndices];
                if (this.sel?.simple) {
                    this._call(api.setSounds(oid, combined, combined.length > 1 ? 'sequence' : 'random'));
                } else {
                    for (const idx of addedIndices) this._call(api.addSound(oid, 0, idx, true));
                }
                return `Chained ${generated.length} spoken audio${generated.length > 1 ? 's' : ''} in order.`;
            });
            for (let i = 0; i < addedIndices.length; i++) {
                this._setSoundLabel(addedIndices[i], generated[i].text);
                this._setSoundChar(addedIndices[i], generated[i].charId);
            }
            await this._refreshCharVoices();
            this.dialogueText = '';
            this.note = `Built chained paragraph with ${generated.length} audio${generated.length > 1 ? 's' : ''}.`;
        } catch (err) {
            this.editError = `Dialogue TTS failed: ${err.message}`;
        } finally {
            this.dialogueBusy = false;
            this.dialogueStatus = '';
        }
    }

    async _applyText() {
        const text = this.renderRoot.querySelector('#scripttext').value;
        const oid = this.sel.oid;
        await this._edit(async (api) => {
            this._call(api.setScript(oid, text));
            return `Script of ${oid} replaced.`;
        });
    }

    _matches(c, f) {
        const q = f.trim().toLowerCase();
        if (!q) return true;
        return String(c.oid).includes(q) || codeName(this.labels, c).text.toLowerCase().includes(q)
            || c.media.some((m) => (this.labels.sounds[m] || '').toLowerCase().includes(q));
    }

    // ================================================================ audio input =====================
    async _filesToWavs(files) {
        const wavs = [];
        for (const f of files) {
            try { wavs.push(await toPenWav(await f.arrayBuffer())); } catch (err) { this.editError = `Cannot decode ${f.name}: ${err.message}`; }
        }
        return wavs;
    }

    _saveSttPrefs() {
        saveSttPrefs({sttEnabled: this.sttEnabled, sttLang: this.sttLang, brainEmojiEnabled: this.brainEmojiEnabled, autoTts: this.autoTts});
    }

    async _resolveBrainModel() {
        const saved = getSavedModelId();
        if (saved) {
            if (saved === 'chrome-ai') {
                const avail = await checkChromeAIAvailability().catch(() => 'unavailable');
                if (avail === 'no' || avail === 'unavailable') return null;
            }
            return saved;
        }
        const avail = await checkChromeAIAvailability().catch(() => 'unavailable');
        if (avail === 'readily' || avail === 'available') return 'chrome-ai';
        return null;
    }

    /** Prompt the configured Brain LLM with spoken/typed text to suggest (and optionally auto-apply) an emoji glyph. */
    async _suggestBrainEmoji(oid, text, {autoApply = false, silent = false} = {}) {
        const q = String(text || '').trim();
        if (!q || !oid) return;
        const modelId = await this._resolveBrainModel();
        if (!modelId) {
            if (!silent) {
                this.brainEmojis = {
                    ...this.brainEmojis,
                    [oid]: {busy: false, emojis: [], error: 'No AI brain selected yet — configure one under “AI brain settings” below.'},
                };
            }
            return;
        }
        this.brainEmojis = {...this.brainEmojis, [oid]: {busy: true, emojis: this.brainEmojis[oid]?.emojis || []}};
        try {
            const prompt = `Pick 1 to 3 single emojis that best represent this talking-sticker label (any language).\nReply ONLY with the emojis separated by spaces, no words, no explanation.\nLabel: "${q}"`;
            const reply = await brain(prompt, modelId, {temperature: 0.2, max_new_tokens: 24});
            const emojis = extractEmojis(reply);
            this.brainEmojis = {
                ...this.brainEmojis,
                [oid]: {busy: false, emojis, error: emojis.length || silent ? '' : 'Brain did not return an emoji.'},
            };
            if (autoApply && emojis.length && !this.glyphs[oid]) {
                await this._emojiGlyph(oid, {char: emojis[0], name: q});
            }
        } catch (err) {
            this.brainEmojis = {
                ...this.brainEmojis,
                [oid]: {busy: false, emojis: [], error: silent ? '' : `Brain emoji failed: ${err.message}`},
            };
        }
    }

    async _toggleRec(id, onWavs, {allowAutoLabel = false} = {}) {
        if (this.rec?.id === id) {
            const {handle, allowAutoLabel: auto} = this.rec;
            this.rec = null;
            this.recTranscript = '';
            try {
                if (auto) {
                    const {wav, transcript} = await handle.stopWithTranscript();
                    await onWavs([wav], transcript);
                } else {
                    await onWavs([await handle.stop()]);
                }
            } catch (e) { this.editError = `Recording failed: ${e.message}`; }
            return;
        }
        if (this.rec) { try { await this.rec.handle.stop(); } catch { /* ignore */ } this.rec = null; this.recTranscript = ''; }
        try {
            const transcribe = allowAutoLabel && this.sttEnabled && speechRecognitionSupported();
            const handle = await startRecording({
                transcribe,
                lang: this.sttLang,
                onTranscript: (t) => { this.recTranscript = t; },
            });
            this.rec = {id, handle, allowAutoLabel};
        } catch (e) { this.editError = `Microphone not available: ${e.message}`; }
    }

    _audioButtons(id, label, onWavs) {
        const recording = this.rec?.id === id;
        return html`
            <label><button @click=${(e) => e.currentTarget.nextElementSibling.click()}>📁 ${label}</button>
                <input type="file" multiple hidden accept=${AUDIO_ACCEPT}
                       @change=${async (e) => { const fs = [...e.target.files]; e.target.value = ''; const w = await this._filesToWavs(fs); if (w.length) await onWavs(w); }}></label>
            <button @click=${() => this._toggleRec(id, onWavs, {allowAutoLabel: true})}>${recording ? '■ Stop' : '● Record'}</button>
            <button title="Make the sound from text" @click=${() => this._openTts(onWavs)}>🗣 Say it</button>
            ${recording && this.recTranscript ? html`<span class="pill" style="color:var(--accent)">🎙 “${this.recTranscript}”</span>` : nothing}`;
    }

    /** Open the shared text-to-speech element in a dialog for a specific audio or new sound. */
    async _openTts(onWavs, {text = '', char = null} = {}) {
        try { await loadTts(); } catch (e) { this.editError = `Text to speech could not be loaded: ${e.message}`; return; }
        const chosen = char || this._charById(this.quickChar) || this._characters()[0];
        this.tts = {
            onWavs,
            text: text || '',
            lang: chosen?.lang || (this.sttLang || 'de').split('-')[0],
            engine: chosen?.engine || 'piper',
            voice: chosen?.voice || '',
            params: chosen?.params || null,
            charId: chosen?.id || '',
        };
    }

    async _ttsSaved(e) {
        const {onWavs, charId} = this.tts;
        this.tts = null;
        try {
            const wav = await toPenWav(e.detail.wav.buffer.slice(e.detail.wav.byteOffset, e.detail.wav.byteOffset + e.detail.wav.byteLength));
            await onWavs([wav], e.detail.text || '', {charId});
        } catch (err) { this.editError = `Could not use the spoken sound: ${err.message}`; }
    }

    _ttsDialog() {
        if (!this.tts) return nothing;
        return html`<div style="position:fixed;inset:0;background:#000a;display:flex;align-items:center;justify-content:center;z-index:50;padding:16px"
                         @click=${(e) => { if (e.target === e.currentTarget) this.tts = null; }}>
            <div style="max-width:620px;width:100%;max-height:90vh;overflow:auto;border-radius:12px">
                <tc-tts embedded .text=${this.tts.text} .lang=${this.tts.lang} .engine=${this.tts.engine} .voice=${this.tts.voice} .params=${this.tts.params}
                        @tts-save=${(e) => this._ttsSaved(e)} @tts-close=${() => { this.tts = null; }}></tc-tts>
            </div></div>`;
    }

    async _play(index) {
        const api = await loadEngine();
        const bytes = api.media(index);
        if (!bytes) return;
        this.playing = index;
        try { await playBytes(bytes, MIME[this.mediaList[index]?.ext] || 'audio/wav', `m${index}`); } catch (e) { this.error = `Cannot play: ${e.message}`; }
    }

    connectedCallback() {
        super.connectedCallback();
        // Draw a progress stripe on every button of the sound that is playing (set straight on the DOM: no re-render per frame).
        this._unPlayback = onPlayback((v) => {
            const root = this.renderRoot;
            if (this._lastKey && (!v || v.key !== this._lastKey)) {
                root.querySelectorAll(`[data-pk="${this._lastKey}"]`).forEach((el) => { el.style.removeProperty('--p'); el.removeAttribute('data-on'); });
                this._lastKey = null;
            }
            if (v?.key) {
                root.querySelectorAll(`[data-pk="${v.key}"]`).forEach((el) => { el.style.setProperty('--p', v.p); el.setAttribute('data-on', ''); });
                this._lastKey = v.key;
            }
        });
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unPlayback?.();
        stopPlayback();
    }

    /** Cut the start/end of a sound: opens the trim dialog on a copy; Apply replaces the sound everywhere it is used. */
    async _openTrim(index) {
        const api = await loadEngine();
        const bytes = api.media(index);
        if (!bytes) return;
        stopPlayback();
        this.trim = {index, bytes: new Uint8Array(bytes)};
    }

    async _trimApplied(e) {
        const index = this.trim.index;
        this.trim = null;
        await this._replace(index, [e.detail.wav]);
    }

    _trimDialog() {
        if (!this.trim) return nothing;
        return html`<div style="position:fixed;inset:0;background:#000a;display:flex;align-items:center;justify-content:center;z-index:50;padding:16px"
                         @click=${(e) => { if (e.target === e.currentTarget) this.trim = null; }}>
            <div style="max-width:620px;width:100%;max-height:90vh;overflow:auto;border-radius:12px">
                <tc-dotspeak-trim .bytes=${this.trim.bytes} .title=${`sound #${this.trim.index}${this.labels.sounds[this.trim.index] ? ` “${this.labels.sounds[this.trim.index]}”` : ''}`}
                    @trim-apply=${(e) => this._trimApplied(e)} @trim-close=${() => { this.trim = null; }}></tc-dotspeak-trim>
            </div></div>`;
    }

    async _playOriginal(index) {
        const b = window.dotspeak.mediaOriginal(index);
        if (!b) return;
        const type = b[0] === 0x4f ? MIME.ogg : b[0] === 0x49 ? MIME.mp3 : MIME.wav;
        try { await playBytes(b, type, `o${index}`); } catch (e) { this.error = `Cannot play the original: ${e.message}`; }
    }

    /** "1.2 s · 13 KiB": length and size of a sound, a good marker for telling codes apart. */
    _soundInfo(index) {
        const m = this.mediaList[index];
        if (!m) return '';
        const parts = [];
        if (m.secs > 0) parts.push(`${m.secs < 10 ? m.secs.toFixed(1) : Math.round(m.secs)} s`);
        parts.push(m.size >= 10240 ? `${Math.round(m.size / 1024)} KiB` : `${(m.size / 1024).toFixed(1)} KiB`);
        return parts.join(' · ');
    }

    _listen(c) {
        if (!c.media.length) return;
        if (c.simple === 'sequence' && c.media.length > 1) this._playAll(c.media);
        else this._play(c.media[0]);
    }
    _usage(index) { return this.codes.filter((c) => c.media.includes(index)).length; }

    // ================================================================ outputs =========================
    _producible() { return this.codes.filter((c) => c.media.length > 0).length; }

    async _saveGme() {
        this.editError = '';
        if (!this.codes.length || !this._producible()) {
            this.editError = 'Add at least one code with a sound before you download the book.';
            return;
        }
        const api = await loadEngine();
        const b = api.save();
        if (b.error) { this.editError = b.error; return; }
        // the book's identity (product id, codes) may have changed: remember names and glyphs under the new one too
        const key = bookKey(this.productId, this.codes.map((c) => c.oid));
        saveLabels(key, this.labels);
        copyGlyphs(this.labelKey, key);
        const tag = this.alt ? `-${slug(this.altLabel, 'alternate')}` : '';
        download(b, `${slug(this.fileName, 'book')}${tag}.gme`, 'application/octet-stream');
    }

    async _zip() {
        const api = await loadEngine();
        api.setGlyphs(Object.fromEntries(Object.entries(this.glyphs).map(([oid, g]) => [oid, g.png]))); // pictures travel in the project
        const z = api.zip();
        if (z.error) { this.editError = z.error; return; }
        download(z, `${slug(this.fileName, 'book')}.zip`, 'application/zip');
    }

    _printable() {
        return this.codes.filter((c) => this.labels.codes[c.oid] || this.glyphs[c.oid]);
    }

    async _printStickers() {
        this.editError = '';
        const list = this._printable();
        if (!list.length) { this.editError = 'Give at least one code a name or a glyph; those are the stickers that get printed.'; return; }
        this.status = 'Preparing the sticker sheet…';
        await new Promise((r) => setTimeout(r, 30));
        try {
            const api = await loadEngine();
            const items = list.map((c) => ({code: c.oid, label: codeName(this.labels, c).text, art: this.glyphs[c.oid]?.png}));
            const r = api.stickerSheet(engineOpts(this.s), this.productId, items);
            if (r.error) throw new Error(r.error);
            this.sheet?.urls.forEach((u) => URL.revokeObjectURL(u));
            this.sheet = {pdf: r.pdf, count: r.stickers, urls: r.pages.map((p) => URL.createObjectURL(new Blob([p], {type: 'image/png'})))};
            download(r.pdf, `${slug(this.fileName, 'book')}-stickers.pdf`, 'application/pdf');
        } catch (e) {
            this.editError = e.message;
        } finally {
            this.status = '';
        }
    }

    // ================================================================ print settings and preview ======
    _set(key, value) {
        const nextVal = key === 'maxBlack' ? clampMaxBlack(value) : value;
        let next = {...this.s, [key]: nextVal};
        if (key === 'dpi') next = {...next, px: nextVal <= 300 ? 1 : 2};
        this.s = next;
        if (CALIBRATED_KEYS.has(key)) {
            this._appliedPatch = null;
            this._calNotice = '';
        }
        saveState(this.s, this._appliedPatch);
        this._schedulePreview();
    }

    _resetSettings() {
        this.s = {...DEFAULTS};
        this._appliedPatch = null;
        this._calInput = '';
        this._calNotice = '';
        saveState(this.s, null);
        this._schedulePreview();
    }

    _schedulePreview() {
        clearTimeout(this._pvTimer);
        this._pvTimer = setTimeout(() => this._renderPreview(), 150);
    }

    _glyphForPreview() {
        const g = (this.sel && this.glyphs[this.sel.oid]) || Object.values(this.glyphs)[0];
        return g;
    }

    async _renderPreview() {
        const g = this._glyphForPreview();
        if (!g) { this.preview = null; return; }
        try {
            const api = await loadEngine();
            const r = api.oid(1001, {...engineOpts(this.s), wmm: this.s.sizeMM, hmm: this.s.sizeMM}, g.png);
            if (r.error) throw new Error(r.error);
            if (this.preview?.url) URL.revokeObjectURL(this.preview.url);
            this.preview = {url: URL.createObjectURL(new Blob([r.png], {type: 'image/png'})), ink: r.ink, w: r.width};
        } catch (e) {
            this.editError = e.message;
        }
    }

    _findPatch(num) {
        if (!this._calSheet?.variants || num == null || Number.isNaN(num)) return null;
        return this._calSheet.variants.find((v) => v.index === num) || null;
    }

    _describePatch(v) {
        if (!v) return '';
        const maxPatch = this._calSheet?.variants ? this._calSheet.variants.filter((x) => !x.start).length : 42;
        const maxCol = (this._calSheet?.maxBlacks?.length || 6) + 1;
        if (v.start) return `START (product code) — tap once first; pick a patch from #1–#${maxPatch} to calibrate.`;
        if (v.plain) return `Row ${v.row}, Col ${v.col} — Plain OID code (0% artwork black). Good for code-only stickers; pick Columns 2–${maxCol} to calibrate pictures.`;
        const mode = MODE_LABELS[v.mode] || v.mode;
        const extras = [
            `Max black ${v.maxBlack}%`,
            `Contrast ${v.contrast.toFixed(1)}`,
            `Artwork dot ${v.cell} px`,
            `Keep-out ${v.keepout} px`,
        ];
        if (v.candidates) extras.push('Guard unused dot spots');
        return `Row ${v.row}, Col ${v.col} — ${mode} · ${extras.join(' · ')}`;
    }

    _applyPatchNumber(num) {
        const v = this._findPatch(num);
        if (!v || v.start) return;
        const next = {...this.s};
        if (v.plain) {
            next.maxBlack = 0;
        } else {
            next.mode = v.mode;
            next.maxBlack = clampMaxBlack(v.maxBlack);
            next.contrast = v.contrast;
            next.cell = v.cell;
            next.keepout = v.keepout;
            next.candidates = !!v.candidates;
        }
        this.s = next;
        this._appliedPatch = v.index;
        this._calInput = String(v.index);
        this._calNotice = v.plain
            ? `Applied patch #${v.index} (plain code, 0% artwork ink). Saved in this browser.`
            : `Applied patch #${v.index} to Print settings (${MODE_LABELS[v.mode] || v.mode}, max ${v.maxBlack}% black, contrast ${v.contrast.toFixed(1)}). Saved in this browser.`;
        saveState(this.s, this._appliedPatch);
        this._schedulePreview();
    }

    _onApplyPatch(e) {
        e?.preventDefault();
        const n = parsePatchInput(this._calInput);
        if (n == null || Number.isNaN(n)) return;
        this._applyPatchNumber(n);
    }

    _digitVoiceChar() {
        const lang = this._calTtsLang || (this.sttLang || 'de').split('-')[0];
        const match = this.info ? this._characters().find((c) => c.lang === lang) : null;
        return match || null;
    }

    async _autoTtsDigits() {
        const lang = this._calTtsLang || (this.sttLang || 'de').split('-')[0];
        const char = this._digitVoiceChar();
        return synthesizeDigits(char, {
            lang,
            onProgress: (done, total, msg) => {
                this._calTtsStatus = `${msg} (${done}/${total})`;
            },
        });
    }

    async _calibrate() {
        this.status = 'Generating calibration sheet…';
        this.error = '';
        this._calTtsBusy = true;
        await new Promise((r) => setTimeout(r, 30));
        try {
            const api = await loadEngine();
            const art = this._calUseGlyph ? this._glyphForPreview()?.png : undefined;
            let digits = undefined;
            if (this._calSpoken) {
                digits = await this._autoTtsDigits();
            }
            this._calTtsStatus = 'Building calibration PDF & .gme…';
            const r = api.oidSheet({dpi: this.s.dpi, px: this.s.px, cellMM: 20, productId: this.productId || 920}, art, digits);
            if (r.error) throw new Error(r.error);
            download(r.pdf, 'dotspeak-calibration.pdf', 'application/pdf');
            setTimeout(() => download(r.gme, 'dotspeak-calibration.gme', 'application/octet-stream'), 400);
            this.calibration = r.legend;
            if (r.variants && !this._calSheet) {
                this._calSheet = api.oidSheetVariants?.({productId: this.productId || 920}) || {variants: r.variants};
            }
            this._calTtsStatus = this._calSpoken ? 'Calibration sheet & talking .gme downloaded ✓' : '';
        } catch (e) {
            this.error = e.message;
            this._calTtsStatus = '';
        } finally {
            this.status = '';
            this._calTtsBusy = false;
        }
    }

    async _autoTtsReaderDigits() {
        this.error = '';
        this._calTtsBusy = true;
        try {
            const wavs = await this._autoTtsDigits();
            this.reader = {...this.reader, voice: true, digits: wavs};
            this._calTtsStatus = 'Generated spoken digits 0–9 ✓';
        } catch (e) {
            this.error = `Auto TTS for digits failed: ${e.message}`;
            this._calTtsStatus = '';
        } finally {
            this._calTtsBusy = false;
        }
    }

    // ================================================================ picture book preview ============
    _pbSelectBook(bookId) {
        this.labels = {...this.labels, pbBookId: bookId || ''};
        this.dirty = true;
        this._storeNames();
    }

    _pbLink(elementId, oid) {
        const pbLinks = {...(this.labels.pbLinks || {})};
        if (oid) pbLinks[elementId] = +oid;
        else delete pbLinks[elementId];
        this.labels = {...this.labels, pbLinks};
        this.dirty = true;
        this._storeNames();
    }

    async _pbTap(oid) {
        this._pbActiveOid = oid;
        this.penCode = String(oid);
        await this._tap(oid);
        setTimeout(() => { if (this._pbActiveOid === oid) this._pbActiveOid = 0; }, 1600);
    }

    async _dataUrlToPngGlyph(src, name) {
        const img = new Image();
        img.src = src;
        await img.decode();
        const sz = 256;
        const c = document.createElement('canvas');
        c.width = sz; c.height = sz;
        const ctx = c.getContext('2d');
        const scale = Math.min(sz / img.naturalWidth, sz / img.naturalHeight);
        const w = img.naturalWidth * scale;
        const h = img.naturalHeight * scale;
        ctx.drawImage(img, (sz - w) / 2, (sz - h) / 2, w, h);
        const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
        const png = new Uint8Array(await blob.arrayBuffer());
        return {png, preview: c.toDataURL('image/png'), name};
    }

    async _pbCreateCodeFromElement(element, pb, {select = true} = {}) {
        const oid = this._nextFreeOid();
        const title = labelOf(element);
        await this._edit(async (api) => {
            this._call(api.newCode(oid));
            return `Created code ${oid} for “${title}”.`;
        });
        this._setName(oid, title);
        this._pbLink(element.id, oid);

        // Copy visual glyph (emoji or image) onto the Dotspeak code
        try {
            if (element.type === 'emoji' && element.char) {
                await this._emojiGlyph(oid, {char: element.char, name: title});
            } else if (element.type === 'image' && pb?.assets?.[element.asset]?.src) {
                const glyph = await this._dataUrlToPngGlyph(pb.assets[element.asset].src, title);
                this._setGlyph(oid, glyph);
            }
        } catch { /* non-fatal */ }

        // Import recorded WAV or synthesize narration text via character TTS
        const narr = element.narr || {};
        const snd = narr.sound ? pb?.sounds?.[narr.sound] : null;
        if (snd?.src) {
            try {
                const buf = await (await fetch(snd.src)).arrayBuffer();
                const wav = await toPenWav(buf);
                await this._addSounds(oid, 0, [wav], narr.text || title, {chain: true});
            } catch (err) {
                this.editError = `Could not import recording for “${title}”: ${err.message}`;
            }
        } else if (narr.text?.trim()) {
            const chars = this._characters();
            const targetLang = (narr.lang || '').split('-')[0].toLowerCase();
            const char = (targetLang && chars.find((c) => c.lang === targetLang)) || chars[0];
            try {
                const {wav} = await synthesizeCharacterWav(narr.text.trim(), char, {
                    onStatus: (s) => { this._pbStatus = `${title}: ${s}`; },
                });
                await this._addSounds(oid, 0, [wav], narr.text.trim(), {charId: char.id, chain: true});
            } catch (err) {
                this.editError = `TTS failed for “${title}”: ${err.message}`;
            }
        }
        if (select) this._selectCode(oid);
        return oid;
    }

    async _pbSyncAll(pb) {
        if (!pb?.pages?.length) return;
        const links = this.labels.pbLinks || {};
        const todo = [];
        for (const p of pb.pages) {
            for (const it of p.items) {
                if (!links[it.id] && hasNarration(it)) todo.push(it);
            }
        }
        if (!todo.length) return;
        this._pbBusy = true;
        this.editError = '';
        try {
            for (let i = 0; i < todo.length; i++) {
                this._pbStatus = `Importing ${i + 1}/${todo.length}: ${labelOf(todo[i])}…`;
                await this._pbCreateCodeFromElement(todo[i], pb, {select: i === todo.length - 1});
            }
            this.note = `Imported & linked ${todo.length} narrated element${todo.length > 1 ? 's' : ''} from “${pb.title}”.`;
        } finally {
            this._pbBusy = false;
            this._pbStatus = '';
        }
    }

    _pictureBookCard() {
        const linked = Object.keys(this.labels.pbLinks || {}).length;
        return html`
            <details class="card" ?open=${!!this.labels.pbBookId}>
                <summary style="margin:0">
                    <b>📖 Picture book preview</b> — illustrate pages &amp; tap pictures like a virtual pen
                    ${linked ? html` <span class="badge">${linked} linked</span>` : nothing}
                </summary>
                <div style="margin-top:10px">
                    <tc-dotspeak-picture-preview
                        .bookId=${this.labels.pbBookId || ''}
                        .links=${this.labels.pbLinks || {}}
                        .codes=${this.codes}
                        .labels=${this.labels}
                        .selectedOid=${this.sel?.oid || 0}
                        .activeOid=${this._pbActiveOid}
                        .busy=${this._pbBusy}
                        @pb-select-book=${(e) => this._pbSelectBook(e.detail.bookId)}
                        @pb-link=${(e) => this._pbLink(e.detail.elementId, e.detail.oid)}
                        @pb-tap=${(e) => this._pbTap(e.detail.oid)}
                        @pb-create-code=${async (e) => {
                            this._pbBusy = true;
                            try { await this._pbCreateCodeFromElement(e.detail.element, e.detail.book); }
                            finally { this._pbBusy = false; this._pbStatus = ''; }
                        }}
                        @pb-sync-all=${(e) => this._pbSyncAll(e.detail.book)}
                    ></tc-dotspeak-picture-preview>
                    ${this._pbStatus ? html`<div class="status" style="margin-top:8px;color:var(--accent)">⏳ ${this._pbStatus}</div>` : nothing}
                </div>
            </details>`;
    }

    async _downloadCode(kind) {
        try {
            const api = await loadEngine();
            const art = this.codeTool.art ? this._glyphForPreview()?.png : undefined;
            const r = api.oid(this.codeTool.code, {...engineOpts(this.s), wmm: this.codeTool.mm, hmm: this.codeTool.mm}, art);
            if (r.error) throw new Error(r.error);
            if (kind === 'pdf') download(r.pdf, `oid-${this.codeTool.code}.pdf`, 'application/pdf');
            else download(r.png, `oid-${this.codeTool.code}.png`, 'image/png');
            this.error = '';
        } catch (e) {
            this.error = e.message;
        }
    }

    // ================================================================ player ==========================
    async _powerOn(play = true) {
        const api = await loadEngine();
        const r = api.penPowerOn();
        if (r.error) { this.error = r.error; return; }
        clearInterval(this._timer);
        this.penState = {regs: r.regs, timerMs: r.timerMs};
        this.penCoverage = r.coverage;
        this.penLog = play ? [{title: 'Power on — registers reset', events: r.events}] : [];
        if (play) await this._speak(r.events);
    }

    async _tap(oid) {
        if (!Number.isInteger(oid) || oid < 0 || oid > 65535) return;
        const api = await loadEngine();
        const r = api.penTap(oid);
        if (r.error) { this.error = r.error; return; }
        this.penState = {regs: r.regs, timerMs: r.timerMs};
        const nm = this._name(oid);
        this.penLog = [{title: `Tapped ${oid}${nm ? ` — ${nm}` : ''}`, executed: r.matched ? r.executed : '', events: r.events}, ...this.penLog].slice(0, 30);
        this._armTimer(r.timerMs);
        await this._speak(r.events);
    }

    _armTimer(ms) {
        clearInterval(this._timer);
        if (!ms) return;
        this._timer = setInterval(async () => {
            const r = window.dotspeak.penTimer();
            this.penState = {regs: r.regs, timerMs: r.timerMs};
            this.penLog = [{title: 'Timer fired', executed: r.matched ? r.executed : '', events: r.events}, ...this.penLog].slice(0, 30);
            if (!r.timerMs) clearInterval(this._timer);
            await this._speak(r.events);
        }, ms);
    }

    async _speak(events) {
        const api = window.dotspeak;
        const items = [];
        for (const e of events) {
            if (e.kind !== 'play') continue;
            for (const i of e.media) {
                const bytes = api.media(i);
                if (bytes) items.push({bytes, type: MIME[this.mediaList[i]?.ext] || 'audio/wav', key: `m${i}`});
            }
        }
        if (items.length) await playSequence(items);
        else stopPlayback();
    }

    // ================================================================ mini book =======================
    /** Pages of the mini book: codes with a name or glyph, on the page you chose, the rest filling pages in order. */
    _miniPlan() {
        const per = this.mini.cols * this.mini.rows;
        const pages = new Map();
        const auto = [];
        for (const c of this._printable()) {
            const n = this.labels.pages[c.oid];
            if (n > 0) pages.set(n, [...(pages.get(n) || []), c]); else auto.push(c);
        }
        let n = 1;
        for (const c of auto) {
            while ((pages.get(n) || []).length >= per) n++;
            pages.set(n, [...(pages.get(n) || []), c]);
        }
        return [...pages.entries()].sort((a, b) => a[0] - b[0]).map(([number, codes]) => ({number, codes, overflow: codes.length > per}));
    }

    _movePage(c, delta) {
        const cur = this._miniPlan().find((p) => p.codes.some((x) => x.oid === c.oid))?.number || 1;
        const pages = {...this.labels.pages, [c.oid]: Math.max(1, cur + delta)};
        this.labels = {...this.labels, pages};
        this._storeNames();
    }

    _pageTitle(n, text) {
        const pageTitles = {...this.labels.pageTitles};
        if (text.trim()) pageTitles[n] = text.trim(); else delete pageTitles[n];
        this.labels = {...this.labels, pageTitles};
        this._storeNames();
    }

    _togglePage(n, on) {
        const off = new Set(this.mini.off);
        if (on) off.delete(n); else off.add(n);
        this.mini = {...this.mini, off};
    }

    _setMini(key, value) { this.mini = {...this.mini, [key]: value, sheets: null}; }

    async _printMini() {
        this.editError = '';
        const plan = this._miniPlan().filter((p) => !this.mini.off.has(p.number));
        if (!plan.length) { this.editError = 'Select at least one page to print (give codes a name or glyph first).'; return; }
        if (plan.some((p) => p.overflow)) { this.editError = 'A page has more codes than fit; move some to another page with ◂ ▸.'; return; }
        this.status = 'Preparing the mini book…';
        await new Promise((r) => setTimeout(r, 30));
        try {
            const api = await loadEngine();
            const o = {...engineOpts(this.s), cols: this.mini.cols, rows: this.mini.rows};
            const lay = api.miniLayout(o);
            if (lay.error) throw new Error(lay.error);
            const pages = [];
            for (const p of plan) {
                const title = this.labels.pageTitles[p.number] || `${this.fileName} · ${p.number}`;
                const cells = [];
                for (const c of p.codes) {
                    const g = this.glyphs[c.oid];
                    const name = codeName(this.labels, c).text;
                    cells.push({
                        code: c.oid,
                        art: this.mini.art ? g?.png : undefined,
                        caption: await textPng(`${g?.char ? `${g.char} ` : ''}${name || c.oid}`, lay.capW, lay.capH, {maxLines: 2}),
                    });
                }
                pages.push({number: p.number, title: await textPng(title, lay.titleW, lay.titleH, {align: 'left', maxLines: 1}), cells});
            }
            const r = api.miniBook(o, this.productId, pages);
            if (r.error) throw new Error(r.error);
            this.mini.sheets?.urls.forEach((u) => URL.revokeObjectURL(u));
            this.mini = {...this.mini, layout: lay, sheets: {pdf: r.pdf, count: r.sheets, pages: pages.length, urls: r.pages.map((x) => URL.createObjectURL(new Blob([x], {type: 'image/png'})))}};
            download(r.pdf, `${slug(this.fileName, 'book')}-minibook.pdf`, 'application/pdf');
        } catch (e) {
            this.editError = e.message;
        } finally {
            this.status = '';
        }
    }

    _miniCard() {
        const plan = this._miniPlan();
        const m = this.mini;
        const per = m.cols * m.rows;
        const chosen = plan.filter((p) => !m.off.has(p.number));
        return html`
            <details class="card">
                <summary style="margin:0"><b>Mini book</b> — pages to take along, a quarter of A4 each, four to a sheet</summary>
                <p class="sub" style="margin-top:10px">For trips with just the pen: print small pages with a grid of codes, each with its picture, its emoji and name, and a START code on every page.
                    Codes with a name or glyph are placed in order, ${per} per page; use ◂ ▸ to move one to another page. Then pick <b>which pages</b> to print.
                    There is no page artwork: draw or glue your own pictures around the codes if you like.</p>
                <div class="row">
                    <label class="chk">Cells per page
                        <select @change=${(e) => { const [c, r] = e.target.value.split('x').map(Number); this._setMini('cols', c); this.mini = {...this.mini, rows: r, sheets: null}; }}>
                            ${[[2, 3], [2, 2], [1, 3], [1, 2]].map(([c, r]) => html`<option value="${c}x${r}" ?selected=${m.cols === c && m.rows === r}>${c} × ${r}${c * r === 6 ? ' (default)' : ''}</option>`)}
                        </select></label>
                    <label class="chk"><input type="checkbox" .checked=${m.art} @change=${(e) => this._setMini('art', e.target.checked)}> picture under each code</label>
                    <span class="status">${plan.length} page${plan.length === 1 ? '' : 's'}</span>
                </div>
                ${plan.map((p) => html`
                    <div class="line" style="margin-top:10px">
                        <div class="row">
                            <label class="chk"><input type="checkbox" .checked=${!m.off.has(p.number)} @change=${(e) => this._togglePage(p.number, e.target.checked)}> print</label>
                            <b>Page ${p.number}</b>
                            <input style="flex:1; min-width:140px" placeholder="Title (default: ${this.fileName} · ${p.number})" .value=${this.labels.pageTitles[p.number] || ''}
                                   @change=${(e) => this._pageTitle(p.number, e.target.value)}>
                            ${p.overflow ? html`<span class="error">too many codes for one page</span>` : nothing}
                        </div>
                        <div class="chips" style="margin-top:8px">
                            ${p.codes.map((c) => { const g = this.glyphs[c.oid]; return html`<span class="snd">
                                <button title="Move to the previous page" @click=${() => this._movePage(c, -1)}>◂</button>
                                <button style="padding:3px 8px" @click=${() => this._selectCode(c.oid)}>${g?.char || ''} ${c.oid} ${codeName(this.labels, c).text}</button>
                                <button title="Move to the next page" @click=${() => this._movePage(c, 1)}>▸</button></span>`; })}
                        </div>
                    </div>`)}
                ${!plan.length ? html`<p class="sub" style="margin-top:10px">Nothing to print yet: give some codes a name or a glyph.</p>` : nothing}
                <div class="bar">
                    <button class="primary" ?disabled=${!chosen.length} @click=${() => this._printMini()}>🖨 Print ${chosen.length} page${chosen.length === 1 ? '' : 's'} (${Math.ceil(chosen.length / 4)} sheet${chosen.length > 4 ? 's' : ''}, 4 per A4)</button>
                    <button @click=${() => { this.mini = {...this.mini, off: new Set()}; }}>all pages</button>
                    <button @click=${() => { this.mini = {...this.mini, off: new Set(plan.map((p) => p.number))}; }}>no pages</button>
                    ${m.layout ? html`<span class="status">code patches are ${m.layout.patchMM.toFixed(0)} mm wide</span>` : nothing}
                </div>
                ${m.sheets ? html`
                    <p class="sub" style="margin-top:12px">${m.sheets.pages} page${m.sheets.pages === 1 ? '' : 's'} on ${m.sheets.count} sheet${m.sheets.count === 1 ? '' : 's'}.
                        Print at <b>100 % / actual size</b>, cut along the lines.
                        <button style="margin-left:8px" @click=${() => download(m.sheets.pdf, `${slug(this.fileName, 'book')}-minibook.pdf`, 'application/pdf')}>⬇ PDF again</button></p>
                    <div class="pages">${m.sheets.urls.map((u) => html`<img src=${u} alt="mini book sheet">`)}</div>` : nothing}
            </details>`;
    }

    // ================================================================ alternate version ===============
    async _makeAlt() {
        const id = +this.altId;
        await this._edit(async (api) => {
            this._call(api.alternate(id, this.altSilent));
            this.alt = {id, silent: this.altSilent, replaced: new Set(), label: this.altLabel};
            this.productId = id;
            return `This copy now answers to product id ${id}. ${this.altSilent ? 'Every sound is silent until you record it.' : 'It still has the original sounds; replace the ones you want.'}`;
        });
    }

    async _activationSheet() {
        try {
            const api = await loadEngine();
            const r = api.activationSheet(this.s, this.alt.id, this.altLabel.trim() || 'alternate', 6);
            if (r.error) throw new Error(r.error);
            download(r.pdf, `start-${slug(this.altLabel, 'alternate')}-${this.alt.id}.pdf`, 'application/pdf');
        } catch (e) {
            this.editError = e.message;
        }
    }

    _usedSounds() { return [...new Set(this.codes.flatMap((c) => c.media))].sort((a, b) => a - b); }

    _nextToRecord() {
        for (const c of [...this.codes].sort((a, b) => a.oid - b.oid)) {
            const next = c.media.find((m) => !this.alt.replaced.has(m));
            if (next === undefined) continue;
            this._selectCode(c.oid);
            this.focusSound = next;
            const said = this.labels.sounds[next];
            this.note = `Record sound #${next} of code ${c.oid}${this._name(c.oid) ? ` (${this._name(c.oid)})` : ''}${said ? ` — the original says: “${said}”` : ''}.`;
            this.renderRoot.querySelector('.edit')?.scrollIntoView({behavior: 'smooth', block: 'center'});
            return;
        }
        this.note = 'Every sound of every code has been recorded.';
        this.focusSound = -1;
    }

    // ================================================================ rendering =======================
    _drop(e) { e.preventDefault(); this.over = false; this._openFile(e.dataTransfer.files[0]); }

    _start() {
        return html`
            ${!this.engineReady && !this.error ? html`<p class="status">Loading the engine… (about 1.6 MB compressed, your browser keeps it for next time)</p>` : nothing}
            <div class="start">
                <div class="card">
                    <h2>Make a new book</h2>
                    <p class="sub">Start from nothing: add a code for every sticker, give it a glyph, a name and its sounds, then print the stickers and copy the book to the pen.</p>
                    <div class="row">
                        <label class="chk">Product id <input type="number" min="1" max="999" style="width:80px" .value=${this.newId} @input=${(e) => { this.newId = e.target.value; }}></label>
                        <button class="primary" @click=${() => this._newBook()}>＋ New book</button>
                    </div>
                    ${KNOWN_PRODUCT_IDS[+this.newId] ? html`<p class="warn" style="margin-top:10px">Product id ${this.newId} belongs to the official book “${KNOWN_PRODUCT_IDS[+this.newId]}”. 900–950 is suggested for your own books.</p>` : nothing}
                </div>
                <div class="card">
                    <h2>Open a book</h2>
                    <p class="sub">A .gme from the pen or Ravensburger's archive, or a project .zip you saved here. Look inside, change it, add sounds, try it. Nothing leaves your browser.</p>
                    <label class="drop ${this.over ? 'over' : ''}" @dragover=${(e) => { e.preventDefault(); this.over = true; }} @dragleave=${() => { this.over = false; }} @drop=${(e) => this._drop(e)}>
                        Drop a <b>.gme</b> or project <b>.zip</b> here, or click to choose
                        <input type="file" accept=".gme,.zip" hidden @change=${(e) => this._openFile(e.target.files[0])}>
                    </label>
                </div>
            </div>`;
    }

    _field(label, key, attrs = {}) {
        return html`<label class="f">${label}
            <input type="number" .value=${String(this.s[key])} min=${attrs.min ?? nothing} max=${attrs.max ?? nothing} step=${attrs.step ?? nothing}
                   @input=${(e) => this._set(key, +e.target.value)}></label>`;
    }

    _select(label, key, options) {
        return html`<label class="f">${label}
            <select @change=${(e) => this._set(key, isNaN(+e.target.value) ? e.target.value : +e.target.value)}>
                ${options.map(([v, t]) => html`<option value=${v} ?selected=${String(this.s[key]) === String(v)}>${t}</option>`)}
            </select></label>`;
    }

    _bar() {
        const n = this._printable().length;
        const s = this.s;
        const summaryMeta = `${s.dpi} dpi · ${MODE_LABELS[s.mode] || s.mode} · max ${s.maxBlack}% black · contrast ${Number(s.contrast).toFixed(1)}`
            + (this._appliedPatch ? ` · patch #${this._appliedPatch}` : '');
        return html`
            <div class="card">
                <div class="row">
                    <input class="title" .value=${this.fileName} title="Name of the book (used for the file names)" @change=${(e) => { this.fileName = e.target.value; }}>
                    <span class="pill">product id ${this.productId}</span>
                    ${this.dirty ? html`<span class="pill" style="color:var(--accent)">modified</span>` : nothing}
                    <span style="flex:1"></span>
                    <button @click=${() => this._close()}>⟵ New / open another</button>
                </div>
                <div class="bar">
                    <button class="primary" @click=${() => this._printStickers()} title="A PDF with the start sticker and one sticker for every code that has a name or a glyph">🖨 Print stickers (${n + 1})</button>
                    <button @click=${() => this._saveGme()}>⬇ Download .gme</button>
                    <button @click=${() => this._zip()}>⬇ Project (.zip)</button>
                    <button @click=${() => this.renderRoot.querySelector('#player')?.scrollIntoView({behavior: 'smooth'})}>▶ Try it without a pen</button>
                    <span class="status">${this.status}</span>
                </div>
                ${this.error ? html`<p class="error">${this.error}</p>` : nothing}
                <label class="chk" style="margin-top:8px" title="Adds the names and the mini book layout to the .gme as one extra sound that no script plays. Not tried on a pen; the project .zip always keeps them safely.">
                    <input type="checkbox" .checked=${this.labels.embed} @change=${(e) => { this.labels = {...this.labels, embed: e.target.checked}; this._storeNames(); }}>
                    remember names inside the .gme <span class="auto">(untested on a pen)</span></label>
                <details>
                    <summary>Print settings (${summaryMeta})</summary>
                    <div class="settings">
                        ${this._select('Printer dpi', 'dpi', [[300, '300'], [600, '600'], [1200, '1200']])}
                        ${this._field('Code dot size (px)', 'px', {min: 1, max: 6})}
                        ${this._select('Shape', 'shape', [['circle', 'Circle'], ['square', 'Square']])}
                        ${this._field('Size (mm)', 'sizeMM', {min: 12, max: 80})}
                        ${this._select('Page', 'page', [['a4', 'A4'], ['letter', 'Letter']])}
                        ${this._select('Dither', 'mode', [['fs', 'Floyd–Steinberg'], ['atkinson', 'Atkinson'], ['bayer', 'Bayer 4×4'], ['thr', 'Threshold']])}
                        ${this._field('Max black (%, <= 70)', 'maxBlack', {min: 0, max: 70, step: 1})}
                        ${this._field('Artwork dot size (px)', 'cell', {min: 1, max: 8})}
                        ${this._field('Keep-out (px)', 'keepout', {min: 0, max: 4})}
                        ${this._field('Contrast (towards gray)', 'contrast', {min: 0.5, max: 2.0, step: 0.1})}
                        ${this._field('Brightness', 'brightness', {min: -0.4, max: 0.4, step: 0.05})}
                        <label class="f">Keep-out on unused dot positions
                            <input type="checkbox" .checked=${s.candidates} @change=${(e) => this._set('candidates', e.target.checked)}></label>
                    </div>
                    <div class="bar" style="margin-top:10px">
                        <button class="subtle" @click=${() => this._resetSettings()}>Reset print settings</button>
                    </div>
                    ${this.preview ? html`<div class="pv ${this._pvOne ? 'one' : ''}">
                        <div class="pvbox"><img src=${this.preview.url} alt="preview"></div>
                        <div class="sub">The selected glyph as printed (${this.preview.w}px, ${(100 * this.preview.ink).toFixed(1)} % ink).
                            <br><button @click=${() => { this._pvOne = !this._pvOne; this.requestUpdate(); }}>1:1 / fit</button></div></div>` : nothing}
                </details>
                ${this.sheet ? html`
                    <p class="sub" style="margin-top:12px">Sticker sheet with ${this.sheet.count} stickers. Print the PDF at <b>100 % / actual size</b> (never “fit to page”) at ${s.dpi} dpi,
                        cut along the tick marks, and stick them in your book. The first one is the START sticker: tap it once before the others.
                        <button style="margin-left:8px" @click=${() => download(this.sheet.pdf, `${slug(this.fileName, 'book')}-stickers.pdf`, 'application/pdf')}>⬇ PDF again</button></p>
                    <div class="pages">${this.sheet.urls.map((u) => html`<img src=${u} alt="sticker sheet">`)}</div>` : nothing}
            </div>`;
    }

    _codeRow(c, active, onPick, icon = '') {
        const n = codeName(this.labels, c);
        const g = this.glyphs[c.oid];
        const modeIcon = c.simple === 'sequence' ? ' ⛓' : c.cycle ? ' ↻' : '';
        return html`<div class="crow">
            <button class="code ${active ? 'on' : ''}" @click=${onPick} title=${n.text || String(c.oid)}>
                <span class="nm">${icon ? nothing : g ? html`<img class="th" src=${g.preview} alt="">` : html`<span class="th blank"></span>`}
                    <b>${icon}${c.oid}</b>${n.text ? html`<span class=${n.auto ? 'auto' : ''}>${n.text}</span>` : nothing}</span>
                <small>${c.media.length} ♪${modeIcon}${c.media.length ? ` · ${this._soundInfo(c.media[0])}` : ''}</small></button>
            <button class="listen" data-pk=${c.media.length ? `m${c.media[0]}` : ''} title="Listen to the first sound" ?disabled=${!c.media.length} @click=${() => this._listen(c)}>▶</button>
        </div>`;
    }

    _soundRow(index, {k = -1, total = 0, sounds = null, order = 'random', replaceable = true, removable = null} = {}) {
        const m = this.mediaList[index];
        const text = this.labels.sounds[index] || '';
        const charId = this.labels.soundChars?.[index] || '';
        const char = charId ? this._charById(charId) : null;
        const chars = this._characters();
        const used = this._usage(index);
        const busyMsg = this.soundBusy[index];
        return html`<div class="arow ${this.focusSound === index ? 'focus' : ''}">
            <button class="aplay" data-pk="m${index}" title=${text ? `“${text}”` : `Play audio #${index}`} @click=${() => this._play(index)}>
                ▶ #${index}${m ? ` · ${this._soundInfo(index)}` : ''}</button>
            <select class="achar" title="Character voice for audio #${index}" ?disabled=${!!busyMsg}
                    .value=${charId} @change=${(e) => this._onSoundCharChange(index, e.target.value)}>
                <option value="" ?selected=${!charId}>— voice —</option>
                ${chars.map((c) => html`<option value=${c.id} ?selected=${c.id === charId}>${c.emoji} ${c.name}</option>`)}
            </select>
            <input class="atext" type="text" placeholder="Text spoken by audio #${index}…"
                   .value=${text} ?disabled=${!!busyMsg}
                   @change=${(e) => this._onSoundTextChange(index, e.target.value)}
                   @keydown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}>
            ${busyMsg ? html`<span class="pill" style="color:var(--accent)">⏳ ${busyMsg}</span>` : nothing}
            <span class="aacts">
                ${replaceable ? html`
                    <button title=${char ? `Generate TTS for #${index} as ${char.emoji} ${char.name}` : `Generate TTS for #${index} with first character`}
                            ?disabled=${!!busyMsg || !text.trim()}
                            @click=${() => this._regenSoundTts(index)}>🗣</button>
                    <button title="Open full TTS editor for audio #${index}"
                            ?disabled=${!!busyMsg}
                            @click=${() => this._openTts((w, t, meta) => this._replace(index, w, t, meta), {text, char: char || chars[0]})}>🎛</button>
                    <button title="Trim audio #${index}${used > 1 ? ` (used by ${used} codes)` : ''}" ?disabled=${!m || !!busyMsg} @click=${() => this._openTrim(index)}>✂</button>
                    <button title="Record replacement for #${index}" ?disabled=${!!busyMsg} @click=${() => this._toggleRec(`r${index}`, (w, t) => this._replace(index, w, t), {allowAutoLabel: true})}>${this.rec?.id === `r${index}` ? '■' : '●'}</button>
                    ${this.alt?.silent ? html`<button data-pk="o${index}" title="Hear original #${index}" @click=${() => this._playOriginal(index)}>♫</button>` : nothing}
                    <label><button title="Replace #${index} with audio file${used > 1 ? ` (used by ${used} codes)` : ''}" ?disabled=${!!busyMsg} @click=${(e) => e.currentTarget.nextElementSibling.click()}>⟲${used > 1 ? `×${used}` : ''}</button>
                        <input type="file" hidden accept=${AUDIO_ACCEPT}
                               @change=${async (e) => { const fs = [...e.target.files]; e.target.value = ''; const w = await this._filesToWavs(fs); if (w.length) await this._replace(index, w); }}></label>` : nothing}
                ${sounds && total > 1 && k > 0 ? html`<button title="Move earlier" @click=${() => this._moveSound(this.sel.oid, sounds, k, -1, order)}>↑</button>` : nothing}
                ${sounds && total > 1 && k >= 0 && k < total - 1 ? html`<button title="Move later" @click=${() => this._moveSound(this.sel.oid, sounds, k, 1, order)}>↓</button>` : nothing}
                ${removable ? html`<button title="Remove audio #${index} from this code" @click=${removable}>✕</button>` : nothing}
            </span>
        </div>`;
    }

    _charactersCard() {
        const chars = this._characters();
        const phononOk = !!this.charVoices.__phononOk;
        const summaryNames = chars.map((c) => `${c.emoji} ${c.name}`).join(' · ');
        return html`
            <details class="card" @toggle=${(e) => { if (e.target.open) this._refreshCharVoices(); }}>
                <summary style="margin:0">
                    <b>🎭 Characters (${chars.length})</b> — ${summaryNames}
                    ${this.autoTts ? html` <span class="badge">⚡ Auto TTS</span>` : nothing}
                </summary>
                <p class="sub" style="margin-top:8px">Define the book's characters (typically 2–5) and each character's voice and tuning. Assign a character to any individual audio clip — chain multiple audios on one code for multi-character paragraphs.</p>
                <div class="char-grid">
                    ${chars.map((c) => {
                        const eng = c.engine === 'phonon' && c.lang === 'en' && phononOk ? 'phonon' : 'piper';
                        const voices = this.charVoices[`${eng}:${c.lang}`] || [];
                        const selectedVoice = voices.find((v) => v.id === c.voice);
                        const needsDl = eng === 'piper' && selectedVoice && !selectedVoice.cached;
                        const p = {...DEFAULT_TTS_PARAMS, ...c.params};
                        const pitchLbl = `${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1).replace(/\.0$/, '')} st`;
                        const busy = !!this.charBusy[c.id];
                        return html`<div class="char-card">
                            <div class="char-top">
                                <input class="char-emoji" .value=${c.emoji} title="Character emoji"
                                       @change=${(e) => this._updateCharacter(c.id, {emoji: e.target.value})}>
                                <input class="char-name" .value=${c.name} placeholder="Character name"
                                       @change=${(e) => this._updateCharacter(c.id, {name: e.target.value})}>
                                <select title="Language" .value=${c.lang}
                                        @change=${(e) => this._updateCharacter(c.id, {lang: e.target.value})}>
                                    ${CHAR_LANGS.map(([code, lbl]) => html`<option value=${code} ?selected=${c.lang === code}>${lbl}</option>`)}
                                </select>
                                ${c.lang === 'en' && phononOk ? html`
                                    <select title="TTS engine" .value=${eng}
                                            @change=${(e) => this._updateCharacter(c.id, {engine: e.target.value})}>
                                        <option value="piper" ?selected=${eng === 'piper'}>Piper</option>
                                        <option value="phonon" ?selected=${eng === 'phonon'}>Phonon</option>
                                    </select>` : nothing}
                                <select class="char-voice" title="Voice" .value=${c.voice}
                                        @change=${(e) => this._updateCharacter(c.id, {voice: e.target.value})}>
                                    ${voices.length
                                        ? voices.map((v) => html`<option value=${v.id} ?selected=${v.id === c.voice}>${v.label}</option>`)
                                        : html`<option value=${c.voice}>${c.voice || 'default'}</option>`}
                                </select>
                                ${needsDl ? html`<button class="subtle" title="Downloads voice model from huggingface.co into browser OPFS cache (100% offline afterwards)" ?disabled=${busy} @click=${() => this._downloadCharVoice(c)}>⬇ Get</button>` : nothing}
                                <button class="subtle" ?disabled=${busy} data-pk="char-${c.id}" @click=${() => this._testCharacter(c)}>▶ Test</button>
                                <button class="subtle" ?disabled=${busy} title="Reset voice tuning" @click=${() => this._resetCharParams(c.id)}>↺</button>
                                <button class="subtle" ?disabled=${chars.length <= 1 || busy} title="Remove character" @click=${() => this._removeCharacter(c.id)}>🗑</button>
                            </div>
                            <div class="char-sliders">
                                <label class="cslider">
                                    <span class="sh"><span>Speed</span><span class="sv">${p.speed.toFixed(2)}×</span></span>
                                    <input type="range" min="0.5" max="2.0" step="0.05" .value=${String(p.speed)}
                                           @input=${(e) => this._updateCharParam(c.id, 'speed', e.target.value)}>
                                </label>
                                <label class="cslider">
                                    <span class="sh"><span>Pitch</span><span class="sv">${pitchLbl}</span></span>
                                    <input type="range" min="-6" max="6" step="0.5" .value=${String(p.pitch)}
                                           @input=${(e) => this._updateCharParam(c.id, 'pitch', e.target.value)}>
                                </label>
                                ${eng === 'piper' ? html`
                                    <label class="cslider">
                                        <span class="sh"><span>Expressiveness</span><span class="sv">${p.noiseScale.toFixed(2)}</span></span>
                                        <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseScale)}
                                               @input=${(e) => this._updateCharParam(c.id, 'noiseScale', e.target.value)}>
                                    </label>
                                    <label class="cslider">
                                        <span class="sh"><span>Rhythm</span><span class="sv">${p.noiseW.toFixed(2)}</span></span>
                                        <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseW)}
                                               @input=${(e) => this._updateCharParam(c.id, 'noiseW', e.target.value)}>
                                    </label>
                                    <label class="cslider">
                                        <span class="sh"><span>Pause</span><span class="sv">${p.sentenceSilence.toFixed(2)} s</span></span>
                                        <input type="range" min="0" max="0.8" step="0.05" .value=${String(p.sentenceSilence)}
                                               @input=${(e) => this._updateCharParam(c.id, 'sentenceSilence', e.target.value)}>
                                    </label>` : nothing}
                            </div>
                            ${this.charStatus[c.id] ? html`<div class="status" style="margin-top:6px;color:var(--accent)">${this.charStatus[c.id]}</div>` : nothing}
                        </div>`;
                    })}
                </div>
                <div class="bar">
                    <button ?disabled=${chars.length >= 8} @click=${() => this._addCharacter()}>＋ Add character</button>
                    <label class="chk" title="Automatically synthesize an audio whenever its text or character changes">
                        <input type="checkbox" .checked=${this.autoTts}
                               @change=${(e) => { this.autoTts = e.target.checked; this._saveSttPrefs(); }}>
                        ⚡ Auto TTS on text / character edits
                    </label>
                    <span class="status">Saved with this book (localStorage &amp; project .zip)</span>
                </div>
            </details>`;
    }

    _suggestions(oid) {
        const name = this.labels.codes[oid] || '';
        if (this.glyphs[oid] || name.trim().length < 2 || !this._emoji) return [];
        return keywordSearch(this._emoji, name, 6);
    }

    _voiceHelperBar() {
        const sttOk = speechRecognitionSupported();
        return html`
            <div class="row" style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
                <label class="chk" title="Automatically generate/update TTS whenever an audio's text or character changes">
                    <input type="checkbox" .checked=${this.autoTts}
                           @change=${(e) => { this.autoTts = e.target.checked; this._saveSttPrefs(); }}>
                    ⚡ Auto TTS</label>
                ${sttOk ? html`
                    <label class="chk" title="Opt-in: uses browser SpeechRecognition while recording (in Chrome, microphone audio is sent to Google servers; leave unchecked to stay 100% offline)">
                        <input type="checkbox" .checked=${this.sttEnabled}
                               @change=${(e) => { this.sttEnabled = e.target.checked; this._saveSttPrefs(); }}>
                        🎙 Auto-label speech (browser STT)</label>
                    ${this.sttEnabled ? html`
                        <select style="font-size:12px;padding:3px 6px" title="Speech recognition language"
                                @change=${(e) => { this.sttLang = e.target.value; this._saveSttPrefs(); }}>
                            ${STT_LANGS.map(([code, label]) => html`<option value=${code} ?selected=${code === this.sttLang}>${label}</option>`)}
                        </select>
                        <span class="status" style="color:#f0b866">⚠ Chrome sends audio to Google</span>` : nothing}` : html`<span class="status">Speech-to-text unavailable</span>`}
                <label class="chk" title="Opt-in: ask the configured AI Brain for an emoji glyph (if a cloud API Brain is selected, label text is sent to that provider)">
                    <input type="checkbox" .checked=${this.brainEmojiEnabled}
                           @change=${(e) => { this.brainEmojiEnabled = e.target.checked; this._saveSttPrefs(); }}>
                    🧠 Auto-emoji</label>
            </div>`;
    }

    _quickTtsBar(oid, line = 0, {showChainToggle = false} = {}) {
        const chars = this._characters();
        const activeCharId = this.quickChar || chars[0]?.id || '';
        return html`
            <form class="quick-tts" @submit=${(e) => { e.preventDefault(); this._quickAddTts(oid, line); }}>
                <select title="Character for new audio" .value=${activeCharId}
                        @change=${(e) => { this.quickChar = e.target.value; }}>
                    ${chars.map((c) => html`<option value=${c.id} ?selected=${c.id === activeCharId}>${c.emoji} ${c.name}</option>`)}
                </select>
                <input type="text" placeholder="Type what this audio says…" .value=${this.quickText}
                       ?disabled=${this.dialogueBusy}
                       @input=${(e) => { this.quickText = e.target.value; }}>
                ${showChainToggle ? html`
                    <label class="chk" title="Chain after the previous audio so one tap plays all in order (PA)">
                        <input type="checkbox" .checked=${this.quickChain} @change=${(e) => { this.quickChain = e.target.checked; }}>
                        ⛓ Chain</label>` : nothing}
                <button type="submit" class="primary" ?disabled=${this.dialogueBusy || !this.quickText.trim()}
                        title="Generates AI-synthesized speech in your browser (first run downloads voice models from Hugging Face / jsDelivr / phonon-wasm.fusor.build)">
                    ${this.dialogueBusy ? '⏳ …' : '＋ Speak & add'}</button>
            </form>
            <div class="status" style="margin-top:4px;font-size:11.5px;color:var(--muted)">
                🤖 AI-synthesized audio (EU AI Act Art. 50) · First-time voice use downloads models from Hugging Face / jsDelivr / phonon-wasm.fusor.build.
            </div>
            ${this.dialogueStatus ? html`<div class="status" style="margin-top:6px;color:var(--accent)">${this.dialogueStatus}</div>` : nothing}`;
    }

    _detail() {
        const sel = this.sel;
        if (!sel) return html`<p class="sub">Pick a code on the left, or add a new one.</p>`;
        const g = this.glyphs[sel.oid];
        const sug = this._suggestions(sel.oid);
        const brainState = this.brainEmojis[sel.oid];
        const codeLabel = (this.labels.codes[sel.oid] || '').trim()
            || (sel.sounds?.length ? (this.labels.sounds[sel.sounds[0]] || '').trim() : '');
        const simple = sel.simple;
        const sounds = sel.sounds || [];
        const order = simple === 'sequence' ? 'sequence' : simple === 'cycle' ? 'cycle' : 'random';
        const chars = this._characters();
        const modeDesc = simple === 'sequence' ? ' · chained (plays all in order on one tap)'
            : sel.cycle ? ' · plays the next sound on every tap' : '';
        const exampleDialogue = chars.slice(0, 3).map((c, i) =>
            `${c.name}: ${c.lang === 'de' ? ['Es war einmal ein kleiner Wald.', 'Hallo! Kommst du mit?', 'Ja, sehr gerne!'][i] : ['Once upon a time in a little forest.', 'Hello! Are you coming?', 'Yes, I would love to!'][i]}`
        ).join('\n');
        return html`
            <div class="head">
                <button class="glyph" title="Choose a glyph: an emoji, one of your stickers, or an image" @click=${() => this._pickGlyph(sel.oid)}>
                    ${g ? html`<img src=${g.preview} alt=${g.name || 'glyph'}>` : '＋'}</button>
                <div>
                    <input id="codename" style="width:100%" placeholder="Sticker / code title (e.g. Seite 3 — Fuchs & Bär)" .value=${this.labels.codes[sel.oid] || ''}
                           @change=${(e) => this._setName(sel.oid, e.target.value)}>
                    <div class="chips" style="margin-top:6px">
                        <span class="status">Code ${sel.oid}${modeDesc}</span>
                        ${codeLabel.length > 1 ? html`<button class="mini" ?disabled=${!!brainState?.busy}
                            title="Ask the configured AI Brain to suggest an emoji for “${codeLabel}”"
                            @click=${() => this._suggestBrainEmoji(sel.oid, codeLabel, {autoApply: !g, silent: false})}>${brainState?.busy ? '🧠 …' : '🧠 Emoji'}</button>` : nothing}
                        ${brainState?.emojis?.length ? html`<span class="status">· brain:</span>${brainState.emojis.map((ch) => html`<button class="emo" title="Use ${ch}" @click=${() => this._emojiGlyph(sel.oid, {char: ch, name: codeLabel})}>${ch}</button>`)}` : nothing}
                        ${!sug.length && !g && (this.labels.codes[sel.oid] || '').trim().length > 1 ? html`<button class="mini" title="Search emoji in any language" @click=${() => this._pickGlyph(sel.oid)}>find a glyph for “${this.labels.codes[sel.oid]}” …</button>` : nothing}
                        ${sug.length ? html`<span class="status">· glyph suggestions:</span>${sug.map((e) => html`<button class="emo" title=${e.name} @click=${() => this._emojiGlyph(sel.oid, e)}>${e.char}</button>`)}` : nothing}
                        ${g ? html`<button class="mini" @click=${() => this._clearGlyph(sel.oid)}>remove glyph</button>` : nothing}
                    </div>
                    ${brainState?.error ? html`<div class="status" style="color:#f0c96a;margin-top:4px">${brainState.error}</div>` : nothing}
                </div>
                <div class="row">
                    <button title="Make another code that behaves exactly like this one" @click=${() => this._cloneSel()}>⧉ Copy</button>
                    <button title="Delete this code" @click=${() => this._deleteSel()}>🗑</button>
                </div>
            </div>

            ${simple ? html`
                <div class="row" style="justify-content:space-between;margin:4px 0 6px">
                    <h3 style="margin:0">Audios (${sounds.length})</h3>
                    <div class="row">
                        ${sounds.length > 1 ? html`
                            <button class="subtle" @click=${() => this._playAll(sounds)}>▶ Play all</button>
                            <select title="How this code plays its audios" style="font-size:12px;padding:3px 6px"
                                    @change=${(e) => this._setSounds(sel.oid, sounds, e.target.value)}>
                                <option value="sequence" ?selected=${order === 'sequence'}>⛓ chained (play all in order)</option>
                                <option value="cycle" ?selected=${order === 'cycle'}>↻ next one each tap</option>
                                <option value="random" ?selected=${order === 'random'}>🔀 one at random</option>
                            </select>` : nothing}
                        ${sounds.some((idx) => (this.labels.sounds[idx] || '').trim()) ? html`
                            <button class="subtle" ?disabled=${this.dialogueBusy} title="Regenerate every audio with text using its assigned character voice"
                                    @click=${() => this._regenAllForCode()}>⚡ Regen all TTS</button>` : nothing}
                    </div>
                </div>
                <div class="line">
                    <div class="audio-list">
                        ${sounds.length ? sounds.map((idx, k) => this._soundRow(idx, {
                            k, total: sounds.length, sounds, order,
                            removable: () => this._setSounds(sel.oid, sounds.filter((_, j) => j !== k), order),
                        })) : html`<span class="status">No audio yet — type a spoken line below, record one, or add a file.</span>`}
                    </div>
                    ${this._quickTtsBar(sel.oid, 0, {showChainToggle: sounds.length > 0 && simple !== 'sequence'})}
                    <div class="row" style="margin-top:8px">
                        ${this._audioButtons('add', sounds.length ? 'Add file' : 'Audio file', (w, t, meta) => this._addSounds(sel.oid, 0, w, t, meta))}
                    </div>
                    <details style="margin-top:8px">
                        <summary>💬 Chain a multi-character paragraph (auto-TTS every line)</summary>
                        <p class="sub" style="margin:6px 0">One spoken audio per line. Prefix with a character name (e.g. <code>${chars[0]?.name}: …</code>) to switch voices automatically:</p>
                        <textarea style="min-height:84px" placeholder=${exampleDialogue} .value=${this.dialogueText}
                                  ?disabled=${this.dialogueBusy}
                                  @input=${(e) => { this.dialogueText = e.target.value; }}></textarea>
                        <div class="bar" style="margin-top:6px">
                            <button class="primary" ?disabled=${this.dialogueBusy || !this.dialogueText.trim()}
                                    @click=${() => this._buildDialogue(sel.oid)}>⚡ Generate &amp; chain paragraph</button>
                            <span class="status">Characters: ${chars.map((c) => `${c.emoji} ${c.name}`).join(', ')}</span>
                        </div>
                    </details>
                    ${this._voiceHelperBar()}
                </div>` : html`
                <h3 style="margin-top:4px">What this code does</h3>
                <p class="sub">This code has a script with conditions or several steps (typical for books from Ravensburger). Edit or add audios per script line:</p>
                ${sel.lines.map((l, i) => html`
                    <div class="line">
                        <code>${l.text.replace(/\s+media\[.*$/, '') || '(no conditions or actions)'}</code>
                        <div class="audio-list">${l.playlist.length ? l.playlist.map((idx) => this._soundRow(idx)) : html`<small class="status">plays no sound of its own</small>`}</div>
                        <div class="row" style="margin-top:8px">
                            ${this._audioButtons(`line${i}`, 'Add file', (w, t, meta) => this._addSounds(sel.oid, i, w, t, meta))}
                            ${/PA/.test(l.text) ? html`<label class="chk"><input type="checkbox" .checked=${this.seq} @change=${(e) => { this.seq = e.target.checked; }}> add to the sequence</label>` : nothing}
                        </div>
                    </div>`)}
                ${this._voiceHelperBar()}`}
            <details style="margin-top:6px">
                <summary>🧠 AI brain settings (for emoji suggestions)</summary>
                <div style="margin-top:8px"><tc-brain-selector compact></tc-brain-selector></div>
            </details>
            <details>
                <summary>Edit as text</summary>
                <p class="sub">One line per script line: conditions (<code>$0==1?</code>), actions (<code>$0:=2 P(0)</code>), then <code>media[…]</code>. The first line whose conditions hold runs.</p>
                <textarea id="scripttext" .value=${sel.text}></textarea>
                <div class="bar" style="margin-top:6px"><button @click=${() => this._applyText()}>Apply to code ${sel.oid}</button></div>
            </details>`;
    }

    _editor() {
        const list = this.codes.filter((c) => this._matches(c, this.filter));
        return html`
            <div class="card">
                <h2>Codes ${this.dirty ? html`<span class="ok">· modified</span>` : nothing}</h2>
                <p class="warn" ?hidden=${!this.info || this._isOwn()}>You are editing a copy in your browser. Rebuilt official books are not byte-identical to the original, and games and the pen's built-in programs
                    are kept but have not been tested on a pen after editing. Keep your original file and try the result on the pen first.</p>
                <div class="edit">
                    <div>
                        <div class="row"><input placeholder="Find a code or a name…" .value=${this.filter} @input=${(e) => { this.filter = e.target.value; }} style="flex:1">
                            <button class="primary" title="Add a new code" @click=${() => this._addCode()}>＋</button></div>
                        <div class="codes">
                            ${list.slice(0, SHOWN_CODES).map((c) => this._codeRow(c, this.sel?.oid === c.oid, () => { this._selectCode(c.oid); this._schedulePreview(); }))}
                            ${list.length > SHOWN_CODES ? html`<small class="status">${list.length - SHOWN_CODES} more — type to narrow down</small>` : nothing}
                            ${!list.length ? html`<small class="status">${this.codes.length ? 'No code matches.' : 'No codes yet — press ＋ to add the first one.'}</small>` : nothing}
                        </div>
                        <h3>Names</h3>
                        <div class="row">
                            <label><button @click=${(e) => e.currentTarget.nextElementSibling.click()}>📥 Import .csv</button>
                                <input type="file" accept=".csv,.txt" hidden @change=${(e) => { const f = e.target.files[0]; e.target.value = ''; this._importCsv(f); }}></label>
                            <button @click=${() => this._exportNames()}>📤 Export</button>
                        </div>
                        <small class="status">A .gme stores no names. Import a tttool transcript (what each sound says) or “code;name” lines.</small>
                    </div>
                    <div>
                        ${this._detail()}
                        ${this.note ? html`<p class="ok">${this.note}</p>` : nothing}
                        ${this.editError ? html`<p class="error">${this.editError}</p>` : nothing}
                    </div>
                </div>
            </div>`;
    }

    _close() {
        if (this.dirty && !window.confirm('This book has changes that are not saved. Close it anyway?')) return;
        clearInterval(this._timer);
        stopPlayback();
        this.info = null;
        this.sel = null;
    }

    /** A book made here from scratch (not opened from a file) needs no "official book" warning. */
    _isOwn() { return this.labelKey.startsWith('new-'); }

    _alternate() {
        const alt = this.alt;
        const id = +this.altId;
        const clash = KNOWN_PRODUCT_IDS[id];
        const total = this._usedSounds().length;
        return html`
            <details class="card" ?open=${!!alt}>
                <summary style="margin:0"><b>Alternate version</b> — the same printed book with other sounds ${alt ? html`<span class="ok">· product id ${alt.id}</span>` : nothing}</summary>
                <p class="sub" style="margin-top:10px">The pen picks a book file by the product id you tap first. So you can make a <b>copy</b> of this book with a different id and your own
                    recordings (a “Papa edit”, another language, …), print one extra <b>start sticker</b> with the new id and stick it next to the book's own start symbol.
                    Every other code is already printed and plays your file after you tap the new start sticker. The original file stays untouched.</p>
                ${!alt ? html`
                    <div class="row">
                        <label class="chk">Name <input style="width:120px" .value=${this.altLabel} @input=${(e) => { this.altLabel = e.target.value; }}></label>
                        <label class="chk">Product id <input type="number" min="1" max="999" style="width:80px" .value=${this.altId} @input=${(e) => { this.altId = e.target.value; }}></label>
                        <label class="chk"><input type="radio" name="altsilent" .checked=${this.altSilent} @change=${() => { this.altSilent = true; }}> start silent, record my own</label>
                        <label class="chk"><input type="radio" name="altsilent" .checked=${!this.altSilent} @change=${() => { this.altSilent = false; }}> keep the original sounds, replace some</label>
                        <button class="primary" @click=${() => this._makeAlt()}>Make the alternate version</button>
                    </div>
                    ${clash ? html`<p class="warn" style="margin-top:8px">Product id ${id} belongs to the official book “${clash}”. If you own it, pick another id (900–950 is suggested).</p>` : nothing}
                    ${id < 1 || id > 999 ? html`<p class="warn" style="margin-top:8px">A product id must be between 1 and 999.</p>` : nothing}` : html`
                    <ol class="steps">
                        <li><b>Print the start sticker</b> (code ${alt.id}) and stick it next to the original start symbol.
                            <div class="row" style="margin-top:6px"><button @click=${() => this._activationSheet()}>🖨 Activation stickers “${this.altLabel}” ×6 (PDF)</button></div></li>
                        <li><b>Record the sounds.</b> <span class="status">${alt.replaced.size}${alt.silent ? ` of ${total}` : ''} sounds ${alt.silent ? 'recorded' : 'replaced'}.</span>
                            Use ● on a sound, or let the guide walk you through them.
                            <div class="row" style="margin-top:6px"><button @click=${() => this._nextToRecord()}>Next sound to record →</button>
                                ${alt.silent ? html`<span class="status">♫ plays the original so you can say the same thing.</span>` : nothing}</div></li>
                        <li><b>Download the file</b> and copy it to the pen next to the original. It has its own name, so it does not replace the original.
                            <div class="row" style="margin-top:6px"><button class="primary" @click=${() => this._saveGme()}>Download ${slug(this.fileName, 'book')}-${slug(this.altLabel, 'alternate')}.gme</button></div></li>
                    </ol>
                    <p class="sub">Before you rely on it: try it on the pen. I do not know whether the tiptoi Manager keeps files it does not recognise when it syncs, so copy the file by hand and keep a backup.</p>`}
            </details>`;
    }

    _player() {
        const cov = this.penCoverage;
        const silent = cov && cov.total > 0 && cov.codes / cov.total < 0.1;
        const list = this.codes.filter((c) => this._matches(c, this.penFilter)).slice(0, 80);
        const regs = this.penState.regs.map((v, i) => [i, v]).filter(([i, v]) => i === 0 || v !== 0);
        const icon = {play: '🔊', game: '🎮', note: 'ℹ️', warn: '⚠️'};
        return html`
            <div class="card" id="player">
                <h2>Try it — a simulated pen</h2>
                <p class="sub">Tap a code and you hear what the pen would say, and see the registers change. It runs the book as it is now, edits included.
                    A new tap interrupts the sound, like on the pen.</p>
                ${silent ? html`<p class="warn">Only ${cov.codes} of ${cov.total} codes in this book can play a sound from their scripts. Its sounds come from the pen's built-in programs,
                    which this player cannot run, so most taps will be silent.</p>` : nothing}
                <div class="row">
                    <button @click=${() => this._powerOn(true)}>⏻ Power on / reset</button>
                    <input type="number" min="0" max="65535" placeholder="Code" style="width:100px" .value=${this.penCode}
                           @input=${(e) => { this.penCode = e.target.value; }} @keydown=${(e) => e.key === 'Enter' && this._tap(+this.penCode)}>
                    <button class="primary" @click=${() => this._tap(+this.penCode)}>👆 Tap</button>
                    <button @click=${() => stopPlayback()}>■ Stop sound</button>
                    ${this.penState.timerMs ? html`<span class="status">timer running every ${this.penState.timerMs} ms</span>` : nothing}
                </div>
                <div class="chips" style="margin-top:10px"><span class="status">Registers:</span>${regs.map(([i, v]) => html`<span class="reg">$${i}=${v}</span>`)}</div>
                <div class="edit" style="margin-top:12px">
                    <div>
                        <input placeholder="Find a code or a name…" .value=${this.penFilter} @input=${(e) => { this.penFilter = e.target.value; }} style="width:100%">
                        <div class="codes">${list.map((c) => this._codeRow(c, false, () => { this.penCode = String(c.oid); this._tap(c.oid); }, '👆 '))}</div>
                    </div>
                    <div class="scroll" style="max-height:360px">
                        ${!this.penLog.length ? html`<span class="status">Tap a code to see what happens.</span>` : nothing}
                        ${this.penLog.map((e) => html`<div class="logentry">
                            <b>${e.title}</b>${e.executed ? html` <code class="exe">${e.executed.replace(/\s+media\[.*$/, '')}</code>` : nothing}
                            ${e.events.map((ev) => html`<div class="ev ${ev.kind}">${icon[ev.kind] || ''} ${ev.kind === 'play'
                                ? html`plays ${ev.media.map((m) => html`<button class="mini" data-pk="m${m}" @click=${() => this._play(m)}>#${m}</button> `)}`
                                : ev.text}</div>`)}
                        </div>`)}
                    </div>
                </div>
            </div>`;
    }

    _technical() {
        return html`
            <details class="card">
                <summary style="margin:0"><b>Technical details</b> — summary, all sounds, all scripts</summary>
                <div style="margin-top:12px">
                    <h3>Summary${this.dirty ? ' (before your changes)' : ''}</h3><pre>${this.info.summary}</pre>
                    <h3>Sounds (${this.mediaList.length})</h3>
                    <div class="media scroll">${this.mediaList.slice(0, this.shown).map((m) => html`<button data-pk="m${m.index}" @click=${() => this._play(m.index)}>▶ ${String(m.index).padStart(4, '0')}.${m.ext} · ${this._soundInfo(m.index)}</button>`)}</div>
                    ${this.mediaList.length > this.shown ? html`<div class="bar"><button @click=${() => { this.shown += 100; }}>Show more</button></div>` : nothing}
                    <h3>Scripts</h3>
                    <details @toggle=${(e) => { this.showScripts = e.target.open; }}><summary>${this.showScripts ? 'Hide' : 'Show'} all scripts</summary>
                        ${this.showScripts ? html`<div class="scroll"><pre>${this.info.scripts || '(no scripts)'}</pre></div>` : nothing}</details>
                </div>
            </details>`;
    }

    // ================================================================ code reader =====================
    /** A book that says the number of whatever you tap (works on stickers and pages of other books too). */
    async _downloadReader() {
        const r = this.reader;
        this.error = '';
        try {
            const api = await loadEngine();
            if (r.voice && r.digits.some((d) => !d)) throw new Error('Record or choose a sound for every digit 0–9, or switch to beeps.');
            const res = api.codeReader(+r.id, +r.from, +r.to, r.voice ? r.digits : undefined);
            if (res.error) throw new Error(res.error);
            download(res.gme, `code-reader-${r.id}.gme`, 'application/octet-stream');
        } catch (e) {
            this.error = e.message;
        }
    }

    async _readerSticker() {
        try {
            const api = await loadEngine();
            const r = api.activationSheet(this.s, +this.reader.id, 'Code reader', 6);
            if (r.error) throw new Error(r.error);
            download(r.pdf, `start-code-reader-${this.reader.id}.pdf`, 'application/pdf');
        } catch (e) {
            this.error = e.message;
        }
    }

    _setDigit(d, wav) {
        const digits = [...this.reader.digits];
        digits[d] = wav;
        this.reader = {...this.reader, digits};
    }

    _readerCard() {
        const r = this.reader;
        const set = (k, v) => { this.reader = {...r, [k]: v}; };
        return html`
            <h3>Code reader — what code did the pen read?</h3>
            <p class="sub">A book that <b>says the number</b> of whatever you tap. The pen has no built-in way to speak numbers, so this book simply contains the ten digit sounds and a
                script for every code that plays that code's digits. Copy it to the pen, tap its START sticker once, then tap <b>anything printed with dots</b>, even pages from other books
                (don't tap another book's own start symbol, that switches the pen over). Use it to find the code under a picture, or to see whether a printed sticker is read correctly:
                if the pen says a different number than you printed, the printing is the problem.</p>
            <div class="row">
                <label class="chk"><input type="radio" name="rdmode" .checked=${!r.voice} @change=${() => set('voice', false)}> beeps (nothing to record: 3 = three beeps, 0 = one long low tone)</label>
                <label class="chk"><input type="radio" name="rdmode" .checked=${r.voice} @change=${() => set('voice', true)}> spoken digits 0–9</label>
                <select style="font-size:12px;padding:3px 6px" title="Auto-TTS digit language" .value=${this._calTtsLang}
                        @change=${(e) => { this._calTtsLang = e.target.value; }}>
                    ${CHAR_LANGS.map(([code, lbl]) => html`<option value=${code} ?selected=${code === this._calTtsLang}>${lbl}</option>`)}
                </select>
                <button class="subtle" ?disabled=${this._calTtsBusy} @click=${() => this._autoTtsReaderDigits()}>
                    ${this._calTtsBusy ? '⏳ …' : '⚡ Auto TTS 0–9'}</button>
            </div>
            ${this._calTtsStatus ? html`<div class="status" style="margin-top:6px;color:var(--accent)">${this._calTtsStatus}</div>` : nothing}
            ${r.voice ? html`<div class="chips" style="margin-top:10px">${r.digits.map((w, d) => html`
                <span class="snd"><button disabled style="opacity:1">${d}</button>
                    <button title="Record the digit ${d}" @click=${() => this._toggleRec(`dg${d}`, (ws) => this._setDigit(d, ws[0]))}>${this.rec?.id === `dg${d}` ? '■' : '●'}</button>
                    <label><button title="Choose a file for ${d}" @click=${(e) => e.currentTarget.nextElementSibling.click()}>📁</button>
                        <input type="file" hidden accept=${AUDIO_ACCEPT} @change=${async (e) => { const fs = [...e.target.files]; e.target.value = ''; const ws = await this._filesToWavs(fs); if (ws[0]) this._setDigit(d, ws[0]); }}></label>
                    <button ?disabled=${!w} title="Play" data-pk="dg${d}" @click=${() => w && playBytes(w, 'audio/wav', `dg${d}`)}>${w ? '▶ ✓' : '▶'}</button></span>`)}</div>` : nothing}
            <div class="row" style="margin-top:10px">
                <label class="chk">Product id <input type="number" min="1" max="999" style="width:80px" .value=${r.id} @input=${(e) => set('id', e.target.value)}></label>
                <label class="chk">codes from <input type="number" min="1" max="14999" style="width:90px" .value=${String(r.from)} @input=${(e) => set('from', +e.target.value)}></label>
                <label class="chk">to <input type="number" min="1" max="14999" style="width:90px" .value=${String(r.to)} @input=${(e) => set('to', +e.target.value)}></label>
                <button class="primary" @click=${() => this._downloadReader()}>⬇ Code reader .gme</button>
                <button @click=${() => this._readerSticker()}>🖨 START sticker (PDF)</button>
            </div>
            ${KNOWN_PRODUCT_IDS[+r.id] ? html`<p class="warn" style="margin-top:8px">Product id ${r.id} belongs to the official book “${KNOWN_PRODUCT_IDS[+r.id]}”.</p>` : nothing}
            <p class="sub" style="margin-top:8px">Not tried on a pen yet: a reader for 1000–14999 has 14,000 scripts (about 0.5 MB). If the pen refuses it, try a smaller range.</p>`;
    }

    _calibrationSection() {
        const hasGlyph = !!this._glyphForPreview();
        const parsed = parsePatchInput(this._calInput);
        const match = this._findPatch(parsed);
        const maxPatch = this._calSheet?.variants ? this._calSheet.variants.filter((v) => !v.start).length : 42;
        const canApply = !!(match && !match.start);

        let previewBox = nothing;
        if (this._calInput.trim()) {
            if (Number.isNaN(parsed) || !match) {
                previewBox = html`<div class="cal-preview warn">No calibration patch matches “${this._calInput.trim()}”. Enter a number from 1 to ${maxPatch}.</div>`;
            } else {
                previewBox = html`<div class="cal-preview ${match.start || match.plain ? 'warn' : ''}">
                    <b>Patch #${match.index}</b>: ${this._describePatch(match)}
                </div>`;
            }
        }

        const gridVariants = this._calSheet?.variants?.filter((v) => !v.start) || [];
        const maxBlacks = this._calSheet?.maxBlacks || [15, 20, 25, 30, 35, 40];
        const rowGroups = [];
        for (const v of gridVariants) {
            if (!rowGroups[v.row - 1]) rowGroups[v.row - 1] = [];
            rowGroups[v.row - 1].push(v);
        }

        return html`
            <div class="cal-box">
                <div class="cal-head">
                    <h3 style="margin:0">Printer calibration</h3>
                    ${this._appliedPatch ? html`<span class="badge">Active: patch #${this._appliedPatch}</span>` : nothing}
                </div>
                <p class="sub" style="margin-top:6px">Finds the darkest gray and dither settings <i>your</i> printer and paper can print so the pen still reads every code reliably.
                    Tests 15 % to 40 % max black in 5 % steps so dark regions stay readable gray.</p>

                <div class="cal-step">
                    <p class="sub"><b>1. Print &amp; test:</b> print the PDF at <b>100 % / actual size</b>, copy <code>dotspeak-calibration.gme</code> onto the pen and restart it,
                        tap <b>START</b>, then tap the <b>solid gray lower half</b> of each numbered patch.
                        ${this._calSpoken
                            ? html`With Auto TTS enabled, the pen <b>speaks the patch number digits</b> (e.g. #18 → “1, 8”).`
                            : html`The pen beeps <i>row</i> (low) then <i>column</i> (high). Right beeps = readable, wrong beeps = misread, silence = unreadable.`}</p>
                    <div class="bar" style="margin-top:0">
                        ${this._select('Printer dpi', 'dpi', [[300, '300'], [600, '600'], [1200, '1200']])}
                        ${this._field('Code dot (px)', 'px', {min: 1, max: 6})}
                        <button class="primary" ?disabled=${this._calTtsBusy} @click=${() => this._calibrate()}>
                            ${this._calTtsBusy ? '⏳ Generating…' : 'Download calibration sheet + test .gme'}</button>
                    </div>
                    <div class="bar" style="margin-top:8px">
                        <label class="chk" title="Synthesize digits 0–9 with offline TTS so the pen speaks every calibration patch number (#1–#42) instead of beeps">
                            <input type="checkbox" .checked=${this._calSpoken} @change=${(e) => { this._calSpoken = e.target.checked; }}>
                            🗣 Auto-TTS calibration numbers (#1–#${maxPatch})
                        </label>
                        ${this._calSpoken ? html`
                            <select style="font-size:12px;padding:3px 6px" title="Calibration number speech language" .value=${this._calTtsLang}
                                    @change=${(e) => { this._calTtsLang = e.target.value; }}>
                                ${CHAR_LANGS.map(([code, lbl]) => html`<option value=${code} ?selected=${code === this._calTtsLang}>${lbl}</option>`)}
                            </select>` : nothing}
                        ${hasGlyph ? html`
                            <label class="chk">
                                <input type="checkbox" .checked=${this._calUseGlyph} @change=${(e) => { this._calUseGlyph = e.target.checked; }}>
                                Use selected glyph instead of built-in gray target
                            </label>` : nothing}
                    </div>
                    ${this._calTtsStatus ? html`<div class="status" style="margin-top:6px;color:var(--accent)">${this._calTtsStatus}</div>` : nothing}
                </div>

                <div class="cal-step">
                    <p class="sub"><b>2. Enter your best working patch #:</b> type or paste the number from the printed sheet (e.g. <code>18</code> or <code>#18</code>) — Dotspeak fills in all Print settings automatically.</p>
                    <form class="cal-apply" @submit=${(e) => this._onApplyPatch(e)}>
                        <input type="text" placeholder="Patch #, e.g. 18 or #18" .value=${this._calInput}
                               @input=${(e) => { this._calInput = e.target.value; this._calNotice = ''; }}>
                        <button type="submit" class="primary" ?disabled=${!canApply}>Apply patch settings</button>
                    </form>
                    ${previewBox}
                    ${this._calNotice ? html`<p class="ok" style="margin:8px 0 0">✓ ${this._calNotice}</p>` : nothing}

                    ${rowGroups.length ? html`
                        <details style="margin-top:8px">
                            <summary>Or pick directly from the patch table (#1–#${maxPatch})</summary>
                            <table class="cal-grid">
                                <thead>
                                    <tr>
                                        <th>Row settings</th>
                                        <th>Col 1<br>plain 0%</th>
                                        ${maxBlacks.map((mb, i) => html`<th>Col ${i + 2}<br>max ${mb}%</th>`)}
                                    </tr>
                                </thead>
                                <tbody>
                                    ${rowGroups.map((cells, rIdx) => {
                                        const sample = cells.find((c) => !c.plain) || cells[0];
                                        const desc = `${MODE_LABELS[sample.mode] || sample.mode}, dot ${sample.cell}px, keep-out ${sample.keepout}px`
                                            + (sample.contrast !== 1 ? `, contrast ${sample.contrast.toFixed(1)}` : '')
                                            + (sample.candidates ? ', guard all' : '');
                                        return html`<tr>
                                            <td class="rdesc"><b>Row ${rIdx + 1}</b>: ${desc}</td>
                                            ${cells.map((v) => html`<td>
                                                <button type="button" class="patch-btn ${this._appliedPatch === v.index ? 'active' : ''}"
                                                        title=${this._describePatch(v)}
                                                        @click=${() => this._applyPatchNumber(v.index)}>#${v.index}</button>
                                            </td>`)}
                                        </tr>`;
                                    })}
                                </tbody>
                            </table>
                        </details>` : nothing}
                </div>

                ${this.calibration ? html`
                    <details style="margin-top:8px">
                        <summary>Generated sheet legend</summary>
                        <pre style="margin-top:6px">${this.calibration}</pre>
                    </details>` : nothing}
            </div>`;
    }

    _tools() {
        const ct = this.codeTool;
        return html`
            <details class="card">
                <summary style="margin:0"><b>Printing and debugging tools</b> — code reader, printer calibration, single code${this._appliedPatch ? ` (calibrated: #${this._appliedPatch})` : ''}</summary>
                ${this._readerCard()}
                ${this._calibrationSection()}
                <h3>Single OID code</h3>
                <p class="sub">One code pattern, exactly sized, e.g. for a layout tool. Uses the print settings above, and the selected glyph as artwork if you tick the box. Usable codes are 1000–14999.</p>
                <div class="settings" style="grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); align-items: end">
                    <label class="f">OID code <input type="number" min="1000" max="14999" .value=${String(ct.code)} @input=${(e) => { this.codeTool = {...ct, code: +e.target.value}; }}></label>
                    <label class="f">Size (mm, square) <input type="number" min="5" max="150" .value=${String(ct.mm)} @input=${(e) => { this.codeTool = {...ct, mm: +e.target.value}; }}></label>
                    <label class="f">Use the selected glyph <input type="checkbox" .checked=${ct.art} @change=${(e) => { this.codeTool = {...ct, art: e.target.checked}; }}></label>
                    <div class="row"><button @click=${() => this._downloadCode('pdf')}>PDF (exact size)</button><button @click=${() => this._downloadCode('png')}>PNG</button></div>
                </div>
            </details>`;
    }

    render() {
        return html`
            ${!this.info ? html`${this._start()}${this.status ? html`<p class="status">${this.status}</p>` : nothing}${this.error ? html`<p class="error">${this.error}</p>` : nothing}` : html`
                ${this._bar()}
                ${this._pictureBookCard()}
                ${this._charactersCard()}
                ${this._editor()}
                ${this._miniCard()}
                ${this._player()}
                ${this._alternate()}
                ${this._technical()}`}
            ${this._tools()}
            ${this._ttsDialog()}
            ${this._trimDialog()}
            <tc-dotspeak-glyph-picker></tc-dotspeak-glyph-picker>`;
    }
}

if (!customElements.get('tc-dotspeak-book')) {
    customElements.define('tc-dotspeak-book', DotspeakBook);
}
