/*
Copyright 2023 Tiberiu CORBU

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

import {css, html, LitElement} from 'lit';
import '/components/share-button/share-button.js'
import '/components/copy-button/copy-button.js'
import '/website-commons/js/button.js'

/**
 * Wraps the gozxing WASM module to provide a BarcodeDetector-compatible interface.
 */
class GozxingBarcodeDetector {
    #canvas;
    #ctx;

    constructor() {
        this.#canvas = new OffscreenCanvas(1, 1);
        this.#ctx = this.#canvas.getContext('2d', {willReadFrequently: true});
        this.ready = this.#init();
    }

    async #init() {
        if (typeof globalThis.gozxingDecode === 'function') return;
        // Wait for wasm_exec.js to define the Go class
        while (typeof globalThis.Go === 'undefined') {
            await new Promise(r => setTimeout(r, 50));
        }
        const go = new Go();
        const result = await WebAssembly.instantiateStreaming(
            fetch('/shared-assets/wasm/gozxing-binding.wasm?v=2'),
            go.importObject
        );
        go.run(result.instance);
    }

    async detect(source) {
        await this.ready;

        let width, height;
        if (source instanceof ImageBitmap) {
            width = source.width;
            height = source.height;
        } else if (source instanceof VideoFrame) {
            width = source.displayWidth;
            height = source.displayHeight;
        } else {
            width = source.width ?? source.videoWidth ?? source.naturalWidth;
            height = source.height ?? source.videoHeight ?? source.naturalHeight;
        }

        this.#canvas.width = width;
        this.#canvas.height = height;
        this.#ctx.drawImage(source, 0, 0, width, height);
        const imageData = this.#ctx.getImageData(0, 0, width, height);

        const results = globalThis.gozxingDecode(imageData.data, width, height);
        if (!results) return [];

        return Array.from(results).map(r => ({
            rawValue: r.rawValue,
            format: r.format,
            cornerPoints: r.cornerPoints ? Array.from(r.cornerPoints) : [],
            boundingBox: this.#boundingBoxFromPoints(r.cornerPoints)
        }));
    }

    #boundingBoxFromPoints(points) {
        if (!points || !points.length) return {x: 0, y: 0, width: 0, height: 0};
        const xs = Array.from(points).map(p => p.x);
        const ys = Array.from(points).map(p => p.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        return {
            x: minX,
            y: minY,
            width: Math.max(...xs) - minX,
            height: Math.max(...ys) - minY
        };
    }
}

export class BarcodeDetectorElement extends LitElement {
    static properties = {
        // text: { state: true },
        results: {
            state: true,
            type: Array
        },
        scanning: {
            state: true,
            type: Boolean
        },
        videoTrack: {
            state: true
        },
        selectedCameraId: {
            state: true
        }
    };

    get video() {
        return (this._video ??= this.renderRoot?.querySelector('video') ?? null);
    }

    static styles = css`
       :host {
            display: block;
       }

      #wrapper {
            display: grid;
            max-width: 960px;
            position: relative;
            margin: 0 auto;
            grid-template-rows: 420px auto auto;
            grid-template-columns: 1fr;
            gap: 16px;
        }

        #buttons {
          display: flex;
          justify-content: flex-end;
          padding: 0;
        }

        #video-wrapper {
           height: 100%;
           position: relative;
        }

        #video {
              width: 100%;
              height: 100%;
              object-fit: cover;
              position: absolute;
        }

        #results {
            width: 100%;
            max-width: 960px;
            list-style: none;
            margin: 0;
            padding: 0;
        }

        #results li {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 0;
            border-bottom: 1px solid #333;
        }

        #results li span {
            flex: 1;
            min-width: 0;
            overflow-wrap: break-word;
            word-break: break-all;
        }

    `;

    async willUpdate(changedProperties) {
        super.update(changedProperties);
        if (changedProperties.has('selectedCameraId')) {
            if (this.scanning) {
                await this.stop();
                await this.scan();
            }
        }
    }

    constructor() {
        super();
        this.results = [];
        this.canvas = new OffscreenCanvas(1, 1);
        this.addEventListener('camera-selected', (e) => {
                console.log(e);
                this.selectedCameraId = e.detail.deviceId;
            }
        )
    }

