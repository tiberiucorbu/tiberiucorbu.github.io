/**
 * Unified Voice Profiles store shared across <tc-tts> and <tc-voice-selector>.
 *
 * A Voice Profile is a first-class reusable character/voice preset:
 *   {
 *     id, emoji, name, lang,
 *     engine: 'browser' | 'piper' | 'phonon' | string,
 *     voice: string,
 *     params: { speed, pitch, noiseScale, noiseW, sentenceSilence },
 *     refText?: string,      // optional reference transcript for cloning engines
 *     clipUrl?: string,      // optional local URL for saved external voice samples
 *     slug?: string,         // optional local disk slug when backed by a local host
 *     builtin?: boolean,     // true for the immutable Browser Default profile
 *     privateDisk?: boolean, // true when backed by an external local host voice store
 *   }
 */

import {DEFAULT_TTS_PARAMS, normalizeTtsParams} from './params.js';

const STORAGE_KEY = 'tc-tts-profiles-v1';
const ACTIVE_KEY = 'tc-tts-active-profile';
const CHANNEL = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tc-tts-profiles') : null;

export const DEFAULT_BROWSER_PROFILE = Object.freeze({
    id: 'builtin-browser',
    emoji: '🌐',
    name: 'Browser Default (Chrome)',
    lang: 'en',
    engine: 'browser',
    voice: '',
    params: {...DEFAULT_TTS_PARAMS},
    builtin: true,
});

const listeners = new Set();

function notify() {
    for (const fn of listeners) {
        try { fn(); } catch { /* ignore */ }
    }
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('tc-profiles-change'));
    }
}

if (CHANNEL) {
    CHANNEL.onmessage = () => {
        for (const fn of listeners) {
            try { fn(); } catch { /* ignore */ }
        }
    };
}

