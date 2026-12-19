/**
 * Browser runtime adapter for Gradium's Phonon 31M TTS (compiled via fusor-rs/phonon-wasm).
 *
 * Implements the contract expected by /tts/engines/phonon.js:
 *   export async function createEngine({ onProgress, modelUrl } = {}) -> {
 *     voices: [{ id, label }],
 *     async speak(text, { voice, signal } = {}) -> { pcm: Float32Array, rate: number },
 *     dispose(),
 *   }
 */

import { ComputePool, SPAWN_COMPUTE } from './dist/host/compute.js';

export const VOICES = [
  { id: 'default', label: 'Default — English' },
  { id: 'harper', label: 'Harper — US English, female' },
  { id: 'miles', label: 'Miles — US English, male' },
  { id: 'delia', label: 'Delia — US English, female, low' },
  { id: 'preston', label: 'Preston — US English, male, measured' },
  { id: 'maeve', label: 'Maeve — British English, female' },
  { id: 'edwin', label: 'Edwin — British English, male' },
];

// Fallback remote bundle if no local /tts/phonon/model/ directory is served next to runtime.js.
// Upstream's Vercel CDN serves manifest.json + parts/ with CORS + COEP headers; BLAKE3-verified
// by the WASM runtime and cached in OPFS on first load.
const DEFAULT_REMOTE_MODEL = 'https://phonon-wasm.fusor.build/model/';

async function resolveModelUrl(explicit) {
  if (explicit) return new URL(explicit, import.meta.url).href;
  const localDir = new URL('./model/', import.meta.url);
  try {
    const res = await fetch(new URL('manifest.json', localDir), { method: 'HEAD' });
    if (res.ok) return localDir.href;
  } catch {
    // No local model directory; fall back to pinned remote bundle.
  }
  return DEFAULT_REMOTE_MODEL;
}

function abortError() {
  return new DOMException('Speech synthesis aborted', 'AbortError');
}

export async function createEngine({ onProgress, modelUrl, threads, build } = {}) {
  const resolvedModelUrl = await resolveModelUrl(modelUrl);
  const cores = navigator.hardwareConcurrency || 4;
  const requestedThreads =
    Number.isInteger(threads) && threads > 0
      ? Math.min(cores, threads)
      : Math.max(1, Math.min(8, cores - 2));

  const worker = new Worker(new URL('./worker.js', import.meta.url), {
    type: 'module',
    name: 'phonon-tts',
  });

  let disposed = false;
  let activeJob = null;
  let nextJobId = 0;
  let queue = Promise.resolve();

  let resolveLoad;
  let rejectLoad;
  const readyPromise = new Promise((resolve, reject) => {
    resolveLoad = resolve;
    rejectLoad = reject;
  });

  const failAll = (message) => {
    const err = new Error(message || 'Phonon TTS worker crashed');
    rejectLoad?.(err);
    rejectLoad = null;
    if (activeJob) {
      activeJob.reject(err);
      activeJob = null;
    }
  };

  const computePool = new ComputePool((msg) => failAll(msg));

  worker.onmessage = ({ data }) => {
    if (!data) return;
    switch (data.type) {
      case SPAWN_COMPUTE:
        computePool.spawn(data);
        break;
      case 'warning':
        console.warn('[phonon-tts]', data.message);
        break;
      case 'progress':
        if (typeof onProgress === 'function' && data.total > 0) {
          onProgress(Math.min(1, Math.max(0, data.done / data.total)));
        }
        break;
      case 'ready':
        if (typeof onProgress === 'function') onProgress(1);
        resolveLoad?.({ voices: data.voices, rate: data.sampleRate });
        resolveLoad = null;
        rejectLoad = null;
        break;
      case 'done':
        if (activeJob && activeJob.id === data.job) {
          const job = activeJob;
          activeJob = null;
          if (data.stopped) job.reject(abortError());
          else job.resolve({ pcm: data.pcm, rate: data.rate });
        }
        break;
      case 'error':
      case 'fatal':
        if (rejectLoad) {
          rejectLoad(new Error(data.message));
          resolveLoad = null;
          rejectLoad = null;
        } else if (activeJob && (data.job == null || activeJob.id === data.job)) {
          const job = activeJob;
          activeJob = null;
          job.reject(new Error(data.message));
        }
        break;
    }
  };

  worker.onerror = (event) => failAll(event.message || 'Phonon TTS worker failed');

  worker.postMessage({
    type: 'load',
    modelUrl: resolvedModelUrl,
    threads: requestedThreads,
    build: build ?? null,
  });

  const { voices } = await readyPromise;

  function runSpeak(text, { voice, signal } = {}) {
    if (disposed) return Promise.reject(new Error('Phonon TTS engine was disposed'));
    if (signal?.aborted) return Promise.reject(abortError());

    const chosenVoice = voice || voices[0]?.id;
    const id = ++nextJobId;

    return new Promise((resolve, reject) => {
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      const onAbort = () => {
        worker.postMessage({ type: 'stop', job: id });
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      activeJob = {
        id,
        resolve: (val) => {
          cleanup();
          resolve(val);
        },
        reject: (err) => {
          cleanup();
          reject(err);
        },
      };

      worker.postMessage({
        type: 'speak',
        job: id,
        request: JSON.stringify({ text, voice: chosenVoice }),
      });
    });
  }

  return {
    voices,
    speak(text, opts = {}) {
      const run = () => runSpeak(text, opts);
      const p = queue.then(run, run);
      queue = p.catch(() => {});
      return p;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      computePool.terminate();
      worker.terminate();
      if (activeJob) {
        activeJob.reject(abortError());
        activeJob = null;
      }
    },
  };
}
