import { css, html, LitElement, nothing } from 'lit';
import { getAllStickers, saveSticker, deleteSticker } from './sticker-store.js';
import { getMask } from '/components/u2net/u2net.js';

export class StickerManager extends LitElement {
    static properties = {
        stickers: { type: Array },
        selectedId: { type: String },
        editingSticker: { type: Object },
        processing: { type: Boolean },
        status: { type: String },
        _corners: { state: true },
        _zoom: { state: true },
        _rotation: { state: true },
        _imgNatW: { state: true },
        _imgNatH: { state: true },
        _showCorners: { state: true }
    };

    static styles = css`
        :host {
            display: block;
            --accent: #cc52ff;
            --surface: #1e1e1e;
            --surface2: #2a2a2a;
            --border: #333;
            --text: #e0e0e0;
            --text-muted: #999;
        }

        .manager-container {
            display: flex;
            flex-direction: column;
            gap: 1rem;
        }

        .sticker-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
            gap: 0.75rem;
            max-height: 300px;
            overflow-y: auto;
            padding: 0.5rem;
            border: 1px solid var(--border);
            border-radius: 8px;
            background: #111;
        }

        .sticker-item {
            aspect-ratio: 1;
            border: 2px solid transparent;
            border-radius: 6px;
            cursor: pointer;
            overflow: hidden;
            position: relative;
            background: #000;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: all 0.2s;
        }

        .sticker-item:hover {
            border-color: #555;
        }

        .sticker-item.selected {
            border-color: var(--accent);
            box-shadow: 0 0 10px var(--accent);
        }

        .sticker-item img {
            max-width: 100%;
            max-height: 100%;
            object-fit: contain;
        }

        .sticker-item .delete-btn {
            position: absolute;
            top: 2px;
            right: 2px;
            background: rgba(255, 0, 0, 0.7);
            color: white;
            border: none;
            border-radius: 50%;
            width: 18px;
            height: 18px;
            font-size: 12px;
            display: none;
            align-items: center;
            justify-content: center;
            z-index: 2;
        }

        .sticker-item:hover .delete-btn {
            display: flex;
        }

        .controls {
            display: flex;
            gap: 0.5rem;
            align-items: center;
        }

        input[type="file"] {
            display: none;
        }

        .status {
            font-size: 0.8rem;
            color: var(--text-muted);
        }

        /* Editor Dialog */
        .editor-dialog {
            position: fixed;
            inset: 0;
            z-index: 1000;
            background: rgba(0,0,0,0.9);
            display: flex;
            flex-direction: column;
        }

        .editor-header {
            display: flex;
            align-items: center;
            padding: 10px 20px;
            background: #111;
            border-bottom: 1px solid var(--border);
            gap: 1rem;
        }

        .editor-body {
            flex: 1;
            display: flex;
            overflow: hidden;
        }

        .editor-canvas {
            flex: 1;
            position: relative;
            overflow: auto;
            display: flex;
            align-items: center;
            justify-content: center;
            background: #050505;
        }

        .editor-controls {
            width: 300px;
            padding: 1rem;
            background: var(--surface);
            border-left: 1px solid var(--border);
            display: flex;
            flex-direction: column;
            gap: 1rem;
        }

        .rotated-bbox {
            position: relative;
        }

        .rotated-content {
            position: absolute;
            top: 50%;
            left: 50%;
            transform-origin: center center;
        }

        .rotated-content img {
            display: block;
            width: 100%;
            height: 100%;
            user-select: none;
            -webkit-user-drag: none;
        }

        /* Corner Quad UI */
        .corner-knob {
            position: absolute;
            z-index: 11;
            width: 16px;
            height: 16px;
            border-radius: 50%;
            border: 2px solid #111;
            cursor: grab;
            transform: translate(-50%, -50%);
            box-shadow: 0 0 6px rgba(0,0,0,0.7);
        }

        .corner-knob.tl { background: #00C9A7; }
        .corner-knob.tr { background: #4285F4; }
        .corner-knob.br { background: #ff6b6b; }
        .corner-knob.bl { background: #a78bfa; }
        .corner-knob.center { background: #fff; width: 18px; height: 18px; border: 2px solid #00C9A7; }

        .rotate-handle {
            position: absolute;
            z-index: 11;
            width: 20px;
            height: 20px;
            border-radius: 50%;
            background: #ffd54a;
            border: 2px solid #111;
            cursor: grab;
            transform: translate(-50%, -50%);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 12px;
            font-weight: bold;
            color: #000;
        }

        .processing-overlay {
            position: absolute;
            inset: 0;
            background: rgba(0,0,0,0.6);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 100;
            color: white;
            font-weight: bold;
        }
    `;

