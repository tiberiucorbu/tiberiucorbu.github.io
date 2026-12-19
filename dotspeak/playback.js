/**
 * The one place sound is played from. Like the real pen, only ONE sound runs at a time: starting anything
 * (a single sound, a tapped code's sequence) first stops whatever is playing. Every item may carry a `key`
 * (e.g. "m12" for sound #12); while it plays, listeners get {key, p} (p = 0..1) about every frame, and
 * `null` when nothing plays, so the page can draw a small progress stripe on the matching buttons.
 */
let seqId = 0;
let current = null; // {audio, key, url}
let seqResolve = null;
const listeners = new Set();

const emit = (v) => listeners.forEach((fn) => fn(v));

/** Subscribe to playback progress. Returns the unsubscribe function. */
export function onPlayback(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

export function stopPlayback() {
    seqId++;
    if (current) {
        current.audio.pause();
        URL.revokeObjectURL(current.url);
        current = null;
    }
    if (seqResolve) {
        seqResolve();
        seqResolve = null;
    }
    emit(null);
}

function playItem(it, id) {
    const url = URL.createObjectURL(new Blob([it.bytes], {type: it.type}));
    const audio = new Audio(url);
    const me = {audio, key: it.key ?? null, url};
    current = me;
    return new Promise((resolve, reject) => {
        let raf = 0;
        const tick = () => {
            if (current !== me) return;
            const d = audio.duration;
            emit({key: me.key, p: d > 0 ? Math.min(1, audio.currentTime / d) : 0});
            raf = requestAnimationFrame(tick);
        };
        const end = (err) => {
            cancelAnimationFrame(raf);
            if (current === me) {
                current = null;
                URL.revokeObjectURL(url);
                emit(null);
            }
            seqResolve = null;
            err ? reject(err) : resolve();
        };
        seqResolve = () => { cancelAnimationFrame(raf); resolve(); };
        audio.onended = () => end();
        audio.onerror = () => end(new Error('this sound cannot be played'));
        audio.play().then(() => { if (id === seqId) tick(); }).catch(end);
    });
}

/** Play a single sound (stopping anything else). Resolves when it has ended or was cut off. */
export async function playOne(bytes, type = 'audio/wav', key = null) {
    stopPlayback();
    await playItem({bytes, type, key}, seqId);
}

/**
 * Plays [{bytes, type, key?}, ...] one after another.
 * Resolves true when it played to the end, false when it was cancelled.
 */
export async function playSequence(items) {
    stopPlayback();
    const id = seqId;
    for (const it of items) {
        if (id !== seqId) return false;
        try { await playItem(it, id); } catch { /* an unplayable item is skipped, like a missing sound */ }
    }
    return id === seqId;
}
