/**
 * Book-level TTS characters & dialogue helpers for Dotspeak.
 *
 * A book keeps 2–5 (or more) editable characters, each with its own language, engine, voice, and
 * tuning parameters (speed, pitch, expressiveness, rhythm, sentence pause). Each individual audio
 * clip in a code can be assigned a character and its own text, and multiple audios can be chained
 * together (`PA(0-n)`) to form multi-character paragraphs/dialogues.
 */

import {DEFAULT_TTS_PARAMS, normalizeTtsParams} from '../tts/params.js';
import {encodeWav} from '../tts/wav.js';
import {toPenWav} from './audio.js';

export const CHAR_LANGS = [
    ['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'],
    ['it', 'Italiano'], ['ro', 'Română'], ['pt', 'Português'], ['nl', 'Nederlands'],
];

const DEFAULT_VOICE_BY_LANG = {
    de: ['de_DE-thorsten-medium', 'de_DE-kerstin-low', 'de_DE-eva_k-x_low', 'de_DE-karlsson-low', 'de_DE-ramona-low'],
    en: ['en_US-kristin-medium', 'en_US-joe-medium', 'en_GB-alba-medium', 'en_US-bryce-medium', 'en_GB-cori-medium'],
    fr: ['fr_FR-siwis-medium', 'fr_FR-upmc-medium#pierre', 'fr_FR-upmc-medium#jessica', 'fr_FR-gilles-low', 'fr_FR-siwis-low'],
    es: ['es_ES-davefx-medium', 'es_ES-sharvard-medium#F', 'es_ES-sharvard-medium#M', 'es_MX-ald-medium', 'es_MX-claude-high'],
    it: ['it_IT-paola-medium', 'it_IT-riccardo-x_low'],
    ro: ['ro_RO-mihai-medium'],
    pt: ['pt_BR-faber-medium', 'pt_BR-cadu-medium', 'pt_BR-jeff-medium', 'pt_PT-tugão-medium'],
    nl: ['nl_NL-pim-medium', 'nl_BE-nathalie-medium', 'nl_NL-ronnie-medium', 'nl_BE-rdh-medium'],
};

const STARTER_EMOJIS = ['📖', '🦊', '🐻', '👧', '🧙', '🦉', '🐸', '🤖'];

export function defaultVoiceFor(lang = 'de', index = 0) {
    const base = (lang || 'de').toLowerCase().split('-')[0];
    const list = DEFAULT_VOICE_BY_LANG[base] || DEFAULT_VOICE_BY_LANG.en;
    return list[index % list.length];
}

/** Default 3-character cast for a new/unconfigured book (distinct voices & pitch shaping). */
export function defaultCharacters(lang = 'de') {
    const base = (lang || 'de').toLowerCase().split('-')[0];
    const isDe = base === 'de';
    return [
        {
            id: 'narrator',
            emoji: '📖',
            name: isDe ? 'Erzähler' : 'Narrator',
            lang: base,
            engine: 'piper',
            voice: defaultVoiceFor(base, 0),
            params: {...DEFAULT_TTS_PARAMS},
        },
        {
            id: 'char1',
            emoji: '🦊',
            name: isDe ? 'Figur 1' : 'Character 1',
            lang: base,
            engine: 'piper',
            voice: defaultVoiceFor(base, 1),
            params: {...DEFAULT_TTS_PARAMS, speed: 1.05, pitch: 2.0},
        },
        {
            id: 'char2',
            emoji: '🐻',
            name: isDe ? 'Figur 2' : 'Character 2',
            lang: base,
            engine: 'piper',
            voice: defaultVoiceFor(base, 2),
            params: {...DEFAULT_TTS_PARAMS, speed: 0.95, pitch: -2.0},
        },
    ];
}

export function createCharacter(existing = [], lang = 'de') {
    const base = (lang || 'de').toLowerCase().split('-')[0];
    const idx = existing.length;
    const isDe = base === 'de';
    let id = `char${idx + 1}`;
    const used = new Set(existing.map((c) => c.id));
    for (let n = idx + 1; used.has(id); n++) id = `char${n}`;
    return {
        id,
        emoji: STARTER_EMOJIS[idx % STARTER_EMOJIS.length],
        name: isDe ? `Figur ${idx}` : `Character ${idx}`,
        lang: base,
        engine: 'piper',
        voice: defaultVoiceFor(base, idx),
        params: {...DEFAULT_TTS_PARAMS},
    };
}

export function normalizeCharacters(list, fallbackLang = 'de') {
    if (!Array.isArray(list) || !list.length) return defaultCharacters(fallbackLang);
    const base = (fallbackLang || 'de').toLowerCase().split('-')[0];
    return list.map((c, i) => {
        const lang = (c?.lang || base).toLowerCase().split('-')[0];
        return {
            id: String(c?.id || `char${i + 1}`),
            emoji: String(c?.emoji || STARTER_EMOJIS[i % STARTER_EMOJIS.length]).trim() || '🗣️',
            name: String(c?.name || `Character ${i + 1}`).trim() || `Character ${i + 1}`,
            lang,
            engine: c?.engine === 'phonon' && lang === 'en' ? 'phonon' : 'piper',
            voice: String(c?.voice || defaultVoiceFor(lang, i)),
            params: normalizeTtsParams(c?.params || {}),
        };
    });
}

