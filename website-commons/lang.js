/**
 * Single source of truth for the site-wide preferred language.
 *
 * - Preference lives in localStorage under `tc-lang` (2-letter ISO code: 'de', 'en', 'fr', ...).
 *   Shared with <tc-voice-selector>, <tc-tts>, Picture Book, and kids games.
 * - No stored value falls back to matching `navigator.language`, or the caller's fallback.
 * - Sets `<html lang="...">` and syncs across open tabs via BroadcastChannel + storage events.
 *
 * Zero dependencies — safe to import anywhere.
 */

const KEY = 'tc-lang';
const CHANNEL = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tc-lang-sync') : null;

export const SITE_LANGS = Object.freeze([
    {code: 'de', bcp47: 'de-DE', label: 'Deutsch', short: 'DE', flag: '🇩🇪'},
    {code: 'en', bcp47: 'en-US', label: 'English', short: 'EN', flag: '🇬🇧'},
    {code: 'fr', bcp47: 'fr-FR', label: 'Français', short: 'FR', flag: '🇫🇷'},
    {code: 'es', bcp47: 'es-ES', label: 'Español', short: 'ES', flag: '🇪🇸'},
    {code: 'it', bcp47: 'it-IT', label: 'Italiano', short: 'IT', flag: '🇮🇹'},
    {code: 'ro', bcp47: 'ro-RO', label: 'Română', short: 'RO', flag: '🇷🇴'},
    {code: 'pt', bcp47: 'pt-PT', label: 'Português', short: 'PT', flag: '🇵🇹'},
    {code: 'nl', bcp47: 'nl-NL', label: 'Nederlands', short: 'NL', flag: '🇳🇱'},
]);

const KNOWN_CODES = new Set(SITE_LANGS.map((l) => l.code));
const listeners = new Set();

export function normalizeLang(raw, fallback = 'en') {
    const base = String(raw || '').trim().toLowerCase().split(/[-_]/)[0];
    if (KNOWN_CODES.has(base)) return base;
    const fb = String(fallback || 'en').trim().toLowerCase().split(/[-_]/)[0];
    return KNOWN_CODES.has(fb) ? fb : 'en';
}

export function getStoredPreferredLang() {
    try {
        const v = localStorage.getItem(KEY);
        if (!v) return null;
        const base = v.trim().toLowerCase().split(/[-_]/)[0];
        return KNOWN_CODES.has(base) ? base : null;
    } catch {
        return null;
    }
}

function browserLang() {
    if (typeof navigator === 'undefined') return null;
    const candidates = [...(navigator.languages || []), navigator.language].filter(Boolean);
    for (const c of candidates) {
        const base = String(c).toLowerCase().split(/[-_]/)[0];
        if (KNOWN_CODES.has(base)) return base;
    }
    return null;
}

/** Return the user's preferred 2-letter language code ('de', 'en', ...). */
export function getPreferredLang(fallback = 'en') {
    return getStoredPreferredLang() ?? browserLang() ?? normalizeLang(fallback, 'en');
}

/** Return the BCP-47 tag (e.g. 'de-DE', 'en-US') for the preferred language. */
export function getPreferredBcp47(fallback = 'en-US') {
    const code = getPreferredLang(fallback);
    const meta = SITE_LANGS.find((l) => l.code === code);
    return meta ? meta.bcp47 : fallback;
}

function applyLang(lang, {emit = true} = {}) {
    const clean = normalizeLang(lang, 'en');
    if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = clean;
        document.documentElement.dataset.lang = clean;
    }
    if (emit) {
        for (const fn of listeners) {
            try { fn(clean); } catch { /* ignore */ }
        }
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('tc-language-change', {detail: {lang: clean}}));
        }
    }
    return clean;
}

export function setPreferredLang(lang) {
    const clean = normalizeLang(lang, 'en');
    try {
        localStorage.setItem(KEY, clean);
    } catch { /* private mode: still apply in memory */ }
    CHANNEL?.postMessage({lang: clean});
    return applyLang(clean, {emit: true});
}

export function onPreferredLangChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

applyLang(getPreferredLang('en'), {emit: false});

if (CHANNEL) {
    CHANNEL.onmessage = (e) => {
        if (e.data?.lang) applyLang(e.data.lang, {emit: true});
    };
}

if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
        if (e.key === KEY && e.newValue) applyLang(e.newValue, {emit: true});
    });
}
