/**
 * Human-readable names for codes and sounds.
 *
 * A .gme file stores no names, only numbers. So Dotspeak keeps two kinds of text next to the book:
 *   codes:  code (OID) -> short name        (typed by you, or taken from the sticker label when you build a book)
 *   sounds: media index -> what it says      (typed, imported from a transcript .csv, ...)
 * A code without a name of its own is called after what its first sound says, when that is known.
 * Everything is stored in this browser (localStorage) per book, and travels in the project .zip.
 */

const PREFIX = 'dotspeak-labels:';

/** One key per book: books made here all share a product id, so the code range and count are part of it. */
export function bookKey(productId, oids) {
    if (!oids.length) return `${productId}`;
    return `${productId}:${Math.min(...oids)}-${Math.max(...oids)}:${oids.length}`;
}

export function loadLabels(key) {
    try {
        const v = JSON.parse(localStorage.getItem(PREFIX + key) || '{}');
        return {
            codes: v.codes || {},
            sounds: v.sounds || {},
            pages: v.pages || {},
            pageTitles: v.pageTitles || {},
            characters: Array.isArray(v.characters) ? v.characters : null,
            soundChars: v.soundChars || {},
            pbBookId: v.pbBookId || '',
            pbLinks: v.pbLinks || {},
            embed: !!v.embed,
        };
    } catch {
        return {codes: {}, sounds: {}, pages: {}, pageTitles: {}, characters: null, soundChars: {}, pbBookId: '', pbLinks: {}, embed: false};
    }
}

export function saveLabels(key, labels) {
    try {
        localStorage.setItem(PREFIX + key, JSON.stringify(labels));
    } catch { /* storage full or blocked: names then live only until the page closes */ }
}

const shorten = (t, n = 34) => {
    const s = t.replace(/\s+/g, ' ').trim();
    return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** {text, auto}: the name of a code. auto is true when it was derived from the first sound's text. */
export function codeName(labels, code) {
    const own = labels.codes[code.oid];
    if (own) return {text: own, auto: false};
    for (const m of code.media) {
        const t = labels.sounds[m];
        if (t) return {text: shorten(t), auto: true};
    }
    return {text: '', auto: false};
}

/** Parses either a tttool transcript (ID;VALUE;REFERENCEVALUE, ID = sound number) or "code;name" lines. */
export function parseCsv(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const out = {codes: {}, sounds: {}, kind: 'codes', count: 0};
    if (!lines.length) return out;
    const isTranscript = /^ID;VALUE/i.test(lines[0]);
    out.kind = isTranscript ? 'sounds' : 'codes';
    for (const line of isTranscript ? lines.slice(1) : lines) {
        const i = line.indexOf(';');
        if (i < 0) continue;
        const id = parseInt(line.slice(0, i), 10);
        let value = line.slice(i + 1);
        if (isTranscript) value = value.replace(/;[^;]*$/, ''); // drop REFERENCEVALUE
        value = value.trim();
        if (Number.isNaN(id) || !value) continue;
        out[out.kind][id] = value;
        out.count++;
    }
    return out;
}

/** "code;name" lines for everything that has a name. */
export function exportCsv(labels, codes) {
    const rows = codes.map((c) => [c.oid, codeName(labels, c).text]).filter(([, n]) => n);
    return `${rows.map(([o, n]) => `${o};${n.replace(/[;\r\n]+/g, ' ')}`).join('\n')}\n`;
}
