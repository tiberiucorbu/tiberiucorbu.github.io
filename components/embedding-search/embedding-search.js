/**
 * Shared embedding search engine using Xenova/multilingual-e5-base.
 *
 * - embed() / embedPassages(): single query, runs on main thread (fast, ONNX uses its own WASM threads)
 * - generate(): cookbook indexing, shards work across N parallel web workers
 * - findClosest(): vector search, main thread (int8 quantized, fast)
 */

let _extractor = null;
let _modelStatusCallback = null;

const MODEL_NAME = 'Xenova/multilingual-e5-base';
const MODEL_SIZE_LABEL = '~220 MB';

async function ensureModel() {
    if (_extractor) return _extractor;
    if (_modelStatusCallback) _modelStatusCallback(`Loading AI model (${MODEL_SIZE_LABEL}, cached after first use)...`);

    const {pipeline, env} = await import('@huggingface/transformers');

    env.allowLocalModels = true;
    env.allowRemoteModels = false; // strictly local self-hosted model (no silent Hugging Face fallback)
    env.localModelPath = '/shared-assets/models/';
    env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';

    _extractor = await pipeline('feature-extraction', MODEL_NAME, {
        dtype: 'q8',
    });

    if (_modelStatusCallback) _modelStatusCallback('Model loaded');
    return _extractor;
}

export function onModelStatus(fn) {
    _modelStatusCallback = fn;
}

export async function embed(texts) {
    const extractor = await ensureModel();
    const queries = texts.map(t => `query: ${t}`);
    const output = await extractor(queries, {pooling: 'mean', normalize: true});
    return texts.map((_, i) => new Float32Array(output[i].data));
}

export async function embedPassages(texts) {
    const extractor = await ensureModel();
    const passages = texts.map(t => `passage: ${t}`);
    const output = await extractor(passages, {pooling: 'mean', normalize: true});
    return texts.map((_, i) => new Float32Array(output[i].data));
}

// ── Parallel cookbook generation via Web Workers ──

const BATCH_SIZE = 64;
const EMBED_DIM = 768;

// Worker code inlined as a classic script (NOT module).
// importScripts loads es-module-shims, then importShim() resolves bare specifiers.
const WORKER_CODE = `
let extractor = null;

async function ensureModel() {
    if (extractor) return extractor;
    self.postMessage({type: 'status', msg: 'Loading AI model...'});

    importScripts(self._shimUrl);
    importShim.addImportMap(self._importMap);

    const {pipeline, env} = await importShim('@huggingface/transformers');
    env.allowLocalModels = true;
    env.allowRemoteModels = false;
    env.localModelPath = self._origin + '/shared-assets/models/';
    env.backends.onnx.wasm.wasmPaths = self._origin + '/node_modules/onnxruntime-web/dist/';

    extractor = await pipeline('feature-extraction', '${MODEL_NAME}', {
        dtype: 'q8',
    });
    self.postMessage({type: 'status', msg: 'Model loaded'});
    return extractor;
}

self.onmessage = async (e) => {
    const {texts, batchSize} = e.data;
    try {
        const ext = await ensureModel();
        const dim = ${EMBED_DIM};
        const result = new Float32Array(texts.length * dim);
        let done = 0;

        for (let i = 0; i < texts.length; i += batchSize) {
            const batch = texts.slice(i, i + batchSize);
            const prefixed = batch.map(t => 'passage: ' + t);
            const output = await ext(prefixed, {pooling: 'mean', normalize: true});
            for (let j = 0; j < batch.length; j++) {
                result.set(new Float32Array(output[j].data), (i + j) * dim);
            }
            done = Math.min(i + batchSize, texts.length);
            self.postMessage({type: 'progress', done, total: texts.length});
        }

        self.postMessage({type: 'result', embeddings: result.buffer}, [result.buffer]);
    } catch (err) {
        self.postMessage({type: 'error', msg: err.message});
    }
};
`;

