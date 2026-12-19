/**
 * Shared OCR engine wrapper using PaddleOCR v5 via paddleocr.js + onnxruntime-web.
 *
 * Returns results in a normalized format:
 * { text, words: [{text, bbox: {x0,y0,x1,y1}, pageIndex, textStart, textEnd}] }
 *
 * Model paths default to /shared-assets/models/ but can be overridden
 * via setModelPaths() before first use.
 */

import {PaddleOcrService, normalizeInputToRgb} from 'paddleocr';

let _service = null;
let _ort = null;
let _dict = null;
let _asciiClassMap = null;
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
    // Split by newline and trim potential \r from CRLF.
    // Index 0 is the CTC blank (''), and the trailing empty entry after the final newline is space (' ').
    const lines = text.split('\n').map(line => line.replace('\r', ''));
    if (lines.length > 1 && lines[lines.length - 1] === '') {
        lines[lines.length - 1] = ' ';
    }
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
    _ort = ort;

    status('Loading detection model...');
    const [detModel, recModel, dict] = await Promise.all([
        loadArrayBuffer(_modelPaths.det),
        loadArrayBuffer(_modelPaths.rec),
        loadDict(_modelPaths.dict),
    ]);
    _dict = dict;

    status('Initializing OCR engine...');
    _service = await PaddleOcrService.createInstance({
        ort,
        modelPreset: 'PP-OCRv5_mobile',
        detection: {
            modelBuffer: detModel,
            channelOrder: 'bgr',
            maxSideLength: 1536,
            dilationKernelSize: 1,
            paddingBoxHorizontal: 0.1,
            // Higher threshold → tighter heatmap → more word-level boxes (reduces glued-word runs)
            textPixelThreshold: 0.6,
        },
        recognition: {
            modelBuffer: recModel,
            channelOrder: 'bgr',
            outputSelectionStrategy: 'ctc-logits',
            charactersDictionary: dict,
            imageHeight: 48,
        },
    });

    status('OCR engine ready');
    return _service;
}

/**
 * Build lookup table of CTC class indices corresponding to ASCII characters
 * ('#', '0'-'9', 'A'-'Z', 'a'-'z') so Sharpie short-code recognition can decode
 * CTC logits restricted strictly to ASCII characters without 18,300+ CJK classes
 * swallowing handwritten marker strokes.
 */
function getAsciiClassMap(dict) {
    if (_asciiClassMap) return _asciiClassMap;
    const dictionaryIncludesBlank = dict[0] === '' || dict[0] === 'blank';
    const entries = [];
    for (let i = 0; i < dict.length; i++) {
        const ch = dict[i];
        if (!ch || ch.length !== 1) continue;
        const code = ch.charCodeAt(0);
        const isDigit = code >= 48 && code <= 57;
        const isUpper = code >= 65 && code <= 90;
        const isLower = code >= 97 && code <= 122;
        const isHash = ch === '#';
        if (isDigit || isUpper || isLower || isHash) {
            const classIdx = dictionaryIncludesBlank ? i : i + 1;
            entries.push({ classIdx, char: ch.toUpperCase() });
        }
    }
    _asciiClassMap = entries;
    return _asciiClassMap;
}

/**
 * Constrained CTC decoder that restricts per-timestep argmax strictly to
 * CTC blank (index 0) and ASCII code characters ('#', '0'-'9', 'A'-'Z').
 * Also produces up to 4 alternative candidate strings when a character position
 * has a close runner-up ASCII character (e.g. '3' vs '8' or 'G' vs '6').
 */
function decodeAsciiConstrainedCtc(logits, sequenceLength, numClasses, dict) {
    const asciiEntries = getAsciiClassMap(dict);
    let primaryText = '';
    const positionChoices = [];
    let lastChar = '';
    let currentPos = null;

    for (let t = 0; t < sequenceLength; t++) {
        const offset = t * numClasses;
        const blankLogit = logits[offset];

        let bestChar = '';
        let bestLogit = -Infinity;
        let secondChar = '';
        let secondLogit = -Infinity;

        for (let k = 0; k < asciiEntries.length; k++) {
            const { classIdx, char } = asciiEntries[k];
            if (classIdx >= numClasses) continue;
            const val = logits[offset + classIdx];
            if (val > bestLogit) {
                if (char !== bestChar) {
                    secondChar = bestChar;
                    secondLogit = bestLogit;
                }
                bestLogit = val;
                bestChar = char;
            } else if (char !== bestChar && val > secondLogit) {
                secondLogit = val;
                secondChar = char;
            }
        }

        // Standard CTC blank vs best ASCII character check.
        // We allow a slight margin (+1.2 logit units) over blank so strokes that
        // temporarily dip toward CJK classes still decode as their top ASCII match.
        const isBlank = !bestChar || (blankLogit > bestLogit + 1.2 && bestLogit < 1.5);
        if (isBlank) {
            lastChar = '';
            currentPos = null;
            continue;
        }

        if (bestChar === lastChar && currentPos) {
            if (bestLogit > currentPos.bestLogit) {
                currentPos.bestLogit = bestLogit;
            }
            if (secondChar && secondChar !== bestChar && secondLogit > currentPos.secondLogit) {
                currentPos.secondChar = secondChar;
                currentPos.secondLogit = secondLogit;
            }
            continue;
        }

        lastChar = bestChar;
        primaryText += bestChar;
        currentPos = {
            bestChar,
            bestLogit,
            secondChar: secondChar !== bestChar ? secondChar : '',
            secondLogit,
        };
        positionChoices.push(currentPos);
    }

    // Build top alternative strings by substituting any position with a close runner-up
    const variants = new Set();
    if (primaryText) variants.add(primaryText);
    for (let i = 0; i < positionChoices.length; i++) {
        const pos = positionChoices[i];
        if (pos.secondChar && (pos.bestLogit - pos.secondLogit) < 3.5) {
            const chars = positionChoices.map((p, idx) => idx === i ? p.secondChar : p.bestChar);
            variants.add(chars.join(''));
        }
    }

    const avgConfidence = positionChoices.length > 0
        ? positionChoices.reduce((s, p) => s + p.bestLogit, 0) / positionChoices.length
        : 0;

    return {
        text: primaryText,
        variants: [...variants],
        confidence: avgConfidence,
    };
}