    render() {
        return /* ("BarcodeDetector" in window)  ? */ html`
            <div id="wrapper">
                <div id="video-wrapper">
                    <video id="video"></video>

                </div>
                <tc-video-track-settings .track=${this.videoTrack}></tc-video-track-settings>

                <tc-camera-selector
                        selected-camera-id="${this.videoTrack?.getSettings()?.deviceId}"></tc-camera-selector>
                <div id="buttons">
                    <input type="file" id="file-input" accept="image/*,application/pdf" style="display: none;" @change="${this.scanFile}">
                    <tc-button variant="secondary" @click="${() => this.renderRoot.querySelector('#file-input').click()}">📁 Detect from file</tc-button>
                    ${!this.scanning ? html`
                        <tc-button variant="primary" @click="${this.scan}">⏺ Start Scanning</tc-button>` : html`
                        <tc-button variant="danger" @click="${this.stop}">⛔ Stop</tc-button>`}
                </div>
                <ul id="results">${(this.renderResults())}</ul>
            </div>
        ` /*: html`😭 Your browser doesn't support the barcode api`*/;
    }

    renderResults() {
        return this.results.map(result => this.renterResultItem(result));
    }

    renterResultItem(result) {
        let url = null;
        try {
            const parsed = new URL(result);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                url = parsed;
            }
        } catch (e) {
            // not a URL
        }

