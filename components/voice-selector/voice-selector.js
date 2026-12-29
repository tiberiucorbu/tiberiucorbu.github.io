import {LitElement, html, css, nothing} from 'lit';
import {getPreferredLang, setPreferredLang} from '/website-commons/lang.js';
import {DEFAULT_TTS_PARAMS, isDefaultTtsParams, loadTtsParams, saveTtsParams} from '/tts/params.js';
import {getActiveProfileId, mergeProfiles, onProfilesChange, setActiveProfileId} from '/tts/profiles.js';

// BroadcastChannel for cross-component and cross-tab sync
const VOICE_CHANNEL = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tc-voice-sync') : null;

// Voice Modes: Offline neural TTS (Piper / Phonon) + native Browser voices (no file needed)
export const VOICE_MODES = [
  { id: 'offline', label: 'Offline AI', icon: '🧠', badge: 'Offline' },
  { id: 'premium', label: 'Natürlich (Browser)', icon: '✨', badge: 'Natural' },
  { id: 'system',  label: 'System (Browser)', icon: '🤖', badge: 'System' }
];

let globalVoices = [];
let voiceListeners = new Set();

function initVoices() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  globalVoices = window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    globalVoices = window.speechSynthesis.getVoices();
    notifyVoiceChange();
  };
}
initVoices();

function notifyVoiceChange() {
  voiceListeners.forEach(fn => {
    try { fn(); } catch (_) {}
  });
}

export function onVoiceChange(fn) {
  voiceListeners.add(fn);
  return () => voiceListeners.delete(fn);
}

export function getAppLanguage() {
  return getPreferredLang('de');
}

export function setAppLanguage(lang) {
  const clean = setPreferredLang(lang);
  if (VOICE_CHANNEL) {
    VOICE_CHANNEL.postMessage({ lang: clean });
  }
  notifyVoiceChange();
}

export function getVoiceMode() {
  const mode = localStorage.getItem('tc-voice-mode');
  if (mode === 'piper') return 'offline';
  if (mode === 'offline' || mode === 'premium' || mode === 'system') return mode;
  return 'system';
}

export function setVoiceMode(mode) {
  const cleanMode = mode === 'piper' ? 'offline' : mode;
  localStorage.setItem('tc-voice-mode', cleanMode);
  if (VOICE_CHANNEL) {
    VOICE_CHANNEL.postMessage({ mode: cleanMode });
  }
  notifyVoiceChange();
  window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { mode: cleanMode } }));
}

export function getSelectedVoiceUri() {
  return localStorage.getItem('tc-voice-uri') || '';
}

export function setSelectedVoiceUri(uri) {
  localStorage.setItem('tc-voice-uri', uri);
  if (VOICE_CHANNEL) VOICE_CHANNEL.postMessage({ uri });
  notifyVoiceChange();
  window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { uri } }));
}

export function getOfflineEngine() {
  return localStorage.getItem('tc-offline-engine') || 'piper';
}

export function setOfflineEngine(engineId) {
  const clean = String(engineId || 'piper').trim() || 'piper';
  localStorage.setItem('tc-offline-engine', clean);
  if (VOICE_CHANNEL) VOICE_CHANNEL.postMessage({ offlineEngine: clean });
  notifyVoiceChange();
  window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { offlineEngine: clean } }));
}

function offlineVoiceKey(lang) {
  const base = (lang || getAppLanguage() || 'de').toLowerCase().split('-')[0];
  return `tc-offline-voice-${base}`;
}

export function getOfflineVoice(lang = getAppLanguage()) {
  return localStorage.getItem(offlineVoiceKey(lang)) || '';
}

export function setOfflineVoice(voiceId, lang = getAppLanguage()) {
  const key = offlineVoiceKey(lang);
  if (voiceId) localStorage.setItem(key, voiceId);
  else localStorage.removeItem(key);
  if (VOICE_CHANNEL) VOICE_CHANNEL.postMessage({ offlineVoice: voiceId, offlineLang: lang });
  notifyVoiceChange();
  window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { offlineVoice: voiceId, lang } }));
}

export function getVoiceParams() {
  return loadTtsParams();
}

export function setVoiceParams(params) {
  const saved = saveTtsParams(params);
  if (VOICE_CHANNEL) VOICE_CHANNEL.postMessage({ params: saved });
  notifyVoiceChange();
  window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { params: saved } }));
  return saved;
}

if (VOICE_CHANNEL) {
  VOICE_CHANNEL.onmessage = (e) => {
    const d = e.data || {};
    if (d.mode) {
      localStorage.setItem('tc-voice-mode', d.mode);
      notifyVoiceChange();
      window.dispatchEvent(new CustomEvent('tc-voice-change', { detail: { mode: d.mode } }));
    }
    if (d.lang) {
      localStorage.setItem('tc-lang', d.lang);
      notifyVoiceChange();
      window.dispatchEvent(new CustomEvent('tc-language-change', { detail: { lang: d.lang } }));
    }
    if (d.uri !== undefined) {
      localStorage.setItem('tc-voice-uri', d.uri);
      notifyVoiceChange();
    }
    if (d.offlineEngine) {
      localStorage.setItem('tc-offline-engine', d.offlineEngine);
      notifyVoiceChange();
    }
    if (d.offlineVoice !== undefined && d.offlineLang) {
      const key = offlineVoiceKey(d.offlineLang);
      if (d.offlineVoice) localStorage.setItem(key, d.offlineVoice);
      else localStorage.removeItem(key);
      notifyVoiceChange();
    }
    if (d.params) {
      saveTtsParams(d.params);
      notifyVoiceChange();
    }
  };
}

