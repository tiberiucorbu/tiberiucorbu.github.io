/**
 * Marker Embedding Engine for VibeCheck
 *
 * Tiny client-side CNN embedding extractor via onnxruntime-web & SQLite WASM.
 * Extracts a compact, rotation/jitter-invariant visual signature embedding
 * (e.g. 64 or 128 floats) from handwritten marker patches to disambiguate
 * items sharing similar 3-character codes or where standard OCR struggles.
 */

// If imported via ES module shims or import map:
// import * as ort from 'onnxruntime-web';
// In browser runtimes where 'onnxruntime-web' is mapped to WebGPU/WASM bundle:
let ortInstance = null;

/**
 * Configuration options for the Marker Embedding Engine.
 */
export const DEFAULT_CONFIG = {
    modelPath: '/shared-assets/models/marker_signature_embed_quant.onnx',
    wasmPath: '/node_modules/onnxruntime-web/dist/',
    targetWidth: 128,
    targetHeight: 128,
    channels: 1, // 1 for Grayscale, 3 for RGB
    embeddingDim: 64, // 64 or 128 floats
    normalizeRange: '[-1, 1]', // '[-1, 1]' or '[0, 1]'
    numThreads: 1,
    executionProviders: ['wasm'], // ['webgpu', 'wasm'] or ['wasm']
};

/**
 * Singleton state for the ONNX inference session and runtime.
 */
let session = null;
let activeConfig = { ...DEFAULT_CONFIG };
let sessionLoadingPromise = null;

/**
 * -----------------------------------------------------------------------------
 * 1. ONNX Runtime Web Session Initialization
 * -----------------------------------------------------------------------------
 */

/**
 * Dynamically resolves and configures onnxruntime-web.
 * Configures WASM binary lookup paths and threading options.
 */
export async function getOrt() {
    if (ortInstance) return ortInstance;

    if (typeof globalThis.ort !== 'undefined') {
        ortInstance = globalThis.ort;
    } else {
        try {
            // Check import map or ES module
            const mod = await import('onnxruntime-web/webgpu').catch(() => import('onnxruntime-web'));
            ortInstance = mod.default || mod;
        } catch (e) {
            if (typeof globalThis.ort !== 'undefined') {
                ortInstance = globalThis.ort;
            } else {
                throw new Error(
                    'onnxruntime-web could not be loaded. Ensure onnxruntime-web is in your import map or loaded via script tag: ' +
                    e.message
                );
            }
        }
    }

    // Configure WASM backend paths
    if (ortInstance?.env?.wasm) {
        ortInstance.env.wasm.wasmPaths = activeConfig.wasmPath;
        // Limit threads for responsive UI on low-end mobile devices
        const maxConcurrency = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency || 2) : 2;
        ortInstance.env.wasm.numThreads = Math.min(activeConfig.numThreads || 1, Math.max(1, maxConcurrency - 1));
        ortInstance.env.wasm.simd = true;
    }

    return ortInstance;
}

/**
 * Initializes the ONNX inference session with a quantized lightweight CNN backbone (< 3MB).
 *
 * @param {Partial<typeof DEFAULT_CONFIG>} [customConfig]
 * @returns {Promise<any>} The active ONNX InferenceSession instance.
 */
export async function initMarkerEmbeddingSession(customConfig = {}) {
    if (session) return session;
    if (sessionLoadingPromise) return sessionLoadingPromise;

    activeConfig = { ...DEFAULT_CONFIG, ...customConfig };

    sessionLoadingPromise = (async () => {
        const ort = await getOrt();

        const sessionOptions = {
            executionProviders: activeConfig.executionProviders,
            graphOptimizationLevel: 'all',
        };

        // Fetch model buffer or use direct path
        let modelInput;
        try {
            const resp = await fetch(activeConfig.modelPath);
            if (!resp.ok) {
                throw new Error(`Failed to fetch model from ${activeConfig.modelPath} (Status: ${resp.status})`);
            }
            modelInput = await resp.arrayBuffer();
        } catch (err) {
            console.warn(`[MarkerEmbedding] Could not load model from ${activeConfig.modelPath}, attempting direct path session:`, err);
            modelInput = activeConfig.modelPath;
        }

        session = await ort.InferenceSession.create(modelInput, sessionOptions);
        console.info(
            `[MarkerEmbedding] ONNX session initialized successfully. Inputs: [${session.inputNames.join(', ')}], Outputs: [${session.outputNames.join(', ')}]`
        );
        return session;
    })();

    try {
        return await sessionLoadingPromise;
    } finally {
        sessionLoadingPromise = null;
    }
}

