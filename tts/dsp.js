/**
 * Lightweight mono PCM DSP helpers for TTS speed & pitch shaping.
 *
 * - resampleCubic(pcm, ratio): changes playback rate by `ratio` (> 1 = higher pitch & faster).
 *   For Piper, pre-compensating `length_scale *= pitchFactor / speed` and resampling by `pitchFactor`
 *   yields clean, artifact-free pitch shifting at exact speed.
 * - timeStretchWsola(pcm, rate, factor): changes duration by `factor` (> 1 = longer/slower,
 *   < 1 = shorter/faster) while preserving pitch using Waveform Similarity Overlap-Add (WSOLA).
 * - applyPitchAndSpeed(pcm, rate, {speed, pitch}): applies independent speed and pitch shift
 *   (in semitones) to any engine that lacks native duration/pitch control (e.g. Phonon).
 */

export function semitonesToRatio(semitones = 0) {
    const st = Number(semitones) || 0;
    if (Math.abs(st) < 1e-4) return 1;
    return Math.pow(2, st / 12);
}

/**
 * Catmull-Rom cubic interpolation resampler.
 * `ratio > 1` raises pitch & shortens duration (output length = pcm.length / ratio).
 */
export function resampleCubic(pcm, ratio) {
    if (!pcm?.length || Math.abs(ratio - 1) < 1e-4) return pcm;
    const outLen = Math.max(1, Math.round(pcm.length / ratio));
    const out = new Float32Array(outLen);
    const maxIdx = pcm.length - 1;
    for (let i = 0; i < outLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const t = pos - idx;
        const y0 = pcm[Math.max(0, idx - 1)];
        const y1 = pcm[Math.min(maxIdx, idx)];
        const y2 = pcm[Math.min(maxIdx, idx + 1)];
        const y3 = pcm[Math.min(maxIdx, idx + 2)];
        const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
        const a1 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
        const a2 = -0.5 * y0 + 0.5 * y2;
        out[i] = ((a0 * t + a1) * t + a2) * t + y1;
    }
    return out;
}

/**
 * WSOLA (Waveform Similarity Overlap-Add) time-stretcher.
 * `stretch > 1` slows audio down (longer output); `stretch < 1` speeds it up (shorter output).
 * Preserves pitch cleanly for speech over the practical 0.5x..2.0x range.
 */
export function timeStretchWsola(pcm, rate, stretch) {
    if (!pcm?.length || Math.abs(stretch - 1) < 1e-3) return pcm;
    const winLen = Math.max(256, Math.round(rate * 0.032) & ~1); // ~32 ms Hann window
    const halfWin = winLen >> 1;
    const search = Math.max(32, Math.round(rate * 0.012));       // ±12 ms correlation search
    if (pcm.length <= winLen + search) return pcm;

    const synHop = halfWin;
    const anaHop = synHop / stretch;
    const outLen = Math.max(winLen, Math.round(pcm.length * stretch));
    const out = new Float32Array(outLen + winLen);
    const norm = new Float32Array(outLen + winLen);

    const win = new Float32Array(winLen);
    for (let i = 0; i < winLen; i++) {
        win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winLen - 1)));
    }

    // Seed first frame directly
    for (let i = 0; i < winLen && i < pcm.length; i++) {
        out[i] = pcm[i] * win[i];
        norm[i] = win[i];
    }

    let prevSrc = 0;
    let synPos = synHop;
    let frameIdx = 1;

    while (synPos + winLen <= out.length) {
        const targetAna = Math.round(frameIdx * anaHop);
        if (targetAna >= pcm.length - winLen) break;

        // Reference template: natural continuation of the previous placed frame
        const refStart = prevSrc + synHop;
        let bestOffset = 0;
        if (refStart + halfWin <= pcm.length) {
            const minOff = Math.max(-search, -targetAna);
            const maxOff = Math.min(search, pcm.length - winLen - targetAna);
            let bestScore = -Infinity;
            // Stride by 2 samples for fast correlation on speech
            for (let off = minOff; off <= maxOff; off += 2) {
                let corr = 0;
                const cand = targetAna + off;
                for (let j = 0; j < halfWin; j += 2) {
                    corr += pcm[refStart + j] * pcm[cand + j];
                }
                if (corr > bestScore) {
                    bestScore = corr;
                    bestOffset = off;
                }
            }
        }

        const srcPos = Math.max(0, Math.min(pcm.length - winLen, targetAna + bestOffset));
        for (let i = 0; i < winLen; i++) {
            const w = win[i];
            out[synPos + i] += pcm[srcPos + i] * w;
            norm[synPos + i] += w;
        }

        prevSrc = srcPos;
        synPos += synHop;
        frameIdx++;
    }

    const finalLen = Math.min(outLen, synPos + halfWin);
    const trimmed = new Float32Array(finalLen);
    for (let i = 0; i < finalLen; i++) {
        trimmed[i] = norm[i] > 1e-4 ? out[i] / norm[i] : out[i];
    }
    return trimmed;
}

/**
 * Apply independent speaking speed (`0.5..2.0`) and pitch shift (`-6..+6` semitones) to mono PCM.
 * Order: time-stretch by `pitchRatio / speed`, then resample by `pitchRatio`.
 */
export function applyPitchAndSpeed(pcm, rate, {speed = 1, pitch = 0} = {}) {
    const spd = Math.max(0.5, Math.min(2.0, Number(speed) || 1));
    const pitchRatio = semitonesToRatio(pitch);
    const stretch = pitchRatio / spd;
    let out = pcm;
    if (Math.abs(stretch - 1) >= 1e-3) {
        out = timeStretchWsola(out, rate, stretch);
    }
    if (Math.abs(pitchRatio - 1) >= 1e-4) {
        out = resampleCubic(out, pitchRatio);
    }
    return out;
}
