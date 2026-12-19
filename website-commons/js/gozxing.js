/**
 * The one place that loads and talks to the gozxing wasm (shared-assets/wasm/gozxing-binding.wasm, built from
 * gozxing-wasm-binding/ by scripts/build-wasm.sh). Used by the barcode scanner, the QR/code studio and anything else that
 * reads or writes 1D/2D codes.
 *
 *   loadGozxing()                 -> Promise, resolves when the wasm is running (safe to call many times)
 *   decodeImageData(rgba, w, h, {multiscale})  -> [{rawValue, format, cornerPoints}]  (multiscale: also try the image scaled down;
 *                                    use it for still images, not for live video: it is slower when nothing is found)
 *   encode(format, text)          -> {width, height, bits}   (module matrix, no quiet zone; throws with the reason on bad input)
 *   formats()                     -> [{id, read, write}]
 *   drawMatrix(canvas, m, opts) / matrixSvg(m, opts)   draw a matrix at any size, colours and margin
 *   createDetector({throttleMs})  -> BarcodeDetector-compatible: the browser's own detector first, then the wasm for what it cannot read
 *
 * The .wasm and wasm_exec.js are a matched pair: bump VERSION (and the ?v= on the wasm_exec.js script tags) when either changes.
 */
const VERSION = 4;
const WASM = `/shared-assets/wasm/gozxing-binding.wasm?v=${VERSION}`;
const EXEC = `/shared-assets/wasm/wasm_exec.js?v=${VERSION}`;

let ready = null;

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error(`cannot load ${src}`));
        document.head.appendChild(s);
    });
}

export function loadGozxing() {
    ready ||= (async () => {
        if (typeof globalThis.gozxingEncode === 'function') return; // already running (an older page-level loader may have started it)
        if (typeof globalThis.Go === 'undefined') await loadScript(EXEC);
        const go = new Go();
        const {instance} = await WebAssembly.instantiateStreaming(fetch(WASM), go.importObject);
        go.run(instance);
        for (let i = 0; i < 100 && typeof globalThis.gozxingEncode !== 'function'; i++) await new Promise((r) => setTimeout(r, 20));
        if (typeof globalThis.gozxingEncode !== 'function') throw new Error('the code engine did not start (cached older version?)');
    })().catch((e) => { ready = null; throw e; });
    return ready;
}

export async function formats() {
    await loadGozxing();
    return Array.from(globalThis.gozxingFormats());
}

export async function encode(format, text) {
    await loadGozxing();
    const r = globalThis.gozxingEncode(format, text);
    if (r.error) throw new Error(r.error);
    return {width: r.width, height: r.height, bits: r.bits};
}

export async function decodeImageData(rgba, width, height, {multiscale = false} = {}) {
    await loadGozxing();
    const out = globalThis.gozxingDecode(rgba, width, height, multiscale);
    return out ? Array.from(out) : [];
}

// ---------------------------------------------------------------- drawing ----------------------------------------------------------------

/** Size of the drawing in "module" units: [width, height, labelHeight]. 1D codes are stretched to barHeight modules. */
function layout(m, {margin = 4, barHeight = 40, label = ''} = {}) {
    const oneD = m.height === 1;
    const labelH = label ? 7 : 0;
    return {oneD, w: m.width + 2 * margin, h: (oneD ? barHeight : m.height) + 2 * margin + labelH, labelH};
}

