/**
 * Shared SQLite WASM Storage Engine (`hoard.sqlite`) + Image Downscaler
 * for VibeCheck Hoard & Doc Organizer.
 *
 * Uses `/shared-assets/wasm/sql-wasm.js` + `/shared-assets/wasm/sql-wasm.wasm`
 * to store thousands of containers, items, documents, and activities in a single
 * fast SQLite database file (`hoard.sqlite`) inside the user's Syncthing folder,
 * with automatic Syncthing `.sync-conflict` healing on open.
 */

const DB_FILENAME = 'hoard.sqlite';
const SQL_WASM_JS = '/shared-assets/wasm/sql-wasm.js';
const SQL_WASM_BINARY = '/shared-assets/wasm/sql-wasm.wasm';

let _sqlModulePromise = null;

/** Load sql.js (`window.initSqlJs`) once and initialize the WASM runtime. */
export async function getSqlEngine() {
    if (_sqlModulePromise) return _sqlModulePromise;
    _sqlModulePromise = (async () => {
        if (typeof globalThis.initSqlJs !== 'function') {
            await new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = SQL_WASM_JS;
                script.onload = resolve;
                script.onerror = () => reject(new Error(`Failed to load ${SQL_WASM_JS}`));
                document.head.appendChild(script);
            });
        }
        return await globalThis.initSqlJs({
            locateFile: () => SQL_WASM_BINARY,
        });
    })();
    return _sqlModulePromise;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS schema_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entities (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'samla-box',
    category TEXT NOT NULL DEFAULT 'standard',
    parent_code TEXT NOT NULL DEFAULT '',
    home_code TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ready',
    rating INTEGER NOT NULL DEFAULT 3,
    notes TEXT NOT NULL DEFAULT '',
    contents_text TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '📦',
    lockable INTEGER NOT NULL DEFAULT 0,
    doc_format TEXT NOT NULL DEFAULT '',
    scan_file TEXT NOT NULL DEFAULT '',
    controls_json TEXT NOT NULL DEFAULT '[]',
    sets_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    stats_json TEXT NOT NULL DEFAULT '{}',
    photos_json TEXT NOT NULL DEFAULT '[]',
    ports_json TEXT NOT NULL DEFAULT '[]',
    adapter_from_json TEXT NOT NULL DEFAULT '[]',
    adapter_to_json TEXT NOT NULL DEFAULT '[]',
    is_vessel INTEGER NOT NULL DEFAULT 0,
    is_installed INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '',
    transparent INTEGER NOT NULL DEFAULT 0,
    label_photo TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entities_parent ON entities(parent_code);
CREATE INDEX IF NOT EXISTS idx_entities_kind ON entities(kind);
CREATE INDEX IF NOT EXISTS idx_entities_scan_file ON entities(scan_file);

CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY,
    entity_code TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'update',
    text TEXT NOT NULL DEFAULT '',
    media_json TEXT NOT NULL DEFAULT '[]',
    stickers_json TEXT NOT NULL DEFAULT '[]',
    comments_json TEXT NOT NULL DEFAULT '[]',
    meta_json TEXT NOT NULL DEFAULT '{}',
    date TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(date DESC);
CREATE INDEX IF NOT EXISTS idx_activities_entity ON activities(entity_code);

CREATE TABLE IF NOT EXISTS media_blobs (
    id TEXT PRIMARY KEY,
    mime TEXT NOT NULL DEFAULT 'image/webp',
    data BLOB NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_blobs_id ON media_blobs(id);
`;

function safeJsonParse(raw, fallback) {
    if (!raw) return fallback;
    try {
        return JSON.parse(raw);
    } catch (_) {
        return fallback;
    }
}

/**
 * Downscale a File, Blob, or data:image URL to a compact WebP data URL (typically 15–30 KB)
 * so attached photos and avatars never bloat `hoard.sqlite`.
 */
export function dataUrlToBlob(dataUrl) {
    try {
        const parts = String(dataUrl || '').split(',');
        if (parts.length < 2) return new Blob([], { type: 'image/webp' });
        const mimeMatch = parts[0].match(/:(.*?);/);
        const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
        const binary = atob(parts[1]);
        const len = binary.length;
        const u8 = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            u8[i] = binary.charCodeAt(i);
        }
        return new Blob([u8], { type: mime });
    } catch (_) {
        return new Blob([], { type: 'image/webp' });
    }
}

export async function downscaleImageToWebpBlob(input, { maxDim = 360, quality = 0.60 } = {}) {
    try {
        let blob;
        if (input instanceof Blob) {
            blob = input;
        } else if (typeof input === 'string' && input.startsWith('data:image/')) {
            blob = dataUrlToBlob(input);
        } else if (typeof input === 'string' && (input.startsWith('http') || input.startsWith('blob:'))) {
            const resp = await fetch(input);
            blob = await resp.blob();
        } else {
            return null;
        }

        const bitmap = await createImageBitmap(blob);
        let w = bitmap.width;
        let h = bitmap.height;
        if (Math.max(w, h) > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'medium';
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close?.();

        return await new Promise((resolve) => {
            canvas.toBlob(res => {
                resolve(res || blob);
            }, 'image/webp', quality);
        });
    } catch (e) {
        console.warn('Image downscale to blob fallback:', e);
        if (input instanceof Blob) return input;
        if (typeof input === 'string' && input.startsWith('data:image/')) return dataUrlToBlob(input);
        return null;
    }
}

export async function downscaleImageToWebpDataUrl(input, { maxDim = 360, quality = 0.60 } = {}) {
    try {
        let blob;
        if (input instanceof Blob) {
            blob = input;
        } else if (typeof input === 'string' && input.startsWith('data:image/')) {
            const resp = await fetch(input);
            blob = await resp.blob();
        } else {
            return input;
        }

        const bitmap = await createImageBitmap(blob);
        let w = bitmap.width;
        let h = bitmap.height;
        if (Math.max(w, h) > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close?.();

        return canvas.toDataURL('image/webp', quality);
    } catch (e) {
        console.warn('Image downscale fallback:', e);
        if (typeof input === 'string') return input;
        return await new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = reject;
            r.readAsDataURL(input);
        });
    }
}

/**
 * Extract representative/dominant color from an image (data URL, Blob, or File).
 * Samples the central region where the item typically is, weighting colorful saturated pixels.
 * Returns a hex string e.g. '#3b82f6'.
 */
export async function extractDominantColor(input) {
    try {
        let blob;
        if (input instanceof Blob) {
            blob = input;
        } else if (typeof input === 'string' && input.startsWith('data:image/')) {
            const resp = await fetch(input);
            blob = await resp.blob();
        } else {
            return '';
        }

        const bitmap = await createImageBitmap(blob);
        const w = Math.min(128, bitmap.width);
        const h = Math.min(128, bitmap.height);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close?.();

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        // Sample center 70% where item is positioned
        const minX = Math.floor(w * 0.15);
        const maxX = Math.ceil(w * 0.85);
        const minY = Math.floor(h * 0.15);
        const maxY = Math.ceil(h * 0.85);

        let sumR = 0, sumG = 0, sumB = 0, totalWeight = 0;

        for (let y = minY; y < maxY; y += 2) {
            for (let x = minX; x < maxX; x += 2) {
                const idx = (y * w + x) * 4;
                const a = data[idx + 3];
                if (a < 50) continue; // ignore transparent
                const r = data[idx];
                const g = data[idx + 1];
                const b = data[idx + 2];

                const maxC = Math.max(r, g, b);
                const minC = Math.min(r, g, b);
                const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
                // Boost colorful pixels over dull background gray/white
                const weight = 1 + sat * 3.5;

                sumR += r * weight;
                sumG += g * weight;
                sumB += b * weight;
                totalWeight += weight;
            }
        }

        if (totalWeight === 0) return '#64748b';

        const avgR = Math.min(255, Math.max(0, Math.round(sumR / totalWeight)));
        const avgG = Math.min(255, Math.max(0, Math.round(sumG / totalWeight)));
        const avgB = Math.min(255, Math.max(0, Math.round(sumB / totalWeight)));

        const toHex = n => n.toString(16).padStart(2, '0');
        return `#${toHex(avgR)}${toHex(avgG)}${toHex(avgB)}`;
    } catch (e) {
        console.warn('extractDominantColor failed:', e);
        return '';
    }
}

