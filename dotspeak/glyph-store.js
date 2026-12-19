/**
 * Glyphs (the picture printed under a sticker's code) per book and code, kept in IndexedDB:
 * they are too big for localStorage. Key = `${bookKey}|${oid}`, value = {png: Uint8Array, preview: dataURL, name}.
 * If storage is unavailable everything still works, glyphs just are not remembered between visits.
 */
const DB = 'dotspeak';
const STORE = 'glyphs';

function open() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
        const req = indexedDB.open(DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const out = fn(t.objectStore(STORE));
        t.oncomplete = () => { db.close(); resolve(out.result); };
        t.onerror = t.onabort = () => { db.close(); reject(t.error); };
    });
}

/** All glyphs of a book as {oid: glyph}. */
export async function getGlyphs(book) {
    try {
        const prefix = `${book}|`;
        const range = IDBKeyRange.bound(prefix, `${prefix}￿`);
        const keys = await run('readonly', (s) => s.getAllKeys(range));
        const vals = await run('readonly', (s) => s.getAll(range));
        const out = {};
        keys.forEach((k, i) => { out[k.slice(prefix.length)] = vals[i]; });
        return out;
    } catch {
        return {};
    }
}

export async function putGlyph(book, oid, glyph) {
    try { await run('readwrite', (s) => s.put(glyph, `${book}|${oid}`)); } catch { /* not remembered */ }
}

export async function deleteGlyph(book, oid) {
    try { await run('readwrite', (s) => s.delete(`${book}|${oid}`)); } catch { /* ignore */ }
}

/** Copies a book's glyphs under another key (used when the book's identity changes, e.g. when it is saved). */
export async function copyGlyphs(from, to) {
    if (from === to) return;
    const all = await getGlyphs(from);
    for (const [oid, g] of Object.entries(all)) await putGlyph(to, oid, g);
}