// ── Lazy offline TTS engine loader + playback ─────────────────────────────

let enginesPromise = null;
function loadOfflineEngines() {
  enginesPromise ||= import('/tts/engines/index.js')
    .then(async (mod) => {
      const avail = {};
      for (const e of mod.ENGINES) {
        avail[e.id] = await e.available().catch(() => ({ ok: false }));
      }
      return { ENGINES: mod.ENGINES, engineById: mod.engineById, supports: mod.supports, avail };
    })
    .catch((err) => {
      enginesPromise = null;
      throw err;
    });
  return enginesPromise;
}

// In-memory LRU cache of synthesized PCM phrases so repeated kid-game words play instantly
const MAX_PCM_CACHE = 80;
const pcmCache = new Map();

function pcmCacheGet(key) {
  if (!pcmCache.has(key)) return null;
  const val = pcmCache.get(key);
  pcmCache.delete(key);
  pcmCache.set(key, val);
  return val;
}

function pcmCacheSet(key, val) {
  if (pcmCache.has(key)) pcmCache.delete(key);
  pcmCache.set(key, val);
  if (pcmCache.size > MAX_PCM_CACHE) {
    const oldest = pcmCache.keys().next().value;
    pcmCache.delete(oldest);
  }
}

let sharedAudioCtx = null;
let currentAudio = null;
let currentBufferSource = null;
let currentAbort = null;
let speakSeq = 0;

