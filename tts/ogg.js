/**
 * Client-side Ogg Vorbis encoder for compact 22 kHz mono speech downloads.
 * Uses wasm-media-encoders (MIT, libvorbis WASM) — lazy-loaded on first OGG encode.
 * Produces standard mono Ogg Vorbis (default 22,050 Hz, vbrQuality 3) ~8–12× smaller than WAV.
 */

export const DEFAULT_OGG_RATE = 22050;

let encoderPromise = null;
let encodeQueue = Promise.resolve();

function getEncoder() {
    encoderPromise ||= import('/node_modules/wasm-media-encoders/dist/esnext/index.mjs')
        .then((mod) => mod.createOggEncoder())
        .catch((err) => {
            encoderPromise = null;
            throw err;
        });
    return encoderPromise;
}

/** Catmull-Rom cubic resampling of mono Float32 PCM from `fromRate` to `toRate`. */
export function resampleMono(samples, fromRate, toRate) {
    if (!fromRate || !toRate || fromRate === toRate) return samples;
    const ratio = fromRate / toRate;
    const outLen = Math.max(1, Math.round(samples.length / ratio));
    const out = new Float32Array(outLen);
    const last = samples.length - 1;
    for (let i = 0; i < outLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const t = pos - idx;
        const p0 = samples[Math.max(0, idx - 1)];
        const p1 = samples[Math.min(last, idx)];
        const p2 = samples[Math.min(last, idx + 1)];
        const p3 = samples[Math.min(last, idx + 2)];
        const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
        const a1 = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
        const a2 = -0.5 * p0 + 0.5 * p2;
        const v = ((a0 * t + a1) * t + a2) * t + p1;
        out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return out;
}

function concatBytes(chunks, total) {
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        out.set(c, offset);
        offset += c.length;
    }
    return out;
}

async function encodeInternal(samples, rate, {targetRate = DEFAULT_OGG_RATE, vbrQuality = 3} = {}) {
    const enc = await getEncoder();
    const outRate = targetRate || rate || DEFAULT_OGG_RATE;
    const mono = resampleMono(samples, rate, outRate);

    enc.configure({
        channels: 1,
        sampleRate: outRate,
        vbrQuality,
    });

    const CHUNK = 8192;
    const chunks = [];
    let total = 0;
    for (let i = 0; i < mono.length; i += CHUNK) {
        const slice = mono.subarray(i, Math.min(mono.length, i + CHUNK));
        const encoded = enc.encode([slice]);
        if (encoded.length) {
            chunks.push(encoded.slice());
            total += encoded.length;
        }
    }
    const tail = enc.finalize();
    if (tail.length) {
        chunks.push(tail.slice());
        total += tail.length;
    }
    return {ogg: concatBytes(chunks, total), rate: outRate};
}

/**
 * Encode mono Float32 PCM into compact 22 kHz mono Ogg Vorbis bytes (`OggS` + `\x01vorbis`).
 * Serialized on the shared WASM encoder instance.
 */
export function encodeOggVorbis(samples, rate, opts = {}) {
    const run = () => encodeInternal(samples, rate, opts);
    const p = encodeQueue.then(run, run);
    encodeQueue = p.catch(() => {});
    return p;
}
