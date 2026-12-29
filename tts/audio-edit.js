/**
 * Pure client-side mono PCM audio editing & waveform rendering helpers.
 * Shared across public <tc-tts> and private <tc-tts> (zero external dependencies).
 */

/** Crop mono PCM to [startSec, endSec] with a gentle 5 ms click-free edge ramp. */
export function slicePcm(pcm, rate, startSec, endSec) {
    if (!pcm?.length) return new Float32Array(0);
    const total = pcm.length;
    const s = Math.max(0, Math.min(total - 1, Math.round((Number(startSec) || 0) * rate)));
    const e = Math.max(s + 1, Math.min(total, Math.round((Number(endSec) || total / rate) * rate)));
    const out = pcm.slice(s, e);
    const ramp = Math.min(Math.round(rate * 0.005), Math.floor(out.length / 4));
    for (let i = 0; i < ramp; i++) {
        const g = i / ramp;
        out[i] *= g;
        out[out.length - 1 - i] *= g;
    }
    return out;
}

/** Trim leading and trailing silence below thresholdDb while keeping padMs breathing room. */
export function trimSilence(pcm, rate, {thresholdDb = -40, padMs = 60} = {}) {
    if (!pcm?.length) return new Float32Array(0);
    const thresh = Math.pow(10, thresholdDb / 20);
    let first = 0;
    let last = pcm.length - 1;
    while (first < pcm.length && Math.abs(pcm[first]) < thresh) first++;
    while (last > first && Math.abs(pcm[last]) < thresh) last--;
    if (first >= last) return pcm.slice();
    const pad = Math.round((padMs / 1000) * rate);
    const start = Math.max(0, first - pad);
    const end = Math.min(pcm.length, last + pad + 1);
    return slicePcm(pcm, rate, start / rate, end / rate);
}

/** Peak-normalize PCM to targetPeak (~0.92 ≈ -0.7 dBFS). */
export function normalizePcm(pcm, targetPeak = 0.92) {
    if (!pcm?.length) return new Float32Array(0);
    let peak = 0;
    for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]);
        if (a > peak) peak = a;
    }
    if (peak < 1e-6) return pcm.slice();
    const gain = targetPeak / peak;
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
        out[i] = Math.max(-1, Math.min(1, pcm[i] * gain));
    }
    return out;
}

/** Apply gain in dB with gentle soft-clipping guard above 0.98. */
export function applyGainDb(pcm, db) {
    if (!pcm?.length || !Number(db)) return pcm ? pcm.slice() : new Float32Array(0);
    const gain = Math.pow(10, Number(db) / 20);
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
        const v = pcm[i] * gain;
        out[i] = v > 0.98 ? 0.98 + 0.02 * Math.tanh((v - 0.98) / 0.02)
            : v < -0.98 ? -0.98 - 0.02 * Math.tanh((-v - 0.98) / 0.02)
            : v;
    }
    return out;
}

/** Apply smooth cosine fade-in / fade-out edges. */
export function fadeEdges(pcm, rate, {fadeInMs = 35, fadeOutMs = 55} = {}) {
    if (!pcm?.length) return new Float32Array(0);
    const out = pcm.slice();
    const fi = Math.min(Math.round((fadeInMs / 1000) * rate), Math.floor(out.length / 2));
    const fo = Math.min(Math.round((fadeOutMs / 1000) * rate), Math.floor(out.length / 2));
    for (let i = 0; i < fi; i++) {
        const w = 0.5 * (1 - Math.cos((Math.PI * i) / fi));
        out[i] *= w;
    }
    for (let i = 0; i < fo; i++) {
        const w = 0.5 * (1 - Math.cos((Math.PI * i) / fo));
        out[out.length - 1 - i] *= w;
    }
    return out;
}

/** Pad silence before and/or after PCM. */
export function padSilence(pcm, rate, {beforeSec = 0, afterSec = 0} = {}) {
    if (!pcm?.length) return new Float32Array(0);
    const pre = Math.max(0, Math.round((Number(beforeSec) || 0) * rate));
    const post = Math.max(0, Math.round((Number(afterSec) || 0) * rate));
    const out = new Float32Array(pre + pcm.length + post);
    out.set(pcm, pre);
    return out;
}

/** Decode any audio Blob/File to mono Float32 PCM at targetRate (default 24 kHz). */
export async function decodeBlobToMonoPcm(blob, targetRate = 24000) {
    const buf = await blob.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('Web Audio API unavailable');
    const ctx = new Ctx();
    let decoded;
    try {
        decoded = await ctx.decodeAudioData(buf.slice(0));
    } finally {
        try { await ctx.close(); } catch { /* ignore */ }
    }
    const len = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const off = new OfflineAudioContext(1, len, targetRate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    const rendered = await off.startRendering();
    return {pcm: new Float32Array(rendered.getChannelData(0)), rate: targetRate, duration: rendered.length / targetRate};
}

/** Draw mono PCM waveform onto a <canvas> with optional [trimStartRatio, trimEndRatio] selection overlay. */
export function drawWaveform(canvas, pcm, {trimStartRatio = 0, trimEndRatio = 1, accent = '#00C9A7'} = {}) {
    if (!canvas || !pcm?.length) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || canvas.width || 400));
    const cssH = Math.max(36, Math.round(rect.height || canvas.height || 56));
    const w = Math.round(cssW * dpr);
    const h = Math.round(cssH * dpr);
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d141c';
    ctx.fillRect(0, 0, w, h);

    const sRatio = Math.max(0, Math.min(1, trimStartRatio));
    const eRatio = Math.max(sRatio, Math.min(1, trimEndRatio));
    const sX = Math.round(sRatio * w);
    const eX = Math.round(eRatio * w);

    // Highlight active trim region
    if (sRatio > 0 || eRatio < 1) {
        ctx.fillStyle = 'rgba(0, 201, 167, 0.10)';
        ctx.fillRect(sX, 0, Math.max(1, eX - sX), h);
    }

    // Center line
    const mid = h / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, Math.floor(mid), w, Math.max(1, Math.round(dpr)));

    // Bars
    const bars = Math.max(40, Math.floor(cssW / 2));
    const step = pcm.length / bars;
    const barW = Math.max(1, w / bars);
    for (let i = 0; i < bars; i++) {
        const a = Math.floor(i * step);
        const b = Math.min(pcm.length, Math.max(a + 1, Math.floor((i + 1) * step)));
        let peak = 0;
        for (let j = a; j < b; j++) {
            const v = Math.abs(pcm[j]);
            if (v > peak) peak = v;
        }
        const x = i * barW;
        const frac = (i + 0.5) / bars;
        const inside = frac >= sRatio && frac <= eRatio;
        ctx.fillStyle = inside ? accent : 'rgba(148, 163, 184, 0.30)';
        const barH = Math.max(dpr, peak * (h * 0.88));
        ctx.fillRect(x, mid - barH / 2, Math.max(1, barW - dpr * 0.5), barH);
    }

    // Trim markers
    if (sRatio > 0 || eRatio < 1) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(sX, 0, Math.max(2, Math.round(2 * dpr)), h);
        ctx.fillRect(Math.max(0, eX - Math.max(2, Math.round(2 * dpr))), 0, Math.max(2, Math.round(2 * dpr)), h);
    }
}
