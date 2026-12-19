/**
 * Narration: an element can say something when tapped, either a recording (a WAV data URL) or a text read by
 * the browser's voice. `createNarrator` is written without any imports or outside references ON PURPOSE: the HTML
 * export inlines its source (`createNarrator.toString()`), so the editor and the exported "virtual book" run the same code.
 *
 * entries: { [itemId]: { text?: string, lang?: string, sound?: dataUrl } }
 * hooks:   { onStart(id), onEnd(id?) }
 * Only one thing is narrated at a time; starting another cuts the first.
 */
export function createNarrator(entries, hooks) {
    hooks = hooks || {};
    let audio = null;
    let token = 0;

    function stop() {
        token++;
        if (audio) { audio.pause(); audio = null; }
        if (window.speechSynthesis) window.speechSynthesis.cancel();
        if (hooks.onEnd) hooks.onEnd();
    }

    /** Resolves true when it was played to the end (or there was nothing to say), false when something cut it off. */
    function play(id) {
        const e = entries[id];
        if (!e || (!e.sound && !(e.text && e.text.trim()))) return Promise.resolve(true);
        stop();
        const mine = token;
        if (hooks.onStart) hooks.onStart(id);
        return new Promise((resolve) => {
            const done = () => {
                if (mine === token) { audio = null; if (hooks.onEnd) hooks.onEnd(id); }
                resolve(mine === token);
            };
            if (e.sound) {
                audio = new Audio(e.sound);
                audio.onended = done;
                audio.onerror = done;
                audio.play().catch(done);
            } else if (window.speechSynthesis) {
                const u = new SpeechSynthesisUtterance(e.text);
                if (e.lang) u.lang = e.lang;
                u.onend = done;
                u.onerror = done;
                window.speechSynthesis.speak(u);
            } else done();
        });
    }

    /** Narrate several elements one after another; stops when something else cuts in. */
    async function playAll(ids) {
        for (const id of ids) { if (!(await play(id))) return; }
    }

    return {play, stop, playAll};
}

export const hasNarration = (it) => !!(it.narr && (it.narr.sound || (it.narr.text && it.narr.text.trim())));

/** The entries object for `createNarrator`: every narrated element of the book. */
export function narrationEntries(book) {
    const out = {};
    for (const p of book.pages) {
        for (const it of p.items) {
            if (!hasNarration(it)) continue;
            out[it.id] = {text: it.narr.text || '', lang: it.narr.lang || '', sound: it.narr.sound ? (book.sounds?.[it.narr.sound]?.src || '') : ''};
        }
    }
    return out;
}
