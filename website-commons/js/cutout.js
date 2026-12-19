import { getMask } from '/components/u2net/u2net.js';

/**
 * Remove the background of an image with the site's U²-Net-P model (components/u2net).
 * `dataUrl` in, PNG data URL out (same pixel size, the mask becomes the alpha channel).
 * `soft: true` sharpens the mask edge with a smoothstep, which looks cleaner on stickers than the raw
 * model output; the default keeps the raw mask (what tc-sticker-manager always did).
 */
export async function removeBackground(dataUrl, { soft = false } = {}) {
    const img = new Image();
    img.src = dataUrl;
    await new Promise((r, j) => { img.onload = r; img.onerror = () => j(new Error('cannot read the image')); });

    const { data, width, height } = await getMask(img);

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = width;
    maskCanvas.height = height;
    maskCanvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);

    const full = document.createElement('canvas');
    full.width = canvas.width;
    full.height = canvas.height;
    const fctx = full.getContext('2d');
    fctx.drawImage(maskCanvas, 0, 0, width, height, 0, 0, full.width, full.height);
    const mask = fctx.getImageData(0, 0, full.width, full.height).data;

    for (let i = 0; i < imgData.data.length; i += 4) {
        let a = mask[i];
        if (soft) {
            const t = Math.min(1, Math.max(0, (a / 255 - 0.2) / 0.6));
            a = Math.round(t * t * (3 - 2 * t) * 255);
        }
        imgData.data[i + 3] = a;
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas.toDataURL('image/png');
}
