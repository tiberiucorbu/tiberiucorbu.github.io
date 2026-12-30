/**
 * Pure pixel-level Magic Wand algorithms for scanned pages & drawings:
 *   1. Color-blob selection (box-blur -> BFS flood-fill -> hole fill -> Marching Squares -> RDP polygon)
 *   2. Text-block selection (adaptive ink mask -> anisotropic dilation -> connected component box)
 *
 * Operates directly on RGBA Uint8ClampedArray buffers so it runs fast in the browser (~15 ms)
 * and can be unit-tested directly in Node.
 */

/** Fast separable 3x3 box blur on RGBA buffer (suppresses paper grain & crayon noise). */
export function boxBlurRgba(rgba, w, h) {
    const tmp = new Uint8ClampedArray(rgba.length);
    const out = new Uint8ClampedArray(rgba.length);

    // Horizontal pass
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            const x0 = x > 0 ? x - 1 : 0;
            const x2 = x < w - 1 ? x + 1 : w - 1;
            const i0 = (row + x0) * 4;
            const i1 = (row + x) * 4;
            const i2 = (row + x2) * 4;
            tmp[i1]     = ((rgba[i0]     + rgba[i1]     + rgba[i2])     / 3) | 0;
            tmp[i1 + 1] = ((rgba[i0 + 1] + rgba[i1 + 1] + rgba[i2 + 1]) / 3) | 0;
            tmp[i1 + 2] = ((rgba[i0 + 2] + rgba[i1 + 2] + rgba[i2 + 2]) / 3) | 0;
            tmp[i1 + 3] = 255;
        }
    }

    // Vertical pass
    for (let y = 0; y < h; y++) {
        const y0 = y > 0 ? y - 1 : 0;
        const y2 = y < h - 1 ? y + 1 : h - 1;
        for (let x = 0; x < w; x++) {
            const i0 = (y0 * w + x) * 4;
            const i1 = (y * w + x) * 4;
            const i2 = (y2 * w + x) * 4;
            out[i1]     = ((tmp[i0]     + tmp[i1]     + tmp[i2])     / 3) | 0;
            out[i1 + 1] = ((tmp[i0 + 1] + tmp[i1 + 1] + tmp[i2 + 1]) / 3) | 0;
            out[i1 + 2] = ((tmp[i0 + 2] + tmp[i1 + 2] + tmp[i2 + 2]) / 3) | 0;
            out[i1 + 3] = 255;
        }
    }
    return out;
}

/** Fill enclosed interior holes inside a binary mask (flood-fill exterior from border). */
function fillHoles(mask, w, h) {
    const ext = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let head = 0, tail = 0;

    const push = (idx) => {
        if (!mask[idx] && !ext[idx]) {
            ext[idx] = 1;
            q[tail++] = idx;
        }
    };

    for (let x = 0; x < w; x++) {
        push(x);
        push((h - 1) * w + x);
    }
    for (let y = 1; y < h - 1; y++) {
        push(y * w);
        push(y * w + (w - 1));
    }

    while (head < tail) {
        const idx = q[head++];
        const x = idx % w;
        const y = (idx / w) | 0;
        if (x > 0) push(idx - 1);
        if (x < w - 1) push(idx + 1);
        if (y > 0) push(idx - w);
        if (y < h - 1) push(idx + w);
    }

    const filled = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        filled[i] = ext[i] ? 0 : 1;
    }
    return filled;
}

/**
 * Trace the outer contour of a binary mask using Marching Squares.
 * Returns an ordered array of [x, y] pixel-grid points.
 */