/**
 * -----------------------------------------------------------------------------
 * 2. Canvas-to-Tensor Preprocessing Pipeline
 * -----------------------------------------------------------------------------
 */

/**
 * Crops a Region of Interest (ROI) containing the 3-character marker signature,
 * resizes and pads it (letterboxing to preserve stroke aspect ratio) to [targetWidth x targetHeight],
 * normalizes the pixel data, and packs it into a flat Float32Array tensor with shape [1, channels, height, width].
 *
 * @param {HTMLCanvasElement | HTMLVideoElement | HTMLImageElement | ImageBitmap} source
 * @param {{ x: number, y: number, width: number, height: number }} roi - Bounding box of the marker signature.
 * @param {Object} [options]
 * @param {number} [options.targetWidth=128]
 * @param {number} [options.targetHeight=128]
 * @param {number} [options.channels=1] - 1 for Grayscale, 3 for RGB.
 * @param {'[-1, 1]' | '[0, 1]'} [options.normalizeRange='[-1, 1]']
 * @returns {Promise<{ tensor: any, canvas: HTMLCanvasElement }>}
 */
export async function preprocessMarkerPatchToTensor(source, roi, options = {}) {
    const targetW = options.targetWidth || activeConfig.targetWidth || 128;
    const targetH = options.targetHeight || activeConfig.targetHeight || 128;
    const channels = options.channels || activeConfig.channels || 1;
    const normalizeRange = options.normalizeRange || activeConfig.normalizeRange || '[-1, 1]';

    // 1. Create offscreen canvas for rendering the padded patch
    let canvas;
    if (typeof OffscreenCanvas !== 'undefined') {
        canvas = new OffscreenCanvas(targetW, targetH);
    } else {
        canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not acquire 2D rendering context from canvas');

    // 2. Clear background to white/light (matching paper/label background)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);

    // 3. Aspect-ratio preserving letterbox scaling
    const sx = roi.x;
    const sy = roi.y;
    const sw = roi.width;
    const sh = roi.height;

    const scale = Math.min(targetW / sw, targetH / sh);
    const scaledW = Math.round(sw * scale);
    const scaledH = Math.round(sh * scale);
    const offsetX = Math.round((targetW - scaledW) / 2);
    const offsetY = Math.round((targetH - scaledH) / 2);

    // Draw cropped ROI into centered canvas
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, sx, sy, sw, sh, offsetX, offsetY, scaledW, scaledH);

    // 4. Extract RGBA pixel buffer
    const imgData = ctx.getImageData(0, 0, targetW, targetH);
    const rgba = imgData.data;
    const numPixels = targetW * targetH;

    // 5. Pack into Float32Array matching [1, channels, targetH, targetW] (NCHW layout)
    const floatArray = new Float32Array(channels * numPixels);

    if (channels === 1) {
        // Grayscale conversion: Y = 0.299*R + 0.587*G + 0.114*B
        for (let i = 0; i < numPixels; i++) {
            const r = rgba[i * 4];
            const g = rgba[i * 4 + 1];
            const b = rgba[i * 4 + 2];
            const gray = 0.299 * r + 0.587 * g + 0.114 * b;

            if (normalizeRange === '[-1, 1]') {
                floatArray[i] = (gray / 127.5) - 1.0;
            } else {
                floatArray[i] = gray / 255.0;
            }
        }
    } else if (channels === 3) {
        // Planar NCHW layout: [Batch, Channel, Height, Width]
        const rOffset = 0;
        const gOffset = numPixels;
        const bOffset = numPixels * 2;

        for (let i = 0; i < numPixels; i++) {
            const r = rgba[i * 4];
            const g = rgba[i * 4 + 1];
            const b = rgba[i * 4 + 2];

            if (normalizeRange === '[-1, 1]') {
                floatArray[rOffset + i] = (r / 127.5) - 1.0;
                floatArray[gOffset + i] = (g / 127.5) - 1.0;
                floatArray[bOffset + i] = (b / 127.5) - 1.0;
            } else {
                floatArray[rOffset + i] = r / 255.0;
                floatArray[gOffset + i] = g / 255.0;
                floatArray[bOffset + i] = b / 255.0;
            }
        }
    } else {
        throw new Error(`Unsupported channel count: ${channels}. Expected 1 (Grayscale) or 3 (RGB).`);
    }

    const ort = await getOrt();
    const tensor = new ort.Tensor('float32', floatArray, [1, channels, targetH, targetW]);

    return { tensor, canvas };
}