/**
 * U2NetP Neural Network Background Removal utility.
 * Imports getMask from /components/u2net/u2net.js and applies the alpha mask to the image canvas.
 */
async function tryU2NetBackgroundRemoval(canvas, width, height) {
    try {
        const { getMask } = await import('/components/u2net/u2net.js');
        const maskInfo = await getMask(canvas);
        if (!maskInfo || !maskInfo.data) return null;

        const { data, width: mWidth, height: mHeight } = maskInfo;

        const maskCanvas = document.createElement('canvas');
        maskCanvas.width = mWidth;
        maskCanvas.height = mHeight;
        const mCtx = maskCanvas.getContext('2d');
        const mData = new ImageData(data, mWidth, mHeight);
        mCtx.putImageData(mData, 0, 0);

        const scaledMaskCanvas = document.createElement('canvas');
        scaledMaskCanvas.width = width;
        scaledMaskCanvas.height = height;
        const smCtx = scaledMaskCanvas.getContext('2d');
        smCtx.drawImage(maskCanvas, 0, 0, mWidth, mHeight, 0, 0, width, height);

        const finalMaskData = smCtx.getImageData(0, 0, width, height);
        const ctx = canvas.getContext('2d');
        const imgData = ctx.getImageData(0, 0, width, height);

        for (let i = 0; i < imgData.data.length; i += 4) {
            const mVal = finalMaskData.data[i];
            // Soft smoothstep thresholding: clean transparent background with soft antialiased edge
            if (mVal <= 24) {
                imgData.data[i + 3] = 0;
            } else if (mVal >= 210) {
                // keep original alpha (foreground)
            } else {
                const t = (mVal - 24) / (210 - 24);
                const softAlpha = Math.round(t * t * (3 - 2 * t) * 255);
                imgData.data[i + 3] = Math.min(imgData.data[i + 3], softAlpha);
            }
        }

        ctx.putImageData(imgData, 0, 0);
        return canvas.toDataURL('image/webp', 0.9);
    } catch (err) {
        console.warn('U2Net neural bg removal failed, falling back to flood-fill:', err);
        return null;
    }
}

/**
 * Remove background from an item photo using U2NetP AI neural network (with fallback to flood-fill).
 * Returns a transparent WebP or PNG data URL.
 */
export async function removeImageBackground(input, { threshold = 40, maxDim = 480 } = {}) {
    try {
        let blob;
        if (input instanceof Blob) {
            blob = input;
        } else if (typeof input === 'string' && input.startsWith('data:image/')) {
            const resp = await fetch(input);
            blob = await resp.blob();
        } else {
            return input;
        }

        const bitmap = await createImageBitmap(blob);
        let w = bitmap.width;
        let h = bitmap.height;
        if (Math.max(w, h) > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close?.();

        // 1. Try U2NetP neural background removal first (same network as sticker-manager)
        const u2netCutout = await tryU2NetBackgroundRemoval(canvas, w, h);
        if (u2netCutout) {
            return u2netCutout;
        }

        // 2. Fallback to boundary flood-fill if neural network is unavailable
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        // Sample background seeds along the outer border
        const sampleCorner = (cx, cy, size = 6) => {
            let sr = 0, sg = 0, sb = 0, sc = 0;
            for (let dy = 0; dy < size && cy + dy < h; dy++) {
                for (let dx = 0; dx < size && cx + dx < w; dx++) {
                    const idx = ((cy + dy) * w + (cx + dx)) * 4;
                    sr += data[idx];
                    sg += data[idx + 1];
                    sb += data[idx + 2];
                    sc++;
                }
            }
            return sc ? [sr / sc, sg / sc, sb / sc] : [255, 255, 255];
        };

        const seeds = [
            sampleCorner(0, 0),
            sampleCorner(Math.max(0, w - 8), 0),
            sampleCorner(0, Math.max(0, h - 8)),
            sampleCorner(Math.max(0, w - 8), Math.max(0, h - 8)),
            sampleCorner(Math.floor(w / 2), 0),
            sampleCorner(Math.floor(w / 2), Math.max(0, h - 8)),
            sampleCorner(0, Math.floor(h / 2)),
            sampleCorner(Math.max(0, w - 8), Math.floor(h / 2)),
        ];

        const minDistToSeeds = (r, g, b) => {
            let minD = Infinity;
            for (const [sr, sg, sb] of seeds) {
                const dR = r - sr;
                const dG = g - sg;
                const dB = b - sb;
                const dist = Math.sqrt(0.299 * dR * dR + 0.587 * dG * dG + 0.114 * dB * dB);
                if (dist < minD) minD = dist;
            }
            return minD;
        };

        const totalPixels = w * h;
        // mask: 0 = unvisited, 1 = background, 2 = border/feather, 3 = foreground
        const mask = new Uint8Array(totalPixels);
        const queue = [];

        // Push all perimeter pixels to flood fill queue
        for (let x = 0; x < w; x++) {
            queue.push(x, 0);
            queue.push(x, h - 1);
        }
        for (let y = 1; y < h - 1; y++) {
            queue.push(0, y);
            queue.push(w - 1, y);
        }

        let head = 0;
        const thresh = Math.max(18, threshold);

        while (head < queue.length) {
            const px = queue[head++];
            const py = queue[head++];
            const pIdx = py * w + px;
            if (mask[pIdx] !== 0) continue;

            const dIdx = pIdx * 4;
            const r = data[dIdx];
            const g = data[dIdx + 1];
            const b = data[dIdx + 2];

            const dist = minDistToSeeds(r, g, b);
            if (dist <= thresh) {
                mask[pIdx] = 1; // background
                if (px > 0 && mask[pIdx - 1] === 0) queue.push(px - 1, py);
                if (px < w - 1 && mask[pIdx + 1] === 0) queue.push(px + 1, py);
                if (py > 0 && mask[pIdx - w] === 0) queue.push(px, py - 1);
                if (py < h - 1 && mask[pIdx + w] === 0) queue.push(px, py + 1);
            } else if (dist <= thresh + 14) {
                mask[pIdx] = 2; // soft feather edge
            } else {
                mask[pIdx] = 3; // foreground boundary
            }
        }

        // Apply alpha mask with edge feathering
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const pIdx = y * w + x;
                const dIdx = pIdx * 4;
                const m = mask[pIdx];
                if (m === 1) {
                    data[dIdx + 3] = 0; // fully transparent
                } else if (m === 2) {
                    data[dIdx + 3] = Math.round(data[dIdx + 3] * 0.45); // soft edge
                }
            }
        }

        ctx.putImageData(imgData, 0, 0);
        return canvas.toDataURL('image/webp', 0.85);
    } catch (e) {
        console.warn('removeImageBackground failed:', e);
        return input;
    }
}