export function traceOuterContour(mask, w, h) {
    let startPx = -1, startPy = -1;
    outer: for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            if (mask[row + x]) {
                startPx = x;
                startPy = y;
                break outer;
            }
        }
    }
    if (startPx < 0) return [];

    const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] ? 1 : 0);

    let cx = startPx;
    let cy = startPy;
    const pts = [];
    let prevDx = 0, prevDy = 0;
    const maxSteps = (w + h) * 8 + 2000;

    for (let step = 0; step < maxSteps; step++) {
        const tl = at(cx - 1, cy - 1);
        const tr = at(cx, cy - 1);
        const br = at(cx, cy);
        const bl = at(cx - 1, cy);
        const code = (tl << 3) | (tr << 2) | (br << 1) | bl;

        let dx = 0, dy = 0;
        switch (code) {
            case 1:  dx = 0;  dy = 1;  break;
            case 2:  dx = 1;  dy = 0;  break;
            case 3:  dx = 1;  dy = 0;  break;
            case 4:  dx = 0;  dy = -1; break;
            case 5:  dx = (prevDy === 1 ? -1 : 1); dy = 0; break;
            case 6:  dx = 0;  dy = -1; break;
            case 7:  dx = 0;  dy = -1; break;
            case 8:  dx = -1; dy = 0;  break;
            case 9:  dx = 0;  dy = 1;  break;
            case 10: dx = 0;  dy = (prevDx === 1 ? 1 : -1); break;
            case 11: dx = 1;  dy = 0;  break;
            case 12: dx = -1; dy = 0;  break;
            case 13: dx = 0;  dy = 1;  break;
            case 14: dx = -1; dy = 0;  break;
            default: return pts;
        }

        if (dx !== prevDx || dy !== prevDy) {
            pts.push([cx, cy]);
        }
        cx += dx;
        cy += dy;
        prevDx = dx;
        prevDy = dy;

        if (cx === startPx && cy === startPy) break;
    }
    return pts;
}

function pointLineDist(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpOpen(pts, eps) {
    if (pts.length <= 2) return pts;
    let maxD = -1, idx = 0;
    const first = pts[0], last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
        const d = pointLineDist(pts[i], first, last);
        if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > eps) {
        const left = rdpOpen(pts.slice(0, idx + 1), eps);
        const right = rdpOpen(pts.slice(idx), eps);
        return [...left.slice(0, -1), ...right];
    }
    return [first, last];
}

/** Simplify a closed polygon to a clean vertex count (3..maxVerts). */
export function simplifyClosedPolygon(pts, eps = 2.0, maxVerts = 28) {
    if (pts.length <= 4) return pts;
    let iA = 0, iB = (pts.length / 2) | 0, maxDist = -1;
    const stride = Math.max(1, (pts.length / 40) | 0);
    for (let i = 0; i < pts.length; i += stride) {
        for (let j = i + 1; j < pts.length; j += stride) {
            const d = (pts[i][0] - pts[j][0]) ** 2 + (pts[i][1] - pts[j][1]) ** 2;
            if (d > maxDist) { maxDist = d; iA = i; iB = j; }
        }
    }
    const ring1 = pts.slice(iA, iB + 1);
    const ring2 = [...pts.slice(iB), ...pts.slice(0, iA + 1)];

    let curEps = eps;
    for (let attempt = 0; attempt < 8; attempt++) {
        const s1 = rdpOpen(ring1, curEps);
        const s2 = rdpOpen(ring2, curEps);
        const merged = [...s1.slice(0, -1), ...s2.slice(0, -1)];
        if (merged.length <= maxVerts || attempt === 7) return merged;
        curEps *= 1.35;
    }
    return pts;
}

/**
 * Magic Wand (Color Blob): flood-fill similar colors from (seedX, seedY) and return
 * bounding box + simplified polygon in normalized [0..1] page coordinates.
 */
export function wandColorBlob(rgba, w, h, seedX, seedY, {tolerance = 32, blur = true, maxCoverage = 0.82} = {}) {
    const sx = Math.max(0, Math.min(w - 1, Math.round(seedX)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(seedY)));
    const src = blur ? boxBlurRgba(rgba, w, h) : rgba;

    const sIdx = (sy * w + sx) * 4;
    const sr = src[sIdx], sg = src[sIdx + 1], sb = src[sIdx + 2];
    const tolSq = tolerance * tolerance * 3;

    const mask = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let head = 0, tail = 0;
    const start = sy * w + sx;
    mask[start] = 1;
    q[tail++] = start;

    let count = 0;
    const limit = Math.floor(w * h * maxCoverage);

    while (head < tail) {
        const idx = q[head++];
        count++;
        if (count > limit) {
            return {error: 'Selection covered almost the entire page — lower Tolerance or click a smaller region.'};
        }
        const x = idx % w;
        const y = (idx / w) | 0;
        const tryAdd = (ni) => {
            if (mask[ni]) return;
            const p = ni * 4;
            const dr = src[p] - sr;
            const dg = src[p + 1] - sg;
            const db = src[p + 2] - sb;
            if (dr * dr + dg * dg + db * db <= tolSq) {
                mask[ni] = 1;
                q[tail++] = ni;
            }
        };
        if (x > 0) tryAdd(idx - 1);
        if (x < w - 1) tryAdd(idx + 1);
        if (y > 0) tryAdd(idx - w);
        if (y < h - 1) tryAdd(idx + w);
    }

    if (count < 16) return {error: 'Region too small — try increasing Tolerance.'};

    const solid = fillHoles(mask, w, h);
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            if (solid[row + x]) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }

    const bw = Math.max(1, maxX - minX + 1);
    const bh = Math.max(1, maxY - minY + 1);
    const rawContour = traceOuterContour(solid, w, h);
    const diag = Math.hypot(bw, bh);
    const simp = simplifyClosedPolygon(rawContour, Math.max(1.5, diag * 0.012), 28);

    const points = simp.length >= 3
        ? simp.map(([px, py]) => [
            Math.max(0, Math.min(1, (px - minX) / bw)),
            Math.max(0, Math.min(1, (py - minY) / bh)),
        ])
        : null;

    return {
        rx: minX / w,
        ry: minY / h,
        rw: bw / w,
        rh: bh / h,
        points,
        pixelCount: count,
    };
}