    constructor() {
        super();
        this.stickers = [];
        this.selectedId = null;
        this.editingSticker = null;
        this.processing = false;
        this.status = '';
        this._corners = [
            { x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }, { x: 10, y: 90 }
        ];
        this._zoom = 1;
        this._rotation = 0;
        this._imgNatW = 0;
        this._imgNatH = 0;
        this._showCorners = true;
        this._draggingCorner = null;
    }

    async connectedCallback() {
        super.connectedCallback();
        await this._loadStickers();
    }

    async _loadStickers() {
        this.stickers = await getAllStickers();
        if (this.stickers.length > 0 && !this.selectedId) {
            this.selectedId = this.stickers[0].id;
            this._notifySelection();
        }
    }

    _notifySelection() {
        const sticker = this.stickers.find(s => s.id === this.selectedId);
        this.dispatchEvent(new CustomEvent('sticker-change', {
            detail: { sticker },
            bubbles: true,
            composed: true
        }));
    }

    _onSelect(id) {
        this.selectedId = id;
        this._notifySelection();
    }

    async _onDelete(id, e) {
        e.stopPropagation();
        if (confirm('Delete this sticker?')) {
            await deleteSticker(id);
            await this._loadStickers();
            if (this.selectedId === id) {
                this.selectedId = this.stickers[0]?.id || null;
                this._notifySelection();
            }
        }
    }

    _onUploadClick() {
        this.shadowRoot.getElementById('file-input').click();
    }

    async _onFileChange(e) {
        const file = e.target.files[0];
        if (!file) return;

        this.processing = true;
        this.status = 'Reading image...';
        
        const reader = new FileReader();
        reader.onload = async (event) => {
            const dataUrl = event.target.result;
            const sticker = await saveSticker({
                name: file.name,
                dataUrl,
                originalUrl: dataUrl
            });
            await this._loadStickers();
            this.selectedId = sticker.id;
            this._notifySelection();
            this.processing = false;
            this.status = '';
            
            // Auto open editor for new upload
            this._openEditor(sticker);
        };
        reader.readAsDataURL(file);
    }

    _openEditor(sticker) {
        this.editingSticker = sticker;
        this._rotation = sticker.rotation || 0;
        this._zoom = 1;
        this._corners = sticker.corners || [
            { x: 5, y: 5 }, { x: 95, y: 5 }, { x: 95, y: 95 }, { x: 5, y: 95 }
        ];
        this.status = '';
    }

    _closeEditor() {
        this.editingSticker = null;
    }

    async _onEditorImgLoad(e) {
        const img = e.currentTarget;
        this._imgNatW = img.naturalWidth;
        this._imgNatH = img.naturalHeight;
        this._zoom = this._computeFitZoom();
    }

    _computeFitZoom() {
        const container = this.shadowRoot.querySelector('.editor-canvas');
        if (!container || !this._imgNatW) return 1;
        const cw = container.clientWidth - 40;
        const ch = container.clientHeight - 40;
        const scale = Math.min(cw / this._imgNatW, ch / this._imgNatH);
        return Math.min(1.5, scale);
    }

    _rotatedBbox(w, h, deg) {
        const rad = deg * Math.PI / 180;
        const cos = Math.abs(Math.cos(rad));
        const sin = Math.abs(Math.sin(rad));
        return {
            bboxW: w * cos + h * sin,
            bboxH: w * sin + h * cos
        };
    }

