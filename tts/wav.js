/** Small audio helpers shared by the TTS engines: PCM <-> WAV, decoding a recorded blob to mono PCM. */

export function encodeWav(samples, rate) {
    const buf = new ArrayBuffer(44 + 2 * samples.length);
    const v = new DataView(buf);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + 2 * samples.length, true); str(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, 2 * samples.length, true);
    for (let i = 0; i < samples.length; i++) v.setInt16(44 + 2 * i, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
    return new Uint8Array(buf);
}

/** Decode any browser-playable audio (webm/opus from MediaRecorder, wav, mp3...) to mono Float32 PCM. */
export async function decodeToPcm(data) {
    const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    try {
        const buf = await ctx.decodeAudioData(bytes.slice(0));
        const out = new Float32Array(buf.length);
        for (let c = 0; c < buf.numberOfChannels; c++) {
            const ch = buf.getChannelData(c);
            for (let i = 0; i < out.length; i++) out[i] += ch[i] / buf.numberOfChannels;
        }
        return {pcm: out, rate: buf.sampleRate};
    } finally {
        ctx.close();
    }
}