export class HoardDb {
    constructor(folderHandle, db) {
        this.folderHandle = folderHandle;
        this.db = db;
        this._writePromise = Promise.resolve();
        this._blobCache = new Map();
        this._urlToId = new Map();
        this._liveObjectUrls = new Set();
    }

    /**
     * Open (or create) `hoard.sqlite` inside `folderHandle`.
     * Automatically detects and merges any `hoard.sync-conflict-*.sqlite` files created by Syncthing.
     */
    static async open(folderHandle) {
        const SQL = await getSqlEngine();
        let mainDb = null;

        try {
            const fh = await folderHandle.getFileHandle(DB_FILENAME);
            const file = await fh.getFile();
            if (file.size > 0) {
                const buf = new Uint8Array(await file.arrayBuffer());
                mainDb = new SQL.Database(buf);
            }
        } catch (_) {}

        if (!mainDb) {
            mainDb = new SQL.Database();
        }
        mainDb.run(SCHEMA_SQL);

        // Migrate existing entities tables if new columns are missing
        try {
            const existingCols = new Set();
            const colStmt = mainDb.prepare('PRAGMA table_info(entities)');
            while (colStmt.step()) {
                const row = colStmt.getAsObject();
                if (row.name) existingCols.add(row.name);
            }
            colStmt.free();

            if (!existingCols.has('ports_json')) mainDb.run("ALTER TABLE entities ADD COLUMN ports_json TEXT NOT NULL DEFAULT '[]'");
            if (!existingCols.has('adapter_from_json')) mainDb.run("ALTER TABLE entities ADD COLUMN adapter_from_json TEXT NOT NULL DEFAULT '[]'");
            if (!existingCols.has('adapter_to_json')) mainDb.run("ALTER TABLE entities ADD COLUMN adapter_to_json TEXT NOT NULL DEFAULT '[]'");
            if (!existingCols.has('is_vessel')) mainDb.run("ALTER TABLE entities ADD COLUMN is_vessel INTEGER NOT NULL DEFAULT 0");
            if (!existingCols.has('is_installed')) mainDb.run("ALTER TABLE entities ADD COLUMN is_installed INTEGER NOT NULL DEFAULT 0");
            if (!existingCols.has('color')) mainDb.run("ALTER TABLE entities ADD COLUMN color TEXT NOT NULL DEFAULT ''");
            if (!existingCols.has('transparent')) mainDb.run("ALTER TABLE entities ADD COLUMN transparent INTEGER NOT NULL DEFAULT 0");
            if (!existingCols.has('label_photo')) mainDb.run("ALTER TABLE entities ADD COLUMN label_photo TEXT NOT NULL DEFAULT ''");
        } catch (e) {
            console.warn('HoardDb column migration warning:', e);
        }

        const instance = new HoardDb(folderHandle, mainDb);
        await instance._healSyncConflicts(SQL);
        instance._healDeadObjectUrls();
        return instance;
    }

    /**
     * If Syncthing created any `hoard.sync-conflict-*.sqlite` files in the folder,
     * merge their newer rows (by `updated_at`) into `this.db`, flush `hoard.sqlite`,
     * and remove the conflict file automatically.
     */
    async _healSyncConflicts(SQL) {
        const conflictNames = [];
        try {
            for await (const [name, handle] of this.folderHandle.entries()) {
                if (handle.kind === 'file' && /^hoard\.sync-conflict-.*\.sqlite$/i.test(name)) {
                    conflictNames.push({ name, handle });
                }
            }
        } catch (_) {}

        if (!conflictNames.length) return 0;

        let mergedAny = false;
        for (const { name, handle } of conflictNames) {
            try {
                const file = await handle.getFile();
                if (file.size > 0) {
                    const otherDb = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
                    this._mergeFromOtherDb(otherDb);
                    otherDb.close();
                    mergedAny = true;
                }
                await this.folderHandle.removeEntry(name);
            } catch (e) {
                console.warn(`Could not merge conflict DB ${name}:`, e);
            }
        }

        if (mergedAny) {
            await this.flushToDisk();
        }
        return conflictNames.length;
    }

