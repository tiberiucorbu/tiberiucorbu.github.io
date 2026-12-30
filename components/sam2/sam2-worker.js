/**
 * SAM 2.1 Hiera-Tiny (Apache-2.0, Meta AI / onnx-community/sam2.1-hiera-tiny-ONNX)
 * interactive segmentation Web Worker.
 *
 * Encodes a page image ONCE into cached multi-scale embeddings, then decodes any
 * click or brush-stroke prompt in ~20–300 ms without re-running the vision encoder.
 * Automatically falls back to multi-threaded WASM (q8) if WebGPU is unavailable or
 * loses its GPUDevice/GPUBuffer during OrtRun().
 */
import {env, RawImage, Sam2Model, Sam2Processor} from '/node_modules/@huggingface/transformers/dist/transformers.min.js';

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';
if (self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2));
}

const MODEL_ID = 'onnx-community/sam2.1-hiera-tiny-ONNX';

let model = null;
let processor = null;
let activeDevice = '';
let backendLabel = '';
let loadPromise = null;
let webgpuFailed = false;

// Cached encoded page state + raw pixels (so a WebGPU device-lost mid-decode can re-encode transparently on WASM)
let cached = null; // { key, embeddings, original_sizes, reshaped_input_sizes, width, height }
let lastRawPage = null; // { key, rgba: Uint8ClampedArray, width, height }

async function detectDeviceAndDtype() {
    if (!webgpuFailed && typeof navigator !== 'undefined' && navigator.gpu) {
        try {
            const adapter = await navigator.gpu.requestAdapter({powerPreference: 'high-performance'});
            if (adapter && !adapter.isFallbackAdapter) {
                const info = adapter.info || {};
                const desc = `${info.vendor || ''} ${info.architecture || ''} ${info.device || ''} ${info.description || ''}`;
                const isSoftware = /swiftshader|llvmpipe|softpipe|lavapipe|microsoft basic render|cpu/i.test(desc);
                const hasF16 = adapter.features?.has?.('shader-f16');
                // Only use WebGPU when a real hardware GPU supports shader-f16 (fp16); fp32 SAM2 buffers frequently hit GPU TDR/OOM.
                if (!isSoftware && hasF16) {
                    return {device: 'webgpu', dtype: 'fp16'};
                }
            }
        } catch { /* fall through to WASM */ }
    }
    return {device: 'wasm', dtype: 'q8'};
}

function resetModelForWasmFallback() {
    webgpuFailed = true;
    try { model?.dispose?.(); } catch { /* ignore */ }
    model = null;
    processor = null;
    cached = null;
    loadPromise = null;
    activeDevice = '';
    backendLabel = '';
}

async function isModelCachedLocally() {
    try {
        if (typeof caches === 'undefined') return false;
        const cache = await caches.open('transformers-cache');
        const keys = await cache.keys();
        // Check that at least one ONNX weight file for this model is already in Cache API
        return keys.some((req) => req.url.includes(MODEL_ID) && req.url.includes('.onnx'));
    } catch {
        return false;
    }
}

async function ensureLoaded(onStatus) {
    if (model && processor) return;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
        const pref = await detectDeviceAndDtype();
        const isCached = await isModelCachedLocally();
        const verb = isCached ? 'Loading' : 'Downloading';
        const fileProgress = new Map();
        const progress_callback = (p) => {
            if (p.status === 'progress' && p.file) {
                fileProgress.set(p.file, {loaded: p.loaded || 0, total: p.total || 0});
                let loaded = 0, total = 0;
                for (const v of fileProgress.values()) { loaded += v.loaded; total += v.total; }
                const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;
                onStatus(`${verb} SAM 2.1 (${pct}%)…`);
            } else if (p.status === 'initiate' && p.file) {
                onStatus(`Loading SAM 2.1 (${backendLabel || pref.device})…`);
            }
        };

        const tryLoad = async (device, dtype) => {
            activeDevice = device;
            backendLabel = `${device}/${dtype}`;
            onStatus(`Loading SAM 2.1 (${backendLabel})…`);
            const [m, proc] = await Promise.all([
                Sam2Model.from_pretrained(MODEL_ID, {device, dtype, progress_callback}),
                Sam2Processor.from_pretrained(MODEL_ID, {progress_callback}),
            ]);
            model = m;
            processor = proc;
        };

        try {
            await tryLoad(pref.device, pref.dtype);
        } catch (err) {
            if (pref.device !== 'wasm') {
                webgpuFailed = true;
                onStatus('WebGPU unavailable — switching to WASM…');
                await tryLoad('wasm', 'q8');
            } else {
                throw err;
            }
        }
    })().catch((err) => {
        loadPromise = null;
        throw err;
    });

    return loadPromise;
}

async function encodePageInternal({key, rgba, width, height}, onStatus) {
    await ensureLoaded(onStatus);
    if (cached && cached.key === key) {
        return {cached: true, backend: backendLabel};
    }
    onStatus(`Encoding page with SAM 2.1 (${backendLabel})…`);
    const raw = new RawImage(rgba, width, height, 4).rgb();
    const processed = await processor(raw);
    const embeddings = await model.get_image_embeddings(processed);
    cached = {
        key,
        embeddings,
        original_sizes: processed.original_sizes,
        reshaped_input_sizes: processed.reshaped_input_sizes,
        width,
        height,
    };
    return {cached: false, backend: backendLabel};
}