/**
 * -----------------------------------------------------------------------------
 * 3. Embedding Extraction & L2 Normalization
 * -----------------------------------------------------------------------------
 */

/**
 * Computes the L2 norm (Euclidean length) of a Float32Array vector.
 *
 * @param {Float32Array} vec
 * @returns {number}
 */
export function vectorNorm(vec) {
    let sumSq = 0;
    for (let i = 0; i < vec.length; i++) {
        sumSq += vec[i] * vec[i];
    }
    return Math.sqrt(sumSq);
}

/**
 * Normalizes a vector in-place (or returns a normalized copy) to unit length (L2 norm = 1.0).
 *
 * @param {Float32Array} vec
 * @returns {Float32Array} Unit-length vector.
 */
export function l2Normalize(vec) {
    const norm = vectorNorm(vec);
    const eps = 1e-12;
    const invNorm = norm > eps ? 1.0 / norm : 0;
    const out = new Float32Array(vec.length);
    for (let i = 0; i < vec.length; i++) {
        out[i] = vec[i] * invNorm;
    }
    return out;
}

/**
 * Runs inference on the preprocessed tensor and returns an L2-normalized dense embedding vector.
 *
 * @param {any} inputTensor - ort.Tensor instance.
 * @param {any} [activeSession] - Optional custom session; defaults to singleton session.
 * @returns {Promise<Float32Array>} L2-normalized embedding vector (e.g. 64 or 128 dimensions).
 */
export async function extractMarkerEmbedding(inputTensor, activeSession = null) {
    const sess = activeSession || await initMarkerEmbeddingSession();

    // Use dynamically discovered input and output names
    const inputName = sess.inputNames[0] || 'input';
    const outputName = sess.outputNames[0] || 'output';

    const feeds = { [inputName]: inputTensor };
    const results = await sess.run(feeds);

    const outputTensor = results[outputName];
    if (!outputTensor || !outputTensor.data) {
        throw new Error(`Model execution returned no output tensor under key '${outputName}'`);
    }

    const rawEmbedding = new Float32Array(outputTensor.data);
    return l2Normalize(rawEmbedding);
}

/**
 * -----------------------------------------------------------------------------
 * 4. Vector Cosine Similarity & SQLite WASM Matching
 * -----------------------------------------------------------------------------
 */

/**
 * Calculates the Cosine Similarity between two embedding vectors.
 * If both vectors are already L2 unit-normalized, this is equivalent to the dot product.
 *
 * @param {Float32Array} vecA
 * @param {Float32Array} vecB
 * @returns {number} Cosine similarity in range [-1.0, 1.0] (typically [0.0, 1.0] for feature backbones).
 */
export function cosineSimilarity(vecA, vecB) {
    if (vecA.length !== vecB.length) {
        throw new Error(`Dimension mismatch: vecA (${vecA.length}) vs vecB (${vecB.length})`);
    }

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < vecA.length; i++) {
        const a = vecA[i];
        const b = vecB[i];
        dotProduct += a * b;
        normA += a * a;
        normB += b * b;
    }

    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    return denominator < 1e-12 ? 0 : dotProduct / denominator;
}

/**
 * Converts a Float32Array embedding into a binary Uint8Array blob suitable for SQLite WASM storage.
 *
 * @param {Float32Array} embedding
 * @returns {Uint8Array}
 */
export function embeddingToBlob(embedding) {
    return new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength);
}

/**
 * Deserializes a binary BLOB (Uint8Array) retrieved from SQLite WASM into a Float32Array.
 * Uses .slice() to ensure strict 4-byte TypedArray memory alignment.
 *
 * @param {Uint8Array | ArrayBuffer} blob
 * @returns {Float32Array}
 */
export function blobToEmbedding(blob) {
    if (blob instanceof Float32Array) return blob;
    if (blob instanceof ArrayBuffer) {
        return new Float32Array(blob);
    }
    // Uint8Array from sql.js: align memory slice
    const alignedBuffer = blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength);
    return new Float32Array(alignedBuffer);
}

/**
 * Ensures the signature embedding table and index exist in the SQLite WASM database.
 *
 * @param {any} db - sql.js Database instance.
 */
export function initMarkerEmbeddingSchema(db) {
    db.run(`
        CREATE TABLE IF NOT EXISTS marker_embeddings (
            code TEXT NOT NULL,
            item_id TEXT NOT NULL,
            embedding BLOB NOT NULL,
            dim INTEGER NOT NULL,
            updated_at TEXT NOT NULL,
            PRIMARY KEY (code, item_id)
        );
        CREATE INDEX IF NOT EXISTS idx_marker_embeddings_code ON marker_embeddings(code);
    `);
}