    _mergeFromOtherDb(otherDb) {
        // 1. Merge entities by updated_at
        try {
            const curUpdated = new Map();
            const curStmt = this.db.prepare('SELECT code, updated_at FROM entities');
            while (curStmt.step()) {
                const row = curStmt.getAsObject();
                curUpdated.set(row.code, row.updated_at || '');
            }
            curStmt.free();

            const otherStmt = otherDb.prepare('SELECT * FROM entities');
            while (otherStmt.step()) {
                const row = otherStmt.getAsObject();
                const existingTs = curUpdated.get(row.code);
                if (!existingTs || String(row.updated_at || '') > String(existingTs)) {
                    this._upsertRawEntityRow(row);
                }
            }
            otherStmt.free();
        } catch (_) {}

        // 2. Merge activities by id / updated_at
        try {
            const curActUpdated = new Map();
            const curStmt = this.db.prepare('SELECT id, updated_at FROM activities');
            while (curStmt.step()) {
                const row = curStmt.getAsObject();
                curActUpdated.set(row.id, row.updated_at || '');
            }
            curStmt.free();

            const otherStmt = otherDb.prepare('SELECT * FROM activities');
            while (otherStmt.step()) {
                const row = otherStmt.getAsObject();
                const existingTs = curActUpdated.get(row.id);
                if (!existingTs || String(row.updated_at || '') > String(existingTs)) {
                    this.db.run(
                        `INSERT OR REPLACE INTO activities (
                            id, entity_code, type, text, media_json, stickers_json, comments_json, meta_json, date, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            row.id, row.entity_code, row.type || 'update', row.text || '',
                            row.media_json || '[]', row.stickers_json || '[]', row.comments_json || '[]',
                            row.meta_json || '{}', row.date || '', row.updated_at || row.date || '',
                        ]
                    );
                }
            }
            otherStmt.free();

            const otherBlobsStmt = otherDb.prepare('SELECT id, mime, data, size, created_at FROM media_blobs');
            while (otherBlobsStmt.step()) {
                const row = otherBlobsStmt.getAsObject();
                this.db.run(
                    'INSERT OR IGNORE INTO media_blobs (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)',
                    [row.id, row.mime || 'image/webp', row.data, Number(row.size || 0), row.created_at || '']
                );
            }
            otherBlobsStmt.free();
        } catch (_) {}
    }

    async storeMediaBlob(input, customId = null, { maxDim = 360, quality = 0.60 } = {}) {
        if (!input) return null;
        let blob = null;
        if (input instanceof Blob) {
            blob = await downscaleImageToWebpBlob(input, { maxDim, quality });
        } else if (typeof input === 'string') {
            if (input.startsWith('blob:m_') || input.startsWith('media:m_')) {
                return { id: input.replace(/^(blob|media):/, ''), ref: input, url: this.getMediaUrl(input) };
            }
            blob = await downscaleImageToWebpBlob(input, { maxDim, quality });
        }
        if (!blob) return null;

        const id = customId || ('m_' + Math.random().toString(36).slice(2, 8) + '_' + Date.now().toString(36));
        const u8 = new Uint8Array(await blob.arrayBuffer());
        const mime = blob.type || 'image/webp';
        const now = new Date().toISOString();

        this.db.run(
            `INSERT OR REPLACE INTO media_blobs (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)`,
            [id, mime, u8, u8.byteLength, now]
        );

        const objUrl = URL.createObjectURL(blob);
        this._blobCache.set(id, objUrl);
        this._urlToId.set(objUrl, id);
        this._liveObjectUrls.add(objUrl);

        if (this.folderHandle && typeof this.folderHandle.getDirectoryHandle === 'function') {
            try {
                const mediaDir = await this.folderHandle.getDirectoryHandle('media', { create: true });
                const fHandle = await mediaDir.getFileHandle(`${id}.webp`, { create: true });
                const writable = await fHandle.createWritable();
                await writable.write(blob);
                await writable.close();
            } catch (_) {}
        }

        return {
            id,
            ref: 'blob:' + id,
            url: objUrl,
            size: u8.byteLength,
        };
    }

    getMediaUrl(ref) {
        if (!ref || typeof ref !== 'string') return '';
        // Fast paths for standard external URLs or inline data URIs
        if (ref.startsWith('data:') || (ref.startsWith('http') && !ref.startsWith('http://localhost') && !ref.startsWith('http://127.0.0.1'))) {
            return ref;
        }
        // If it's a live Object URL created during this session, return it
        if (this._liveObjectUrls && this._liveObjectUrls.has(ref)) {
            return ref;
        }
        // Extract the blob id
        let id = ref.replace(/^(blob:|media:|\/?media\/)/, '').replace(/\.webp$/i, '');
        if (id.startsWith('http') || id.includes('://')) {
            // A dead Object URL from a previous session (e.g. blob:http://localhost/uuid)
            if (this._urlToId && this._urlToId.has(ref)) {
                id = this._urlToId.get(ref);
            }
        }
        if (this._blobCache.has(id)) {
            return this._blobCache.get(id);
        }
        try {
            const stmt = this.db.prepare('SELECT mime, data FROM media_blobs WHERE id = ?');
            stmt.bind([id]);
            if (stmt.step()) {
                const row = stmt.getAsObject();
                if (row.data) {
                    const u8 = new Uint8Array(row.data.slice ? row.data.slice() : row.data);
                    const mime = row.mime || 'image/webp';
                    stmt.free();
                    const blob = new Blob([u8], { type: mime });
                    const objUrl = URL.createObjectURL(blob);
                    this._blobCache.set(id, objUrl);
                    this._urlToId.set(objUrl, id);
                    this._liveObjectUrls.add(objUrl);
                    return objUrl;
                }
            }
            stmt.free();
        } catch (_) {}
        // Fallback: If not found in SQLite blob table, point to media file on disk/server
        if (id.startsWith('m_')) {
            return `/media/${id}.webp`;
        }
        return '';
    }

    getPersistentRef(val, entityCode = '', prefix = 'ph', idx = 0) {
        if (!val || typeof val !== 'string') return '';
        if (this._urlToId && this._urlToId.has(val)) {
            return 'blob:' + this._urlToId.get(val);
        }
        if (val.startsWith('blob:m_') || val.startsWith('media:m_') || val.startsWith('data:') || val.startsWith('/') || (val.startsWith('http') && !val.startsWith('http://localhost') && !val.startsWith('http://127.0.0.1'))) {
            return val;
        }
        if (val.startsWith('blob:http') || val.startsWith('blob:null') || val.startsWith('blob:file')) {
            if (entityCode) {
                try {
                    const codeLow = entityCode.toLowerCase();
                    const query = prefix === 'step'
                        ? "SELECT id FROM media_blobs WHERE id LIKE 'm_step_' || ? || '_%' ORDER BY created_at DESC LIMIT 1"
                        : (prefix === 'ph'
                            ? "SELECT id FROM media_blobs WHERE id LIKE 'm_ph_' || ? || '_' || ? || '_%' ORDER BY created_at DESC LIMIT 1"
                            : "SELECT id FROM media_blobs WHERE id LIKE 'm_' || ? || '_' || ? || '_%' ORDER BY created_at DESC LIMIT 1");
                    const stmt = this.db.prepare(query);
                    stmt.bind(prefix === 'ph' ? [codeLow, String(idx)] : (prefix === 'step' ? [codeLow] : [prefix, codeLow]));
                    if (stmt.step()) {
                        const id = stmt.getAsObject().id;
                        stmt.free();
                        return 'blob:' + id;
                    }
                    stmt.free();
                } catch (_) {}
            }
            return prefix === 'av' ? '📦' : '';
        }
        return val;
    }

    _healDeadObjectUrls() {
        try {
            const stmt = this.db.prepare('SELECT code, avatar, photos_json, label_photo FROM entities');
            const toHeal = [];
            while (stmt.step()) {
                const r = stmt.getAsObject();
                const photos = safeJsonParse(r.photos_json, []);
                const hasDeadAvatar = typeof r.avatar === 'string' && r.avatar.startsWith('blob:http');
                const hasDeadLabel = typeof r.label_photo === 'string' && r.label_photo.startsWith('blob:http');
                const hasDeadPhotos = photos.some(p => typeof p === 'string' && p.startsWith('blob:http'));
                if (hasDeadAvatar || hasDeadLabel || hasDeadPhotos) {
                    toHeal.push({ code: r.code, avatar: r.avatar, photos, labelPhoto: r.label_photo });
                }
            }
            stmt.free();

            for (const item of toHeal) {
                const codeLow = item.code.toLowerCase();
                let modified = false;
                if (typeof item.avatar === 'string' && item.avatar.startsWith('blob:http')) {
                    const findStmt = this.db.prepare("SELECT id FROM media_blobs WHERE id LIKE 'm_av_' || ? || '_%' ORDER BY created_at DESC LIMIT 1");
                    findStmt.bind([codeLow]);
                    if (findStmt.step()) {
                        item.avatar = 'blob:' + findStmt.getAsObject().id;
                        modified = true;
                    }
                    findStmt.free();
                }
                const newPhotos = [];
                for (let i = 0; i < item.photos.length; i++) {
                    const p = item.photos[i];
                    if (typeof p === 'string' && p.startsWith('blob:http')) {
                        const findStmt = this.db.prepare("SELECT id FROM media_blobs WHERE id LIKE 'm_ph_' || ? || '_' || ? || '_%' ORDER BY created_at DESC LIMIT 1");
                        findStmt.bind([codeLow, String(i)]);
                        if (findStmt.step()) {
                            newPhotos.push('blob:' + findStmt.getAsObject().id);
                            modified = true;
                            findStmt.free();
                            continue;
                        }
                        findStmt.free();
                        const findGen = this.db.prepare("SELECT id FROM media_blobs WHERE id LIKE 'm_ph_' || ? || '_%' ORDER BY created_at DESC LIMIT 1");
                        findGen.bind([codeLow]);
                        if (findGen.step()) {
                            newPhotos.push('blob:' + findGen.getAsObject().id);
                            modified = true;
                        }
                        findGen.free();
                    } else {
                        newPhotos.push(p);
                    }
                }
                item.photos = newPhotos;
                if (typeof item.labelPhoto === 'string' && item.labelPhoto.startsWith('blob:http')) {
                    const findStmt = this.db.prepare("SELECT id FROM media_blobs WHERE id LIKE 'm_lb_' || ? || '_%' ORDER BY created_at DESC LIMIT 1");
                    findStmt.bind([codeLow]);
                    if (findStmt.step()) {
                        item.labelPhoto = 'blob:' + findStmt.getAsObject().id;
                        modified = true;
                    }
                    findStmt.free();
                }
                if (modified) {
                    this.db.run(
                        'UPDATE entities SET avatar = ?, photos_json = ?, label_photo = ? WHERE code = ?',
                        [item.avatar, JSON.stringify(item.photos), item.labelPhoto, item.code]
                    );
                }
            }
        } catch (e) {
            console.warn('Healing dead Object URLs error:', e);
        }
    }

    async migrateBase64ToBlobs() {
        let count = 0;
        let bytesSaved = 0;
        try {
            const stmt = this.db.prepare('SELECT code, avatar, photos_json, label_photo FROM entities');
            const toUpdate = [];
            while (stmt.step()) {
                const r = stmt.getAsObject();
                const photos = safeJsonParse(r.photos_json, []);
                const hasB64Avatar = typeof r.avatar === 'string' && r.avatar.startsWith('data:image/');
                const hasB64Label = typeof r.label_photo === 'string' && r.label_photo.startsWith('data:image/');
                const b64Photos = photos.filter(p => typeof p === 'string' && p.startsWith('data:image/'));

                if (hasB64Avatar || hasB64Label || b64Photos.length > 0) {
                    toUpdate.push({
                        code: r.code,
                        avatar: r.avatar,
                        photos,
                        labelPhoto: r.label_photo,
                    });
                }
            }
            stmt.free();

            for (const item of toUpdate) {
                let modified = false;
                if (item.avatar && item.avatar.startsWith('data:image/')) {
                    bytesSaved += item.avatar.length;
                    const res = await this.storeMediaBlob(item.avatar, `m_av_${item.code.toLowerCase()}_${Date.now().toString(36)}`, { maxDim: 320, quality: 0.55 });
                    if (res?.ref) {
                        item.avatar = res.ref;
                        modified = true;
                    }
                }
                const newPhotos = [];
                for (let i = 0; i < item.photos.length; i++) {
                    const p = item.photos[i];
                    if (typeof p === 'string' && p.startsWith('data:image/')) {
                        bytesSaved += p.length;
                        const res = await this.storeMediaBlob(p, `m_ph_${item.code.toLowerCase()}_${i}_${Date.now().toString(36)}`, { maxDim: 360, quality: 0.60 });
                        if (res?.ref) {
                            newPhotos.push(res.ref);
                            modified = true;
                            continue;
                        }
                    }
                    newPhotos.push(p);
                }
                item.photos = newPhotos;

                if (item.labelPhoto && item.labelPhoto.startsWith('data:image/')) {
                    bytesSaved += item.labelPhoto.length;
                    const res = await this.storeMediaBlob(item.labelPhoto, `m_lb_${item.code.toLowerCase()}_${Date.now().toString(36)}`, { maxDim: 240, quality: 0.50 });
                    if (res?.ref) {
                        item.labelPhoto = res.ref;
                        modified = true;
                    }
                }

                if (modified) {
                    this.db.run(
                        'UPDATE entities SET avatar = ?, photos_json = ?, label_photo = ?, updated_at = ? WHERE code = ?',
                        [item.avatar, JSON.stringify(item.photos), item.labelPhoto, new Date().toISOString(), item.code]
                    );
                    count++;
                }
            }

            if (count > 0) {
                await this.flushToDisk();
            }
        } catch (e) {
            console.warn('Base64 to blob migration error:', e);
        }
        return { count, bytesSaved };
    }

    _upsertRawEntityRow(row) {
        this.db.run(
            `INSERT OR REPLACE INTO entities (
                code, name, kind, category, parent_code, home_code, status, rating,
                notes, contents_text, avatar, lockable, doc_format, scan_file,
                controls_json, sets_json, tags_json, stats_json, photos_json,
                ports_json, adapter_from_json, adapter_to_json, is_vessel, is_installed,
                color, transparent, label_photo, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                row.code, row.name || 'Untitled', row.kind || 'samla-box', row.category || 'standard',
                row.parent_code || '', row.home_code || '', row.status || 'ready', Number(row.rating ?? 3),
                row.notes || '', row.contents_text || '', row.avatar || '📦', row.lockable ? 1 : 0,
                row.doc_format || '', row.scan_file || '',
                row.controls_json || '[]', row.sets_json || '[]', row.tags_json || '[]',
                row.stats_json || '{}', row.photos_json || '[]',
                row.ports_json || '[]', row.adapter_from_json || '[]', row.adapter_to_json || '[]',
                row.is_vessel ? 1 : 0,
                (row.is_installed || row.isInstalled) ? 1 : 0,
                row.color || '',
                (row.transparent || row.is_transparent) ? 1 : 0,
                row.label_photo || row.labelPhoto || safeJsonParse(row.stats_json, {}).labelPhoto || '',
                row.updated_at || new Date().toISOString(),
            ]
        );
    }

    getSchemaConfig() {
        const out = {};
        try {
            const stmt = this.db.prepare('SELECT key, value FROM schema_config');
            while (stmt.step()) {
                const { key, value } = stmt.getAsObject();
                out[key] = safeJsonParse(value, null);
            }
            stmt.free();
        } catch (_) {}
        return out;
    }

    async saveSchemaConfig(configObj = {}) {
        for (const [key, val] of Object.entries(configObj)) {
            if (val !== undefined) {
                this.db.run('INSERT OR REPLACE INTO schema_config (key, value) VALUES (?, ?)', [key, JSON.stringify(val)]);
            }
        }
        await this.flushToDisk();
    }

    /** Load all entities and attach their activities so existing UI/CLI views work seamlessly. */
    getAllEntities() {
        const activitiesByEntity = new Map();
        try {
            const actStmt = this.db.prepare('SELECT * FROM activities ORDER BY date DESC');
            while (actStmt.step()) {
                const r = actStmt.getAsObject();
                const code = r.entity_code;
                if (!activitiesByEntity.has(code)) activitiesByEntity.set(code, []);
                activitiesByEntity.get(code).push({
                    id: r.id,
                    entityCode: code,
                    type: r.type || 'update',
                    text: r.text || '',
                    media: safeJsonParse(r.media_json, []),
                    stickers: safeJsonParse(r.stickers_json, []),
                    comments: safeJsonParse(r.comments_json, []),
                    meta: safeJsonParse(r.meta_json, {}),
                    date: r.date || '',
                    updatedAt: r.updated_at || r.date || '',
                });
            }
            actStmt.free();
        } catch (e) {
            console.warn('Error reading activities table:', e);
        }

        const entities = [];
        const stmt = this.db.prepare('SELECT * FROM entities');
        while (stmt.step()) {
            const r = stmt.getAsObject();
            const code = String(r.code || '').toUpperCase();
            const acts = activitiesByEntity.get(code) || [];
            const posts = acts
                .filter(a => a.type === 'update')
                .map(a => ({
                    id: a.id,
                    text: a.text,
                    media: a.media,
                    stickers: a.stickers,
                    comments: a.comments,
                    date: a.date,
                }));
            const history = acts
                .filter(a => a.type === 'rating')
                .map(a => ({
                    id: a.id,
                    rating: a.meta?.rating ?? r.rating ?? 3,
                    notes: a.text || '',
                    date: a.date,
                }));
            const metricLog = acts
                .filter(a => a.type === 'metric')
                .map(a => ({
                    id: a.id,
                    stat: a.meta?.stat || '',
                    from: a.meta?.from ?? 50,
                    to: a.meta?.to ?? 50,
                    date: a.date,
                }));

            const rawAvatar = (typeof r.avatar === 'string' ? r.avatar : '') || '📦';
            const resolvedAvatar = this.getMediaUrl(rawAvatar) || rawAvatar;
            const rawPhotos = safeJsonParse(r.photos_json, []).map(p => (typeof p === 'object' && p?.url) ? p.url : String(p || '')).filter(Boolean);
            const resolvedPhotos = rawPhotos.map(p => this.getMediaUrl(p) || p);
            const rawLabelPhoto = r.label_photo || safeJsonParse(r.stats_json, {}).labelPhoto || '';
            const resolvedLabelPhoto = this.getMediaUrl(rawLabelPhoto) || rawLabelPhoto;

            entities.push({
                code,
                filename: code, // keep .filename = code for hash route compatibility (#/e/CODE)
                name: r.name || 'Untitled',
                kind: r.kind || 'samla-box',
                category: r.category || 'standard',
                parentCode: r.parent_code || '',
                homeCode: r.home_code || '',
                status: r.status || 'ready',
                rating: Number(r.rating ?? 3),
                notes: r.notes || '',
                contentsText: r.contents_text || '',
                avatar: resolvedAvatar,
                _rawAvatarRef: rawAvatar,
                lockable: Boolean(r.lockable),
                docFormat: r.doc_format || '',
                scanFile: r.scan_file || '',
                controlsCodes: safeJsonParse(r.controls_json, []),
                sets: safeJsonParse(r.sets_json, []),
                tags: safeJsonParse(r.tags_json, []),
                stats: safeJsonParse(r.stats_json, { complexity: 20, volatility: 10, stability: 85, performance: 75, efficiency: 80 }),
                projectStep: safeJsonParse(r.stats_json, {}).projectStep || null,
                plannedCodes: safeJsonParse(r.stats_json, {}).plannedCodes || [],
                planItems: safeJsonParse(r.stats_json, {}).planItems || [],
                usedCodes: safeJsonParse(r.stats_json, {}).usedCodes || [],
                locationSteps: safeJsonParse(r.stats_json, {}).locationSteps || [],
                lastLocation: safeJsonParse(r.stats_json, {}).lastLocation || null,
                battery: (r.kind === 'battery' || safeJsonParse(r.stats_json, {}).isBattery) ? (safeJsonParse(r.stats_json, {}).battery || null) : null,
                isBattery: Boolean(r.kind === 'battery' || safeJsonParse(r.stats_json, {}).isBattery),
                photos: resolvedPhotos,
                _rawPhotosRefs: rawPhotos,
                ports: safeJsonParse(r.ports_json, []),
                adapterFrom: safeJsonParse(r.adapter_from_json, []),
                adapterTo: safeJsonParse(r.adapter_to_json, []),
                isVessel: Boolean(r.is_vessel),
                isInstalled: Boolean(r.is_installed),
                color: r.color || '',
                transparent: Boolean(r.transparent),
                labelPhoto: resolvedLabelPhoto,
                _rawLabelPhotoRef: rawLabelPhoto,
                secondaryIds: safeJsonParse(r.stats_json, {}).secondaryIds || safeJsonParse(r.stats_json, {}).marks || [],
                marks: safeJsonParse(r.stats_json, {}).marks || safeJsonParse(r.stats_json, {}).secondaryIds || [],
                chargesCodes: safeJsonParse(r.stats_json, {}).chargesCodes || [],
                hasInternalBattery: Boolean(safeJsonParse(r.stats_json, {}).hasInternalBattery),
                hasProprietaryBattery: Boolean(safeJsonParse(r.stats_json, {}).hasProprietaryBattery),
                batteryCodes: safeJsonParse(r.stats_json, {}).batteryCodes || (safeJsonParse(r.stats_json, {}).batteryCode ? [safeJsonParse(r.stats_json, {}).batteryCode] : []),
                posts,
                history,
                metricLog,
                updatedAt: r.updated_at || '',
            });
        }
        stmt.free();
        return entities;
    }

    /** Upsert a single entity (and sync its activities) into SQLite, optionally flushing immediately to disk. */
    async upsertEntity(entity, { skipFlush = false } = {}) {
        const now = new Date().toISOString();
        const code = String(entity.code || '').toUpperCase().trim();
        if (!code) return false;
        entity.code = code;
        entity.filename = code;
        entity.updatedAt = now;

        const entityStats = { ...(entity.stats || {}) };
        const labelPhotoVal = entity.labelPhoto || entityStats.labelPhoto || entity.label_photo || '';
        if (labelPhotoVal) {
            entityStats.labelPhoto = labelPhotoVal;
            entity.labelPhoto = labelPhotoVal;
        } else {
            delete entityStats.labelPhoto;
            entity.labelPhoto = '';
        }
        if (Array.isArray(entity.secondaryIds) && entity.secondaryIds.length) {
            entityStats.secondaryIds = entity.secondaryIds;
            entityStats.marks = entity.secondaryIds;
        } else if (Array.isArray(entity.marks) && entity.marks.length) {
            entityStats.secondaryIds = entity.marks;
            entityStats.marks = entity.marks;
        }
        if (entity.kind === 'trip' || entity.kind === 'project' || entity.isProject || (Array.isArray(entity.locationSteps) && entity.locationSteps.length > 0)) {
            if (entity.projectStep) entityStats.projectStep = entity.projectStep;
            if (Array.isArray(entity.plannedCodes)) entityStats.plannedCodes = entity.plannedCodes;
            if (Array.isArray(entity.planItems)) entityStats.planItems = entity.planItems;
            if (Array.isArray(entity.usedCodes)) entityStats.usedCodes = entity.usedCodes;
            if (Array.isArray(entity.locationSteps)) {
                entityStats.locationSteps = entity.locationSteps.map(step => {
                    const s = { ...step };
                    if (Array.isArray(s.photos)) {
                        s.photos = s.photos.map((p, pIdx) => {
                            return this.getPersistentRef(p, code, 'step', pIdx) || p;
                        });
                    }
                    return s;
                });
            }
            if (entity.lastLocation) entityStats.lastLocation = entity.lastLocation;
        } else {
            delete entityStats.projectStep;
            delete entityStats.plannedCodes;
            delete entityStats.planItems;
            delete entityStats.usedCodes;
        }
        if (entity.kind === 'battery' || entity.isBattery) {
            if (entity.battery) entityStats.battery = entity.battery;
            entityStats.isBattery = true;
        } else {
            delete entityStats.battery;
            delete entityStats.isBattery;
        }
        if (Array.isArray(entity.chargesCodes)) {
            entityStats.chargesCodes = entity.chargesCodes;
        }
        if (entity.hasInternalBattery !== undefined) {
            entityStats.hasInternalBattery = Boolean(entity.hasInternalBattery);
        }
        if (entity.hasProprietaryBattery !== undefined) {
            entityStats.hasProprietaryBattery = Boolean(entity.hasProprietaryBattery);
        }
        if (Array.isArray(entity.batteryCodes)) {
            entityStats.batteryCodes = entity.batteryCodes;
        } else if (entity.batteryCode) {
            entityStats.batteryCodes = [entity.batteryCode];
        }

        const saveAvatar = this.getPersistentRef(entity._rawAvatarRef || entity.avatar, code, 'av');
        const savePhotos = (entity.photos || []).map((p, i) => this.getPersistentRef(p, code, 'ph', i)).filter(Boolean);
        const saveLabelPhoto = this.getPersistentRef(entity.labelPhoto || entityStats.labelPhoto, code, 'lb');

        this.db.run(
            `INSERT OR REPLACE INTO entities (
                code, name, kind, category, parent_code, home_code, status, rating,
                notes, contents_text, avatar, lockable, doc_format, scan_file,
                controls_json, sets_json, tags_json, stats_json, photos_json,
                ports_json, adapter_from_json, adapter_to_json, is_vessel, is_installed,
                color, transparent, label_photo, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                code,
                entity.name || 'Untitled',
                entity.kind || 'samla-box',
                entity.category || 'standard',
                entity.parentCode || '',
                entity.homeCode || '',
                entity.status || 'ready',
                Number(entity.rating ?? 3),
                entity.notes || '',
                entity.contentsText || '',
                saveAvatar || '📦',
                entity.lockable ? 1 : 0,
                entity.docFormat || '',
                entity.scanFile || '',
                JSON.stringify(entity.controlsCodes || []),
                JSON.stringify(entity.sets || []),
                JSON.stringify(entity.tags || []),
                JSON.stringify(entityStats),
                JSON.stringify(savePhotos),
                JSON.stringify(entity.ports || []),
                JSON.stringify(entity.adapterFrom || []),
                JSON.stringify(entity.adapterTo || []),
                entity.isVessel ? 1 : 0,
                entity.isInstalled ? 1 : 0,
                entity.color || '',
                entity.transparent ? 1 : 0,
                saveLabelPhoto,
                now,
            ]
        );

        // Sync entity's update posts, rating history, and metricLog into the `activities` table
        if (Array.isArray(entity.posts)) {
            const keepUpdateIds = new Set();
            for (const p of entity.posts) {
                const actId = p.id || crypto.randomUUID();
                p.id = actId;
                keepUpdateIds.add(actId);
                const pDate = p.date || now;
                this.db.run(
                    `INSERT OR REPLACE INTO activities (
                        id, entity_code, type, text, media_json, stickers_json, comments_json, meta_json, date, updated_at
                    ) VALUES (?, ?, 'update', ?, ?, ?, ?, '{}', ?, ?)`,
                    [
                        actId,
                        code,
                        p.text || '',
                        JSON.stringify(p.media || []),
                        JSON.stringify(p.stickers || []),
                        JSON.stringify(p.comments || []),
                        pDate,
                        now,
                    ]
                );
            }
            // Remove deleted posts for this entity
            const existingStmt = this.db.prepare("SELECT id FROM activities WHERE entity_code = ? AND type = 'update'", [code]);
            const toDelete = [];
            while (existingStmt.step()) {
                const { id } = existingStmt.getAsObject();
                if (!keepUpdateIds.has(id)) toDelete.push(id);
            }
            existingStmt.free();
            for (const delId of toDelete) {
                this.db.run('DELETE FROM activities WHERE id = ?', [delId]);
            }
        }

        if (Array.isArray(entity.history)) {
            for (const h of entity.history) {
                const hDate = h.date || now;
                const actId = h.id || `rating-${code}-${hDate}`;
                h.id = actId;
                this.db.run(
                    `INSERT OR REPLACE INTO activities (
                        id, entity_code, type, text, media_json, stickers_json, comments_json, meta_json, date, updated_at
                    ) VALUES (?, ?, 'rating', ?, '[]', '[]', '[]', ?, ?, ?)`,
                    [actId, code, h.notes || '', JSON.stringify({ rating: h.rating ?? 3 }), hDate, hDate]
                );
            }
        }

        if (Array.isArray(entity.metricLog)) {
            for (const m of entity.metricLog) {
                const mDate = m.date || now;
                const actId = m.id || `metric-${code}-${m.stat || ''}-${mDate}`;
                m.id = actId;
                this.db.run(
                    `INSERT OR REPLACE INTO activities (
                        id, entity_code, type, text, media_json, stickers_json, comments_json, meta_json, date, updated_at
                    ) VALUES (?, ?, 'metric', '', '[]', '[]', '[]', ?, ?, ?)`,
                    [actId, code, JSON.stringify({ stat: m.stat, from: m.from, to: m.to }), mDate, mDate]
                );
            }
        }

        if (!skipFlush) {
            await this.flushToDisk();
        }
        return true;
    }

    /** Bulk upsert multiple entities inside a single SQLite transaction (e.g. indexing 1,000 documents in <100ms). */
    async upsertEntitiesBatch(entities) {
        this.db.run('BEGIN TRANSACTION');
        try {
            for (const e of entities) {
                await this.upsertEntity(e, { skipFlush: true });
            }
            this.db.run('COMMIT');
        } catch (err) {
            try { this.db.run('ROLLBACK'); } catch (_) {}
            throw err;
        }
        await this.flushToDisk();
    }

    async renameEntity(oldCode, newCode, { skipFlush = false } = {}) {
        const oldClean = String(oldCode || '').toUpperCase().trim();
        const newClean = String(newCode || '').toUpperCase().trim();
        if (!oldClean || !newClean || oldClean === newClean) return;
        if (!this.db) return;

        try {
            this.db.run('BEGIN TRANSACTION');
            // 1. Reassign activities to the new code
            this.db.run('UPDATE activities SET entity_code = ? WHERE entity_code = ?', [newClean, oldClean]);

            // 2. Remove the old row from entities table (new entity row will be upserted with newClean)
            this.db.run('DELETE FROM entities WHERE code = ?', [oldClean]);

            // 3. Cascade update parent_code and home_code in other entities
            this.db.run('UPDATE entities SET parent_code = ? WHERE parent_code = ?', [newClean, oldClean]);
            this.db.run('UPDATE entities SET home_code = ? WHERE home_code = ?', [newClean, oldClean]);

            this.db.run('COMMIT');
        } catch (err) {
            try { this.db.run('ROLLBACK'); } catch (_) {}
            throw err;
        }

        if (!skipFlush) {
            await this.flushToDisk();
        }
    }

    async deleteEntity(code, { skipFlush = false } = {}) {
        const clean = String(code || '').toUpperCase().trim();
        if (!clean) return;
        this.db.run('DELETE FROM entities WHERE code = ?', [clean]);
        this.db.run('DELETE FROM activities WHERE entity_code = ?', [clean]);
        if (!skipFlush) {
            await this.flushToDisk();
        }
    }

    /** Export the in-memory SQLite database and write `hoard.sqlite` atomically via File System Access API. */
    async flushToDisk() {
        this._writePromise = this._writePromise.then(async () => {
            if (!this.folderHandle || !this.db) return;
            const bytes = this.db.export();
            const fh = await this.folderHandle.getFileHandle(DB_FILENAME, { create: true });
            const writable = await fh.createWritable();
            await writable.write(bytes);
            await writable.close();
        }).catch(err => {
            console.error('Failed to write hoard.sqlite:', err);
        });
        return this._writePromise;
    }
}
