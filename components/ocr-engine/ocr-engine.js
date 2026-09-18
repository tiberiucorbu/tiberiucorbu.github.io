/**
 * Shared OCR engine wrapper using PaddleOCR v5 via paddleocr.js + onnxruntime-web.
 *
 * Returns results in a normalized format:
 * { text, words: [{text, bbox: {x0,y0,x1,y1}, pageIndex, textStart, textEnd}] }
 *
 * Model paths default to /shared-assets/models/ but can be overridden
 * via setModelPaths() before first use.
 */

import {PaddleOcrService} from 'paddleocr';

let _service = null;
let _statusCallback = null;
let _modelPaths = {
    det: '/shared-assets/models/PP-OCRv5_mobile_det_infer.onnx',
    rec: '/shared-assets/models/PP-OCRv5_mobile_rec_infer.onnx',
    dict: '/shared-assets/models/ppocrv5_dict.txt',
};

/** Override default model paths before first use. */
export function setModelPaths(paths) {
    if (_service) throw new Error('Cannot change model paths after engine is initialized');
    Object.assign(_modelPaths, paths);
}

export function onOcrStatus(fn) { _statusCallback = fn; }

function status(msg) { if (_statusCallback) _statusCallback(msg); }

async function loadArrayBuffer(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Failed to fetch ${url}: ${resp.status}`);
    return resp.arrayBuffer();
}

async function loadDict(url) {
    const resp = await fetch(url);
    const text = await resp.text();
    // Split by newline and trim potential \r from CRLF
    const lines = text.split('\n').map(line => line.replace('\r', ''));
    
    // If the first line is empty, it's often intended to be a space character
    // in PaddleOCR dictionaries. Ensure it's a space if it's purely empty.
    if (lines.length > 0 && lines[0] === '') {
        lines[0] = ' ';
    }
    
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
}

/**
 * Heuristic: insert spaces where the PaddleOCR mobile model tends to glue tokens.
 *  - Between letters and digits (e.g. "Invoice12345" → "Invoice 12345")
 *  - After glue-prone punctuation when directly followed by an alphanumeric (e.g. "Date:2025" → "Date: 2025")
 *  - Between a closing letter and an opening parenthesis (e.g. "Total(EUR)" → "Total (EUR)")
 * Safe for ordinary documents; does not touch case transitions to avoid breaking brand names (iPhone, MacBook).
 */
function postProcessSpacing(text) {
    if (!text) return text;
    return text
        // Split glued year and time/number (e.g. "202619:" -> "2026 19:")
        .replace(/\b(20[2-3]\d)([0-2]\d[:.])?/g, (m, y, t) => t ? `${y} ${t}` : y)
        // Split glued day.month and year (e.g. "13.032026" -> "13.03.2026")
        .replace(/(\d{1,2}[.\/-]\d{2})(20[2-3]\d)\b/g, '$1.$2')
        .replace(/([A-Za-zÄÖÜäöüß])(\d)/g, '$1 $2')
        .replace(/(\d)([A-Za-zÄÖÜäöüß])/g, '$1 $2')
        .replace(/([:;,])([A-Za-z0-9])/g, '$1 $2')
        .replace(/([A-Za-z0-9])\(/g, '$1 (')
        .replace(/ +/g, ' ');
}

export async function ensureOcrEngine() {
    if (_service) return _service;

    status('Loading OCR models (~20 MB, cached after first use)...');

    const ort = await import('onnxruntime-web/webgpu');
    ort.env.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';

    status('Loading detection model...');
    const [detModel, recModel, dict] = await Promise.all([
        loadArrayBuffer(_modelPaths.det),
        loadArrayBuffer(_modelPaths.rec),
        loadDict(_modelPaths.dict),
    ]);

    status('Initializing OCR engine...');
    _service = await PaddleOcrService.createInstance({
        ort,
        detection: {
            modelBuffer: detModel,
            maxSideLength: 1536,
            dilationKernelSize: 1,
            paddingBoxHorizontal: 0.1,
            // Higher threshold → tighter heatmap → more word-level boxes (reduces glued-word runs)
            textPixelThreshold: 0.6,
        },
        recognition: {
            modelBuffer: recModel,
            charactersDictionary: dict,
            imageHeight: 48,
        },
    });

    status('OCR engine ready');
    return _service;
}

/**
 * Run OCR on an image source (Blob, File, or ImageBitmap).
 * Returns { text, words[] } where each word has {text, bbox:{x0,y0,x1,y1}, pageIndex, textStart, textEnd}
 */
export async function recognize(imageSource, pageIndex = 0) {
    const service = await ensureOcrEngine();

    let bitmap;
    if (imageSource instanceof ImageBitmap) {
        bitmap = imageSource;
    } else {
        bitmap = await createImageBitmap(imageSource);
    }

    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);

    status('Recognizing text...');
    const rawResult = await service.recognize({
        data: new Uint8Array(imageData.data.buffer),
        width: bitmap.width,
        height: bitmap.height,
    });

    for (const item of rawResult) {
        item.text = postProcessSpacing(item.text.replace(/\u3000/g, ' '));
    }

    const processed = service.processRecognition(rawResult);

    const words = [];
    let textCursor = 0;
    const fullText = processed.text;

    for (const item of rawResult) {
        const box = item.box;
        const text = item.text;
        const textStart = fullText.indexOf(text, textCursor);
        const start = textStart >= 0 ? textStart : textCursor;

        words.push({
            text,
            bbox: {
                x0: box.x,
                y0: box.y,
                x1: box.x + box.width,
                y1: box.y + box.height,
            },
            pageIndex,
            textStart: start,
            textEnd: start + text.length,
        });

        if (textStart >= 0) textCursor = textStart + text.length;
    }

    return {text: fullText, words};
}

/**
 * Render a PDF page to a blob and optionally run OCR.
 * Returns { url, width, height, pageIndex, text, words }
 */
export async function renderPdfPage(pdfPage, pageIndex, scale = 2) {
    const viewport = pdfPage.getViewport({scale});
    const canvas = new OffscreenCanvas(viewport.width, viewport.height);
    await pdfPage.render({canvasContext: canvas.getContext('2d'), viewport}).promise;
    const blob = await canvas.convertToBlob({type: 'image/png'});
    const url = URL.createObjectURL(blob);

    const content = await pdfPage.getTextContent();
    const pageText = postProcessSpacing(content.items.map(item => item.str).join(' '));
    const needsOcr = pageText.trim().length < 50;

    let text = '';
    let words = [];

    if (needsOcr) {
        status(`OCR page ${pageIndex + 1}...`);
        const result = await recognize(blob, pageIndex);
        text = result.text;
        words = result.words;
    } else {
        text = pageText;
        for (const item of content.items) {
            if (!item.str.trim()) continue;
            const tx = item.transform[4] * scale;
            const ty = viewport.height - item.transform[5] * scale;
            const w = item.width * scale;
            const h = item.height * scale;
            words.push({
                text: item.str,
                bbox: {x0: tx, y0: ty - h, x1: tx + w, y1: ty},
                pageIndex,
                textStart: 0,
                textEnd: item.str.length,
            });
        }
    }

    return {url, width: viewport.width, height: viewport.height, pageIndex, text, words, blob};
}

export function destroyEngine() {
    _service?.destroy();
    _service = null;
}