/**
 * Stores or updates a marker signature embedding vector in SQLite WASM.
 *
 * @param {any} db - sql.js Database instance.
 * @param {string} code - The 3-character semantic code (e.g. "E3G").
 * @param {string} itemId - The unique entity/item identifier.
 * @param {Float32Array} embedding - Dense feature embedding vector.
 */
export function saveMarkerEmbedding(db, code, itemId, embedding) {
    initMarkerEmbeddingSchema(db);
    const blob = embeddingToBlob(embedding);
    const now = new Date().toISOString();

    db.run(
        `INSERT OR REPLACE INTO marker_embeddings (code, item_id, embedding, dim, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [code.toUpperCase().trim(), itemId, blob, embedding.length, now]
    );
}

/**
 * Queries the SQLite WASM database for candidates matching the live visual embedding.
 * If `code` is omitted or null, it performs a pure visual vector search across ALL stored physical items!
 * Computes cosine similarities against stored embeddings, and returns matches ranked descending.
 *
 * @param {any} db - sql.js Database instance.
 * @param {string | null} code - Optional 3-character short code; if null/empty, searches entire hoard!
 * @param {Float32Array} liveEmbedding - Dense embedding extracted from the live camera frame patch.
 * @param {Object} [options]
 * @param {number} [options.similarityThreshold=0.50] - Minimum cosine similarity to consider a match.
 * @param {number} [options.limit=10] - Max candidates to return.
 * @returns {Array<{ itemId: string, code: string, similarity: number, updatedAt: string }>}
 */
export function findMatchingMarkerInstances(db, code, liveEmbedding, options = {}) {
    initMarkerEmbeddingSchema(db);
    const threshold = options.similarityThreshold ?? 0.50;
    const limit = options.limit ?? 10;

    let stmt;
    if (code && String(code).trim()) {
        const normCode = String(code).toUpperCase().trim();
        stmt = db.prepare(
            `SELECT item_id, code, embedding, dim, updated_at
             FROM marker_embeddings
             WHERE code = ?`
        );
        stmt.bind([normCode]);
    } else {
        // Pure visual search across ALL stored marker instances (NO OCR needed!)
        stmt = db.prepare(
            `SELECT item_id, code, embedding, dim, updated_at
             FROM marker_embeddings`
        );
    }

    const candidates = [];

    while (stmt.step()) {
        const row = stmt.getAsObject();
        if (!row.embedding) continue;

        try {
            const storedEmbedding = blobToEmbedding(row.embedding);
            const similarity = cosineSimilarity(liveEmbedding, storedEmbedding);

            if (similarity >= threshold) {
                candidates.push({
                    itemId: row.item_id,
                    code: row.code,
                    similarity,
                    updatedAt: row.updated_at,
                });
            }
        } catch (err) {
            console.warn(`[MarkerEmbedding] Error comparing item ${row.item_id}:`, err);
        }
    }
    stmt.free();

    // Sort descending by similarity score
    candidates.sort((a, b) => b.similarity - a.similarity);

    return candidates.slice(0, limit);
}

/**
 * High-level end-to-end convenience method:
 * Takes a visual frame and ROI, extracts the patch embedding, and matches it against SQLite WASM candidates.
 *
 * @param {any} db - sql.js Database instance.
 * @param {HTMLCanvasElement | HTMLVideoElement | HTMLImageElement} source - Input visual element.
 * @param {{ x: number, y: number, width: number, height: number }} roi - Signature bounding box.
 * @param {string} semanticCode - Candidate 3-character code (e.g. "E3G").
 * @param {Object} [options]
 * @returns {Promise<{
 *   liveEmbedding: Float32Array,
 *   matches: Array<{ itemId: string, code: string, similarity: number, updatedAt: string }>,
 *   bestMatch: { itemId: string, code: string, similarity: number, updatedAt: string } | null,
 *   patchCanvas: HTMLCanvasElement
 * }>}
 */
export async function matchLiveMarkerSignature(db, source, roi, semanticCode, options = {}) {
    // 1. Prepare tensor
    const { tensor, canvas } = await preprocessMarkerPatchToTensor(source, roi, options);

    // 2. Extract embedding
    const liveEmbedding = await extractMarkerEmbedding(tensor);

    // 3. Search SQLite WASM
    const matches = findMatchingMarkerInstances(db, semanticCode, liveEmbedding, options);

    return {
        liveEmbedding,
        matches,
        bestMatch: matches.length > 0 ? matches[0] : null,
        patchCanvas: canvas,
    };
}
