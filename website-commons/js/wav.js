/** Small WAV helpers shared by tools that record or import sound. */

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

/**
 * Any audio the browser can decode (a MediaRecorder blob, mp3, ogg, m4a, wav) -> mono 16-bit PCM WAV at `rate`.
 * Plays everywhere and is the format OID pens want, so it can go to Dotspeak unchanged.
 * Returns {wav: Uint8Array, secs}.
 */
export async function toWav(data, rate = 22050) {
    const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    let buf;
    try {
        buf = await ac.decodeAudioData(bytes.slice(0));
    } finally {
        ac.close();
    }
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * rate)), rate);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    return {wav: encodeWav(pcm, rate), secs: pcm.length / rate};
}

export function bytesToDataUrl(bytes, type = 'audio/wav') {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(new Blob([bytes], {type}));
    });
}

/** Start recording the microphone. `stop()` resolves with the recorded Blob and releases the microphone. */
export async function startRecording() {
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
    return {
        stop: () => new Promise((resolve) => {
            rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(chunks, {type: rec.mimeType})); };
            rec.stop();
        }),
    };
}