/** Separable morphological dilation on a binary mask (merges letters -> words -> paragraphs). */
function dilateMask(mask, w, h, rx, ry) {
    const tmp = new Uint8Array(w * h);
    const out = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
        const row = y * w;
        let acc = 0;
        for (let x = 0; x < Math.min(w, rx + 1); x++) acc += mask[row + x];
        for (let x = 0; x < w; x++) {
            if (acc > 0) tmp[row + x] = 1;
            if (x - rx >= 0) acc -= mask[row + x - rx];
            if (x + rx + 1 < w) acc += mask[row + x + rx + 1];
        }
    }

    for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let y = 0; y < Math.min(h, ry + 1); y++) acc += tmp[y * w + x];
        for (let y = 0; y < h; y++) {
            if (acc > 0) out[y * w + x] = 1;
            if (y - ry >= 0) acc -= tmp[(y - ry) * w + x];
            if (y + ry + 1 < h) acc += tmp[(y + ry + 1) * w + x];
        }
    }
    return out;
}

/**
 * Magic Wand (Text Block): detects high-contrast ink strokes relative to local background,
 * merges nearby letters & lines into a paragraph blob, and returns the tight box around
 * the clicked text block in normalized [0..1] page coordinates.
 */
export function wandTextBlock(rgba, w, h, seedX, seedY, {gap = 'normal'} = {}) {
    const sx = Math.max(0, Math.min(w - 1, Math.round(seedX)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(seedY)));

    const lum = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
        const p = i * 4;
        lum[i] = ((rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8);
    }

    const iw = w + 1;
    const integ = new Uint32Array(iw * (h + 1));
    for (let y = 0; y < h; y++) {
        let rowSum = 0;
        const rOff = (y + 1) * iw;
        const pOff = y * iw;
        const lOff = y * w;
        for (let x = 0; x < w; x++) {
            rowSum += lum[lOff + x];
            integ[rOff + x + 1] = integ[pOff + x + 1] + rowSum;
        }
    }

    const win = Math.max(8, Math.round(Math.min(w, h) * 0.025));
    const ink = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - win);
        const y1 = Math.min(h, y + win + 1);
        for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - win);
            const x1 = Math.min(w, x + win + 1);
            const area = (x1 - x0) * (y1 - y0);
            const sum = integ[y1 * iw + x1] - integ[y0 * iw + x1] - integ[y1 * iw + x0] + integ[y0 * iw + x0];
            const mean = sum / area;
            if (mean - lum[y * w + x] > 24) {
                ink[y * w + x] = 1;
            }
        }
    }

    const rxFactor = gap === 'tight' ? 0.012 : gap === 'paragraph' ? 0.026 : 0.018;
    const ryFactor = gap === 'tight' ? 0.006 : gap === 'paragraph' ? 0.018 : 0.011;
    const rx = Math.max(2, Math.round(w * rxFactor));
    const ry = Math.max(2, Math.round(h * ryFactor));
    const merged = dilateMask(ink, w, h, rx, ry);

    let startIdx = -1;
    const searchR = Math.max(6, Math.round(w * 0.025));
    if (merged[sy * w + sx]) {
        startIdx = sy * w + sx;
    } else {
        let bestD = Infinity;
        for (let dy = -searchR; dy <= searchR; dy++) {
            const y = sy + dy;
            if (y < 0 || y >= h) continue;
            for (let dx = -searchR; dx <= searchR; dx++) {
                const x = sx + dx;
                if (x < 0 || x >= w) continue;
                if (merged[y * w + x]) {
                    const d = dx * dx + dy * dy;
                    if (d < bestD) { bestD = d; startIdx = y * w + x; }
                }
            }
        }
    }
    if (startIdx < 0) return {error: 'No text block found here — click directly on text.'};

    const vis = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let head = 0, tail = 0;
    vis[startIdx] = 1;
    q[tail++] = startIdx;

    let minX = w, minY = h, maxX = 0, maxY = 0;
    let inkCount = 0;
    while (head < tail) {
        const idx = q[head++];
        const x = idx % w;
        const y = (idx / w) | 0;
        if (ink[idx]) {
            inkCount++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
        const push = (ni) => {
            if (merged[ni] && !vis[ni]) {
                vis[ni] = 1;
                q[tail++] = ni;
            }
        };
        if (x > 0) push(idx - 1);
        if (x < w - 1) push(idx + 1);
        if (y > 0) push(idx - w);
        if (y < h - 1) push(idx + w);
    }

    if (inkCount < 8) return {error: 'No readable text found under that click.'};

    const padX = Math.max(2, Math.round(w * 0.01));
    const padY = Math.max(2, Math.round(h * 0.008));
    minX = Math.max(0, minX - padX);
    minY = Math.max(0, minY - padY);
    maxX = Math.min(w - 1, maxX + padX);
    maxY = Math.min(h - 1, maxY + padY);

    return {
        rx: minX / w,
        ry: minY / h,
        rw: (maxX - minX + 1) / w,
        rh: (maxY - minY + 1) / h,
        points: null,
        pixelCount: inkCount,
    };
}

