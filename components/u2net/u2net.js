
/**
 * U2NetP - Document Segmentation and Cropping utility.
 * Using Web Worker for Inference
 */

let worker = null;

function getWorker() {
    if (!worker) {
        worker = new Worker('/components/u2net/u2net-worker.js', { type: 'module' });
    }
    return worker;
}

export async function getMask(imageSource) {
    // 1. Prepare 320x320 input
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imageSource, 0, 0, 320, 320);
    const imgData = ctx.getImageData(0, 0, 320, 320);
    
    return new Promise((resolve, reject) => {
        const w = getWorker();
        const onMessage = (e) => {
            if (e.data.error) {
                reject(new Error(e.data.error));
            } else {
                resolve({ 
                    data: e.data.maskData, 
                    width: e.data.width, 
                    height: e.data.height 
                });
            }
            w.removeEventListener('message', onMessage);
        };
        w.addEventListener('message', onMessage);
        w.postMessage({ 
            imgData: imgData.data, 
            width: 320, 
            height: 320 
        }, [imgData.data.buffer]);
    });
}

/**
 * Finds the document corners from the mask and returns the 4 points.
 */
export function findQuad(maskInfo, originalWidth, originalHeight, threshold = 127) {
    const { data, width, height } = maskInfo;
    
    const binary = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
        binary[i] = data[i * 4] > threshold ? 255 : 0;
    }
    
    let minX = width, maxX = 0, minY = height, maxY = 0;
    let hasPoints = false;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (binary[y * width + x] === 255) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                hasPoints = true;
            }
        }
    }
    
    if (!hasPoints) return null;
    
    const scaleX = originalWidth / width;
    const scaleY = originalHeight / height;
    
    return [
        { x: minX * scaleX, y: minY * scaleY },
        { x: maxX * scaleX, y: minY * scaleY },
        { x: maxX * scaleX, y: maxY * scaleY },
        { x: minX * scaleX, y: maxY * scaleY }
    ];
}

export async function cropDocument(imageElement, threshold = 127) {
    const maskInfo = await getMask(imageElement);
    const quad = findQuad(maskInfo, imageElement.naturalWidth || imageElement.width, imageElement.naturalHeight || imageElement.height, threshold);
    
    if (!quad) return imageElement; 
    return applyQuadCrop(imageElement, quad);
}

export function applyQuadCrop(imageElement, quad) {
    const canvas = document.createElement('canvas');
    const width = Math.max(quad[1].x - quad[0].x, quad[2].x - quad[3].x);
    const height = Math.max(quad[3].y - quad[0].y, quad[2].y - quad[1].y);
    
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    
    ctx.drawImage(imageElement, quad[0].x, quad[0].y, width, height, 0, 0, width, height);
    return canvas;
}