function createEmbedWorker() {
    // Blob workers have a blob: origin, so all URLs must be absolute
    const origin = location.origin;
    const shimUrl = `${origin}/node_modules/es-module-shims/dist/es-module-shims.wasm.js`;
    const importMap = JSON.stringify({
        imports: {
            '@huggingface/transformers': `${origin}/node_modules/@huggingface/transformers/dist/transformers.web.js`,
            'onnxruntime-web/webgpu': `${origin}/node_modules/onnxruntime-web/dist/ort.webgpu.bundle.min.mjs`,
            'onnxruntime-common': `${origin}/node_modules/onnxruntime-common/dist/esm/index.js`,
        }
    });
    // Inject config as globals before the worker code runs
    const bootstrap = `self._origin = '${origin}';\nself._shimUrl = '${shimUrl}';\nself._importMap = ${importMap};\n`;
    const blob = new Blob([bootstrap + WORKER_CODE], {type: 'application/javascript'});
    return new Worker(URL.createObjectURL(blob));
}

function parseRecipeNdjson(text) {
    const lines = text.trim().split('\n');
    const recipes = [];
    for (const line of lines) {
        const r = JSON.parse(line);
        if (r.error || !r.title) continue;
        const mainIngredients = (r.instructions_detailed || [])
            .map(d => d.ingredient)
            .filter(Boolean)
            .slice(0, 6)
            .join(', ');
        recipes.push({
            searchText: mainIngredients ? `${r.title} - ${mainIngredients}` : r.title,
            label: {
                title: r.title,
                serves: r.serves,
                cooking_time_minutes: r.cooking_time_minutes,
                preparation_time_minutes: r.preparation_time_minutes,
            },
            detail: {
                title: r.title,
                description: r.description || '',
                chef: r.chef || '',
                ingredients: r.ingredients || [],
                instructions: r.instructions || [],
                serves: r.serves,
                cooking_time_minutes: r.cooking_time_minutes,
                preparation_time_minutes: r.preparation_time_minutes,
                url: r.url || null,
            },
        });
    }
    return recipes;
}

function quantizeAndSerialize(allEmbeddings, dim, recipes) {
    const n = recipes.length;
    const scales = new Float32Array(n);
    const quantized = new Int8Array(n * dim);

    for (let i = 0; i < n; i++) {
        let maxAbs = 0;
        const srcOff = i * dim;
        for (let j = 0; j < dim; j++) {
            const a = Math.abs(allEmbeddings[srcOff + j]);
            if (a > maxAbs) maxAbs = a;
        }
        scales[i] = maxAbs;
        const dstOff = i * dim;
        for (let j = 0; j < dim; j++) {
            quantized[dstOff + j] = Math.round(allEmbeddings[srcOff + j] / maxAbs * 127);
        }
    }

    const headerSize = 8;
    const scalesSize = n * 4;
    const vectorsSize = n * dim;
    const buffer = new ArrayBuffer(headerSize + scalesSize + vectorsSize);
    const view = new DataView(buffer);
    view.setUint32(0, n, true);
    view.setUint32(4, dim, true);
    new Float32Array(buffer, 8, n).set(scales);
    new Int8Array(buffer, 8 + scalesSize, n * dim).set(quantized);

    return {
        bin: buffer,
        labelsJson: JSON.stringify(recipes.map(r => r.label)),
        detailsJson: JSON.stringify(recipes.map(r => r.detail)),
    };
}

/**
 * Generate embeddings for an entire cookbook using parallel workers.
 * Shards recipes across N workers, each running its own ONNX model.
 *
 * @param {string} ndjsonText
 * @param {(done: number, total: number) => void} [onProgress]
 * @returns {Promise<{bin: ArrayBuffer, labelsJson: string, detailsJson: string}>}
 */
