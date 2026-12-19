import {phononEngine} from './phonon.js';
import {piperEngine} from './piper.js';

/**
 * The sample-producing engine registry (used by <tc-tts> wherever a WAV file is needed, e.g. Dotspeak).
 * Native browser speechSynthesis lives in /components/voice-selector/ for live UI speech where no
 * audio file needs to be exported.
 *
 * An engine is:
 *   { id, label, offline, clones, languages: ['en'] | ['*'], realtime, params?: string[], note,
 *     available() -> {ok, reason?},
 *     voices(lang) -> [{id, label}],
 *     speak(text, {lang, voice, clip, signal, speed, pitch, noiseScale, noiseW, sentenceSilence, onStatus})
 *       -> {pcm: Float32Array (mono), rate} }
 */
export const ENGINES = [phononEngine, piperEngine];

export const engineById = (id) => ENGINES.find((e) => e.id === id);

export function supports(engine, lang) {
    const base = (lang || 'en').toLowerCase().split('-')[0];
    return engine.languages.includes('*') || engine.languages.includes(base);
}