function ensureAudioCtx() {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function stopCurrentAudio() {
  speakSeq++;
  if (currentAbort) {
    try { currentAbort.abort(); } catch (_) {}
    currentAbort = null;
  }
  if (currentBufferSource) {
    try {
      currentBufferSource.onended = null;
      currentBufferSource.stop();
      currentBufferSource.disconnect();
    } catch (_) {}
    currentBufferSource = null;
  }
  if (currentAudio) {
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

export function playAudioClip(src, options = {}) {
  stopCurrentAudio();
  const audio = new Audio(src);
  currentAudio = audio;
  if (options.onstart) audio.onplay = options.onstart;
  if (options.onend) audio.onended = options.onend;
  if (options.onerror) audio.onerror = options.onerror;
  audio.play().catch(() => {});
  return audio;
}

function playPcmBuffer(pcm, rate, token, options = {}) {
  if (token !== speakSeq) return;
  const ctx = ensureAudioCtx();
  if (!ctx) {
    options.onerror?.(new Error('AudioContext unavailable'));
    return;
  }
  try {
    const buf = ctx.createBuffer(1, pcm.length, rate);
    buf.getChannelData(0).set(pcm);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    currentBufferSource = src;
    src.onended = () => {
      if (currentBufferSource === src) currentBufferSource = null;
      if (token === speakSeq) options.onend?.();
    };
    options.onstart?.();
    src.start(0);
  } catch (err) {
    options.onerror?.(err);
  }
}

export function getAllVoicesForLang(lang = 'de') {
  if (!globalVoices || globalVoices.length === 0) {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      globalVoices = window.speechSynthesis.getVoices();
    }
  }
  return globalVoices.filter(v => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
}

/**
 * Returns the best matching browser voice for a language according to the current settings.
 */
export function getActiveVoice(lang = 'de') {
  if (!globalVoices || globalVoices.length === 0) {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      globalVoices = window.speechSynthesis.getVoices();
    }
  }

  const matching = globalVoices.filter(v => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
  if (matching.length === 0) {
    return globalVoices[0] || null;
  }

  const preferredUri = getSelectedVoiceUri();
  if (preferredUri) {
    const explicitlyPicked = matching.find(v => v.voiceURI === preferredUri);
    if (explicitlyPicked) return explicitlyPicked;
  }

  const mode = getVoiceMode();
  if (mode === 'system') {
    return matching.find(v => v.localService && v.default) || matching.find(v => v.localService) || matching.find(v => v.default) || matching[0];
  }

  const naturalPatterns = [/natural/i, /google/i, /enhanced/i, /premium/i, /neural/i, /siri/i, /online/i];
  for (const pattern of naturalPatterns) {
    const found = matching.find(v => pattern.test(v.name));
    if (found) return found;
  }

  const remoteVoice = matching.find(v => !v.localService);
  if (remoteVoice) return remoteVoice;

  return matching[0];
}

function speakBrowser(text, lang, options = {}, { mode = getVoiceMode(), stop = true } = {}) {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    options.onerror?.(new Error('speechSynthesis unavailable'));
    return null;
  }
  if (stop) stopCurrentAudio();

  const params = loadTtsParams();
  const utter = new SpeechSynthesisUtterance(text);
  const voice = getActiveVoice(lang);

  if (voice) {
    utter.voice = voice;
    utter.lang = voice.lang;
  } else {
    utter.lang = lang.startsWith('de') ? 'de-DE' : 'en-US';
  }

  const baseRate = options.rate ?? (mode === 'premium' ? 0.95 : 1.0);
  const pitchFactor = Math.pow(2, (params.pitch || 0) / 12);
  const basePitch = options.pitch ?? (mode === 'premium' ? 1.05 : 1.0);
  utter.rate = Math.max(0.5, Math.min(2.0, baseRate * (params.speed || 1)));
  utter.pitch = Math.max(0.5, Math.min(2.0, basePitch * pitchFactor));

  if (options.onstart) utter.onstart = options.onstart;
  if (options.onend) utter.onend = options.onend;
  if (options.onerror) utter.onerror = options.onerror;

  window.speechSynthesis.speak(utter);
  return utter;
}

async function speakOfflineAsync(text, lang, options, token, signal) {
  const base = (lang || getAppLanguage() || 'de').toLowerCase().split('-')[0];
  const params = loadTtsParams();
  const effectiveSpeed = options.rate ? Math.max(0.5, Math.min(2.0, options.rate * params.speed)) : params.speed;
  const synthParams = { ...params, speed: effectiveSpeed };

  try {
    const { engineById, supports, avail } = await loadOfflineEngines();
    if (signal.aborted || token !== speakSeq) return;

    const wantEngineId = getOfflineEngine();
    let engine = engineById(wantEngineId);
    if (!engine || !avail[engine.id]?.ok || !supports(engine, base)) {
      engine = engineById('piper');
    }
    if (!engine || !avail[engine.id]?.ok || !supports(engine, base)) {
      speakBrowser(text, lang, options, { mode: 'premium', stop: false });
      return;
    }

    let voiceId = getOfflineVoice(base);
    if (engine.id === 'piper') {
      const voices = await engine.voices(base);
      if (signal.aborted || token !== speakSeq) return;
      const cachedVoices = voices.filter((v) => v.cached);
      if (voiceId && !voices.some((v) => v.id === voiceId)) voiceId = '';
      // If user explicitly requested download (e.g. Test voice button), allow downloading;
      // otherwise during live gameplay, use a cached voice or fall back immediately to browser speech
      // so the kid never waits for a 60 MB download mid-game.
      if (!options.allowDownload) {
        const selectedCached = voiceId && cachedVoices.some((v) => v.id === voiceId);
        if (!selectedCached) {
          if (cachedVoices.length) {
            voiceId = cachedVoices[0].id;
          } else {
            speakBrowser(text, lang, options, { mode: 'premium', stop: false });
            return;
          }
        }
      } else if (!voiceId) {
        voiceId = cachedVoices[0]?.id || voices[0]?.id || '';
      }
    } else {
      const rawVoices = await engine.voices(base);
      const voices = rawVoices.filter((v) => v?.id && v.id !== '__custom__');
      if (signal.aborted || token !== speakSeq) return;
      if (!voices.length) {
        speakBrowser(text, lang, options, { mode: 'premium', stop: false });
        return;
      }
      if (!voiceId || !voices.some((v) => v.id === voiceId)) voiceId = voices[0].id;
      if (!options.allowDownload && !engine.prepared?.({ lang: base })) {
        speakBrowser(text, lang, options, { mode: 'premium', stop: false });
        return;
      }
    }

    const cacheKey = JSON.stringify([
      engine.id, voiceId, base,
      synthParams.speed.toFixed(2), synthParams.pitch.toFixed(1),
      synthParams.noiseScale.toFixed(2), synthParams.noiseW.toFixed(2),
      synthParams.sentenceSilence.toFixed(2), text.trim(),
    ]);
    const hit = pcmCacheGet(cacheKey);
    if (hit) {
      playPcmBuffer(hit.pcm, hit.rate, token, options);
      return;
    }

    const out = await engine.speak(text.trim(), {
      lang: base,
      voice: voiceId,
      signal,
      ...synthParams,
      onStatus: options.onStatus,
    });
    if (signal.aborted || token !== speakSeq) return;
    if (out?.pcm?.length) {
      pcmCacheSet(cacheKey, out);
      playPcmBuffer(out.pcm, out.rate, token, options);
    } else {
      options.onend?.();
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal.aborted || token !== speakSeq) return;
    // Graceful fallback to browser speech so kid games stay responsive
    speakBrowser(text, lang, options, { mode: 'premium', stop: false });
  }
}

/**
 * Speak text with active voice mode (Offline AI Piper/Phonon or Browser speechSynthesis).
 */
export function speakWithActiveVoice(text, lang = 'de', options = {}) {
  if (!text || !String(text).trim()) return null;
  const mode = getVoiceMode();

  if (mode === 'offline') {
    stopCurrentAudio();
    ensureAudioCtx(); // unlock AudioContext inside user gesture
    const token = speakSeq;
    const abort = new AbortController();
    currentAbort = abort;
    speakOfflineAsync(String(text), lang, options, token, abort.signal);
    return { cancel: () => stopCurrentAudio() };
  }

  return speakBrowser(String(text), lang, options, { mode, stop: true });
}

if (typeof window !== 'undefined') {
  window.tcSpeak = speakWithActiveVoice;
  window.tcStopSpeak = stopCurrentAudio;
  window.tcGetActiveVoice = getActiveVoice;
  window.tcGetAppLanguage = getAppLanguage;
  window.tcSetAppLanguage = setAppLanguage;
}

export class VoiceSelector extends LitElement {
  static properties = {
    lang: { type: String },
    isOpen: { state: true },
    _mode: { state: true },
    _appLang: { state: true },
    _voiceUri: { state: true },
    _offlineEngine: { state: true },
    _offlineEngines: { state: true },
    _offlineVoice: { state: true },
    _offlineVoices: { state: true },
    _offlinePacks: { state: true },
    _activeEngineMeta: { state: true },
    _profiles: { state: true },
    _activeProfileId: { state: true },
    _params: { state: true },
    _busy: { state: true },
    _status: { state: true },
    _error: { state: true },
  };

  static styles = css`
    :host {
      display: inline-block;
      vertical-align: middle;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      user-select: none;
      -webkit-user-select: none;
    }

    .btn-settings {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid #CBD5E1;
      background: #FFFFFF;
      font-size: 1.1rem;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
      transition: transform 0.15s, background 0.15s, border-color 0.15s;
      outline: none;
      padding: 0;
      color: #334155;
    }

    .btn-settings:hover {
      transform: scale(1.06);
      border-color: #94A3B8;
      background: #F8FAFC;
    }

    .btn-settings:active {
      transform: scale(0.92);
    }

    /* Modal Backdrop */
    .settings-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(4px);
      z-index: 10000;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      box-sizing: border-box;
      animation: fadeIn 0.18s ease-out;
    }

    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    /* Settings Pane Card */
    .settings-pane {
      background: #FFFFFF;
      color: #1E293B;
      border-radius: 20px;
      width: 100%;
      max-width: 460px;
      max-height: 90vh;
      max-height: 90dvh;
      overflow-y: auto;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.35);
      border: 2px solid #E2E8F0;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      animation: popIn 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }

    @keyframes popIn {
      from { transform: scale(0.92); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }

    .pane-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px;
      border-bottom: 1px solid #E2E8F0;
      flex-shrink: 0;
    }

    .pane-title {
      font-size: 1.15rem;
      font-weight: 800;
      margin: 0;
      display: flex;
      align-items: center;
      gap: 8px;
      color: #1E293B;
    }

    .btn-close {
      background: #F1F5F9;
      border: none;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      cursor: pointer;
      font-size: 1rem;
      font-weight: 800;
      color: #64748B;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s;
    }
    .btn-close:hover { background: #E2E8F0; }

    .pane-body {
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .setting-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .section-label {
      font-size: 0.78rem;
      text-transform: uppercase;
      font-weight: 800;
      letter-spacing: 0.5px;
      color: #64748B;
    }

    .btn-mini {
      padding: 3px 9px;
      border-radius: 8px;
      border: 1px solid #CBD5E1;
      background: #F8FAFC;
      color: #334155;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-mini:hover:not(:disabled) { border-color: #4E54C8; color: #3730A3; background: #EEF2FF; }
    .btn-mini:disabled { opacity: 0.45; cursor: default; }

    /* Option Pill Row */
    .pill-group {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }

    .pill-btn {
      flex: 1 1 95px;
      padding: 9px 10px;
      border-radius: 12px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      font-weight: 800;
      font-size: 0.85rem;
      color: #334155;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: all 0.15s;
    }

    .pill-btn.active {
      border-color: #4E54C8;
      background: #EEF2FF;
      color: #3730A3;
      box-shadow: 0 2px 8px rgba(78, 84, 200, 0.18);
    }

    /* Select Dropdown */
    .voice-select {
      width: 100%;
      padding: 9px 11px;
      border-radius: 12px;
      border: 2px solid #E2E8F0;
      background: #F8FAFC;
      font-family: inherit;
      font-size: 0.86rem;
      color: #1E293B;
      font-weight: 600;
      outline: none;
      cursor: pointer;
    }
    .voice-select:focus {
      border-color: #4E54C8;
    }

    /* Offline packs list */
    .pack-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: 170px;
      overflow-y: auto;
      padding: 8px;
      border-radius: 12px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
    }

    .pack-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.82rem;
    }

    .pack-name {
      flex: 1;
      color: #1E293B;
      font-weight: 600;
    }

    .pack-meta {
      color: #64748B;
      font-weight: 500;
      font-size: 0.76rem;
    }

    .badge-ok {
      color: #059669;
      font-weight: 800;
      font-size: 0.78rem;
    }

    .hint-box {
      font-size: 0.8rem;
      color: #475569;
      background: #F1F5F9;
      border-radius: 10px;
      padding: 7px 10px;
      line-height: 1.35;
    }

    .status-line {
      font-size: 0.8rem;
      color: #4E54C8;
      font-weight: 600;
    }

    .error-line {
      font-size: 0.8rem;
      color: #DC2626;
      font-weight: 600;
    }

    /* Sliders */
    .sliders {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px 14px;
      padding: 10px 12px;
      border-radius: 12px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
    }

    .slider-item {
      display: flex;
      flex-direction: column;
      gap: 3px;
      font-size: 0.78rem;
      color: #475569;
      font-weight: 700;
    }

    .slider-head {
      display: flex;
      justify-content: space-between;
      gap: 4px;
    }

    .slider-val {
      color: #1E293B;
      font-variant-numeric: tabular-nums;
    }

    .slider-item input[type="range"] {
      width: 100%;
      accent-color: #4E54C8;
      margin: 0;
    }

    /* Test Speech Button */
    .btn-test-speech {
      padding: 9px 14px;
      border-radius: 12px;
      border: none;
      background: linear-gradient(135deg, #4E54C8, #6366F1);
      color: #FFFFFF;
      font-weight: 800;
      font-size: 0.9rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 4px 12px rgba(78, 84, 200, 0.25);
      transition: transform 0.1s;
    }
    .btn-test-speech:disabled { opacity: 0.55; cursor: default; }
    .btn-test-speech:active:not(:disabled) {
      transform: scale(0.97);
    }

    .pane-footer {
      padding: 12px 18px 16px;
      border-top: 1px solid #E2E8F0;
      display: flex;
      justify-content: flex-end;
    }

    .btn-done {
      background: #10B981;
      color: #fff;
      border: none;
      border-radius: 999px;
      padding: 8px 24px;
      font-weight: 800;
      font-size: 0.95rem;
      cursor: pointer;
      box-shadow: 0 3px 10px rgba(16, 185, 129, 0.3);
    }
    .btn-done:active {
      transform: scale(0.95);
    }
  `;

  constructor() {
    super();
    this.lang = 'de';
    this.isOpen = false;
    this._mode = getVoiceMode();
    this._appLang = getAppLanguage();
    this._voiceUri = getSelectedVoiceUri();
    this._offlineEngine = getOfflineEngine();
    this._offlineEngines = [];
    this._offlineVoice = getOfflineVoice(this._appLang);
    this._offlineVoices = [];
    this._offlinePacks = [];
    this._activeEngineMeta = null;
    this._profiles = mergeProfiles([], this._appLang);
    this._activeProfileId = getActiveProfileId();
    this._params = getVoiceParams();
    this._busy = false;
    this._status = '';
    this._error = '';
  }

  connectedCallback() {
    super.connectedCallback();
    this._unsubscribe = onVoiceChange(() => {
      this._mode = getVoiceMode();
      this._appLang = getAppLanguage();
      this._voiceUri = getSelectedVoiceUri();
      this._offlineEngine = getOfflineEngine();
      this._offlineVoice = getOfflineVoice(this._appLang);
      this._params = getVoiceParams();
      if (this.isOpen && this._mode === 'offline') this._refreshOffline();
      this.requestUpdate();
    });
    this._unsubProfiles = onProfilesChange(() => {
      this._activeProfileId = getActiveProfileId();
      if (this.isOpen) this._refreshOffline();
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._unsubscribe) this._unsubscribe();
    if (this._unsubProfiles) this._unsubProfiles();
  }

  openSettings() {
    this.isOpen = true;
    this._params = getVoiceParams();
    this._error = '';
    this._refreshOffline();
  }

  closeSettings() {
    this.isOpen = false;
  }

  changeLang(newLang) {
    this._appLang = newLang;
    setAppLanguage(newLang);
    this.lang = newLang;
    this._offlineVoice = getOfflineVoice(newLang);
    if (this._mode === 'offline') this._refreshOffline();
    this.requestUpdate();
  }

  changeMode(newMode) {
    this._mode = newMode;
    setVoiceMode(newMode);
    this._error = '';
    if (newMode === 'offline') this._refreshOffline();
    this.requestUpdate();
  }

  changeOfflineEngine(engineId) {
    this._offlineEngine = engineId;
    setOfflineEngine(engineId);
    this._refreshOffline();
  }

  handleVoiceSelect(e) {
    const uri = e.target.value;
    this._voiceUri = uri;
    setSelectedVoiceUri(uri);
    this.requestUpdate();
  }

  handleOfflineVoiceSelect(e) {
    const id = e.target.value;
    const effLang = this._appLang || this.lang || 'de';
    this._offlineVoice = id;
    setOfflineVoice(id, effLang);
    const chosen = this._offlineVoices.find((v) => v.id === id);
    if (chosen?.params && typeof chosen.params === 'object') {
      this._params = setVoiceParams({ ...DEFAULT_TTS_PARAMS, ...chosen.params });
    }
    this.requestUpdate();
  }

  _setParam(key, val) {
    this._params = setVoiceParams({ ...this._params, [key]: Number(val) });
  }

  _resetParams() {
    this._params = setVoiceParams({ ...DEFAULT_TTS_PARAMS });
  }

  async _applyProfile(p) {
    if (!p) return;
    this._activeProfileId = p.id;
    setActiveProfileId(p.id);
    if (p.lang && (p.lang === 'de' || p.lang === 'en')) {
      this._appLang = p.lang;
      setAppLanguage(p.lang);
      this.lang = p.lang;
    }
    if (p.params) {
      this._params = setVoiceParams({ ...DEFAULT_TTS_PARAMS, ...p.params });
    }
    if (p.engine === 'browser') {
      this._mode = 'system';
      setVoiceMode('system');
      this._voiceUri = p.voice || '';
      setSelectedVoiceUri(this._voiceUri);
    } else {
      this._mode = 'offline';
      setVoiceMode('offline');
      this._offlineEngine = p.engine;
      setOfflineEngine(p.engine);
      if (p.voice) {
        const effLang = p.lang || this._appLang || this.lang || 'de';
        this._offlineVoice = p.voice;
        setOfflineVoice(p.voice, effLang);
      }
      await this._refreshOffline();
    }
    this.requestUpdate();
  }

  async _refreshOffline() {
    const effLang = (this._appLang || this.lang || 'de').toLowerCase().split('-')[0];
    try {
      const { ENGINES, engineById, supports, avail } = await loadOfflineEngines();
      const cloning = ENGINES.find((e) => e.clones && avail[e.id]?.ok);
      const privVoices = cloning ? (await cloning.voices(effLang).catch(() => [])).filter((v) => v?.id && v.id !== '__custom__') : [];
      this._profiles = mergeProfiles(privVoices, effLang);
      this._activeProfileId = getActiveProfileId();

      const usable = ENGINES.filter((e) => avail[e.id]?.ok && supports(e, effLang));
      this._offlineEngines = usable.map((e) => ({
        id: e.id,
        label: e.id === 'piper' ? 'Piper' : e.id === 'phonon' ? 'Phonon (EN)' : (e.clones ? 'Saved Voices' : e.label),
        icon: e.id === 'piper' ? '🎙️' : e.id === 'phonon' ? '⚡' : (e.clones ? '🔒' : '🧠'),
        clones: !!e.clones,
        perVoiceDownload: !!e.perVoiceDownload,
        ready: !!e.prepared?.({ lang: effLang }),
        note: e.note || '',
      }));

      let activeId = this._offlineEngine;
      if (!usable.some((e) => e.id === activeId)) {
        activeId = usable.find((e) => e.id === 'piper')?.id || usable[0]?.id || 'piper';
      }
      const active = engineById(activeId);
      this._activeEngineMeta = this._offlineEngines.find((x) => x.id === activeId) || null;

      const rawVoices = active ? await active.voices(effLang).catch(() => []) : [];
      this._offlineVoices = rawVoices.filter((v) => v?.id && v.id !== '__custom__');
      this._offlinePacks = (active?.perVoiceDownload && active?.packs) ? await active.packs(effLang).catch(() => []) : [];

      let saved = getOfflineVoice(effLang);
      if (saved && !this._offlineVoices.some((v) => v.id === saved)) saved = '';
      if (!saved && this._offlineVoices.length) {
        const firstCached = this._offlineVoices.find((v) => v.cached);
        saved = firstCached?.id || this._offlineVoices[0].id;
        setOfflineVoice(saved, effLang);
      }
      this._offlineVoice = saved;
    } catch (err) {
      this._error = err.message;
    }
  }

  async _downloadPack(packId) {
    const effLang = (this._appLang || this.lang || 'de').toLowerCase().split('-')[0];
    this._busy = true;
    this._error = '';
    try {
      const { engineById } = await loadOfflineEngines();
      const isEnginePrepare = packId.startsWith('__engine__:');
      const engine = isEnginePrepare ? engineById(packId.slice('__engine__:'.length)) : engineById('piper');
      const selected = await engine.prepare(
        (s) => { this._status = s; },
        isEnginePrepare ? { lang: effLang } : { lang: effLang, voice: packId }
      );
      if (selected && !isEnginePrepare) {
        this._offlineVoice = selected;
        setOfflineVoice(selected, effLang);
      }
      await this._refreshOffline();
      this._status = '';
    } catch (err) {
      this._error = err.message;
      this._status = '';
    } finally {
      this._busy = false;
    }
  }

  async _removePack(packId) {
    this._busy = true;
    this._error = '';
    try {
      const { engineById } = await loadOfflineEngines();
      const piper = engineById('piper');
      await piper?.removeCached?.(packId);
      await this._refreshOffline();
    } catch (err) {
      this._error = err.message;
    } finally {
      this._busy = false;
    }
  }

  _usePack(firstVoiceId) {
    const effLang = (this._appLang || this.lang || 'de').toLowerCase().split('-')[0];
    this._offlineVoice = firstVoiceId;
    setOfflineVoice(firstVoiceId, effLang);
  }

  testVoice() {
    const effLang = this._appLang || this.lang || 'de';
    const isDe = effLang.startsWith('de');
    const text = isDe
      ? 'Hallo! Ich spreche mit dieser Stimme.'
      : 'Hello! I am speaking with this voice.';
    this._error = '';
    if (this._mode === 'offline') {
      this._busy = true;
      this._status = isDe ? 'Erzeuge Sprache…' : 'Generating speech…';
      speakWithActiveVoice(text, effLang, {
        allowDownload: true,
        onStatus: (s) => { this._status = s; },
        onstart: () => { this._status = isDe ? 'Spricht…' : 'Speaking…'; },
        onend: () => {
          this._busy = false;
          this._status = '';
          this._refreshOffline();
        },
        onerror: (err) => {
          this._busy = false;
          this._status = '';
          this._error = err?.message || String(err);
        },
      });
    } else {
      speakWithActiveVoice(text, effLang);
    }
  }

  _renderTuning(isDe, isPiper) {
    const p = this._params;
    const custom = !isDefaultTtsParams(p);
    const pitchLabel = `${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1).replace(/\.0$/, '')} st`;
    return html`
      <div class="setting-section">
        <div class="section-head">
          <div class="section-label">${isDe ? 'Stimm-Einstellungen' : 'Voice Tuning'}</div>
          ${custom ? html`<button class="btn-mini" @click=${this._resetParams}>${isDe ? 'Zurücksetzen' : 'Reset'}</button>` : nothing}
        </div>
        <div class="sliders">
          <label class="slider-item">
            <span class="slider-head">
              <span>${isDe ? 'Tempo' : 'Speed'}</span>
              <span class="slider-val">${p.speed.toFixed(2)}×</span>
            </span>
            <input type="range" min="0.5" max="2.0" step="0.05" .value=${String(p.speed)}
                   @input=${(e) => this._setParam('speed', e.target.value)}>
          </label>
          <label class="slider-item">
            <span class="slider-head">
              <span>${isDe ? 'Tonhöhe' : 'Pitch'}</span>
              <span class="slider-val">${pitchLabel}</span>
            </span>
            <input type="range" min="-6" max="6" step="0.5" .value=${String(p.pitch)}
                   @input=${(e) => this._setParam('pitch', e.target.value)}>
          </label>
          ${isPiper ? html`
            <label class="slider-item">
              <span class="slider-head">
                <span>${isDe ? 'Ausdruck' : 'Expressiveness'}</span>
                <span class="slider-val">${p.noiseScale.toFixed(2)}</span>
              </span>
              <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseScale)}
                     @input=${(e) => this._setParam('noiseScale', e.target.value)}>
            </label>
            <label class="slider-item">
              <span class="slider-head">
                <span>${isDe ? 'Rhythmus' : 'Rhythm'}</span>
                <span class="slider-val">${p.noiseW.toFixed(2)}</span>
              </span>
              <input type="range" min="0" max="1.5" step="0.05" .value=${String(p.noiseW)}
                     @input=${(e) => this._setParam('noiseW', e.target.value)}>
            </label>
            <label class="slider-item" style="grid-column: 1 / -1;">
              <span class="slider-head">
                <span>${isDe ? 'Satzpause' : 'Sentence pause'}</span>
                <span class="slider-val">${p.sentenceSilence.toFixed(2)} s</span>
              </span>
              <input type="range" min="0" max="0.8" step="0.05" .value=${String(p.sentenceSilence)}
                     @input=${(e) => this._setParam('sentenceSilence', e.target.value)}>
            </label>
          ` : nothing}
        </div>
      </div>
    `;
  }

  _renderOfflineSection(effectiveLang, isDe) {
    const meta = this._activeEngineMeta;
    const activeId = meta?.id || 'piper';
    const isPerVoice = meta ? meta.perVoiceDownload : activeId === 'piper';
    const activeModel = String(this._offlineVoice || '').split('#')[0];
    const cachedCount = this._offlinePacks.filter((p) => p.cached).length;

    return html`
      ${this._offlineEngines.length > 1 ? html`
        <div class="setting-section">
          <div class="section-label">${isDe ? 'Offline-Engine' : 'Offline Engine'}</div>
          <div class="pill-group">
            ${this._offlineEngines.map((eng) => html`
              <button class="pill-btn ${activeId === eng.id ? 'active' : ''}" @click=${() => this.changeOfflineEngine(eng.id)}>
                <span>${eng.icon}</span><span>${eng.label}</span>
              </button>
            `)}
          </div>
        </div>
      ` : nothing}

      <div class="setting-section">
        <div class="section-label">${meta?.clones ? (isDe ? 'Gespeicherte Stimmen-Profile' : 'Saved Voice Profiles') : (isDe ? 'Offline-Stimme' : 'Offline Voice')}</div>
        ${this._offlineVoices.length ? html`
          <select class="voice-select" .value=${this._offlineVoice} @change=${this.handleOfflineVoiceSelect}>
            ${this._offlineVoices.map(v => html`
              <option value="${v.id}" ?selected=${this._offlineVoice === v.id}>${v.label}</option>
            `)}
          </select>
        ` : html`
          <div class="hint-box">
            ${isDe
              ? html`Noch keine gespeicherten Stimmen-Profile. Erstelle &amp; speichere eine Stimme unter <a href="/tts/" style="color:#4E54C8;font-weight:700">/tts/</a>.`
              : html`No saved voice profiles yet. Record &amp; save a voice profile at <a href="/tts/" style="color:#4E54C8;font-weight:700">/tts/</a>.`}
          </div>
        `}
      </div>

      ${!isPerVoice ? html`
        <div class="hint-box">
          ${meta?.ready
            ? `✓ ${meta.label} model is ready in memory.`
            : html`${meta?.note || `${meta?.label || activeId} offline model.`} <button class="btn-mini" ?disabled=${this._busy} @click=${() => this._downloadPack(`__engine__:${activeId}`)}>⬇ ${isDe ? 'Jetzt laden' : 'Load now'}</button>`}
        </div>
      ` : html`
        <div class="setting-section">
          <div class="section-head">
            <div class="section-label">${isDe ? `Herunterladbare Stimmen (${cachedCount} gespeichert)` : `Downloadable Voices (${cachedCount} cached)`}</div>
          </div>
          <div class="pack-list">
            ${this._offlinePacks.map(p => html`
              <div class="pack-row">
                <span class="pack-name">
                  ${p.cached ? '✓ ' : ''}${p.label}
                  <span class="pack-meta">(${p.mb} MB${p.speakers > 1 ? `, ${p.speakers}×` : ''})</span>
                </span>
                ${p.cached ? html`
                  ${activeModel === p.id
                    ? html`<span class="badge-ok">${isDe ? 'aktiv' : 'active'}</span>`
                    : html`<button class="btn-mini" ?disabled=${this._busy} @click=${() => this._usePack(p.firstVoiceId)}>${isDe ? 'Nutzen' : 'Use'}</button>`}
                  <button class="btn-mini" ?disabled=${this._busy} title="${isDe ? 'Aus Browser-Speicher löschen' : 'Remove from browser cache'}" @click=${() => this._removePack(p.id)}>🗑</button>
                ` : html`
                  <button class="btn-mini" ?disabled=${this._busy} @click=${() => this._downloadPack(p.id)}>⬇ ${isDe ? 'Laden' : 'Get'}</button>
                `}
              </div>
            `)}
          </div>
          <div class="hint-box">
            ${isDe
              ? 'Hinweis (Drittanbieter): Beim Laden einer Stimme verbindet sich dein Browser direkt mit huggingface.co (und ggf. cdn.jsdelivr.net). Danach läuft alles 100 % offline im Browser-Speicher.'
              : 'Third-party notice: downloading a voice connects your browser directly to huggingface.co (and cdn.jsdelivr.net if needed). Once cached, synthesis runs 100 % offline.'}
            ${!cachedCount ? html` ${isDe
              ? 'Solange keine Stimme geladen ist, springt im Spiel automatisch die Browser-Stimme ein.'
              : 'Until a voice is downloaded, games automatically fall back to the browser voice.'}` : nothing}
          </div>
        </div>
      `}
    `;
  }

  render() {
    const effectiveLang = this._appLang || this.lang || 'de';
    const isDe = effectiveLang.startsWith('de');
    const availableVoices = getAllVoicesForLang(effectiveLang);
    const isOffline = this._mode === 'offline';
    const isPiper = isOffline && (this._activeEngineMeta ? this._activeEngineMeta.id === 'piper' : this._offlineEngine === 'piper');

    return html`
      <button
        class="btn-settings"
        @click=${this.openSettings}
        title="${isDe ? 'Einstellungen: Sprache & Stimme' : 'Settings: Language & Voice'}"
        aria-label="Settings"
      >
        ⚙️
      </button>

      ${this.isOpen ? html`
        <div class="settings-backdrop" @click=${(e) => { if (e.target.classList.contains('settings-backdrop')) this.closeSettings(); }}>
          <div class="settings-pane" role="dialog" aria-modal="true">
            <div class="pane-header">
              <h2 class="pane-title">
                <span>⚙️</span>
                <span>${isDe ? 'Einstellungen' : 'Settings'}</span>
              </h2>
              <button class="btn-close" @click=${this.closeSettings} aria-label="Schließen">✕</button>
            </div>

            <div class="pane-body">
              <!-- Unified Voice Profiles -->
              ${this._profiles.length ? html`
                <div class="setting-section">
                  <div class="section-head">
                    <div class="section-label">${isDe ? 'Stimmen-Profile' : 'Voice Profiles'}</div>
                    <a href="/tts/" class="btn-mini" style="text-decoration:none;color:#4E54C8">＋ ${isDe ? 'Neu / Verwalten' : 'New / Manage'}</a>
                  </div>
                  <div class="pill-group" style="flex-wrap:wrap">
                    ${this._profiles.map((p) => html`
                      <button class="pill-btn ${p.id === this._activeProfileId ? 'active' : ''}"
                              style="flex:0 1 auto;padding:6px 10px"
                              @click=${() => this._applyProfile(p)}>
                        <span>${p.emoji}</span>
                        <span>${p.name}</span>
                      </button>
                    `)}
                  </div>
                </div>
              ` : nothing}

              <!-- Sprache / Language -->
              <div class="setting-section">
                <div class="section-label">${isDe ? 'Sprache / Language' : 'Language'}</div>
                <div class="pill-group">
                  <button
                    class="pill-btn ${effectiveLang === 'de' ? 'active' : ''}"
                    @click=${() => this.changeLang('de')}
                  >
                    <span>🇩🇪</span>
                    <span>Deutsch</span>
                  </button>
                  <button
                    class="pill-btn ${effectiveLang === 'en' ? 'active' : ''}"
                    @click=${() => this.changeLang('en')}
                  >
                    <span>🇬🇧</span>
                    <span>English</span>
                  </button>
                </div>
              </div>

              <!-- Stimme / Voice Mode -->
              <div class="setting-section">
                <div class="section-label">${isDe ? 'Stimmen-Engine' : 'Voice Engine'}</div>
                <div class="pill-group">
                  <button
                    class="pill-btn ${this._mode === 'system' ? 'active' : ''}"
                    @click=${() => this.changeMode('system')}
                  >
                    <span>🤖</span>
                    <span>${isDe ? 'Lokal (Offline)' : 'Local (Offline)'}</span>
                  </button>
                  <button
                    class="pill-btn ${this._mode === 'offline' ? 'active' : ''}"
                    @click=${() => this.changeMode('offline')}
                  >
                    <span>🧠</span>
                    <span>Offline AI</span>
                  </button>
                  <button
                    class="pill-btn ${this._mode === 'premium' ? 'active' : ''}"
                    @click=${() => this.changeMode('premium')}
                  >
                    <span>☁️</span>
                    <span>${isDe ? 'Browser (Online)' : 'Browser (Online)'}</span>
                  </button>
                </div>
              </div>

              ${isOffline ? this._renderOfflineSection(effectiveLang, isDe) : html`
                <!-- Browser Voice selection dropdown -->
                <div class="setting-section">
                  <div class="section-label">${isDe ? 'Browser-Stimme' : 'Browser Voice'}</div>
                  <select class="voice-select" .value=${this._voiceUri} @change=${this.handleVoiceSelect}>
                    <option value="">${isDe ? '✨ Automatisch beste Stimme' : '✨ Automatic best voice'}</option>
                    ${availableVoices.map(v => html`
                      <option value="${v.voiceURI}" ?selected=${this._voiceUri === v.voiceURI}>
                        ${v.name} (${v.lang})
                      </option>
                    `)}
                  </select>
                  <div class="hint-box">
                    ${isDe
                      ? 'Hinweis: Online-/Natural-Stimmen des Browsers können Text über Dienste des Browser-Anbieters (z. B. Google/Microsoft/Apple) verarbeiten. Für 100 % Offline-Betrieb nutze „Offline AI“.'
                      : 'Note: Online/Natural browser voices may send text to your browser/OS vendor (Google/Microsoft/Apple). Choose “Offline AI” for 100 % local speech.'}
                  </div>
                </div>
              `}

              ${this._renderTuning(isDe, isPiper)}

              ${this._status ? html`<div class="status-line">${this._status}</div>` : nothing}
              ${this._error ? html`<div class="error-line">${this._error}</div>` : nothing}

              <!-- Test Button -->
              <button class="btn-test-speech" ?disabled=${this._busy} @click=${this.testVoice}>
                <span>🗣️</span>
                <span>${this._busy ? (isDe ? 'Arbeitet…' : 'Working…') : (isDe ? 'Stimme jetzt testen' : 'Test voice now')}</span>
              </button>
            </div>

            <div class="pane-footer">
              <button class="btn-done" @click=${this.closeSettings}>
                ${isDe ? 'Fertig' : 'Done'} ✓
              </button>
            </div>
          </div>
        </div>
      ` : ''}
    `;
  }
}

customElements.get('tc-voice-selector') || customElements.define('tc-voice-selector', VoiceSelector);
customElements.get('tc-settings-pane') || customElements.define('tc-settings-pane', class extends VoiceSelector {});