export async function generate(ndjsonText, onProgress) {
    const recipes = parseRecipeNdjson(ndjsonText);
    const total = recipes.length;
    if (onProgress) onProgress(0, total);

    const numWorkers = Math.min(navigator.hardwareConcurrency || 2, 4);
    const shardSize = Math.ceil(total / numWorkers);

    // Track per-worker progress
    const workerDone = new Array(numWorkers).fill(0);
    function reportProgress() {
        const sum = workerDone.reduce((a, b) => a + b, 0);
        if (onProgress) onProgress(sum, total);
    }

    // Launch workers in parallel
    const shardPromises = [];
    for (let w = 0; w < numWorkers; w++) {
        const start = w * shardSize;
        const end = Math.min(start + shardSize, total);
        if (start >= total) break;

        const texts = recipes.slice(start, end).map(r => r.searchText);

        shardPromises.push(new Promise((resolve, reject) => {
            const worker = createEmbedWorker();

            worker.onmessage = (e) => {
                const d = e.data;
                if (d.type === 'progress') {
                    workerDone[w] = d.done;
                    reportProgress();
                } else if (d.type === 'result') {
                    worker.terminate();
                    resolve(new Float32Array(d.embeddings));
                } else if (d.type === 'error') {
                    worker.terminate();
                    reject(new Error(d.msg));
                } else if (d.type === 'status') {
                    if (_modelStatusCallback) _modelStatusCallback(`Worker ${w + 1}/${numWorkers}: ${d.msg}`);
                }
            };

            worker.onerror = (e) => {
                worker.terminate();
                reject(new Error(e.message));
            };

            worker.postMessage({texts, batchSize: BATCH_SIZE});
        }));
    }

    // Wait for all workers, merge results
    const shardResults = await Promise.all(shardPromises);
    const merged = new Float32Array(total * EMBED_DIM);
    let offset = 0;
    for (const shard of shardResults) {
        merged.set(shard, offset);
        offset += shard.length;
    }

    if (onProgress) onProgress(total, total);
    return quantizeAndSerialize(merged, EMBED_DIM, recipes);
}

/**
 * Single-threaded fallback for generate() — used if workers fail.
 */
export async function generateSingleThread(ndjsonText, onProgress) {
    const recipes = parseRecipeNdjson(ndjsonText);
    if (onProgress) onProgress(0, recipes.length);

    const extractor = await ensureModel();
    const merged = new Float32Array(recipes.length * EMBED_DIM);

    for (let i = 0; i < recipes.length; i += BATCH_SIZE) {
        const batch = recipes.slice(i, i + BATCH_SIZE);
        const texts = batch.map(r => `passage: ${r.searchText}`);
        const output = await extractor(texts, {pooling: 'mean', normalize: true});

        for (let j = 0; j < batch.length; j++) {
            merged.set(new Float32Array(output[j].data), (i + j) * EMBED_DIM);
        }

        if (onProgress) onProgress(Math.min(i + BATCH_SIZE, recipes.length), recipes.length);
        await new Promise(r => setTimeout(r, 0));
    }

    return quantizeAndSerialize(merged, EMBED_DIM, recipes);
}

// ── Dataset loading ──

function parseDataset(bin, labels) {
    const view = new DataView(bin);
    const n = view.getUint32(0, true);
    const dim = view.getUint32(4, true);
    const scales = new Float32Array(bin, 8, n);
    const vectors = new Int8Array(bin, 8 + n * 4, n * dim);
    return {labels, dim, scales, vectors};
}

export async function loadEmbeddingDataset(binUrl, labelsUrl) {
    const [binResponse, labelsResponse] = await Promise.all([fetch(binUrl), fetch(labelsUrl)]);
    const [bin, labels] = await Promise.all([binResponse.arrayBuffer(), labelsResponse.json()]);
    return parseDataset(bin, labels);
}

export async function loadEmbeddingDatasetFromHandles(binHandle, labelsHandle) {
    const [binFile, labelsFile] = await Promise.all([binHandle.getFile(), labelsHandle.getFile()]);
    const [bin, labelsText] = await Promise.all([binFile.arrayBuffer(), labelsFile.text()]);
    return parseDataset(bin, JSON.parse(labelsText));
}

export function findClosest(queryVec, dataset, topK = 1) {
    const {labels, dim, scales, vectors} = dataset;
    const n = labels.length;
    const results = [];

    for (let i = 0; i < n; i++) {
        let dot = 0;
        const offset = i * dim;
        const scale = scales[i];
        for (let j = 0; j < dim; j++) {
            dot += queryVec[j] * (vectors[offset + j] / 127 * scale);
        }
        if (results.length < topK) {
            results.push({label: labels[i], score: dot, idx: i});
            if (results.length === topK) results.sort((a, b) => a.score - b.score);
        } else if (dot > results[0].score) {
            results[0] = {label: labels[i], score: dot, idx: i};
            results.sort((a, b) => a.score - b.score);
        }
    }

    return results.sort((a, b) => b.score - a.score);
}