/** Convert a binary mask (w x h) into a filled, simplified normalized [0..1] polygon + bounding box. */
export function maskToPolygon(mask, w, h, {maxVerts = 32} = {}) {
    const solid = fillHoles(mask, w, h);
    let minX = w, minY = h, maxX = -1, maxY = -1, count = 0;
    for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
            if (solid[row + x]) {
                count++;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (count < 8 || maxX < minX) return null;

    const bw = Math.max(1, maxX - minX + 1);
    const bh = Math.max(1, maxY - minY + 1);
    const rawContour = traceOuterContour(solid, w, h);
    const diag = Math.hypot(bw, bh);
    const simp = simplifyClosedPolygon(rawContour, Math.max(1.4, diag * 0.011), maxVerts);
    const points = simp.length >= 3
        ? simp.map(([px, py]) => [
            Math.max(0, Math.min(1, (px - minX) / bw)),
            Math.max(0, Math.min(1, (py - minY) / bh)),
        ])
        : null;

    return {
        rx: minX / w,
        ry: minY / h,
        rw: bw / w,
        rh: bh / h,
        points,
        pixelCount: count,
    };
}

/**
 * Rasterize a marker brush stroke (points in normalized [0..1] coordinates) onto a binary mask (w x h)
 * using an elliptical brush radius (rxPx, ryPx) so a circular physical brush stays round on any aspect ratio.
 */
export function rasterizeStrokeMask(pts, rxPx, ryPx, w, h) {
    const mask = new Uint8Array(w * h);
    if (!pts?.length) return mask;
    const rx = Math.max(0.8, rxPx);
    const ry = Math.max(0.8, ryPx);
    const irx = Math.ceil(rx);
    const iry = Math.ceil(ry);
    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);

    const stamp = (cx, cy) => {
        const x0 = Math.max(0, Math.floor(cx - irx));
        const x1 = Math.min(w - 1, Math.ceil(cx + irx));
        const y0 = Math.max(0, Math.floor(cy - iry));
        const y1 = Math.min(h - 1, Math.ceil(cy + iry));
        for (let y = y0; y <= y1; y++) {
            const dy = y - cy;
            const dyTerm = dy * dy * invRy2;
            const row = y * w;
            for (let x = x0; x <= x1; x++) {
                const dx = x - cx;
                if (dx * dx * invRx2 + dyTerm <= 1) mask[row + x] = 1;
            }
        }
    };

    const stepPx = Math.max(1, Math.min(rx, ry) * 0.35);
    for (let i = 0; i < pts.length; i++) {
        const x1 = pts[i].x * (w - 1);
        const y1 = pts[i].y * (h - 1);
        if (i === 0) {
            stamp(x1, y1);
            continue;
        }
        const x0 = pts[i - 1].x * (w - 1);
        const y0 = pts[i - 1].y * (h - 1);
        const dist = Math.hypot(x1 - x0, y1 - y0);
        const steps = Math.max(1, Math.ceil(dist / stepPx));
        for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            stamp(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        }
    }
    return mask;
}

