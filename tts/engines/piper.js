/**
 * Engine "piper": offline neural ONNX voices (rhasspy/piper-voices) for every language in <tc-tts>
 * (de, en, fr, es, it, ro, pt, nl). Multiple voice models can be downloaded and cached side by side
 * per language in browser OPFS (including multi-speaker/emotional models that unlock several voices
 * from one file).
 */

const RUNTIME = new URL('../piper/runtime.js', import.meta.url).href;
let modPromise = null;
let cachedModels = new Set();

function loadModule() {
    modPromise ||= import(RUNTIME).catch((e) => { modPromise = null; throw e; });
    return modPromise;
}

async function runtimeExists() {
    try { return (await fetch(RUNTIME, {method: 'HEAD'})).ok; } catch { return false; }
}

async function refreshCacheSet() {
    try {
        const m = await loadModule();
        cachedModels = await m.listCachedModels();
    } catch {
        cachedModels = new Set();
    }
    return cachedModels;
}

function defaultModelFor(models, lang) {
    const base = (lang || 'de').toLowerCase().split('-')[0];
    return models.find((m) => m.lang === base) || models[0];
}

export const piperEngine = {
    id: 'piper',
    label: 'Piper (offline, multilingual)',
    offline: true,
    clones: false,
    languages: ['de', 'en', 'fr', 'es', 'it', 'ro', 'pt', 'nl'],
    realtime: false,
    perVoiceDownload: true,
    params: ['speed', 'pitch', 'noiseScale', 'noiseW', 'sentenceSilence'],
    note: 'Offline neural voices for Deutsch, English, Français, Español, Italiano, Română, Português & Nederlands. Download as many voices per language as you want (cached in your browser).',

    async available() {
        if (!(await runtimeExists())) {
            return {ok: false, reason: 'Piper runtime files are missing under /tts/piper/.'};
        }
        await refreshCacheSet();
        if (cachedModels.size === 0) {
            return {ok: false, reason: 'Local Piper voice models are only available in local/private setups (no external downloads on the public site).'};
        }
        return {ok: true};
    },

    /** All selectable voices for `lang` (downloaded ones first, marked ✓). */
    async voices(lang) {
        const m = await loadModule();
        await refreshCacheSet();
        const base = (lang || 'en').toLowerCase().split('-')[0];
        const list = m.PIPER_VOICES
            .filter((v) => v.lang === base)
            .map((v) => ({
                id: v.id,
                modelId: v.modelId,
                label: cachedModels.has(v.modelId) ? `✓ ${v.label}` : v.label,
                cached: cachedModels.has(v.modelId),
                mb: v.mb,
                lang: v.lang,
            }));
        // Sort cached voices first while keeping catalog order within each group.
        return [...list.filter((v) => v.cached), ...list.filter((v) => !v.cached)];
    },

    /** Downloadable model packs for `lang` (used by the Offline voices manager to download/remove multiple voices). */
    async packs(lang) {
        const m = await loadModule();
        await refreshCacheSet();
        const base = (lang || 'en').toLowerCase().split('-')[0];
        return m.PIPER_MODELS
            .filter((p) => p.lang === base)
            .map((p) => ({
                id: p.id,
                firstVoiceId: p.speakers ? `${p.id}#${p.speakers[0].id}` : p.id,
                label: p.label,
                mb: p.mb,
                speakers: p.speakers ? p.speakers.length : 1,
                cached: cachedModels.has(p.id),
            }));
    },

    prepared({lang, voice} = {}) {
        if (voice) {
            const modelId = String(voice).split('#')[0];
            return cachedModels.has(modelId);
        }
        if (lang) {
            const base = lang.toLowerCase().split('-')[0];
            for (const id of cachedModels) {
                if (id.toLowerCase().startsWith(`${base}_`)) return true;
            }
        }
        return false;
    },

    async prepare(onStatus = () => {}, {lang, voice} = {}) {
        const m = await loadModule();
        const modelId = voice ? m.parseVoiceId(voice).modelId : defaultModelFor(m.PIPER_MODELS, lang)?.id;
        const target = m.PIPER_MODELS.find((p) => p.id === modelId);
        if (!target) throw new Error(`No Piper voice available for ${lang}`);
        onStatus(`Downloading ${target.label} (${target.mb} MB)…`);
        await m.downloadModel(target.id, {
            onProgress: (p) => onStatus(`Downloading ${target.label}… ${Math.round(p * 100)} %`),
        });
        await refreshCacheSet();
        onStatus(`${target.label} downloaded and cached.`);
        return target.speakers ? `${target.id}#${target.speakers[0].id}` : target.id;
    },

    async removeCached(modelId) {
        const m = await loadModule();
        await m.removeModel(modelId);
        await refreshCacheSet();
    },

    async speak(text, {lang, voice, signal, speed, pitch, noiseScale, noiseW, sentenceSilence, onStatus = () => {}} = {}) {
        const m = await loadModule();
        let chosen = voice;
        if (!chosen) {
            const def = defaultModelFor(m.PIPER_MODELS, lang);
            if (!def) throw new Error(`No Piper voice available for ${lang}`);
            chosen = def.speakers ? `${def.id}#${def.speakers[0].id}` : def.id;
        }
        const {modelId} = m.parseVoiceId(chosen);
        const meta = m.PIPER_MODELS.find((p) => p.id === modelId);
        const cached = cachedModels.has(modelId);
        if (!cached && meta) onStatus(`Downloading ${meta.label} (~${meta.mb} MB, once)…`);
        else onStatus('Loading voice…');
        const out = await m.speak(text, {
            voice: chosen,
            signal,
            speed,
            pitch,
            noiseScale,
            noiseW,
            sentenceSilence,
            onProgress: (p) => {
                if (!cached && meta && p < 1) onStatus(`Downloading ${meta.label}… ${Math.round(p * 100)} %`);
                else onStatus('Speaking…');
            },
        });
        await refreshCacheSet();
        return out;
    },
};
