/**
 * Engine "phonon": Gradium's Phonon 31M, compiled to WebAssembly with fusor-ai (github.com/fusor-rs/phonon-wasm).
 * English only, seven voices, no voice cloning, ~46 MB model, much faster than real time on the CPU.
 *
 * The runtime is NOT in git. The sibling project (~/Sync/projects/tts-wasm, `./deploy-web.sh`) builds it and
 * copies it to /tts/phonon/. This adapter loads /tts/phonon/runtime.js, a small ES module that wraps the
 * upstream engine worker and must export:
 *
 *   export async function createEngine({ onProgress }) -> {
 *     voices: [{ id, label }],
 *     async speak(text, { voice, signal }) -> { pcm: Float32Array, rate: number },   // mono
 *     dispose(),
 *   }
 *
 * Until that file exists this engine reports itself unavailable, with the reason.
 */

import {applyPitchAndSpeed} from '../dsp.js';

const RUNTIME = new URL('../phonon/runtime.js', import.meta.url).href;
const LOCAL_MANIFEST = new URL('../phonon/model/manifest.json', import.meta.url).href;
let modPromise = null;
let enginePromise = null;
let engineReady = false;

async function runtimeExists() {
    try {
        const [rt, man] = await Promise.all([
            fetch(RUNTIME, {method: 'HEAD'}),
            fetch(LOCAL_MANIFEST, {method: 'HEAD'}),
        ]);
        return rt.ok && man.ok;
    } catch { return false; }
}

function loadModule() {
    modPromise ||= import(RUNTIME).catch((e) => { modPromise = null; throw e; });
    return modPromise;
}

async function load(onProgress) {
    enginePromise ||= loadModule()
        .then((m) => m.createEngine({onProgress}))
        .then((e) => { engineReady = true; return e; })
        .catch((e) => { enginePromise = null; engineReady = false; throw e; });
    return enginePromise;
}

export const phononEngine = {
    id: 'phonon',
    label: 'Phonon (offline, English)',
    offline: true,
    clones: false,
    languages: ['en'],
    realtime: false,
    params: ['speed', 'pitch'],
    note: 'A 46 MB model that runs in your tab, downloaded once. English only, seven voices.',

    async available() {
        return (await runtimeExists())
            ? {ok: true}
            : {ok: false, reason: 'Local Phonon model bundle is only available in local builds (no external downloads on the public site).'};
    },

    /** Preload the local model into memory so the first Generate is instant. */
    async prepare(onStatus = () => {}) {
        await load((p) => onStatus(`Loading the model… ${Math.round(p * 100)} %`));
        onStatus('Model ready.');
    },
    prepared() { return engineReady; },

    async voices() {
        const m = await loadModule();
        if (Array.isArray(m.VOICES) && m.VOICES.length) return m.VOICES;
        return (await load()).voices;
    },

    async speak(text, {voice, signal, speed = 1, pitch = 0, onStatus = () => {}} = {}) {
        if (!engineReady) onStatus('Loading the model (46 MB, once)…');
        const e = await load((p) => onStatus(`Loading the model… ${Math.round(p * 100)} %`));
        onStatus('Speaking…');
        const out = await e.speak(text, {voice, signal});
        const pcm = applyPitchAndSpeed(out.pcm, out.rate, {speed, pitch});
        return {pcm, rate: out.rate};
    },
};