/**
 * Parse a multi-line dialogue paragraph into `{charId, text}` lines.
 * Accepts lines with `"Name: text"`, `"🦊: text"`, `"#1: text"`, or plain `"text"` (uses fallbackCharId).
 */
export function parseDialogueLines(raw, characters = [], fallbackCharId = '') {
    const fallback = fallbackCharId || characters[0]?.id || '';
    const out = [];
    for (const rawLine of String(raw || '').split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        let charId = fallback;
        let text = line;
        const m = line.match(/^([^:]{1,32}):\s*(.+)$/);
        if (m) {
            const key = m[1].trim().toLowerCase();
            const found = characters.find((c, idx) =>
                c.name.toLowerCase() === key
                || c.id.toLowerCase() === key
                || c.emoji === m[1].trim()
                || `#${idx + 1}` === key
                || String(idx + 1) === key
            );
            if (found) {
                charId = found.id;
                text = m[2].trim();
            }
        }
        if (text) out.push({charId, text});
    }
    return out;
}

// Lazy engine registry loader for direct character TTS synthesis (no dialog required)
let enginesPromise = null;
export function loadTtsEngines() {
    enginesPromise ||= import('../tts/engines/index.js')
        .then(async (mod) => {
            const avail = {};
            for (const e of mod.ENGINES) {
                avail[e.id] = await e.available().catch(() => ({ok: false}));
            }
            return {ENGINES: mod.ENGINES, engineById: mod.engineById, supports: mod.supports, avail};
        })
        .catch((err) => {
            enginesPromise = null;
            throw err;
        });
    return enginesPromise;
}

/**
 * Synthesize `text` using `character`'s voice & tuning parameters and return pen-ready 22.05 kHz WAV bytes.
 */
export async function synthesizeCharacterWav(text, character, {signal, onStatus} = {}) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('Enter text for this audio first.');
    const {engineById, supports, avail} = await loadTtsEngines();
    const lang = (character?.lang || 'de').toLowerCase().split('-')[0];
    let engine = engineById(character?.engine || 'piper');
    if (!engine || !avail[engine.id]?.ok || !supports(engine, lang)) {
        engine = engineById('piper');
    }
    if (!engine || !avail[engine.id]?.ok) {
        throw new Error('No offline TTS engine is available.');
    }
    const out = await engine.speak(clean, {
        lang,
        voice: character?.voice || undefined,
        signal,
        ...normalizeTtsParams(character?.params || {}),
        onStatus,
    });
    const wavBytes = encodeWav(out.pcm, out.rate);
    const penWav = await toPenWav(wavBytes.buffer.slice(wavBytes.byteOffset, wavBytes.byteOffset + wavBytes.byteLength));
    return {wav: penWav, rawWav: wavBytes, rate: out.rate, secs: out.pcm.length / out.rate};
}

export const DIGIT_WORDS = {
    de: ['Null', 'Eins', 'Zwei', 'Drei', 'Vier', 'Fünf', 'Sechs', 'Sieben', 'Acht', 'Neun'],
    en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
    fr: ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'],
    es: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'],
    it: ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'],
    ro: ['zero', 'unu', 'doi', 'trei', 'patru', 'cinci', 'șase', 'șapte', 'opt', 'nouă'],
    pt: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'],
    nl: ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen'],
};

const digitCache = new Map();

/**
 * Synthesize spoken pen-ready WAVs for digits 0–9 using `character`'s voice (or default Piper voice
 * for `lang`). Cached in memory by voice signature so Calibration & Code reader share them instantly.
 */
export async function synthesizeDigits(character, {lang = 'de', signal, onProgress} = {}) {
    const base = (character?.lang || lang || 'de').toLowerCase().split('-')[0];
    const words = DIGIT_WORDS[base] || DIGIT_WORDS.en;
    const ch = character || {
        id: 'digits',
        name: 'Digits',
        lang: base,
        engine: 'piper',
        voice: defaultVoiceFor(base, 0),
        params: {...DEFAULT_TTS_PARAMS, speed: 1.08},
    };
    const p = normalizeTtsParams(ch.params || {});
    const cacheKey = JSON.stringify([base, ch.engine || 'piper', ch.voice || '', p.speed, p.pitch, p.noiseScale, p.noiseW]);
    if (digitCache.has(cacheKey)) {
        onProgress?.(10, 10, 'Using cached digits 0–9');
        return digitCache.get(cacheKey);
    }
    const wavs = [];
    for (let d = 0; d < 10; d++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        onProgress?.(d, 10, `Generating digit ${d} (“${words[d]}”)…`);
        const {wav} = await synthesizeCharacterWav(words[d], ch, {
            signal,
            onStatus: (s) => onProgress?.(d, 10, `Digit ${d}: ${s}`),
        });
        wavs.push(wav);
    }
    digitCache.set(cacheKey, wavs);
    onProgress?.(10, 10, 'Digits 0–9 ready.');
    return wavs;
}