        return html`
            <li>
                <span>${url ? html`<a href=${url.toString()} rel="noopener noreferrer">${result}</a>` : result}</span>
                <tc-copy .value="${result}"
                         .toastTitle="Copied ${result} to clipboard">
                    <tc-button variant="primary" hint="Copy to clipboard">✂ Copy</tc-button>
                </tc-copy>
                <tc-share
                        .text=${result} .url=${url?.toString()} .title=${`Share ${result} to ... `}>
                    <tc-button variant="primary" hint="Share">⬆ Share</tc-button>
                </tc-share>
            </li>
        `;
    }

    getVideoQuery() {
        if (this.selectedCameraId) {
            return {
                deviceId: this.selectedCameraId
            }
        } else {
            return {
                facingMode: {
                    ideal: 'environment'
                },
                width: {
                    min: 1024,
                    ideal: 1280,
                    max: 1920
                },
                height: {
                    min: 576,
                    ideal: 720,
                    max: 1080
                }

            }
        }
    }

    async scanFile(e) {
        const file = e.target.files[0];
        if (!file) return;

        let barcodeDetector;
        let useNative = typeof window.BarcodeDetector !== 'undefined';
        if (useNative) {
            const formats = await BarcodeDetector.getSupportedFormats();
            barcodeDetector = new BarcodeDetector({formats});
        } else {
            barcodeDetector = new GozxingBarcodeDetector();
            await barcodeDetector.ready;
        }

        try {
            const { PDFDocument, rgb } = await import('/node_modules/pdf-lib/dist/pdf-lib.esm.js');
            
            if (file.type === 'application/pdf') {
                const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
                pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
                
                const arrayBuffer = await file.arrayBuffer();
                const pdfDoc = await PDFDocument.load(arrayBuffer);
                const pdfjsDoc = await pdfjsLib.getDocument({ 
                    data: arrayBuffer,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true
                }).promise;
                const numPages = pdfjsDoc.numPages;
                
                let foundAny = false;
                
                for (let i = 1; i <= numPages; i++) {
                    const page = await pdfjsDoc.getPage(i);
                    const viewport = page.getViewport({ scale: 2.0 }); // Scale up for better detection
                    
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    canvas.height = viewport.height;
                    canvas.width = viewport.width;
                    
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    
                    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
                    
                    const image = await createImageBitmap(canvas);
                    const barcodes = await barcodeDetector.detect(image);
                    
                    if (barcodes.length > 0) {
                        foundAny = true;
                        this.addResults(barcodes);
                        
                        const pdfPage = pdfDoc.getPage(i - 1);
                        const { width: pdfWidth, height: pdfHeight } = pdfPage.getSize();
                        
                        const scaleX = pdfWidth / viewport.width;
                        const scaleY = pdfHeight / viewport.height;
                        
                        barcodes.forEach(barcode => {
                            const {x, y, width, height} = barcode.boundingBox;
                            
                            const pdfX = x * scaleX;
                            const scaledHeight = height * scaleY;
                            const pdfY = pdfHeight - (y * scaleY) - scaledHeight;
                            const scaledWidth = width * scaleX;
                            
                            let url = barcode.rawValue;
                            if (!url.startsWith('http')) {
                                url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(barcode.rawValue);
                            }
                            
                            const linkAnnotation = pdfDoc.context.obj({
                                Type: 'Annot',
                                Subtype: 'Link',
                                Rect: [pdfX, pdfY, pdfX + scaledWidth, pdfY + scaledHeight],
                                Border: [0, 0, 2],
                                C: [0, 0.5, 1],
                                A: {
                                    Type: 'Action',
                                    S: 'URI',
                                    URI: pdfDoc.context.obj(url),
                                },
                            });
                            
                            let annots = pdfPage.node.Annots();
                            if (!annots) {
                                annots = pdfDoc.context.obj([]);
                                pdfPage.node.set(pdfDoc.context.obj('Annots'), annots);
                            }
                            annots.push(linkAnnotation);
                            
                            pdfPage.drawRectangle({
                                x: pdfX, y: pdfY, width: scaledWidth, height: scaledHeight,
                                borderColor: rgb(0, 0.5, 1),
                                borderWidth: 2,
                                opacity: 0.2,
                                color: rgb(0, 0.5, 1)
                            });
                        });
                    }
                }
                
                if (foundAny) {
                    const pdfBytes = await pdfDoc.save();
                    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
                    const blobUrl = URL.createObjectURL(blob);
                    window.open(blobUrl, '_blank');
                } else {
                    alert("No barcodes found in the PDF.");
                }
            } else if (file.type.startsWith('image/')) {
                const image = await createImageBitmap(file);
                const barcodes = await barcodeDetector.detect(image);
                
                if (barcodes.length) {
                    this.addResults(barcodes);
                    
                    const pdfDoc = await PDFDocument.create();
                    const page = pdfDoc.addPage([image.width, image.height]);
                    
                    const arrayBuffer = await file.arrayBuffer();
                    let pdfImage;
                    if (file.type === 'image/jpeg') {
                        pdfImage = await pdfDoc.embedJpg(arrayBuffer);
                    } else if (file.type === 'image/png') {
                        pdfImage = await pdfDoc.embedPng(arrayBuffer);
                    } else {
                        const canvas = document.createElement('canvas');
                        canvas.width = image.width;
                        canvas.height = image.height;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(image, 0, 0);
                        const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
                        pdfImage = await pdfDoc.embedJpg(await blob.arrayBuffer());
                    }

                    page.drawImage(pdfImage, {
                        x: 0,
                        y: 0,
                        width: image.width,
                        height: image.height,
                    });

                    barcodes.forEach(barcode => {
                        const {x, y, width, height} = barcode.boundingBox;
                        const pdfY = image.height - y - height;
                        
                        let url = barcode.rawValue;
                        if (!url.startsWith('http')) {
                            url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(barcode.rawValue);
                        }
                        
                        const linkAnnotation = pdfDoc.context.obj({
                            Type: 'Annot',
                            Subtype: 'Link',
                            Rect: [x, pdfY, x + width, pdfY + height],
                            Border: [0, 0, 2],
                            C: [0, 0.5, 1],
                            A: {
                                Type: 'Action',
                                S: 'URI',
                                URI: pdfDoc.context.obj(url),
                            },
                        });
                        
                        let annots = page.node.Annots();
                        if (!annots) {
                            annots = pdfDoc.context.obj([]);
                            page.node.set(pdfDoc.context.obj('Annots'), annots);
                        }
                        annots.push(linkAnnotation);
                        
                        page.drawRectangle({
                            x, y: pdfY, width, height,
                            borderColor: rgb(0, 0.5, 1),
                            borderWidth: 2,
                            opacity: 0.2,
                            color: rgb(0, 0.5, 1)
                        });
                    });

                    const pdfBytes = await pdfDoc.save();
                    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
                    const blobUrl = URL.createObjectURL(blob);
                    window.open(blobUrl, '_blank');
                } else {
                    alert("No barcodes found in image.");
                }
            } else {
                alert("Please upload a PDF or image file.");
            }
        } catch (e) {
            console.error('Detection failed:', e);
            alert("Failed to process file: " + e.message);
        }
        
        // Reset file input
        e.target.value = '';
    }

    async scanFile(e) {
        const file = e.target.files[0];
        if (!file) return;

        let barcodeDetector;
        let useNative = typeof window.BarcodeDetector !== 'undefined';
        if (useNative) {
            const formats = await BarcodeDetector.getSupportedFormats();
            barcodeDetector = new BarcodeDetector({formats});
        } else {
            barcodeDetector = new GozxingBarcodeDetector();
            await barcodeDetector.ready;
        }

        try {
            const { PDFDocument, rgb } = await import('/node_modules/pdf-lib/dist/pdf-lib.esm.js');
            
            if (file.type === 'application/pdf') {
                const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
                pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
                
                const arrayBuffer = await file.arrayBuffer();
                const pdfDoc = await PDFDocument.load(arrayBuffer);
                const pdfjsDoc = await pdfjsLib.getDocument({ 
                    data: arrayBuffer,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true
                }).promise;
                const numPages = pdfjsDoc.numPages;
                
                let foundAny = false;
                
                for (let i = 1; i <= numPages; i++) {
                    const page = await pdfjsDoc.getPage(i);
                    const viewport = page.getViewport({ scale: 2.0 });
                    
                    const canvas = document.createElement('canvas');
                    const ctx = canvas.getContext('2d', { willReadFrequently: true });
                    canvas.height = viewport.height;
                    canvas.width = viewport.width;
                    
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    
                    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
                    
                    const image = await createImageBitmap(canvas);
                    const barcodes = await barcodeDetector.detect(image);
                    
                    if (barcodes.length > 0) {
                        foundAny = true;
                        this.addResults(barcodes);
                        
                        const pdfPage = pdfDoc.getPage(i - 1);
                        const { width: pdfWidth, height: pdfHeight } = pdfPage.getSize();
                        
                        const scaleX = pdfWidth / viewport.width;
                        const scaleY = pdfHeight / viewport.height;
                        
                        barcodes.forEach(barcode => {
                            const {x, y, width, height} = barcode.boundingBox;
                            
                            const pdfX = x * scaleX;
                            const scaledHeight = height * scaleY;
                            const pdfY = pdfHeight - (y * scaleY) - scaledHeight;
                            const scaledWidth = width * scaleX;
                            
                            let url = barcode.rawValue;
                            if (!url.startsWith('http')) {
                                url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(barcode.rawValue);
                            }
                            
                            const linkAnnotation = pdfDoc.context.obj({
                                Type: 'Annot',
                                Subtype: 'Link',
                                Rect: [pdfX, pdfY, pdfX + scaledWidth, pdfY + scaledHeight],
                                Border: [0, 0, 2],
                                C: [0, 0.5, 1],
                                A: {
                                    Type: 'Action',
                                    S: 'URI',
                                    URI: pdfDoc.context.obj(url),
                                },
                            });
                            
                            let annots = pdfPage.node.Annots();
                            if (!annots) {
                                annots = pdfDoc.context.obj([]);
                                pdfPage.node.set(pdfDoc.context.obj('Annots'), annots);
                            }
                            annots.push(linkAnnotation);
                            
                            pdfPage.drawRectangle({
                                x: pdfX, y: pdfY, width: scaledWidth, height: scaledHeight,
                                borderColor: rgb(0, 0.5, 1),
                                borderWidth: 2,
                                opacity: 0.2,
                                color: rgb(0, 0.5, 1)
                            });
                        });
                    }
                }
                
                if (foundAny) {
                    const pdfBytes = await pdfDoc.save();
                    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
                    const blobUrl = URL.createObjectURL(blob);
                    window.open(blobUrl, '_blank');
                } else {
                    alert("No barcodes found in the PDF.");
                }
            } else if (file.type.startsWith('image/')) {
                const image = await createImageBitmap(file);
                const barcodes = await barcodeDetector.detect(image);
                
                if (barcodes.length) {
                    this.addResults(barcodes);
                    
                    const pdfDoc = await PDFDocument.create();
                    const page = pdfDoc.addPage([image.width, image.height]);
                    
                    const arrayBuffer = await file.arrayBuffer();
                    let pdfImage;
                    if (file.type === 'image/jpeg') {
                        pdfImage = await pdfDoc.embedJpg(arrayBuffer);
                    } else if (file.type === 'image/png') {
                        pdfImage = await pdfDoc.embedPng(arrayBuffer);
                    } else {
                        const canvas = document.createElement('canvas');
                        canvas.width = image.width;
                        canvas.height = image.height;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                        ctx.drawImage(image, 0, 0);
                        const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.9));
                        pdfImage = await pdfDoc.embedJpg(await blob.arrayBuffer());
                    }

                    page.drawImage(pdfImage, {
                        x: 0,
                        y: 0,
                        width: image.width,
                        height: image.height,
                    });

                    barcodes.forEach(barcode => {
                        const {x, y, width, height} = barcode.boundingBox;
                        const pdfY = image.height - y - height;
                        
                        let url = barcode.rawValue;
                        if (!url.startsWith('http')) {
                            url = 'data:text/plain;charset=utf-8,' + encodeURIComponent(barcode.rawValue);
                        }
                        
                        const linkAnnotation = pdfDoc.context.obj({
                            Type: 'Annot',
                            Subtype: 'Link',
                            Rect: [x, pdfY, x + width, pdfY + height],
                            Border: [0, 0, 2],
                            C: [0, 0.5, 1],
                            A: {
                                Type: 'Action',
                                S: 'URI',
                                URI: pdfDoc.context.obj(url),
                            },
                        });
                        
                        let annots = page.node.Annots();
                        if (!annots) {
                            annots = pdfDoc.context.obj([]);
                            page.node.set(pdfDoc.context.obj('Annots'), annots);
                        }
                        annots.push(linkAnnotation);
                        
                        page.drawRectangle({
                            x, y: pdfY, width, height,
                            borderColor: rgb(0, 0.5, 1),
                            borderWidth: 2,
                            opacity: 0.2,
                            color: rgb(0, 0.5, 1)
                        });
                    });

                    const pdfBytes = await pdfDoc.save();
                    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
                    const blobUrl = URL.createObjectURL(blob);
                    window.open(blobUrl, '_blank');
                } else {
                    alert("No barcodes found in image.");
                }
            } else {
                alert("Please open a PDF or image file.");
            }
        } catch (e) {
            console.error('Detection failed:', e);
            alert("Failed to process file: " + e.message);
        }
    }


    async scan() {
        this.scanning = true;
        let barcodeDetector;
        let useNative = typeof window.BarcodeDetector !== 'undefined';
        if (useNative) {
            const formats = await BarcodeDetector.getSupportedFormats();
            barcodeDetector = new BarcodeDetector({formats});
        } else {
            barcodeDetector = new GozxingBarcodeDetector();
            await barcodeDetector.ready;
        }
        this.stream = await navigator.mediaDevices.getUserMedia({
            video: this.getVideoQuery(),
            audio: false
        });
        console.log(this.stream);

        this.videoTrack = this.stream.getVideoTracks()[0];
        const {width, height} = this.videoTrack.getSettings();
        this.canvas.width = width;
        this.canvas.height = height;

        const trackProcessor = new MediaStreamTrackProcessor({
            track: this.videoTrack
        });
        const trackGenerator = new MediaStreamTrackGenerator({
            kind: "video"
        });
        const that = this;
        const transformer = new TransformStream({
            async transform(inputFrame, controller) {
                let outputFrame = inputFrame;
                try {
                    const image = await createImageBitmap(inputFrame);
                    const barcodes = await barcodeDetector.detect(image);
                    if (barcodes.length) {
                        that.addResults(barcodes);
                        outputFrame = await that.highlightBarcodes(image, inputFrame.timestamp, barcodes);
                        inputFrame.close();
                    }
                } catch (e) {
                    console.warn('Detection failed:', e.message);
                } finally {
                    controller.enqueue(outputFrame);
                }
            },
            flush(controller) {
                controller.terminate();
            }
        });

        this.outputStream = new MediaStream();
        this.outputStream.addTrack(trackGenerator);
        // currentProcessedStream = processedStream;
        trackProcessor.readable.pipeThrough(transformer).pipeTo(trackGenerator.writable);
        this.video.addEventListener('loadedmetadata', () => {
                this.video.play()
            }
        )
        this.video.srcObject = this.outputStream;

    }

    addResults(results) {
        this.results.push(...results.map(result => result.rawValue));
        this.results = [...new Set(this.results)];
        this.requestUpdate('results');
    }

    async highlightBarcodes(bitmap, timestamp, barcodes) {
        const ctx = this.canvas.getContext('2d');
        const floor = Math.floor;
        ctx.drawImage(bitmap, 0, 0, this.canvas.width, this.canvas.height);
        bitmap.close();
        barcodes.map(barcode => {
                const {x, y, width, height} = barcode.boundingBox;
                ctx.strokeRect(floor(x), floor(y), floor(width), floor(height));
                const text = barcode.rawValue;
                const dimensions = ctx.measureText(text);
                ctx.fillText(text, floor(x + width / 2 - dimensions.width / 2), floor(y) + height + 20);
            }
        );
        const newBitmap = await createImageBitmap(this.canvas);
        return new VideoFrame(newBitmap, {
            timestamp
        });
    }

    stop() {
        this.stream?.getVideoTracks().forEach(track => track.stop());
        this.outputStream?.getVideoTracks().forEach(track => track.stop());
        this.scanning = false;
        this.stream = null;
        this.videoTrack = null;
        try {
            this.video.stop();
        } catch (e) {

        }
    }

}

