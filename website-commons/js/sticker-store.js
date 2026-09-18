/**
 * IndexedDB storage for stickers.
 */

const DB_NAME = 'StickerStore';
const DB_VERSION = 1;

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = req.result;
            if (!db.objectStoreNames.contains('stickers')) {
                db.createObjectStore('stickers', {keyPath: 'id'});
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function tx(mode, fn) {
    return openDb().then(db => new Promise((resolve, reject) => {
        const t = db.transaction('stickers', mode);
        const store = t.objectStore('stickers');
        const result = fn(store);
        t.oncomplete = () => resolve(result._result ?? result);
        t.onerror = () => reject(t.error);
        if (result && result.onsuccess !== undefined) {
            result.onsuccess = () => { result._result = result.result; };
        }
    }));
}

export async function saveSticker(sticker) {
    if (!sticker.id) sticker.id = crypto.randomUUID();
    sticker.updatedAt = new Date().toISOString();
    await tx('readwrite', store => store.put(sticker));
    return sticker;
}

export async function getAllStickers() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const t = db.transaction('stickers', 'readonly');
        const req = t.objectStore('stickers').getAll();
        req.onsuccess = () => resolve(req.result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        req.onerror = () => reject(req.error);
    });
}

export async function deleteSticker(id) {
    return tx('readwrite', store => store.delete(id));
}

export async function getSticker(id) {
    return tx('readonly', store => store.get(id));
}
