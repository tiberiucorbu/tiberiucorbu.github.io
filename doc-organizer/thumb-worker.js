/**
 * Lightweight Web Worker for resizing image thumbnails off the main thread.
 * (PDF rendering is handled via pdf.js's own worker pool.)
 */

self.onmessage = async (e) => {
    const { id, name, file, pageNum = 1, maxDim = 400 } = e.data || {};

    try {
        const bitmap = await createImageBitmap(file);
        let w = bitmap.width;
        let h = bitmap.height;

        if (w > maxDim || h > maxDim) {
            if (w > h) {
                h = Math.max(1, Math.round((maxDim / w) * h));
                w = maxDim;
            } else {
                w = Math.max(1, Math.round((maxDim / h) * w));
                h = maxDim;
            }
        }

        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0, w, h);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
        bitmap.close();

        self.postMessage({
            id,
            success: true,
            blob,
            totalPages: 1,
            text: '',
            mdText: '',
            items: [],
            pageNum,
        });
    } catch (err) {
        self.postMessage({
            id,
            pageNum,
            name,
            success: false,
            error: err?.message || String(err),
        });
    }
};
