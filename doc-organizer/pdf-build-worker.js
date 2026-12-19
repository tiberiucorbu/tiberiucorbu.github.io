/**
 * Web Worker for offloading pdf-lib PDF load, rotation, metadata/markdown
 * attachment, optional thumbnail embedding, and serialization off the main thread.
 *
 * Uses full /node_modules/... path because import maps do not apply inside workers.
 */

let _pdfLibPromise = null;
function getPdfLib() {
    if (!_pdfLibPromise) {
        _pdfLibPromise = import('/node_modules/pdf-lib/dist/pdf-lib.esm.min.js');
    }
    return _pdfLibPromise;
}

self.onmessage = async (e) => {
    const {
        id,
        arrayBuf,
        rotations = [],
        pdfMeta = null,
        mdText = '',
        mdFilename = '',
        thumbBytes = null,
        useObjectStreams = false,
    } = e.data || {};

    try {
        const { PDFDocument, PDFName, degrees } = await getPdfLib();
        const pdfDoc = await PDFDocument.load(arrayBuf, { ignoreEncryption: true });

        // Apply page rotations
        const pageCount = pdfDoc.getPageCount();
        for (const r of rotations) {
            const pNum = r?.pageNum || 1;
            const rot = r?.rotation || 0;
            if (rot && pNum >= 1 && pNum <= pageCount) {
                const pdfPage = pdfDoc.getPage(pNum - 1);
                const currentRot = pdfPage.getRotation().angle;
                pdfPage.setRotation(degrees((currentRot + rot) % 360));
            }
        }

        // Apply PDF info-dict metadata
        if (pdfMeta) {
            if (pdfMeta.title) pdfDoc.setTitle(pdfMeta.title);
            if (pdfMeta.author) pdfDoc.setAuthor(pdfMeta.author);
            if (pdfMeta.subject) pdfDoc.setSubject(pdfMeta.subject);
            if (pdfMeta.keywords?.length) pdfDoc.setKeywords(pdfMeta.keywords);
            if (pdfMeta.creator) pdfDoc.setCreator(pdfMeta.creator);
            if (pdfMeta.producer) pdfDoc.setProducer(pdfMeta.producer);
            if (pdfMeta.creationDate) pdfDoc.setCreationDate(new Date(pdfMeta.creationDate));
            if (pdfMeta.modDate) pdfDoc.setModificationDate(new Date(pdfMeta.modDate));
        }

        // Attach embedded document metadata + OCR markdown
        if (mdText && mdFilename) {
            try {
                await pdfDoc.attach(new TextEncoder().encode(mdText), mdFilename, {
                    mimeType: 'text/markdown',
                    description: 'Document metadata and OCR text',
                    creationDate: new Date(),
                    modificationDate: new Date(),
                });
            } catch (err) {
                // Non-fatal
                console.warn('pdf-build-worker: failed to attach markdown:', err);
            }
        }

        // Embed optional PDF /Thumb XObject on page 0
        if (thumbBytes && thumbBytes.byteLength >= 8 && pageCount >= 1) {
            try {
                const bytes = new Uint8Array(thumbBytes);
                let embedded = null;
                if (bytes[0] === 0xff && bytes[1] === 0xd8) {
                    embedded = await pdfDoc.embedJpg(bytes);
                } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
                    embedded = await pdfDoc.embedPng(bytes);
                }
                if (embedded) {
                    pdfDoc.getPage(0).node.set(PDFName.of('Thumb'), embedded.ref);
                }
            } catch {
                // Non-fatal
            }
        }

        const outBytes = await pdfDoc.save({ useObjectStreams });
        // Ensure tight transferable ArrayBuffer
        const buf = outBytes.byteOffset === 0 && outBytes.byteLength === outBytes.buffer.byteLength
            ? outBytes.buffer
            : outBytes.slice().buffer;

        self.postMessage({ id, success: true, pdfBuffer: buf }, [buf]);
    } catch (err) {
        self.postMessage({
            id,
            success: false,
            error: err?.message || String(err),
        });
    }
};