/** Draws a module matrix onto a canvas: `scale` pixels per module, `margin` quiet-zone modules, optional text under a 1D code. */
export function drawMatrix(canvas, m, {scale = 6, margin = 4, barHeight = 40, fg = '#000000', bg = '#ffffff', label = ''} = {}) {
    const L = layout(m, {margin, barHeight, label});
    canvas.width = Math.round(L.w * scale);
    canvas.height = Math.round(L.h * scale);
    const g = canvas.getContext('2d', {willReadFrequently: true}); // callers read it back to verify the code
    g.fillStyle = bg;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = fg;
    const rowH = L.oneD ? barHeight : 1;
    for (let y = 0; y < m.height; y++) {
        for (let x = 0; x < m.width; x++) {
            if (m.bits[y * m.width + x]) g.fillRect(Math.round((margin + x) * scale), Math.round((margin + y * rowH) * scale), Math.ceil(scale), Math.ceil(rowH * scale));
        }
    }
    if (label) {
        g.font = `${Math.round(5.5 * scale)}px ui-monospace, Consolas, monospace`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(label, canvas.width / 2, (margin + barHeight + 3.5) * scale, canvas.width - scale);
    }
    return canvas;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The same drawing as an SVG string (runs of dark modules are merged, so it stays small). */
export function matrixSvg(m, {margin = 4, barHeight = 40, fg = '#000000', bg = '#ffffff', label = ''} = {}) {
    const L = layout(m, {margin, barHeight, label});
    const rowH = L.oneD ? barHeight : 1;
    let d = '';
    for (let y = 0; y < m.height; y++) {
        let x = 0;
        while (x < m.width) {
            if (!m.bits[y * m.width + x]) { x++; continue; }
            const x0 = x;
            while (x < m.width && m.bits[y * m.width + x]) x++;
            d += `M${margin + x0} ${margin + y * rowH}h${x - x0}v${rowH}h-${x - x0}z`;
        }
    }
    const text = label ? `<text x="${L.w / 2}" y="${margin + barHeight + 4.6}" text-anchor="middle" font-family="ui-monospace,Consolas,monospace" font-size="5.5" fill="${esc(fg)}">${esc(label)}</text>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.w} ${L.h}" shape-rendering="crispEdges"><rect width="${L.w}" height="${L.h}" fill="${esc(bg)}"/><path d="${d}" fill="${esc(fg)}"/>${text}</svg>`;
}

// --------------------------------------------------------------- detecting ---------------------------------------------------------------

/** BarcodeDetector-style wrapper around the wasm decoder. Formats come back in the spec's lower-case style ("qr_code"). */
export class GozxingBarcodeDetector {
    #canvas = new OffscreenCanvas(1, 1);
    #ctx = this.#canvas.getContext('2d', {willReadFrequently: true});
    ready = loadGozxing();
    multiscale;

    constructor({multiscale = false} = {}) {
        this.multiscale = multiscale;
    }

    async detect(source) {
        await this.ready;
        let width, height;
        if (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame) { width = source.displayWidth; height = source.displayHeight; }
        else { width = source.width ?? source.videoWidth ?? source.naturalWidth; height = source.height ?? source.videoHeight ?? source.naturalHeight; }
        if (!width || !height) return [];
        this.#canvas.width = width;
        this.#canvas.height = height;
        this.#ctx.drawImage(source, 0, 0, width, height);
        const data = this.#ctx.getImageData(0, 0, width, height);
        const hits = await decodeImageData(data.data, width, height, {multiscale: this.multiscale});
        return hits.map((r) => {
            const pts = r.cornerPoints ? Array.from(r.cornerPoints) : [];
            const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
            const x = xs.length ? Math.min(...xs) : 0, y = ys.length ? Math.min(...ys) : 0;
            return {
                rawValue: r.rawValue,
                format: String(r.format).toLowerCase(),
                cornerPoints: pts,
                boundingBox: {x, y, width: xs.length ? Math.max(...xs) - x : 0, height: ys.length ? Math.max(...ys) - y : 0},
            };
        });
    }
}

/**
 * The browser's own detector when it has one (fast, native), then the wasm for everything the browser cannot read
 * (GS1 DataBar, and every format on browsers with no BarcodeDetector at all). On live video the wasm is only tried every
 * `throttleMs` when the native detector found nothing, so the camera stays smooth; for still images pass `throttleMs: 0, multiscale: true`.
 */
export async function createDetector({throttleMs = 1000, multiscale = false} = {}) {
    const wasm = new GozxingBarcodeDetector({multiscale});
    if (typeof window.BarcodeDetector === 'undefined') { await wasm.ready; return wasm; }
    const native = new BarcodeDetector({formats: await BarcodeDetector.getSupportedFormats()});
    let last = -Infinity;
    return {
        async detect(source) {
            let found = [];
            try { found = await native.detect(source); } catch { /* fall through to the wasm */ }
            if (found.length) return found;
            const now = performance.now();
            if (now - last < throttleMs) return [];
            last = now;
            try { return await wasm.detect(source); } catch { return []; }
        },
    };
}