export function onProfilesChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function normalizeProfile(raw, fallbackLang = 'en') {
    if (!raw || typeof raw !== 'object') return {...DEFAULT_BROWSER_PROFILE, params: {...DEFAULT_TTS_PARAMS}};
    const id = String(raw.id || '').trim() || `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    return {
        id,
        emoji: String(raw.emoji || '🗣️').trim() || '🗣️',
        name: String(raw.name || 'Unnamed Voice').trim() || 'Unnamed Voice',
        lang: String(raw.lang || fallbackLang || 'en').toLowerCase().split('-')[0],
        engine: String(raw.engine || 'browser').trim() || 'browser',
        voice: String(raw.voice || ''),
        params: normalizeTtsParams(raw.params || DEFAULT_TTS_PARAMS),
        refText: typeof raw.refText === 'string' ? raw.refText : (typeof raw.transcript === 'string' ? raw.transcript : ''),
        clipUrl: typeof raw.clipUrl === 'string' ? raw.clipUrl : (typeof raw.url === 'string' ? raw.url : ''),
        slug: typeof raw.slug === 'string' ? raw.slug : '',
        builtin: Boolean(raw.builtin),
        privateDisk: Boolean(raw.privateDisk),
    };
}

export function loadLocalProfiles() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(parsed)) return [];
        return parsed.map((p) => normalizeProfile(p)).filter((p) => !p.builtin && !p.privateDisk);
    } catch {
        return [];
    }
}

function saveLocalProfiles(list) {
    const clean = list.filter((p) => !p.builtin && !p.privateDisk).map((p) => normalizeProfile(p));
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
    CHANNEL?.postMessage({type: 'changed'});
    notify();
    return clean;
}

export function upsertLocalProfile(profile) {
    const norm = normalizeProfile(profile);
    norm.builtin = false;
    norm.privateDisk = false;
    const list = loadLocalProfiles();
    const idx = list.findIndex((p) => p.id === norm.id);
    if (idx >= 0) list[idx] = norm;
    else list.push(norm);
    saveLocalProfiles(list);
    return norm;
}

export function deleteLocalProfile(id) {
    const list = loadLocalProfiles().filter((p) => p.id !== id);
    saveLocalProfiles(list);
}

/** Serialize profiles into a portable JSON payload usable by both browsers and the in-house CLI. */
export function exportProfilesPayload(profiles = null) {
    const list = (Array.isArray(profiles) ? profiles : loadLocalProfiles())
        .filter((p) => p && !p.builtin)
        .map((p) => {
            const norm = normalizeProfile(p);
            return {
                id: norm.id,
                slug: norm.slug || norm.name.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || norm.id,
                emoji: norm.emoji,
                name: norm.name,
                lang: norm.lang,
                engine: norm.engine,
                voice: norm.voice,
                params: norm.params,
                refText: norm.refText || '',
                privateDisk: Boolean(norm.privateDisk),
            };
        });
    return {
        version: 1,
        exportedAt: new Date().toISOString(),
        profiles: list,
    };
}

/** Import profiles from an exported JSON payload (or bare array) into localStorage. */
export function importProfilesPayload(raw) {
    const items = Array.isArray(raw) ? raw : (Array.isArray(raw?.profiles) ? raw.profiles : null);
    if (!items) throw new Error('Expected a profiles.json object with a "profiles" array.');
    const existing = loadLocalProfiles();
    const byId = new Map(existing.map((p) => [p.id, p]));
    let added = 0;
    let updated = 0;
    for (const item of items) {
        if (!item || typeof item !== 'object' || item.builtin || item.privateDisk) continue;
        const norm = normalizeProfile(item);
        norm.builtin = false;
        norm.privateDisk = false;
        if (byId.has(norm.id)) updated++;
        else added++;
        byId.set(norm.id, norm);
    }
    saveLocalProfiles([...byId.values()]);
    return {added, updated, total: byId.size};
}

export function getActiveProfileId() {
    try {
        return localStorage.getItem(ACTIVE_KEY) || DEFAULT_BROWSER_PROFILE.id;
    } catch {
        return DEFAULT_BROWSER_PROFILE.id;
    }
}

export function setActiveProfileId(id) {
    try {
        localStorage.setItem(ACTIVE_KEY, String(id || DEFAULT_BROWSER_PROFILE.id));
    } catch { /* ignore */ }
    CHANNEL?.postMessage({type: 'active', id});
    notify();
}

/**
 * Build the unified profile list:
 *   1. Built-in Browser Default (Chrome built-in TTS)
 *   2. User-saved localStorage profiles (Browser / Piper / Phonon)
 *   3. Optional external disk-backed voice profiles (when provided by a local host overlay)
 */
export function mergeProfiles(privateDiskVoices = [], fallbackLang = 'en') {
    const builtin = {...DEFAULT_BROWSER_PROFILE, lang: fallbackLang || 'en', params: {...DEFAULT_TTS_PARAMS}};
    const local = loadLocalProfiles();
    const priv = (privateDiskVoices || [])
        .filter((v) => v?.id && v.id !== '__custom__')
        .map((v) => normalizeProfile({
            id: v.id,
            emoji: v.emoji || '🎙️',
            name: v.name || v.label || v.id,
            lang: v.lang || fallbackLang || 'en',
            engine: v.engine || 'piper',
            voice: v.id,
            params: v.params || DEFAULT_TTS_PARAMS,
            refText: v.transcript || '',
            clipUrl: v.url || '',
            slug: v.slug || v.id.replace(/^private:/, ''),
            privateDisk: true,
        }, fallbackLang));

    const seen = new Set([builtin.id]);
    const out = [builtin];
    for (const p of [...priv, ...local]) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        out.push(p);
    }
    return out;
}

/** List native browser speechSynthesis voices filtered by language (or all if none match). */
export function listBrowserVoices(lang = 'en') {
    if (typeof window === 'undefined' || !window.speechSynthesis) return [];
    const all = window.speechSynthesis.getVoices() || [];
    if (!all.length) return [];
    const base = String(lang || 'en').toLowerCase().split('-')[0];
    const matching = all.filter((v) => v.lang?.toLowerCase().startsWith(base));
    const list = matching.length ? matching : all;
    return [
        {id: '', label: 'Automatic best browser voice'},
        ...list.map((v) => ({
            id: v.voiceURI,
            label: `${v.name} (${v.lang})${v.localService ? '' : ' ☁'}`,
        })),
    ];
}

/** Speak live using Chrome / browser built-in speechSynthesis (no WAV/OGG file export). */
export function speakWithBrowserTts(text, {lang = 'en', voice = '', speed = 1, pitch = 0, signal} = {}) {
    return new Promise((resolve, reject) => {
        if (typeof window === 'undefined' || !window.speechSynthesis) {
            reject(new Error('Browser speechSynthesis is not available here.'));
            return;
        }
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(String(text));
        u.lang = lang || 'en';
        u.rate = Math.max(0.5, Math.min(2.0, Number(speed) || 1));
        // Convert semitones (-6..+6) approximately to Web Speech pitch (0.5..1.5)
        u.pitch = Math.max(0.5, Math.min(2.0, Math.pow(2, (Number(pitch) || 0) / 12)));
        if (voice) {
            const match = window.speechSynthesis.getVoices().find((v) => v.voiceURI === voice);
            if (match) u.voice = match;
        }
        const onAbort = () => {
            window.speechSynthesis.cancel();
            reject(new DOMException('Speech aborted', 'AbortError'));
        };
        if (signal) {
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, {once: true});
        }
        u.onend = () => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        };
        u.onerror = (ev) => {
            signal?.removeEventListener('abort', onAbort);
            if (ev.error === 'canceled' || ev.error === 'interrupted') {
                reject(new DOMException('Speech aborted', 'AbortError'));
            } else {
                reject(new Error(ev.error || 'Browser speech failed'));
            }
        };
        window.speechSynthesis.speak(u);
    });
}
