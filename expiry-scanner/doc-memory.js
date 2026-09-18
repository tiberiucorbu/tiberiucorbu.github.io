/**
 * Document memory — learns to recognize document types from OCR text.
 * Stores labeled examples with embeddings in IndexedDB.
 * Uses multilingual-e5-small via the shared embedding-search component.
 */

import {embed, findClosest} from '/components/embedding-search/embedding-search.js';

const DB_NAME = 'ExpiryScanner';
const DB_VERSION = 1;
const STORE = 'docMemory';

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE, {keyPath: 'id', autoIncrement: true});
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function txGet(db, mode = 'readonly') {
    return db.transaction(STORE, mode).objectStore(STORE);
}

function reqToPromise(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

/**
 * A stored document example.
 * @typedef {Object} DocExample
 * @property {number} id
 * @property {string} label       - e.g. "Tax Notice", "ID Card", "Invoice"
 * @property {string} action      - e.g. "Pay by", "Expires", "Respond by"
 * @property {string} dateKeyword - OCR context around the relevant date
 * @property {string} ocrSnippet  - first ~500 chars of OCR text
 * @property {number[]} embedding - float32 array stored as regular array
 * @property {number} reminderDays
 * @property {string} createdAt
 */

/**
 * Save a labeled document example.
 * Embeds the OCR text and stores it with metadata.
 */
export async function saveExample({label, action, dateKeyword, ocrText, reminderDays = 30, reminderDirection = 'before', positionHint = '', issuer = '', title = '', dateRelPos = -1, dateFormat = '', dateAnchor = ''}) {
    const meta = [positionHint ? `[${positionHint}]` : '', issuer ? `issuer:${issuer.replace(/\n/g, ' ')}` : '', title ? `title:${title.replace(/\n/g, ' ')}` : ''].filter(Boolean).join(' ');
    const snippet = (meta ? meta + ' ' : '') + ocrText.slice(0, 500 - meta.length);
    const [vec] = await embed([snippet]);
    const example = {
        label,
        action,
        dateKeyword,
        ocrSnippet: snippet,
        embedding: Array.from(vec),
        reminderDays,
        reminderDirection,
        positionHint,
        issuer,
        title,
        dateRelPos,
        dateFormat,
        dateAnchor,
        createdAt: new Date().toISOString(),
    };
    const db = await openDB();
    await reqToPromise(txGet(db, 'readwrite').add(example));
    db.close();
}

/**
 * Delete a stored example by id.
 */
export async function deleteExample(id) {
    const db = await openDB();
    await reqToPromise(txGet(db, 'readwrite').delete(id));
    db.close();
}

/**
 * Get all stored examples.
 * @returns {Promise<DocExample[]>}
 */
export async function getAllExamples() {
    const db = await openDB();
    const result = await reqToPromise(txGet(db).getAll());
    db.close();
    return result;
}

/**
 * Match OCR text against stored examples.
 * Returns the best match if similarity is above threshold.
 *
 * @param {string} ocrText
 * @param {number} [threshold=0.65]
 * @returns {Promise<{example: DocExample, score: number} | null>}
 */
export async function matchDocument(ocrText) {
    const examples = await getAllExamples();
    if (examples.length === 0) return null;

    const snippet = ocrText.slice(0, 500);
    const [queryVec] = await embed([snippet]);

    // Build a mini dataset from stored examples
    const dim = queryVec.length;
    const n = examples.length;
    const labels = examples;
    const scales = new Float32Array(n);
    const vectors = new Int8Array(n * dim);

    // The stored embeddings are float32 arrays — quantize on the fly for findClosest
    for (let i = 0; i < n; i++) {
        const vec = examples[i].embedding;
        let maxAbs = 0;
        for (let j = 0; j < dim; j++) {
            const a = Math.abs(vec[j]);
            if (a > maxAbs) maxAbs = a;
        }
        scales[i] = maxAbs;
        const off = i * dim;
        for (let j = 0; j < dim; j++) {
            vectors[off + j] = Math.round(vec[j] / maxAbs * 127);
        }
    }

    const dataset = {labels, dim, scales, vectors};
    const [best] = findClosest(queryVec, dataset, 1);

    if (best && best.score > 0.65) {
        return {example: best.label, score: best.score};
    }
    return null;
}
