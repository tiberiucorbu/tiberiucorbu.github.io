/**
 * Shared voice tuning parameters for <tc-tts> and <tc-voice-selector>.
 * Stored in localStorage under `tc-tts-params` so voice tweaks persist and sync across tools.
 */

export const TTS_PARAMS_KEY = 'tc-tts-params';

export const DEFAULT_TTS_PARAMS = Object.freeze({
    speed: 1.0,           // 0.5 .. 2.0 (1.0 = normal)
    pitch: 0.0,           // -6 .. +6 semitones (0 = natural)
    noiseScale: 0.667,    // 0.0 .. 1.5 (Piper expressiveness / acoustic variation)
    noiseW: 0.8,          // 0.0 .. 1.5 (Piper phoneme duration / rhythm variation)
    sentenceSilence: 0.15 // 0.0 .. 0.8 seconds pause between sentences (Piper)
});

function clamp(v, min, max, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function normalizeTtsParams(raw = {}) {
    return {
        speed: clamp(raw.speed, 0.5, 2.0, DEFAULT_TTS_PARAMS.speed),
        pitch: clamp(raw.pitch, -6, 6, DEFAULT_TTS_PARAMS.pitch),
        noiseScale: clamp(raw.noiseScale, 0, 1.5, DEFAULT_TTS_PARAMS.noiseScale),
        noiseW: clamp(raw.noiseW, 0, 1.5, DEFAULT_TTS_PARAMS.noiseW),
        sentenceSilence: clamp(raw.sentenceSilence, 0, 0.8, DEFAULT_TTS_PARAMS.sentenceSilence),
    };
}

export function loadTtsParams() {
    try {
        const s = localStorage.getItem(TTS_PARAMS_KEY);
        return s ? normalizeTtsParams(JSON.parse(s)) : {...DEFAULT_TTS_PARAMS};
    } catch {
        return {...DEFAULT_TTS_PARAMS};
    }
}

export function saveTtsParams(params) {
    const clean = normalizeTtsParams(params);
    try {
        localStorage.setItem(TTS_PARAMS_KEY, JSON.stringify(clean));
    } catch { /* ignore storage quota / private mode */ }
    return clean;
}

export function isDefaultTtsParams(params) {
    const p = normalizeTtsParams(params);
    return Math.abs(p.speed - DEFAULT_TTS_PARAMS.speed) < 1e-3
        && Math.abs(p.pitch - DEFAULT_TTS_PARAMS.pitch) < 1e-3
        && Math.abs(p.noiseScale - DEFAULT_TTS_PARAMS.noiseScale) < 1e-3
        && Math.abs(p.noiseW - DEFAULT_TTS_PARAMS.noiseW) < 1e-3
        && Math.abs(p.sentenceSilence - DEFAULT_TTS_PARAMS.sentenceSilence) < 1e-3;
}
