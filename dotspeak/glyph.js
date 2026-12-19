/**
 * Glyph helpers: turn an emoji, a library sticker or an uploaded image into square artwork.
 * Output is always { png: Uint8Array, preview: dataUrl } so the Go side can decode it.
 */

const SIZE = 512;

/** Darken mid-tones (gamma) so pale colours (most emoji) still show up once dithered to black and white. */
function punchyGray(canvas, gamma) {
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const g = c.getContext('2d');
    g.drawImage(canvas, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        const v = Math.round(255 * Math.pow(lum, gamma));
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
}

/** PNG for the engine (optionally contrast-boosted) plus a colour preview for the UI. */
function canvasToGlyph(canvas, {gamma = 0} = {}) {
    const art = gamma ? punchyGray(canvas, gamma) : canvas;
    return new Promise((resolve, reject) => {
        art.toBlob(async (blob) => {
            if (!blob) return reject(new Error('Could not encode glyph'));
            resolve({
                png: new Uint8Array(await blob.arrayBuffer()),
                preview: canvas.toDataURL('image/png'),
            });
        }, 'image/png');
    });
}

function newCanvas() {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, SIZE, SIZE);
    return [c, g];
}

/** Draw an emoji character large and centred on white. */
export async function emojiGlyph(char) {
    const [c, g] = newCanvas();
    g.font = `${Math.round(SIZE * 0.78)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#000';
    g.fillText(char, SIZE / 2, SIZE / 2 + SIZE * 0.04);
    return canvasToGlyph(c, {gamma: 2.4}); // emoji colours are pale once converted to gray
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not read image'));
        img.src = src;
    });
}

/** Fit any image (data URL / object URL, transparency allowed) into the square, centred on white. */
export async function imageGlyph(src, pad = 0.06) {
    const img = await loadImage(src);
    const [c, g] = newCanvas();
    const box = SIZE * (1 - 2 * pad);
    const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
    return canvasToGlyph(c);
}

export async function fileGlyph(file) {
    const url = URL.createObjectURL(file);
    try {
        return await imageGlyph(url, 0.02);
    } finally {
        URL.revokeObjectURL(url);
    }
}
