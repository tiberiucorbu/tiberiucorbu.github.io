/**
 * IndexedDB storage for document scan sets.
 *
 * Two scan types:
 * - "generic"  — a single named scan (1+ pages)
 * - "bundle"   — a named set containing multiple scans
 *
 * Each scan has ordered pages with optional OCR data and image blobs.
 */

const DB_NAME = 'DocOrganizer';
const DB_VERSION = 2; // Increment version for new store

function openDb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = req.result;
            if (!db.objectStoreNames.contains('sets')) {
                const store = db.createObjectStore('sets', {keyPath: 'id'});
                store.createIndex('type', 'type');
                store.createIndex('updatedAt', 'updatedAt');
            }
            if (!db.objectStoreNames.contains('config')) {
                db.createObjectStore('config');
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

/** Generic config get/set */
export async function setConfig(key, value) {
    const db = await openDb();
    return new Promise((res, rej) => {
        const tx = db.transaction('config', 'readwrite');
        tx.objectStore('config').put(value, key);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
    });
}

export async function getConfig(key) {
    const db = await openDb();
    return new Promise((res) => {
        const tx = db.transaction('config', 'readonly');
        const req = tx.objectStore('config').get(key);
        req.onsuccess = () => res(req.result ?? null);
        req.onerror = () => res(null);
    });
}

function tx(mode, fn) {
    return openDb().then(db => new Promise((resolve, reject) => {
        const t = db.transaction('sets', mode);
        const store = t.objectStore('sets');
        const result = fn(store);
        t.oncomplete = () => resolve(result._result ?? result);
        t.onerror = () => reject(t.error);
        if (result.onsuccess) result.onsuccess = () => { result._result = result.result; };
    }));
}

/** Create or update a scan set. */
export async function saveScanSet(set) {
    const now = new Date().toISOString();
    if (!set.id) set.id = crypto.randomUUID();
    if (!set.createdAt) set.createdAt = now;
    set.updatedAt = now;
    await tx('readwrite', store => store.put(set));
    return set;
}

/** Get all scan sets, newest first. */
export async function getAllScanSets() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const t = db.transaction('sets', 'readonly');
        const req = t.objectStore('sets').getAll();
        req.onsuccess = () => resolve(req.result.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        req.onerror = () => reject(req.error);
    });
}

/** Get a single scan set by id. */
export async function getScanSet(id) {
    return tx('readonly', store => store.get(id));
}

/** Delete a scan set. */
export async function deleteScanSet(id) {
    return tx('readwrite', store => store.delete(id));
}