/**
 * Extract the U²-Net salient object(s) touched by a user's marker stroke.
 * Falls back cleanly to the marker stroke itself if U²-Net sees no distinct object or fills the whole crop.
 */
export function markerSelectFromU2Net(u2netRgba, strokeMask, w, h, {threshold = 96, maxCoverage = 0.92} = {}) {
    let strokeCount = 0;
    for (let i = 0; i < w * h; i++) if (strokeMask[i]) strokeCount++;
    if (strokeCount < 4) return {error: 'Paint over an object to select it.'};

    const extractAt = (thr) => {
        const fg = new Uint8Array(w * h);
        const vis = new Uint8Array(w * h);
        const q = new Int32Array(w * h);
        let head = 0, tail = 0, hitStroke = 0;

        for (let i = 0; i < w * h; i++) {
            if (u2netRgba[i * 4] >= thr) {
                fg[i] = 1;
                if (strokeMask[i]) {
                    hitStroke++;
                    vis[i] = 1;
                    q[tail++] = i;
                }
            }
        }
        if (hitStroke < Math.max(4, strokeCount * 0.08)) return null;

        let count = 0;
        const limit = Math.floor(w * h * maxCoverage);
        while (head < tail) {
            const idx = q[head++];
            count++;
            if (count > limit) return {tooLarge: true};
            const x = idx % w;
            const y = (idx / w) | 0;
            const push = (ni) => {
                if (fg[ni] && !vis[ni]) {
                    vis[ni] = 1;
                    q[tail++] = ni;
                }
            };
            if (x > 0) push(idx - 1);
            if (x < w - 1) push(idx + 1);
            if (y > 0) push(idx - w);
            if (y < h - 1) push(idx + w);
        }
        if (count < Math.max(16, strokeCount * 0.25)) return null;
        return {mask: vis, count};
    };

    // Try primary threshold first; if weak overlap, retry once at a softer threshold
    let res = extractAt(threshold);
    if (!res) res = extractAt(Math.max(52, threshold - 36));

    if (res && !res.tooLarge && res.mask) {
        const poly = maskToPolygon(res.mask, w, h, {maxVerts: 32});
        if (poly) return {...poly, usedAi: true};
    }

    const fallback = maskToPolygon(strokeMask, w, h, {maxVerts: 32});
    if (!fallback) return {error: 'Stroke too small.'};
    return {...fallback, usedAi: false};
}

/**
 * Extract the connected component(s) of a binary mask (e.g. SAM 2.1 256×256 output)
 * touched by normalized [0..1] prompt points, ignoring stray disconnected pixels elsewhere on the page.
 */
export function extractMaskAtPoints(binaryMask, w, h, normPoints, {maxVerts = 36} = {}) {
    if (!binaryMask?.length || !normPoints?.length) return null;
    const vis = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let head = 0, tail = 0;

    for (const p of normPoints) {
        const cx = Math.max(0, Math.min(w - 1, Math.round(p.x * (w - 1))));
        const cy = Math.max(0, Math.min(h - 1, Math.round(p.y * (h - 1))));
        // Seed directly at point, or nearest mask pixel within a tiny 4 px radius
        let seeded = false;
        for (let r = 0; r <= 4 && !seeded; r++) {
            for (let dy = -r; dy <= r; dy++) {
                const y = cy + dy;
                if (y < 0 || y >= h) continue;
                for (let dx = -r; dx <= r; dx++) {
                    const x = cx + dx;
                    if (x < 0 || x >= w) continue;
                    const idx = y * w + x;
                    if (binaryMask[idx] && !vis[idx]) {
                        vis[idx] = 1;
                        q[tail++] = idx;
                        seeded = true;
                    }
                }
            }
        }
    }

    if (tail === 0) {
        // Fallback: use whole binary mask if none of the points landed inside
        return maskToPolygon(binaryMask, w, h, {maxVerts});
    }

    while (head < tail) {
        const idx = q[head++];
        const x = idx % w;
        const y = (idx / w) | 0;
        const push = (ni) => {
            if (binaryMask[ni] && !vis[ni]) {
                vis[ni] = 1;
                q[tail++] = ni;
            }
        };
        if (x > 0) push(idx - 1);
        if (x < w - 1) push(idx + 1);
        if (y > 0) push(idx - w);
        if (y < h - 1) push(idx + w);
    }

    return maskToPolygon(vis, w, h, {maxVerts});
}

