import {PAGE_CSS, exportHtml, pageHtml} from './render.js';
import {manifest, pageSize} from './model.js';

export function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export const fileName = (book, ext) => `${(book.title || 'picture-book').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'picture-book'}.${ext}`;

export const htmlBlob = (book) => new Blob([exportHtml(book)], {type: 'text/html'});

/** Backup / transfer: the whole book including its images. */
export const jsonBlob = (book) => new Blob([JSON.stringify(book)], {type: 'application/json'});

export function parseBookJson(text) {
    const b = JSON.parse(text);
    if (b?.format !== 'picture-book/1' || !Array.isArray(b.pages) || !b.page || !b.assets) throw new Error('This is not a picture-book file.');
    return b;
}

export const manifestBlob = (book) => new Blob([JSON.stringify(manifest(book), null, 2)], {type: 'application/json'});

/**
 * Draw one page to a canvas. The page markup is rendered by the browser itself (an SVG foreignObject), so any
 * system font, emoji and the Markdown formatting come out exactly as in the editor.
 */
export async function pageToCanvas(book, page, dpi = 150) {
    const ps = pageSize(book, page);
    const wpx = Math.round((ps.w / 25.4) * dpi);
    const hpx = Math.round((ps.h / 25.4) * dpi);
    const host = document.createElement('div');
    host.innerHTML = pageHtml(book, page, {id: false, hideHotspots: true});
    const el = host.firstElementChild;
    el.style.width = `${wpx}px`;
    el.style.height = `${hpx}px`;
    el.style.aspectRatio = 'auto';
    const xhtml = new XMLSerializer().serializeToString(el);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wpx}" height="${hpx}"><foreignObject x="0" y="0" width="${wpx}" height="${hpx}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${PAGE_CSS}</style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = wpx;
    canvas.height = hpx;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, wpx, hpx);
    ctx.drawImage(img, 0, 0);
    return canvas;
}

/** A PDF with one page per book page, at each page's true paper size. Pages are rasters (text is not selectable). */
export async function pdfBlob(book, {dpi = 150, onProgress = () => {}} = {}) {
    // dynamic import: written as a full path because import maps do not apply to es-module-shims-less native import()
    const {PDFDocument} = await import('/node_modules/pdf-lib/dist/pdf-lib.esm.min.js');
    const doc = await PDFDocument.create();
    doc.setTitle(book.title);
    doc.setSubject(`picture-book ${book.id}`);
    doc.setCreator('picture-book');
    const k = 72 / 25.4;
    for (let i = 0; i < book.pages.length; i++) {
        onProgress(i, book.pages.length);
        const p = book.pages[i];
        const ps = pageSize(book, p);
        const canvas = await pageToCanvas(book, p, dpi);
        const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
        const img = await doc.embedJpg(await jpg.arrayBuffer());
        const page = doc.addPage([ps.w * k, ps.h * k]);
        page.drawImage(img, {x: 0, y: 0, width: ps.w * k, height: ps.h * k});
    }
    onProgress(book.pages.length, book.pages.length);
    return new Blob([await doc.save()], {type: 'application/pdf'});
}
