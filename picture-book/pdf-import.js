/**
 * Shared PDF & scanned-page importer, aspect-preserving page rasterizer, and Magic Wand runner
 * for Picture Book (and any host embedding <tc-picture-book>).
 *
 * Every imported page stores its exact physical millimeter dimensions on `page.page = {w, h}` so
 * portrait pages, landscape pages, and mixed-orientation PDFs always keep their true aspect ratio
 * and never get skewed or stretched.
 */
import {BACKGROUNDS, FONTS, newBook, newPage, pageSize, rid} from './model.js';
import {mdToText} from './markdown.js';
import {extractMaskAtPoints, maskToPolygon, rasterizeStrokeMask, rasterizeZoneMask, sampleMaskInteriorPoints, wandColorBlob, wandTextBlock} from './magic-wand.js';

const PT_TO_MM = 25.4 / 72;
const MAX_IMPORT_PX = 2200;
const round1 = (v) => Math.round(v * 10) / 10;

let _pdfjsPromise = null;
let _sam2Promise = null;

async function getSam2() {
    if (!_sam2Promise) {
        _sam2Promise = import('/components/sam2/sam2.js');
    }
    return _sam2Promise;
}

async function getPdfJs() {
    if (!_pdfjsPromise) {
        _pdfjsPromise = import('/node_modules/pdfjs-dist/build/pdf.mjs').then((lib) => {
            lib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
            return lib;
        });
    }
    return _pdfjsPromise;
}

export function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not decode image'));
        img.src = src;
    });
}

function isBlankDefaultBook(book) {
    return !!(
        book
        && book.pages?.length === 1
        && !book.pages[0].bgAsset
        && (!book.pages[0].items || book.pages[0].items.length === 0)
    );
}

function matchPaperSizeId(wmm, hmm) {
    if (Math.abs(wmm - 210) < 3 && Math.abs(hmm - 297) < 3) return 'a4p';
    if (Math.abs(wmm - 297) < 3 && Math.abs(hmm - 210) < 3) return 'a4l';
    if (Math.abs(wmm - 148) < 3 && Math.abs(hmm - 210) < 3) return 'a5p';
    if (Math.abs(wmm - 210) < 3 && Math.abs(hmm - 148) < 3) return 'a5l';
    if (Math.abs(wmm - 200) < 3 && Math.abs(hmm - 200) < 3) return 'sq';
    return 'custom';
}

/** Fit an image scan of pixel size (w, h) into an A4 sheet while preserving its exact natural aspect ratio. */
function fitImageMm(w, h) {
    const landscape = w > h * 1.05;
    const maxW = landscape ? 297 : 210;
    const maxH = landscape ? 210 : 297;
    const k = Math.min(maxW / w, maxH / h);
    return {wmm: round1(w * k), hmm: round1(h * k)};
}

/**
 * Import one or more PDF files and/or image scans as background pages of a Picture Book.
 * Each imported page gets its exact physical `page.page = {w, h}` in mm so portrait, landscape,
 * and mixed-orientation pages never skew regardless of the book's default paper size.
 */