    /* Corner Dragging Logic (Simplified from doc-organizer) */
    _onCornerDown(index, e) {
        e.preventDefault();
        this._draggingCorner = index;
        this._dragStart = {
            corners: this._corners.map(p => ({ ...p })),
            mouse: this._screenToLocalPct(e.clientX, e.clientY)
        };
        const move = (ev) => this._onCornerDrag(ev);
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
            this._draggingCorner = null;
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    }

    _onCornerDrag(e) {
        if (this._draggingCorner === null || !this._dragStart) return;
        const m = this._screenToLocalPct(e.clientX, e.clientY);
        if (!m) return;

        const i = this._draggingCorner;
        const dx = m.x - this._dragStart.mouse.x;
        const dy = m.y - this._dragStart.mouse.y;
        
        const c = this._dragStart.corners.map(p => ({ ...p }));
        c[i].x += dx;
        c[i].y += dy;

        this._corners = c.map(p => ({
            x: Math.max(0, Math.min(100, Math.round(p.x * 10) / 10)),
            y: Math.max(0, Math.min(100, Math.round(p.y * 10) / 10))
        }));
    }

    _onCenterDown(e) {
        e.preventDefault();
        const startCorners = this._corners.map(p => ({ ...p }));
        const startMouse = this._screenToLocalPct(e.clientX, e.clientY);
        if (!startMouse) return;

        const move = (ev) => {
            const m = this._screenToLocalPct(ev.clientX, ev.clientY);
            if (!m) return;
            const dx = m.x - startMouse.x;
            const dy = m.y - startMouse.y;
            this._corners = startCorners.map(p => ({
                x: Math.max(0, Math.min(100, Math.round((p.x + dx) * 10) / 10)),
                y: Math.max(0, Math.min(100, Math.round((p.y + dy) * 10) / 10))
            }));
        };
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    }

    _onRotateDown(e) {
        e.preventDefault();
        const startCorners = this._corners.map(p => ({ ...p }));
        const cx = (startCorners[0].x + startCorners[1].x + startCorners[2].x + startCorners[3].x) / 4;
        const cy = (startCorners[0].y + startCorners[1].y + startCorners[2].y + startCorners[3].y) / 4;
        const startMouse = this._screenToLocalPct(e.clientX, e.clientY);
        if (!startMouse) return;
        const startAngle = Math.atan2(startMouse.y - cy, startMouse.x - cx);

        const move = (ev) => {
            const m = this._screenToLocalPct(ev.clientX, ev.clientY);
            if (!m) return;
            const ang = Math.atan2(m.y - cy, m.x - cx);
            const delta = ang - startAngle;
            const cos = Math.cos(delta), sin = Math.sin(delta);
            this._corners = startCorners.map(p => {
                const dx = p.x - cx;
                const dy = p.y - cy;
                return {
                    x: Math.round((cos * dx - sin * dy + cx) * 10) / 10,
                    y: Math.round((sin * dx + cos * dy + cy) * 10) / 10
                };
            });
        };
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    }

    _screenToLocalPct(clientX, clientY) {
        const content = this.shadowRoot.querySelector('.rotated-content');
        if (!content) return null;
        const rect = content.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dxS = clientX - cx;
        const dyS = clientY - cy;
        const a = this._rotation * Math.PI / 180;
        const cos = Math.cos(a), sin = Math.sin(a);
        const localX = cos * dxS + sin * dyS;
        const localY = -sin * dxS + cos * dyS;
        const imgW = this._imgNatW * this._zoom;
        const imgH = this._imgNatH * this._zoom;
        return {
            x: (localX / imgW) * 100 + 50,
            y: (localY / imgH) * 100 + 50
        };
    }

