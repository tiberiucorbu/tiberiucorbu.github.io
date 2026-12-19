/**
 * Text (and emoji) to a PNG of an exact pixel size, for captions and titles on printed pages.
 * The browser has the fonts, so umlauts, emoji and any language print correctly; the engine only dithers and prints the image.
 */

function wrap(ctx, text, maxWidth, maxLines) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    for (const w of words) {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(next).width <= maxWidth || !cur) cur = next;
        else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    return lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth) ? lines : null;
}

/** Largest font size at which the text fits in w x h within maxLines lines; draws black on white. */
export async function textPng(text, w, h, {align = 'center', maxLines = 2, bold = true} = {}) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#000';
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    const font = (px) => `${bold ? '600 ' : ''}${px}px system-ui, "Segoe UI", "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    const pad = Math.max(2, Math.round(h * 0.06));
    for (let lines = 1; lines <= maxLines; lines++) {
        for (let px = Math.floor((h - 2 * pad) / lines); px >= 8; px -= 1) {
            ctx.font = font(px);
            const l = wrap(ctx, text, w - 2 * pad, lines);
            if (l && l.length <= lines && l.length * px * 1.1 <= h) {
                const x = align === 'left' ? pad : align === 'right' ? w - pad : w / 2;
                const top = (h - l.length * px * 1.1) / 2 + (px * 1.1) / 2;
                l.forEach((line, i) => ctx.fillText(line, x, top + i * px * 1.1));
                return canvasBytes(c);
            }
        }
    }
    ctx.font = font(8); // does not fit even tiny: draw what fits
    ctx.fillText(text, align === 'left' ? pad : w / 2, h / 2, w - 2 * pad);
    return canvasBytes(c);
}

function canvasBytes(c) {
    return new Promise((resolve, reject) => {
        c.toBlob(async (b) => (b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(new Error('could not render text'))), 'image/png');
    });
}
