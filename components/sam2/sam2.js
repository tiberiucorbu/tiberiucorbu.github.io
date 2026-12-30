/**
 * Client wrapper for the SAM 2.1 Hiera-Tiny interactive segmentation Web Worker.
 * Model: onnx-community/sam2.1-hiera-tiny-ONNX (Apache-2.0, Meta AI).
 *
 * Call `encodeSam2Page(key, canvas)` once per page, then `decodeSam2Prompt(key, points, labels)`
 * for ~20–50 ms click/brush-stroke object selection.
 */

let worker = null;
let nextId = 1;
const pending = new Map();

function getWorker() {
    if (!worker) {
        worker = new Worker('/components/sam2/sam2-worker.js?v=local-q4', {type: 'module'});
        worker.onmessage = (e) => {
            const {id, type, msg, res, error} = e.data;
            const entry = pending.get(id);
            if (!entry) return;
            if (type === 'status') {
                entry.onStatus?.(msg);
                return;
            }
            pending.delete(id);
            if (type === 'error') entry.reject(new Error(error));
            else entry.resolve(res);
        };
        worker.onerror = (err) => {
            const e = new Error(err?.message || 'SAM 2.1 worker crashed');
            for (const entry of pending.values()) entry.reject(e);
            pending.clear();
            worker = null;
        };
    }
    return worker;
}

function callWorker(cmd, payload, {transfer = [], onStatus = () => {}} = {}) {
    const id = nextId++;
    const w = getWorker();
    return new Promise((resolve, reject) => {
        pending.set(id, {resolve, reject, onStatus});
        w.postMessage({id, cmd, payload}, transfer);
    });
}

let lastEncodedKey = '';
let lastEncodedSize = {w: 0, h: 0};

export function isSam2PageEncoded(key) {
    return lastEncodedKey === key && lastEncodedSize.w > 0;
}

/** Encode a rendered HTMLCanvasElement once for `key`. Subsequent calls with the same `key` return immediately. */
export async function encodeSam2Page(key, canvas, {onStatus = () => {}} = {}) {
    if (lastEncodedKey === key && lastEncodedSize.w > 0) {
        return {cached: true, width: lastEncodedSize.w, height: lastEncodedSize.h};
    }
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const res = await callWorker(
        'encode',
        {key, rgba: imgData.data.buffer, width: canvas.width, height: canvas.height},
        {transfer: [imgData.data.buffer], onStatus},
    );
    lastEncodedKey = key;
    lastEncodedSize = {w: canvas.width, h: canvas.height};
    return {...res, width: canvas.width, height: canvas.height};
}

/**
 * Decode an interactive point/stroke prompt against the encoded page `key`.
 * `normPoints`: array of `{x, y, label?: 1|0}` in normalized `[0..1]` page coordinates.
 * Returns `{mask: Uint8Array, width, height, score, backend}`.
 */
export async function decodeSam2Prompt(key, normPoints, {granularity = 'whole', onStatus = () => {}} = {}) {
    const {w, h} = lastEncodedSize;
    const points = normPoints.map((p) => [
        Math.max(0, Math.min(w - 1, p.x * w)),
        Math.max(0, Math.min(h - 1, p.y * h)),
    ]);
    const labels = normPoints.map((p) => (p.label === 0 ? 0 : 1));
    return await callWorker('decode', {key, points, labels, granularity}, {onStatus});
}
