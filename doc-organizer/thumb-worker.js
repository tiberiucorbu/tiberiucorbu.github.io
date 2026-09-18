/**
 * Web Worker for generating thumbnails from Images and PDFs.
 */

import * as pdfjsLib from '/node_modules/pdfjs-dist/build/pdf.mjs';

// Configuration for PDF.js
pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';

// Mock minimal DOM to satisfy PDF.js internals that expect a document
if (typeof self !== 'undefined' && !self.document) {
    const createMockElement = (name) => {
        const el = {
            nodeName: name.toUpperCase(),
            style: {},
            setAttribute: function(n, v) { this[n] = v; },
            getAttribute: function(n) { return this[n]; },
            removeAttribute: function(n) { delete this[n]; },
            appendChild: function(c) { return c; },
            append: function(...cs) { },
            prepend: function(...cs) { },
            removeChild: function(c) { return c; },
            remove: function() {},
            addEventListener: function() {},
            removeEventListener: function() {},
            namespaceURI: 'http://www.w3.org/1999/xhtml',
        };
        if (name === 'canvas') {
            const canvas = new OffscreenCanvas(1, 1);
            canvas.style = el.style;
            canvas.setAttribute = el.setAttribute;
            canvas.getAttribute = el.getAttribute;
            canvas.removeAttribute = el.removeAttribute;
            return canvas;
        }
        return el;
    };

    self.document = {
        createElement: createMockElement,
        createElementNS: (ns, name) => {
            const el = createMockElement(name);
            el.namespaceURI = ns;
            return el;
        },
        createTextNode: (text) => ({}),
        documentElement: createMockElement('html'),
        body: createMockElement('body'),
        location: { href: '' }
    };
}

// Ensure standard fonts are loaded for proper PDF rendering
const CMAP_URL = '/node_modules/pdfjs-dist/cmaps/';
const CMAP_PACKED = true;
const STANDARD_FONT_DATA_URL = '/node_modules/pdfjs-dist/standard_fonts/';

/**
 * Custom CanvasFactory for PDF.js to use OffscreenCanvas in a Worker environment.
 */
class OffscreenCanvasFactory {
    create(width, height) {
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        return { canvas, context };
    }
    reset(canvasAndContext, width, height) {
        canvasAndContext.canvas.width = width;
        canvasAndContext.canvas.height = height;
    }
    destroy(canvasAndContext) {
        canvasAndContext.canvas.width = 0;
        canvasAndContext.canvas.height = 0;
        canvasAndContext.canvas = null;
        canvasAndContext.context = null;
    }
}

const pdfDocCache = new Map();

self.onmessage = async (e) => {
    const { id, name, file, pageNum, type, scale = 1.0 } = e.data;

    try {
        let blob;
        let totalPages = 1;
        let text = '';
        let mdText = '';       // metadata markdown attached inside the PDF, if any

        if (type === 'pdf') {
            const cacheKey = `${file.name}_${file.size}_${file.lastModified}`;
            let pdfPromise = pdfDocCache.get(cacheKey);

            if (!pdfPromise) {
                const arrayBuf = await file.arrayBuffer();
                const loadingTask = pdfjsLib.getDocument({ 
                    data: arrayBuf,
                    cMapUrl: CMAP_URL,
                    cMapPacked: CMAP_PACKED,
                    standardFontDataUrl: STANDARD_FONT_DATA_URL,
                    disableFontFace: true, // Use built-in font renderer to avoid DOM font loading
                    disableWorker: true,   // We are already in a worker, do the work here
                    verbosity: 0
                });
                pdfPromise = loadingTask.promise;
                pdfDocCache.set(cacheKey, pdfPromise);

                // Evict old cache entries if we get too many
                if (pdfDocCache.size > 10) {
                    const firstKey = pdfDocCache.keys().next().value;
                    pdfDocCache.delete(firstKey);
                }
            }
            
            const pdf = await pdfPromise;
            totalPages = pdf.numPages;

            // Documents we filed carry their own metadata as an attached .md.
            if ((pageNum || 1) === 1) {
                try {
                    const attachments = await pdf.getAttachments();
                    for (const att of Object.values(attachments || {})) {
                        if (!/\.md$/i.test(att.filename || '')) continue;
                        mdText = new TextDecoder().decode(att.content);
                        break;
                    }
                } catch (err) {
                    console.warn('Attachment read failed in worker:', err);
                }
            }

            const pdfPage = await pdf.getPage(pageNum || 1);
            
            // Limit scale to prevent massive memory allocations for large pages
            const viewport = pdfPage.getViewport({ scale: Math.min(scale, 1.5) });
            const canvas = new OffscreenCanvas(viewport.width, viewport.height);
            const ctx = canvas.getContext('2d');
            
            // Fill background white because JPEG doesn't support alpha
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Render using our custom OffscreenCanvasFactory
            await pdfPage.render({ 
                canvasContext: ctx, 
                viewport,
                canvasFactory: new OffscreenCanvasFactory()
            }).promise;
            
            // Extract text and items for searchable layer
            let items = [];
            try {
                const textContent = await pdfPage.getTextContent();
                text = textContent.items.map(it => it.str).join(' ').trim();
                
                // Map items to a normalized format for our text layer
                items = textContent.items.map(it => {
                    // PDF.js uses a different coordinate system, we normalize to %
                    const tx = pdfjsLib.Util.transform(viewport.transform, it.transform);
                    return {
                        str: it.str,
                        x: (tx[4] / viewport.width) * 100,
                        y: ((viewport.height - tx[5] - (it.height || 12)) / viewport.height) * 100,
                        w: (it.width / viewport.width) * 100,
                        h: (it.height / viewport.height) * 100
                    };
                });
            } catch (err) {
                console.warn('Text extraction failed in worker:', err);
            }
            
            blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
            
            // Clear page memory
            pdfPage.cleanup();
        } else if (type === 'image') {
            // For images, we just resize them if they are huge, or pass back
            // Actually, for images we can just use createImageBitmap in the worker
            const bitmap = await createImageBitmap(file);
            const maxDim = 400;
            let w = bitmap.width;
            let h = bitmap.height;
            
            if (w > maxDim || h > maxDim) {
                if (w > h) {
                    h = (maxDim / w) * h;
                    w = maxDim;
                } else {
                    w = (maxDim / h) * w;
                    h = maxDim;
                }
            }
            
            const canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext('2d');
            ctx.drawImage(bitmap, 0, 0, w, h);
            blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
            bitmap.close();
        }

        self.postMessage({
            id,
            success: true,
            blob,
            totalPages,
            text,
            mdText,
            pageNum
        });
    } catch (err) {
        self.postMessage({
            id,
            success: false,
            error: err.message
        });
    }
};