    async _applyCrop() {
        this.processing = true;
        this.status = 'Cropping...';
        
        try {
            const img = new Image();
            img.src = this.editingSticker.originalUrl;
            await new Promise(r => img.onload = r);

            const c = this._corners;
            const sx = Math.round(Math.min(c[0].x, c[3].x) / 100 * img.width);
            const sy = Math.round(Math.min(c[0].y, c[1].y) / 100 * img.height);
            const ex = Math.round(Math.max(c[1].x, c[2].x) / 100 * img.width);
            const ey = Math.round(Math.max(c[2].y, c[3].y) / 100 * img.height);
            const sw = Math.max(10, ex - sx);
            const sh = Math.max(10, ey - sy);

            const canvas = document.createElement('canvas');
            canvas.width = sw;
            canvas.height = sh;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

            const dataUrl = canvas.toDataURL('image/png');
            this.editingSticker.dataUrl = dataUrl;
            this.editingSticker.corners = c;
            await saveSticker(this.editingSticker);
            await this._loadStickers();
            this._notifySelection();
            this.status = 'Cropped!';
        } catch (e) {
            console.error(e);
            this.status = 'Error cropping';
        } finally {
            this.processing = false;
        }
    }

    async _removeBg() {
        this.processing = true;
        this.status = 'AI Background Removal...';
        try {
            const img = new Image();
            img.src = this.editingSticker.dataUrl;
            await new Promise(r => img.onload = r);
            
            const maskInfo = await getMask(img);
            const { data, width, height } = maskInfo;
            
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = img.naturalWidth;
            tempCanvas.height = img.naturalHeight;
            const tCtx = tempCanvas.getContext('2d');
            tCtx.drawImage(img, 0, 0);
            
            const imgData = tCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
            
            const maskCanvas = document.createElement('canvas');
            maskCanvas.width = width;
            maskCanvas.height = height;
            const mCtx = maskCanvas.getContext('2d');
            const mData = new ImageData(data, width, height);
            mCtx.putImageData(mData, 0, 0);
            
            const finalMaskCanvas = document.createElement('canvas');
            finalMaskCanvas.width = img.naturalWidth;
            finalMaskCanvas.height = img.naturalHeight;
            const fmCtx = finalMaskCanvas.getContext('2d');
            fmCtx.drawImage(maskCanvas, 0, 0, width, height, 0, 0, img.naturalWidth, img.naturalHeight);
            
            const finalMaskData = fmCtx.getImageData(0, 0, img.naturalWidth, img.naturalHeight);
            
            for (let i = 0; i < imgData.data.length; i += 4) {
                imgData.data[i + 3] = finalMaskData.data[i]; 
            }
            
            tCtx.putImageData(imgData, 0, 0);
            const dataUrl = tempCanvas.toDataURL('image/png');
            
            this.editingSticker.dataUrl = dataUrl;
            await saveSticker(this.editingSticker);
            await this._loadStickers();
            this._notifySelection();
            this.status = 'Background removed!';
        } catch (e) {
            console.error(e);
            this.status = 'AI Error';
        } finally {
            this.processing = false;
        }
    }

    _resetSticker() {
        this.editingSticker.dataUrl = this.editingSticker.originalUrl;
        this._corners = [{ x: 5, y: 5 }, { x: 95, y: 5 }, { x: 95, y: 95 }, { x: 5, y: 95 }];
        this.status = 'Reset to original';
    }

    render() {
        return html`
            <div class="manager-container">
                <div class="controls">
                    <tc-button variant="primary" @click=${this._onUploadClick}>+ Add Sticker</tc-button>
                    <input type="file" id="file-input" accept="image/*" @change=${this._onFileChange}>
                    <span class="status">${this.status}</span>
                </div>

                <div class="sticker-grid">
                    ${this.stickers.map(s => html`
                        <div class="sticker-item ${this.selectedId === s.id ? 'selected' : ''}" @click=${() => this._onSelect(s.id)}>
                            <img src="${s.dataUrl}">
                            <button class="delete-btn" @click=${(e) => this._onDelete(s.id, e)}>×</button>
                            ${this.selectedId === s.id ? html`
                                <div style="position:absolute;bottom:2px;right:2px;">
                                    <tc-button variant="icon" style="width:20px;height:20px;font-size:10px" @click=${() => this._openEditor(s)}>✎</tc-button>
                                </div>
                            ` : ''}
                        </div>
                    `)}
                </div>

                ${this.editingSticker ? this._renderEditor() : ''}
            </div>
        `;
    }