export async function importPagesFromFiles(files, {book = null, title = 'Annotated pages', onProgress = () => {}} = {}) {
    const list = [...(files || [])];
    if (!list.length) return {book, addedCount: 0, firstAddedIndex: 0};

    const target = book ? structuredClone(book) : newBook(title || 'Annotated pages', 'a4p');
    const replaceInitialBlank = !book || isBlankDefaultBook(target);
    const firstAddedIndex = replaceInitialBlank ? 0 : target.pages.length;
    let addedCount = 0;

    const addPageAsset = (dataUrl, wPx, hPx, wmm, hmm, pageTitle) => {
        const assetId = rid('as');
        target.assets[assetId] = {src: dataUrl, w: wPx, h: hPx, name: pageTitle};
        const pg = newPage('paper');
        pg.title = pageTitle;
        pg.bgAsset = assetId;
        pg.page = {w: round1(wmm), h: round1(hmm)};

        if (addedCount === 0 && replaceInitialBlank) {
            target.page = {w: pg.page.w, h: pg.page.h};
            target.size = matchPaperSizeId(pg.page.w, pg.page.h);
            target.pages = [pg];
        } else {
            target.pages.push(pg);
        }
        addedCount++;
    };

    for (const file of list) {
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
        const baseName = file.name.replace(/\.[^.]+$/, '');

        if (isPdf) {
            onProgress(`Loading PDF “${file.name}”…`);
            const pdfjs = await getPdfJs();
            const bytes = new Uint8Array(await file.arrayBuffer());
            const doc = await pdfjs.getDocument({
                data: bytes,
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
            }).promise;

            for (let p = 1; p <= doc.numPages; p++) {
                onProgress(`Importing ${file.name} — page ${p}/${doc.numPages}…`);
                const page = await doc.getPage(p);
                const vp1 = page.getViewport({scale: 1});
                const wmm = vp1.width * PT_TO_MM;
                const hmm = vp1.height * PT_TO_MM;
                const desiredScale = 200 / 72; // ~200 DPI for crisp display & crop
                const maxScale = MAX_IMPORT_PX / Math.max(vp1.width, vp1.height);
                const scale = Math.min(desiredScale, maxScale);
                const vp = page.getViewport({scale});

                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(vp.width));
                canvas.height = Math.max(1, Math.round(vp.height));
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({canvasContext: ctx, viewport: vp}).promise;

                const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
                const label = doc.numPages > 1 ? `${baseName} p.${p}` : baseName;
                addPageAsset(dataUrl, canvas.width, canvas.height, wmm, hmm, label);
            }
            if (typeof doc.destroy === 'function') await doc.destroy();
        } else if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
            onProgress(`Importing image “${file.name}”…`);
            const url = URL.createObjectURL(file);
            try {
                const img = await loadImage(url);
                const ratio = Math.min(1, MAX_IMPORT_PX / Math.max(img.naturalWidth, img.naturalHeight));
                const w = Math.max(1, Math.round(img.naturalWidth * ratio));
                const h = Math.max(1, Math.round(img.naturalHeight * ratio));
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.9);

                const {wmm, hmm} = fitImageMm(w, h);
                addPageAsset(dataUrl, w, h, wmm, hmm, baseName);
            } finally {
                URL.revokeObjectURL(url);
            }
        }
    }

    target.updated = new Date().toISOString();
    return {book: target, addedCount, firstAddedIndex};
}

/** Estimate an item's bounding box in mm on the given page (preserves off-page/bleed coordinates; handles text items which omit `h`). */
export function itemRectMm(book, it, page = null) {
    const x = Number.isFinite(Number(it.x)) ? Number(it.x) : 0;
    const y = Number.isFinite(Number(it.y)) ? Number(it.y) : 0;
    const w = Math.max(4, Number(it.w) || 25);
    let h = Number(it.h);
    if (!h || Number.isNaN(h)) {
        const lines = Math.max(1, mdToText(it.md || '').split('\n').length);
        const lineMm = ((Number(it.size) || 15) * 0.352778) * 1.4;
        h = Math.max(12, lines * lineMm + 4);
    }
    h = Math.max(4, h);
    return {x, y, w, h};
}