customElements.get('tc-barcode-detector') || customElements.define('tc-barcode-detector', BarcodeDetectorElement);

export class VideoTrackSettings extends LitElement {
    static properties = {
        // text: { state: true },
        track: {
            attribute: false,
            type: Object
        }
    };

    static styles = css`
      

    `;

    willUpdate(changedProperties) {
        if (changedProperties.has('track') && this.track) {
            this.settings = this.track.getSettings();
            this.capabilities = this.track.getCapabilities();
            console.log(this.settings, this.capabilities);
        }
    }

    render() {
        return this.track ? html`
            ${this.capabilities.torch ? html`<label for="torch"><input @change="${this.setTorchState}" id="torch"
                                                                       type="checkbox"/>🔦</label> ` : html``}
        ` : html``;

    }

    async setTorchState(e) {
        this.settings.torch = e.currentTarget.checked
        await this.track.applyConstraints({torch: this.settings.torch})
    }

}

customElements.get('tc-video-track-settings') || customElements.define('tc-video-track-settings', VideoTrackSettings);

export class CameraSelector extends LitElement {
    static properties = {
        // text: { state: true },
        track: {
            attribute: false,
            type: Object
        },
        devices: {
            state: true
        },
        selectedCameraId: {
            type: String,
            attribute: 'selected-camera-id'
        }
    };

    static styles = css`
      

    `;

    async firstUpdated(_changedProperties) {
        this.devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput");
    }

    render() {
        return html`
            <select @change="${this.selectVideoInput}">
                <option disabled ?selected=${!this.selectedCameraId} value> Pick One...</option>
                ${this.devices ? this.devices.map((mediaDeviceInfo) => this.renderDeviceSelector(mediaDeviceInfo)) : html``}
            </select>
        `
    }

    renderDeviceSelector(mediaDeviceInfo) {
        return html`
            <option ?selected=${this.selectedCameraId === mediaDeviceInfo.deviceId} value="${mediaDeviceInfo.deviceId}">
                🎦 ${mediaDeviceInfo.label}</span>`
    }

    selectVideoInput(changeEvent) {
        const deviceId = changeEvent.currentTarget.value;
        const mediaDeviceInfo = this.devices.find(device => device.deviceId === deviceId)
        const event = new CustomEvent('camera-selected', {
            composed: true,
            bubbles: true,
            detail: mediaDeviceInfo
        });
        this.dispatchEvent(event);

    }
}

customElements.get('tc-camera-selector') || customElements.define('tc-camera-selector', CameraSelector);
