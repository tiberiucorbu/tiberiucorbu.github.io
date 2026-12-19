/**
 * Audio helpers: whatever the browser can decode (recordings, mp3, ogg, m4a, wav) is converted to
 * what OID pens play reliably: mono, 22.05 kHz, 16-bit PCM WAV, silence trimmed, volume normalised.
 */
import {playOne} from './playback.js';

export const PEN_RATE = 22050;

export function encodeWav(samples, rate) {
    const buf = new ArrayBuffer(44 + 2 * samples.length);
    const v = new DataView(buf);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + 2 * samples.length, true); str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, 2 * samples.length, true);
    for (let i = 0; i < samples.length; i++) {
        v.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
    }
    return new Uint8Array(buf);
}

/** Trim leading/trailing silence (keeping a little padding), fade the edges, normalise the peak. */
export function processPcm(x, rate) {
    const thr = 0.02;
    let a = 0;
    let b = x.length - 1;
    while (a < x.length && Math.abs(x[a]) < thr) a++;
    while (b > a && Math.abs(x[b]) < thr) b--;
    if (a >= b) return new Float32Array(Math.round(rate * 0.1)); // silence
    const pad = Math.round(rate * 0.08);
    a = Math.max(0, a - pad);
    b = Math.min(x.length - 1, b + pad);
    const y = Float32Array.from(x.subarray(a, b + 1));
    let peak = 0;
    for (const s of y) peak = Math.max(peak, Math.abs(s));
    const gain = Math.min(8, 0.9 / Math.max(peak, 1e-6));
    const fade = Math.round(rate * 0.005);
    for (let i = 0; i < y.length; i++) {
        let g = gain;
        if (i < fade) g *= i / fade;
        if (y.length - 1 - i < fade) g *= (y.length - 1 - i) / fade;
        y[i] *= g;
    }
    return y;
}

/** Decode any browser-playable audio to mono Float32 PCM at the pen's rate (22.05 kHz), untouched otherwise. */
export async function decodePen(arrayBuffer) {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    let buf;
    try {
        buf = await ac.decodeAudioData(arrayBuffer.slice(0));
    } finally {
        ac.close();
    }
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * PEN_RATE)), PEN_RATE);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    return (await off.startRendering()).getChannelData(0);
}

export async function toPenWav(arrayBuffer) {
    return encodeWav(processPcm(await decodePen(arrayBuffer), PEN_RATE), PEN_RATE);
}

export function wavSeconds(wav) {
    return wav ? (wav.length - 44) / (2 * PEN_RATE) : 0;
}

/** Play one sound through the shared player (stops anything else; see playback.js). */
export function playBytes(bytes, type = 'audio/wav', key = null) {
    return playOne(bytes, type, key);
}