/** Render a Picture Book page (background scan + illustrations, excluding hotspot chrome) to canvas. */
export async function renderPageCanvas(book, page, dpi = 300) {
    const ps = pageSize(book, page);
    const pxPerMm = dpi / 25.4;
    const W = Math.max(1, Math.round(ps.w * pxPerMm));
    const H = Math.max(1, Math.round(ps.h * pxPerMm));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const bgEntry = BACKGROUNDS.find((b) => b.id === page.bg);
    const bgVal = typeof page.bg === 'string' && page.bg.startsWith('#') ? page.bg : (bgEntry?.css || '#ffffff');
    ctx.fillStyle = bgVal.startsWith('#') ? bgVal : '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Background scan / imported PDF page — always preserve aspect ratio (contain, centered)
    const bgAsset = page.bgAsset && book.assets?.[page.bgAsset];
    if (bgAsset?.src) {
        const img = await loadImage(bgAsset.src);
        const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    // Draw Picture Book items (images, emojis, text — never draw hotspot borders onto printed art)
    for (const it of page.items || []) {
        if (it.type === 'hotspot') continue;
        const r = itemRectMm(book, it, page);
        const cx = (r.x + r.w / 2) * pxPerMm;
        const cy = (r.y + r.h / 2) * pxPerMm;
        const iw = r.w * pxPerMm;
        const ih = r.h * pxPerMm;

        ctx.save();
        ctx.translate(cx, cy);
        if (it.rot) ctx.rotate((it.rot * Math.PI) / 180);

        if (it.type === 'image') {
            const a = book.assets?.[it.asset];
            if (a?.src) {
                const img = await loadImage(a.src);
                const scale = Math.min(iw / img.naturalWidth, ih / img.naturalHeight);
                const dw = img.naturalWidth * scale;
                const dh = img.naturalHeight * scale;
                ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
            }
        } else if (it.type === 'emoji' && it.char) {
            const fsz = r.w * 0.82 * pxPerMm;
            ctx.font = `${fsz}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(it.char, 0, 0);
        } else if (it.type === 'text') {
            const fontCss = (FONTS.find((f) => f.id === it.font) || FONTS[0]).css;
            const fsz = (Number(it.size) || 15) * 0.352778 * pxPerMm;
            ctx.font = `${fsz}px ${fontCss}`;
            ctx.fillStyle = it.color || '#222222';
            ctx.textAlign = it.align === 'center' ? 'center' : it.align === 'right' ? 'right' : 'left';
            ctx.textBaseline = 'top';
            const tx = it.align === 'center' ? 0 : it.align === 'right' ? iw / 2 : -iw / 2;
            const lines = mdToText(it.md || '').split('\n');
            const lh = fsz * 1.3;
            let ty = -ih / 2;
            for (const line of lines) {
                ctx.fillText(line, tx, ty, iw);
                ty += lh;
            }
        }
        ctx.restore();
    }

    return {canvas, pxPerMm};
}

/**
 * Render a page at fast working resolution (~640 px longest side) for instant Magic Wand clicks.
 * Returns {rgba, w, h} which callers can cache per page.
 */
export async function rasterizePageForWand(book, page, maxSide = 640) {
    const ps = pageSize(book, page);
    const dpi = (maxSide * 25.4) / Math.max(ps.w, ps.h);
    const {canvas} = await renderPageCanvas(book, page, dpi);
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return {rgba: imgData.data, w: canvas.width, h: canvas.height};
}

/**
 * Run Magic Wand at normalized (rx, ry) in [0..1] on a pre-rasterized page buffer.
 * Returns {x, y, w, h, points} in mm coordinates for `page` (or {error}).
 */
export function runMagicWand(raster, book, rx, ry, {page = null, kind = 'color', tolerance = 32, gap = 'normal'} = {}) {
    const sx = rx * raster.w;
    const sy = ry * raster.h;
    const res = kind === 'text'
        ? wandTextBlock(raster.rgba, raster.w, raster.h, sx, sy, {gap})
        : wandColorBlob(raster.rgba, raster.w, raster.h, sx, sy, {tolerance, blur: true});
    if (res.error) return res;

    const {w: W, h: H} = pageSize(book, page);
    const wMm = Math.max(10, res.rw * W);
    const hMm = Math.max(10, res.rh * H);
    const xMm = Math.max(0, Math.min(W - wMm, res.rx * W));
    const yMm = Math.max(0, Math.min(H - hMm, res.ry * H));
    return {x: xMm, y: yMm, w: wMm, h: hMm, points: res.points};
}

/** Sample up to `maxPts` evenly-spaced points along a stroke polyline for SAM 2.1 prompt decoding. */
function sampleStrokePoints(pts, maxPts = 6) {
    if (!pts?.length) return [];
    if (pts.length <= maxPts) return pts;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    const total = cum[cum.length - 1];
    if (total < 1e-4) return [pts[0]];
    const out = [];
    for (let k = 0; k < maxPts; k++) {
        const target = (k / (maxPts - 1)) * total;
        let idx = 0;
        while (idx < cum.length - 1 && cum[idx + 1] < target) idx++;
        out.push(pts[idx]);
    }
    return out;
}

/** Fingerprint of only the visible artwork on a page (ignores hotspots so SAM 2.1 encodes a page ONCE while you draw many zones). */
function pageArtworkKey(book, page) {
    const {w: W, h: H} = pageSize(book, page);
    const artItems = (page.items || [])
        .filter((i) => i.type !== 'hotspot')
        .map((i) => `${i.id}:${i.x},${i.y},${i.w},${i.h || ''},${i.rot || 0},${i.asset || i.char || i.md?.length || 0}`)
        .join('|');
    return `${book.id}:${page.id}:${W}x${H}:${page.bg || ''}:${page.bgAsset || ''}:${artItems}`;
}

/**
 * Marker / Magic-Eraser-style zone selector with optional Add (Ctrl) / Subtract (Alt) refinement.
 * - `op`: 'new' | 'add' | 'sub'
 * - `baseZone`: existing hotspot to union with ('add') or carve from ('sub')
 * - `smartAi: true`: encodes the page ONCE with SAM 2.1 Hiera-Tiny (Apache-2.0) and decodes in ~200–350 ms.
 * - `smartAi: false`: exact boolean mask union/subtraction with the painted brush stroke.
 */
export async function runMarkerSelect(
    book,
    page,
    strokeMm,
    radiusMm = 12,
    {smartAi = true, granularity = 'whole', op = 'new', baseZone = null, onStatus = () => {}} = {},
) {
    if (!book || !page || !strokeMm?.length) return {error: 'Paint or click over an object first.'};
    const {w: W, h: H} = pageSize(book, page);
    const r = Math.max(0.3, Number(radiusMm) || 12);
    const effectiveOp = (baseZone && (op === 'add' || op === 'sub')) ? op : 'new';

    const buildFreehand = () => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of strokeMm) {
            if (p.x - r < minX) minX = p.x - r;
            if (p.x + r > maxX) maxX = p.x + r;
            if (p.y - r < minY) minY = p.y - r;
            if (p.y + r > maxY) maxY = p.y + r;
        }
        if (effectiveOp !== 'new' && baseZone) {
            const bx = Number(baseZone.x) || 0, by = Number(baseZone.y) || 0;
            const bw = Number(baseZone.w) || 10, bh = Number(baseZone.h) || bw;
            minX = Math.min(minX, bx);
            minY = Math.min(minY, by);
            maxX = Math.max(maxX, bx + bw);
            maxY = Math.max(maxY, by + bh);
        }
        const pad = Math.max(4, r * 0.6);
        const boxX = minX - pad, boxY = minY - pad;
        const boxW = Math.max(8, (maxX - minX) + pad * 2);
        const boxH = Math.max(8, (maxY - minY) + pad * 2);
        const grid = 256;
        const normPts = strokeMm.map((p) => ({x: (p.x - boxX) / boxW, y: (p.y - boxY) / boxH}));
        const strokeMask = rasterizeStrokeMask(normPts, (r / boxW) * (grid - 1), (r / boxH) * (grid - 1), grid, grid);

        let combined = strokeMask;
        if (effectiveOp !== 'new' && baseZone) {
            const baseMask = rasterizeZoneMask(baseZone, boxX, boxY, boxW, boxH, grid, grid);
            combined = new Uint8Array(grid * grid);
            if (effectiveOp === 'add') {
                for (let i = 0; i < combined.length; i++) combined[i] = (baseMask[i] || strokeMask[i]) ? 1 : 0;
            } else {
                for (let i = 0; i < combined.length; i++) combined[i] = (baseMask[i] && !strokeMask[i]) ? 1 : 0;
            }
        }

        const poly = maskToPolygon(combined, grid, grid, {maxVerts: 36});
        if (!poly) return {error: effectiveOp === 'sub' ? 'Nothing left after subtracting.' : 'Stroke too small.'};
        return {
            x: boxX + poly.rx * boxW,
            y: boxY + poly.ry * boxH,
            w: Math.max(1, poly.rw * boxW),
            h: Math.max(1, poly.rh * boxH),
            points: poly.points,
            usedAi: false,
            op: effectiveOp,
        };
    };

    if (!smartAi) return buildFreehand();

    const key = pageArtworkKey(book, page);
    const {isSam2PageEncoded, encodeSam2Page, decodeSam2Prompt} = await getSam2();

    // Render & encode the page at ~1024px longest side ONCE per page; subsequent strokes skip straight to fast decode!
    if (!isSam2PageEncoded(key)) {
        onStatus('Preparing page for SAM 2.1…');
        const dpi = (1024 * 25.4) / Math.max(W, H);
        const {canvas} = await renderPageCanvas(book, page, dpi);
        await encodeSam2Page(key, canvas, {onStatus});
    }

    const sampledStroke = sampleStrokePoints(strokeMm, 6).map((p) => ({
        x: Math.max(0, Math.min(1, p.x / W)),
        y: Math.max(0, Math.min(1, p.y / H)),
    }));

    // ---- Subtract mode (Alt): ask SAM 2.1 ('detail') for the specific sub-part under the Alt-click/stroke.
    // If SAM identifies a distinct sub-part (<60% of the existing zone), remove that sub-part + brush stroke.
    // If SAM matches the whole object (>=60%), NEVER nuke the whole selection — carve only the exact Alt-brush stroke!
    if (effectiveOp === 'sub' && baseZone) {
        const prompts = sampledStroke.map((p) => ({x: p.x, y: p.y, label: 1}));
        const res = await decodeSam2Prompt(key, prompts, {granularity: 'detail', onStatus});
        const mw = res.width, mh = res.height;
        const baseAtM = rasterizeZoneMask(baseZone, 0, 0, W, H, mw, mh);
        const strokeNorm = strokeMm.map((p) => ({x: p.x / W, y: p.y / H}));
        const strokeAtM = rasterizeStrokeMask(strokeNorm, (r / W) * (mw - 1), (r / H) * (mh - 1), mw, mh);

        let baseCount = 0;
        for (let i = 0; i < baseAtM.length; i++) if (baseAtM[i]) baseCount++;

        // Extract only the SAM detail component(s) touched by the Alt-click/stroke
        let subMask = null;
        let usedAiSub = false;
        const subPoly = extractMaskAtPoints(res.mask, mw, mh, prompts, {maxVerts: 36});
        if (subPoly && baseCount > 0) {
            const subZone = {
                x: subPoly.rx * W,
                y: subPoly.ry * H,
                w: subPoly.rw * W,
                h: subPoly.rh * H,
                points: subPoly.points,
            };
            const candMask = rasterizeZoneMask(subZone, 0, 0, W, H, mw, mh);
            let overlapCount = 0;
            for (let i = 0; i < candMask.length; i++) {
                if (baseAtM[i] && candMask[i]) overlapCount++;
            }
            // Only subtract the SAM sub-part if it is genuinely a sub-part (<60% of the zone), never the whole object!
            if (overlapCount > 0 && overlapCount < baseCount * 0.60) {
                subMask = candMask;
                usedAiSub = true;
            }
        }

        const refined = new Uint8Array(mw * mh);
        let refCount = 0;
        for (let i = 0; i < refined.length; i++) {
            const erase = strokeAtM[i] || (subMask && subMask[i]);
            if (baseAtM[i] && !erase) {
                refined[i] = 1;
                refCount++;
            }
        }

        if (refCount >= 8) {
            const poly = maskToPolygon(refined, mw, mh, {maxVerts: 36});
            if (poly) {
                return {
                    x: poly.rx * W,
                    y: poly.ry * H,
                    w: Math.max(4, poly.rw * W),
                    h: Math.max(4, poly.rh * H),
                    points: poly.points,
                    usedAi: usedAiSub,
                    op: 'sub',
                    score: res.score,
                    backend: res.backend,
                };
            }
        }
        return {error: 'Brush covers the whole zone — use a smaller brush to trim, or press Delete to remove the zone.'};
    }

    // ---- New or Add mode (Ctrl): decode foreground points along stroke with SAM 2.1
    const prompts = sampledStroke.map((p) => ({x: p.x, y: p.y, label: 1}));
    const res = await decodeSam2Prompt(key, prompts, {granularity, onStatus});

    if (effectiveOp === 'add' && baseZone) {
        const mw = res.width, mh = res.height;
        const baseMask = rasterizeZoneMask(baseZone, 0, 0, W, H, mw, mh);
        const strokeNorm = strokeMm.map((p) => ({x: p.x / W, y: p.y / H}));
        const strokeMask = rasterizeStrokeMask(strokeNorm, (r / W) * (mw - 1), (r / H) * (mh - 1), mw, mh);

        // Extract only the SAM component(s) touched by the Ctrl-stroke so stray areas aren't merged
        const touchedPoly = extractMaskAtPoints(res.mask, mw, mh, prompts, {maxVerts: 36});
        const useSam = touchedPoly && touchedPoly.rw * touchedPoly.rh < 0.85;
        let addMask = strokeMask;
        if (useSam) {
            const samZone = {
                x: touchedPoly.rx * W,
                y: touchedPoly.ry * H,
                w: touchedPoly.rw * W,
                h: touchedPoly.rh * H,
                points: touchedPoly.points,
            };
            addMask = rasterizeZoneMask(samZone, 0, 0, W, H, mw, mh);
        }
        const combined = new Uint8Array(mw * mh);
        for (let i = 0; i < combined.length; i++) {
            combined[i] = (baseMask[i] || addMask[i]) ? 1 : 0;
        }
        const poly = maskToPolygon(combined, mw, mh, {maxVerts: 36});
        if (!poly) return buildFreehand();
        return {
            x: poly.rx * W,
            y: poly.ry * H,
            w: Math.max(6, poly.rw * W),
            h: Math.max(6, poly.rh * H),
            points: poly.points,
            usedAi: !!useSam,
            op: 'add',
            score: res.score,
            backend: res.backend,
        };
    }

    const poly = extractMaskAtPoints(res.mask, res.width, res.height, prompts, {maxVerts: 36});
    if (!poly || poly.rw * poly.rh > 0.92) {
        return buildFreehand();
    }

    return {
        x: poly.rx * W,
        y: poly.ry * H,
        w: Math.max(6, poly.rw * W),
        h: Math.max(6, poly.rh * H),
        points: poly.points,
        usedAi: true,
        op: 'new',
        score: res.score,
        backend: res.backend,
    };
}