    _renderEditor() {
        const s = this.editingSticker;
        const c = this._corners;
        const zoomedW = this._imgNatW * this._zoom;
        const zoomedH = this._imgNatH * this._zoom;
        const { bboxW, bboxH } = this._rotatedBbox(zoomedW, zoomedH, this._rotation);

        return html`
            <div class="editor-dialog">
                <div class="editor-header">
                    <span style="flex:1">Edit Sticker: ${s.name}</span>
                    <tc-button variant="secondary" @click=${this._closeEditor}>Close</tc-button>
                </div>
                <div class="editor-body">
                    <div class="editor-canvas">
                        <div class="rotated-bbox" style="width:${bboxW}px;height:${bboxH}px">
                            <div class="rotated-content"
                                 style="width:${zoomedW}px;height:${zoomedH}px;
                                        transform:translate(-50%,-50%) rotate(${this._rotation}deg);">
                                <img src="${s.originalUrl}" @load=${this._onEditorImgLoad}>
                                
                                <svg viewBox="0 0 100 100" preserveAspectRatio="none"
                                     style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:10;overflow:visible">
                                    <polygon points="${c.map(p => `${p.x},${p.y}`).join(' ')}"
                                             fill="rgba(204, 82, 255, 0.1)" stroke="var(--accent)" stroke-width="0.5"
                                             stroke-dasharray="2 1"/>
                                </svg>

                                ${c.map((p, i) => html`
                                    <div class="corner-knob ${['tl', 'tr', 'br', 'bl'][i]}"
                                         style="left:${p.x}%;top:${p.y}%"
                                         @mousedown=${e => this._onCornerDown(i, e)}></div>
                                `)}
                                <div class="corner-knob center"
                                     style="left:${(c[0].x + c[1].x + c[2].x + c[3].x) / 4}%;top:${(c[0].y + c[1].y + c[2].y + c[3].y) / 4}%"
                                     @mousedown=${this._onCenterDown}></div>

                                ${(() => {
                                    const topMidX = (c[0].x + c[1].x) / 2;
                                    const topMidY = (c[0].y + c[1].y) / 2;
                                    const tvx = c[1].x - c[0].x;
                                    const tvy = c[1].y - c[0].y;
                                    const tlen = Math.hypot(tvx, tvy) || 1;
                                    const nx = tvy / tlen;
                                    const ny = -tvx / tlen;
                                    const rx = topMidX + nx * 10;
                                    const ry = topMidY + ny * 10;
                                    return html`
                                        <div class="rotate-handle"
                                             style="left:${rx}%;top:${ry}%"
                                             @mousedown=${this._onRotateDown}>↻</div>
                                    `;
                                })()}
                            </div>
                        </div>
                        ${this.processing ? html`<div class="processing-overlay">${this.status}</div>` : ''}
                    </div>
                    <div class="editor-controls">
                        <h4>Tools</h4>
                        <tc-button variant="primary" @click=${this._applyCrop} ?disabled=${this.processing}>Apply Crop</tc-button>
                        <tc-button variant="secondary" @click=${this._removeBg} ?disabled=${this.processing}>AI Remove Background</tc-button>
                        <tc-button variant="secondary" @click=${this._resetSticker} ?disabled=${this.processing}>Reset to Original</tc-button>
                        
                        <div style="margin-top:auto; font-size: 0.8rem; color: var(--text-muted);">
                            Drag corners to define crop area. AI removal works best after cropping.
                        </div>
                    </div>
                </div>
            </div>
        `;
    }
}

if (!customElements.get('tc-sticker-manager')) {
    customElements.define('tc-sticker-manager', StickerManager);
}