/**
 * Rasterize a zone item (rectangle or relative [0..1] polygon) in page mm coordinates
 * onto a binary mask (w x h) covering the mm viewport [viewX, viewY, viewW, viewH].
 */
export function rasterizeZoneMask(zone, viewX, viewY, viewW, viewH, w, h) {
    const mask = new Uint8Array(w * h);
    if (!zone || viewW <= 0 || viewH <= 0) return mask;
    const zx = Number(zone.x) || 0;
    const zy = Number(zone.y) || 0;
    const zw = Math.max(1, Number(zone.w) || 10);
    const zh = Math.max(1, Number(zone.h) || zw);

    const hasPoly = Array.isArray(zone.points) && zone.points.length >= 3;
    const poly = hasPoly
        ? zone.points.map(([rx, ry]) => [
            ((zx + rx * zw - viewX) / viewW) * (w - 1),
            ((zy + ry * zh - viewY) / viewH) * (h - 1),
        ])
        : [
            [((zx - viewX) / viewW) * (w - 1), ((zy - viewY) / viewH) * (h - 1)],
            [((zx + zw - viewX) / viewW) * (w - 1), ((zy - viewY) / viewH) * (h - 1)],
            [((zx + zw - viewX) / viewW) * (w - 1), ((zy + zh - viewY) / viewH) * (h - 1)],
            [((zx - viewX) / viewW) * (w - 1), ((zy + zh - viewY) / viewH) * (h - 1)],
        ];

    // Scanline polygon fill (fast, exact, works for any concave polygon)
    let minY = h, maxY = -1;
    for (const [, py] of poly) {
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(h - 1, Math.ceil(maxY));
    const n = poly.length;

    for (let y = y0; y <= y1; y++) {
        const sy = y + 0.5;
        const xs = [];
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const [x1, yA] = poly[i];
            const [x2, yB] = poly[j];
            if ((yA <= sy && yB > sy) || (yB <= sy && yA > sy)) {
                xs.push(x1 + ((sy - yA) / (yB - yA)) * (x2 - x1));
            }
        }
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        const row = y * w;
        for (let k = 0; k + 1 < xs.length; k += 2) {
            const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
            const xb = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
            for (let x = xa; x <= xb; x++) mask[row + x] = 1;
        }
    }
    return mask;
}

/**
 * Sample up to `maxPts` well-distributed interior points inside `mask` that are at least
 * `avoidDist` pixels away from any pixel in `avoidMask` (used as positive anchors during Alt-subtract).
 */
export function sampleMaskInteriorPoints(mask, avoidMask, w, h, maxPts = 4, avoidDist = 6) {
    const candidates = [];
    const stride = Math.max(2, Math.round(Math.min(w, h) / 64));
    for (let y = stride; y < h - stride; y += stride) {
        const row = y * w;
        for (let x = stride; x < w - stride; x += stride) {
            if (!mask[row + x]) continue;
            if (avoidMask && avoidMask[row + x]) continue;
            // Ensure point is well away from the subtract stroke
            let nearAvoid = false;
            if (avoidMask) {
                for (let dy = -avoidDist; dy <= avoidDist && !nearAvoid; dy += 2) {
                    const yy = y + dy;
                    if (yy < 0 || yy >= h) continue;
                    const arow = yy * w;
                    for (let dx = -avoidDist; dx <= avoidDist; dx += 2) {
                        const xx = x + dx;
                        if (xx >= 0 && xx < w && avoidMask[arow + xx]) { nearAvoid = true; break; }
                    }
                }
            }
            if (!nearAvoid) candidates.push({x: x / (w - 1), y: y / (h - 1)});
        }
    }
    if (!candidates.length) return [];
    if (candidates.length <= maxPts) return candidates;
    // Spread points evenly through candidate list
    const out = [];
    for (let k = 0; k < maxPts; k++) {
        out.push(candidates[Math.floor((k / (maxPts - 1)) * (candidates.length - 1))]);
    }
    return out;
}
