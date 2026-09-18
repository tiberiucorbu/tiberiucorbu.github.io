/**
 * Template store — IndexedDB storage for document type templates.
 * Each template stores field positions (relative bbox), formats, and an embedding
 * for matching new documents against known types.
 *
 * Replaces doc-memory.js with a richer data model.
 */

import {embed as searchEmbed, findClosest} from '/components/embedding-search/embedding-search.js';
import {embed as brainEmbed} from '/components/brain/brain.js';

const DB_NAME = 'ExpiryScanner';
const DB_VERSION = 3;
const STORE = 'templates';
const HISTORY_STORE = 'history';
const LEGACY_STORE = 'docMemory';

/**
 * @typedef {Object} TemplateField
 * @property {string} id
 * @property {string} type       - 'expiry_date' | 'issue_date' | 'send_date' | 'issuer' | 'title'
 * @property {string} dateFormat - for date fields: 'DD.MM.YYYY', 'YYYY-MM-DD', etc.
 * @property {number} pageIndex
 * @property {{x: number, y: number, w: number, h: number}} relBbox - 0..1 relative to page
 * @property {string} anchor     - nearby text for locating the field
 * @property {number} relTextPos - 0..1 position in OCR text
 */

/**
 * @typedef {Object} Template
 * @property {number} id
 * @property {string} name
 * @property {string} action
 * @property {number} reminderDays
 * @property {string} reminderDirection
 * @property {TemplateField[]} fields
 * @property {number[]} embedding
 * @property {string} ocrSnippet
 * @property {number} pageCount
 * @property {string} createdAt
 * @property {string} updatedAt
 */

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE, {keyPath: 'id', autoIncrement: true});
            }
            if (!db.objectStoreNames.contains(HISTORY_STORE)) {
                db.createObjectStore(HISTORY_STORE, {keyPath: 'id', autoIncrement: true});
            }
            // Migrate legacy docMemory records if upgrading from v1
            if (e.oldVersion < 2 && db.objectStoreNames.contains(LEGACY_STORE)) {
                const tx = e.target.transaction;
                const legacy = tx.objectStore(LEGACY_STORE);
                const templates = tx.objectStore(STORE);
                const getAll = legacy.getAll();
                getAll.onsuccess = () => {
                    for (const old of getAll.result) {
                        const fields = [];
                        if (old.dateRelPos >= 0 && old.dateFormat) {
                            fields.push({
                                id: crypto.randomUUID(),
                                type: 'expiry_date',
                                dateFormat: old.dateFormat,
                                pageIndex: 0,
                                relBbox: {x: 0, y: old.dateRelPos, w: 1, h: 0.05},
                                anchor: old.dateAnchor || old.dateKeyword || '',
                                relTextPos: old.dateRelPos,
                            });
                        }
                        templates.add({
                            name: old.label,
                            action: old.action,
                            reminderDays: old.reminderDays || 30,
                            reminderDirection: old.reminderDirection || 'before',
                            fields,
                            embedding: old.embedding,
                            ocrSnippet: old.ocrSnippet || '',
                            pageCount: 1,
                            createdAt: old.createdAt || new Date().toISOString(),
                            updatedAt: new Date().toISOString(),
                        });
                    }
                };
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function reqToPromise(req) {
    return new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

function store(db, mode = 'readonly') {
    return db.transaction(STORE, mode).objectStore(STORE);
}

export async function saveTemplate(template, modelId = null) {
    // Generate embedding from OCR text if not already present
    if (!template.embedding && template.ocrSnippet) {
        const embedFn = modelId ? (texts) => brainEmbed(texts, modelId) : searchEmbed;
        const [vec] = await embedFn([template.ocrSnippet]);
        template.embedding = Array.from(vec);
        if (modelId) template.modelId = modelId;
    }
    template.updatedAt = new Date().toISOString();
    if (!template.createdAt) template.createdAt = template.updatedAt;

    const db = await openDB();
    if (template.id) {
        await reqToPromise(store(db, 'readwrite').put(template));
    } else {
        const id = await reqToPromise(store(db, 'readwrite').add(template));
        template.id = id;
    }
    db.close();
    return template;
}

export async function deleteTemplate(id) {
    const db = await openDB();
    await reqToPromise(store(db, 'readwrite').delete(id));
    db.close();
}

export async function getTemplate(id) {
    const db = await openDB();
    const result = await reqToPromise(store(db).get(id));
    db.close();
    return result;
}

export async function getAllTemplates() {
    const db = await openDB();
    const result = await reqToPromise(store(db).getAll());
    db.close();
    return result;
}

/**
 * Record a false-positive rejection. Stores a negative embedding on the template
 * so future matches against similar documents are penalized.
 */
export async function rejectMatch(templateId, ocrText, modelId = null) {
    const db = await openDB();
    const template = await reqToPromise(store(db).get(templateId));
    if (!template) { db.close(); return; }

    const snippet = ocrText.slice(0, 500);
    const embedFn = modelId ? (texts) => brainEmbed(texts, modelId) : searchEmbed;
    const [vec] = await embedFn([snippet]);

    if (!template.negatives) template.negatives = [];
    template.negatives.push(Array.from(vec));
    template.updatedAt = new Date().toISOString();

    await reqToPromise(store(db, 'readwrite').put(template));
    db.close();
}

/** Cosine similarity between a Float32Array and a plain number array. */
function cosine(a, b) {
    let dot = 0;
    for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
    return dot; // both are already normalized
}

/**
 * Match OCR text against stored templates.
 * Penalizes templates whose negative examples are similar to the query.
 * @param {string} ocrText
 * @param {number} [threshold=0.65]
 * @param {string} [modelId=null]
 * @returns {Promise<{template: Template, score: number} | null>}
 */
export async function matchTemplate(ocrText, threshold = 0.65, modelId = null) {
    const templates = await getAllTemplates();
    if (templates.length === 0) return null;

    const snippet = ocrText.slice(0, 500);
    const embedFn = modelId ? (texts) => brainEmbed(texts, modelId) : searchEmbed;
    const [queryVec] = await embedFn([snippet]);

    const dim = queryVec.length;
    const n = templates.length;
    const scales = new Float32Array(n);
    const vectors = new Int8Array(n * dim);

    for (let i = 0; i < n; i++) {
        const vec = templates[i].embedding;
        if (!vec || vec.length !== dim) continue;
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

    const dataset = {labels: templates, dim, scales, vectors};
    const [best] = findClosest(queryVec, dataset, 1);

    if (best && best.score > threshold) {
        const tmpl = best.label;
        // Check negative examples — if query is very similar to a rejected doc, skip
        if (tmpl.negatives && tmpl.negatives.length > 0) {
            const maxNegSim = Math.max(...tmpl.negatives.map(neg => cosine(queryVec, neg)));
            // If more similar to a negative than to the template itself, reject
            if (maxNegSim > best.score - 0.05) {
                return null;
            }
        }
        return {template: tmpl, score: best.score};
    }
    return null;
}

// ── History ──

function historyStore(db, mode = 'readonly') {
    return db.transaction(HISTORY_STORE, mode).objectStore(HISTORY_STORE);
}

/**
 * Save a scanned document to history.
 * @param {Object} entry
 * @param {string} entry.summary     - calendar event title
 * @param {string} entry.description - event description
 * @param {string} [entry.expiryDate]  - ISO date string
 * @param {string} [entry.issueDate]   - ISO date string
 * @param {string} [entry.templateName]
 * @param {string} [entry.action]      - e.g. 'Expires', 'Pay by'
 * @param {string} [entry.via]         - 'ics' | 'gcal'
 */
export async function addHistoryEntry(entry) {
    entry.createdAt = new Date().toISOString();
    const db = await openDB();
    await reqToPromise(historyStore(db, 'readwrite').add(entry));
    db.close();
}

export async function getAllHistory() {
    const db = await openDB();
    const result = await reqToPromise(historyStore(db).getAll());
    db.close();
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deleteHistoryEntry(id) {
    const db = await openDB();
    await reqToPromise(historyStore(db, 'readwrite').delete(id));
    db.close();
}