async function encodePage({key, rgba, width, height}, onStatus) {
    const pixels = new Uint8ClampedArray(rgba);
    lastRawPage = {key, rgba: pixels, width, height};
    try {
        return await encodePageInternal(lastRawPage, onStatus);
    } catch (err) {
        if (activeDevice === 'webgpu') {
            onStatus('WebGPU buffer error — retrying on WASM…');
            resetModelForWasmFallback();
            return await encodePageInternal(lastRawPage, onStatus);
        }
        throw err;
    }
}

async function decodePromptInternal({key, points, labels, granularity = 'whole'}, onStatus) {
    if (!model || !processor || !cached || cached.key !== key) {
        if (lastRawPage && lastRawPage.key === key) {
            await encodePageInternal(lastRawPage, onStatus);
        } else {
            throw new Error('Page not encoded yet.');
        }
    }
    onStatus('Snapping selection (SAM 2.1)…');
    const ip = processor.image_processor;
    const input_points = ip.reshape_input_points([[points]], cached.original_sizes, cached.reshaped_input_sizes);
    const input_labels = ip.add_input_labels([[labels]], input_points);

    const out = await model({
        ...cached.embeddings,
        input_points,
        input_labels,
    });

    const scores = out.iou_scores.data; // 3 hierarchical masks: sub-part, medium, whole object
    const dims = out.pred_masks.dims;
    const numMasks = dims[dims.length - 3] || scores.length;
    const maskH = dims[dims.length - 2];
    const maskW = dims[dims.length - 1];
    const stride = maskH * maskW;
    const logits = out.pred_masks.data;

    const padSize = ip.pad_size || ip.size || {height: 1024, width: 1024};
    const [resH, resW] = cached.reshaped_input_sizes[0];
    const validH = Math.max(1, Math.min(maskH, Math.round((maskH * resH) / padSize.height)));
    const validW = Math.max(1, Math.min(maskW, Math.round((maskW * resW) / padSize.width)));
    const totalPixels = validW * validH;

    // Score & measure each candidate mask
    const cands = [];
    let maxScore = -Infinity;
    for (let m = 0; m < numMasks; m++) {
        const sc = scores[m] ?? 0;
        if (sc > maxScore) maxScore = sc;
        const off = m * stride;
        let area = 0;
        for (let y = 0; y < validH; y++) {
            const r = off + y * maskW;
            for (let x = 0; x < validW; x++) {
                if (logits[r + x] > 0) area++;
            }
        }
        cands.push({idx: m, score: sc, area, frac: area / totalPixels});
    }

    let bestIdx = 0;
    if (granularity === 'whole') {
        // Prefer the largest non-background object mask with solid confidence (>= 0.50 IoU)
        const eligible = cands.filter((c) => c.area > 0 && c.frac < 0.85 && (c.score >= 0.5 || c.score >= maxScore - 0.25));
        if (eligible.length) {
            eligible.sort((a, b) => b.area - a.area);
            bestIdx = eligible[0].idx;
        } else {
            cands.sort((a, b) => b.score - a.score);
            bestIdx = cands[0].idx;
        }
    } else {
        // Fine detail: pick highest IoU (or smallest high-confidence sub-part)
        const eligible = cands.filter((c) => c.area > 0 && c.score >= maxScore - 0.06);
        eligible.sort((a, b) => a.area - b.area);
        bestIdx = eligible.length ? eligible[0].idx : 0;
    }

    const offset = bestIdx * stride;
    const binary = new Uint8Array(totalPixels);
    for (let y = 0; y < validH; y++) {
        const srcRow = offset + y * maskW;
        const dstRow = y * validW;
        for (let x = 0; x < validW; x++) {
            binary[dstRow + x] = logits[srcRow + x] > 0 ? 1 : 0;
        }
    }

    return {
        mask: binary,
        width: validW,
        height: validH,
        score: scores[bestIdx],
        backend: backendLabel,
    };
}

async function decodePrompt(payload, onStatus) {
    try {
        return await decodePromptInternal(payload, onStatus);
    } catch (err) {
        if (activeDevice === 'webgpu') {
            onStatus('WebGPU device lost — recovering on WASM…');
            resetModelForWasmFallback();
            return await decodePromptInternal(payload, onStatus);
        }
        throw err;
    }
}

self.onmessage = async (e) => {
    const {id, cmd, payload} = e.data;
    const onStatus = (msg) => self.postMessage({id, type: 'status', msg});
    try {
        if (cmd === 'encode') {
            const res = await encodePage(payload, onStatus);
            self.postMessage({id, type: 'result', res});
        } else if (cmd === 'decode') {
            const res = await decodePrompt(payload, onStatus);
            self.postMessage({id, type: 'result', res}, [res.mask.buffer]);
        } else {
            throw new Error(`Unknown SAM 2.1 command: ${cmd}`);
        }
    } catch (err) {
        self.postMessage({id, type: 'error', error: err?.message || String(err)});
    }
};