/**
 * Run PP-OCRv5_mobile_rec directly on a specific crop box of an image, returning
 * both constrained-ASCII CTC results and unconstrained CTC text.
 */
async function recognizeCropBox(service, rgbImage, box) {
    const recService = service.recognitionService;
    const runtimeOptions = service.resolveRecognitionRuntimeOptions();
    const clampedBox = {
        x: Math.max(0, Math.floor(box.x)),
        y: Math.max(0, Math.floor(box.y)),
        width: Math.max(8, Math.min(rgbImage.width - Math.max(0, Math.floor(box.x)), Math.ceil(box.width))),
        height: Math.max(8, Math.min(rgbImage.height - Math.max(0, Math.floor(box.y)), Math.ceil(box.height))),
    };
    const crop = rgbImage.crop(clampedBox);
    const proportionalWidth = Math.ceil(runtimeOptions.imageHeight * (crop.width / crop.height));
    const targetWidth = Math.max(runtimeOptions.imageWidth, proportionalWidth);
    const resizedWidth = Math.min(proportionalWidth, targetWidth);
    const resizedTensor = crop.resize({
        width: resizedWidth,
        height: runtimeOptions.imageHeight,
    }).tensor({
        mean_values: runtimeOptions.mean,
        norm_values: runtimeOptions.stdDeviation,
        channel_order: runtimeOptions.channelOrder,
    });
    const padded = recService.padRecognitionTensor(resizedTensor, resizedWidth, runtimeOptions.imageHeight, targetWidth);
    const inputTensor = new _ort.Tensor('float32', padded, [
        1,
        3,
        runtimeOptions.imageHeight,
        targetWidth,
    ]);
    const { data: outputData, dims: shape } = await recService.runInference(inputTensor, runtimeOptions);
    const [, sequenceLength, numClasses] = shape;
    const constrained = decodeAsciiConstrainedCtc(outputData, sequenceLength, numClasses, runtimeOptions.charactersDictionary);
    const standard = recService.ctcLabelDecode(outputData, sequenceLength, numClasses, runtimeOptions);
    return {
        text: constrained.text,
        variants: constrained.variants,
        rawText: standard.text,
        confidence: constrained.confidence,
    };
}

/**
 * Specialized OCR pipeline for reading 3–4 character Sharpie / printed short-codes (e.g. #E3G).
 * Bypasses text-detection failure modes by running recognition directly on the full crop
 * (and any detected sub-boxes with relaxed thresholds) using ASCII-constrained CTC decoding.
 */
export async function recognizeShortCode(imageSource, extraBoxes = []) {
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

    const rgbImage = normalizeInputToRgb({
        data: new Uint8Array(imageData.data.buffer),
        width: bitmap.width,
        height: bitmap.height,
    });

    const boxesToRun = [
        // 1. Direct full-image box (guarantees recognition even when DB detector misses thick Sharpie strokes)
        { x: 0, y: 0, width: bitmap.width, height: bitmap.height },
        ...extraBoxes,
    ];

    // 2. Also run DB text detector with relaxed thresholds for Sharpie strokes
    try {
        const detOptions = service.resolveDetectionRuntimeOptions({
            textPixelThreshold: 0.25,
            boxScoreThreshold: 0.3,
            unclipRatio: 1.8,
        });
        const detected = await service.detectionService.run(rgbImage, detOptions);
        if (detected?.length) {
            for (const b of detected.slice(0, 4)) {
                if (b.width >= 12 && b.height >= 12) {
                    boxesToRun.push(b);
                }
            }
        }
    } catch (_) {}

    const allVariants = [];
    const rawTexts = [];
    for (const box of boxesToRun) {
        try {
            const res = await recognizeCropBox(service, rgbImage, box);
            if (res.text) allVariants.push(res.text);
            if (res.variants?.length) allVariants.push(...res.variants);
            if (res.rawText) rawTexts.push(res.rawText);
        } catch (_) {}
    }

    const uniqueVariants = [...new Set(allVariants.filter(Boolean))];
    return {
        text: uniqueVariants.join(' '),
        variants: uniqueVariants,
        rawText: rawTexts.join(' '),
    };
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
