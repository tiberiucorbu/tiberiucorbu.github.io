/**
 * Template Editor — the main expiry scanner UI.
 *
 * Upload image/PDF → OCR → show document with word bounding boxes.
 * User clicks word groups to assign field types (expiry date, issuer, etc.)
 * and date formats. Saves as a reusable template with embedding.
 *
 * When a saved template is selected, highlights matched field zones
 * on the document preview and extracts dates from stored positions.
 */

import {css, html, LitElement} from 'lit';
import {saveTemplate, getAllTemplates, deleteTemplate, matchTemplate, rejectMatch, addHistoryEntry, getAllHistory, deleteHistoryEntry} from './template-store.js';
import {extractDateAtPosition} from './date-parser.js';
import {generateIcs, downloadIcs} from './ics-generator.js';
import {onModelStatus} from '/components/embedding-search/embedding-search.js';
import {ensureOcrEngine, recognize as ocrRecognize, onOcrStatus, destroyEngine} from './ocr-engine.js';
import {brain, loadModel, onBrainStatus, getSavedModelId, MODEL_PRESETS} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';
import '../pdf-adjust/pdf-adjust.js';
import {cropDocument} from '/components/u2net/u2net.js';

const BUILTIN_FIELD_TYPES = [
    {value: 'expiry_date', label: 'Expiry Date', color: '#ff6b6b'},
    {value: 'issue_date', label: 'Issue Date', color: '#4285F4'},
    {value: 'send_date', label: 'Send Date', color: '#ffa726'},
    {value: 'issuer', label: 'Issuer', color: '#6f42c1'},
    {value: 'issuer_contact', label: 'Issuer Contact', color: '#9c27b0'},
    {value: 'issuer_address', label: 'Issuer Address', color: '#7b1fa2'},
    {value: 'recipient', label: 'Recipient', color: '#26a69a'},
    {value: 'recipient_contact', label: 'Recipient Contact', color: '#00897b'},
    {value: 'recipient_address', label: 'Recipient Address', color: '#00695c'},
    {value: 'amount', label: 'Amount', color: '#e6c619'},
    {value: 'serial', label: 'ID/Serial', color: '#78909c'},
    {value: 'title', label: 'Title', color: '#00C9A7'},
];

// Rotating palette for custom field colors
const CUSTOM_COLORS = ['#e91e63', '#9c27b0', '#3f51b5', '#009688', '#8bc34a', '#ff5722', '#795548', '#607d8b'];

const DATE_FORMATS = [
    'DD.MM.YYYY', 'DD/MM/YYYY', 'DD-MM-YYYY',
    'DD.MM.YY', 'DD/MM/YY', 'DD-MM-YY',
    'YYYY-MM-DD', 'YYYY.MM.DD',
    'DD MMM YYYY', 'MMM YYYY', 'MM/YYYY',
    'DD MM YY', 'DDMMYY', 'DDMMYYYY',
];

const DEFAULT_ACTIONS = ['Expires', 'Pay by', 'Respond by', 'Renew by', 'Submit by'];

/** Month name → month number (1-12). Supports EN, DE, FR, RO abbreviations and full names. */
const MONTH_MAP = Object.fromEntries([
    // English
    ['JAN',1],['FEB',2],['MAR',3],['APR',4],['MAY',5],['JUN',6],['JUL',7],['AUG',8],['SEP',9],['OCT',10],['NOV',11],['DEC',12],
    ['JANUARY',1],['FEBRUARY',2],['MARCH',3],['APRIL',4],['JUNE',6],['JULY',7],['AUGUST',8],['SEPTEMBER',9],['OCTOBER',10],['NOVEMBER',11],['DECEMBER',12],
    // French
    ['JANV',1],['FÉVR',2],['FEV',2],['MARS',3],['AVR',4],['MAI',5],['JUIN',6],['JUIL',7],['AOÛT',8],['AOUT',8],['SEPT',9],['DÉCE',12],['DECE',12],
    // German
    ['MÄR',3],['MRZ',3],['OKT',10],['DEZ',12],['MÄRZ',3],['OKTOBER',10],['DEZEMBER',12],
    // Romanian
    ['IAN',1],['FEBR',2],['MART',3],['APR',4],['IUNIE',6],['IULIE',7],['AUG',8],['NOI',11],
    ['IANUARIE',1],['FEBRUARIE',2],['MARTIE',3],['APRILIE',4],['AUGUST',8],['SEPTEMBRIE',9],['OCTOMBRIE',10],['NOIEMBRIE',11],['DECEMBRIE',12],
]);

/** Date format tokens available for the format dropdown */
const DATE_FORMAT_TOKENS = [
    'DD.MM.YYYY', 'DD/MM/YYYY', 'DD-MM-YYYY',
    'DD.MM.YY', 'DD/MM/YY', 'DD-MM-YY',
    'YYYY-MM-DD', 'DD MMM YYYY', 'MMM YYYY',
    'DD', 'MM', 'YY', 'YYYY', 'MMM',
];

// PaddleOCR v5 handles all languages with a single model — no language selector needed

function fieldColor(type, customFields) {
    return BUILTIN_FIELD_TYPES.find(f => f.value === type)?.color
        || customFields?.find(f => f.value === type)?.color
        || '#888';
}

function fmtDate(d, incomplete) {
    const pad = n => String(n).padStart(2, '0');
    if (incomplete) return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export class TemplateEditor extends LitElement {
    static get styles() {
        return css`
            :host { display: block; font-family: system-ui, sans-serif; max-width: 900px; margin: 0 auto; padding-bottom: 180px; }

            /* Template selector */
            .template-selector {
                display: flex; flex-wrap: wrap; gap: 6px;
                margin-bottom: 12px; padding: 8px 0;
                border-bottom: 1px solid #333;
                align-items: center;
            }
            .template-selector-label { font-size: 0.8em; color: #888; margin-right: 4px; }
            .template-chip {
                padding: 4px 10px; border-radius: 12px;
                background: #222; border: 1px solid #444;
                font-size: 0.8em; color: #ccc; cursor: pointer;
                display: flex; align-items: center; gap: 6px;
            }
            .template-chip:hover { border-color: #00C9A7; }
            .template-chip.active { border-color: #00C9A7; background: rgba(0,201,167,0.15); color: #fff; }
            .template-chip.matched { border-color: #a78bfa; background: rgba(111,66,193,0.15); }
            .template-chip .delete-btn {
                background: none; border: none; color: #ff6b6b;
                cursor: pointer; padding: 0 2px; font-size: 1em; line-height: 1;
            }

            /* Upload area */
            .upload-area {
                border: 2px dashed #444; border-radius: 8px;
                padding: 20px; text-align: center;
                cursor: pointer; color: #888; margin-bottom: 12px;
            }
            .upload-area:hover { border-color: #00C9A7; color: #aaa; }
            .upload-row { display: flex; gap: 8px; align-items: center; margin-bottom: 12px; flex-wrap: wrap; }

            /* Document viewer with word overlays */
            .doc-container { position: relative; display: inline-block; max-width: 100%; }
            .doc-container img {
                display: block; max-width: 100%; height: auto;
                border: 1px solid #333; border-radius: 4px;
            }
            .word-overlay {
                position: absolute;
                border: 1px dashed rgba(56, 189, 248, 0.55);
                background: rgba(56, 189, 248, 0.08);
                cursor: pointer;
                transition: background 0.12s, border-color 0.12s, box-shadow 0.12s;
                font-size: 0;
                box-sizing: border-box;
                border-radius: 2px;
            }
            .word-overlay:hover {
                background: rgba(0, 201, 167, 0.22);
                border: 1.5px solid #00C9A7;
            }
            .word-overlay.in-selection {
                background: rgba(0, 201, 167, 0.34) !important;
                border: 2.5px solid #00C9A7 !important;
                box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.65), 0 0 10px rgba(0, 201, 167, 0.9);
                z-index: 10;
            }
            .word-overlay.in-selection::after {
                content: '✓';
                position: absolute;
                top: -9px;
                right: -9px;
                width: 16px;
                height: 16px;
                border-radius: 50%;
                background: #00C9A7;
                color: #000;
                font-size: 11px;
                font-weight: 800;
                line-height: 16px;
                text-align: center;
                box-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
                pointer-events: none;
            }
            .word-overlay.assigned {
                border-style: solid;
                border-width: 2px;
            }

            /* Fullscreen Adjust dialog */
            .adjust-dialog {
                position: fixed;
                inset: 0;
                z-index: 2000;
                background: rgba(0, 0, 0, 0.85);
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 12px;
                box-sizing: border-box;
            }
            .adjust-shell {
                width: min(1100px, 100%);
                height: min(92vh, 900px);
                background: #0f172a;
                border: 1px solid #334155;
                border-radius: 10px;
                overflow: hidden;
                display: flex;
                flex-direction: column;
            }
            .adjust-shell tc-pdf-adjust {
                flex: 1;
                min-height: 0;
                display: block;
                height: 100%;
            }

            /* Page nav */
            .page-nav {
                display: flex; gap: 4px; margin-bottom: 8px; flex-wrap: wrap;
            }
            .page-thumb {
                width: 48px; height: 64px; object-fit: cover;
                border: 2px solid #333; border-radius: 4px; cursor: pointer;
            }
            .page-thumb.active { border-color: #00C9A7; }

            /* Field assignment panel */
            .field-panel {
                margin-top: 12px; padding: 12px;
                border: 1px solid #333; border-radius: 6px;
            }
            .field-panel h3 { margin: 0 0 8px; font-size: 0.95em; }
            .field-btn-row { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
            .field-btn {
                padding: 6px 12px; border: 2px solid; border-radius: 6px;
                cursor: pointer; font-size: 0.85em; background: transparent;
            }
            .field-btn:hover { filter: brightness(1.2); }

            /* Assigned / extracted fields summary */
            .fields-summary { margin-top: 12px; }
            .fields-summary h3 { font-size: 0.95em; margin: 0 0 6px; }
            .field-item {
                display: flex; align-items: center; gap: 8px;
                padding: 6px 0; border-bottom: 1px solid #222;
                font-size: 0.85em;
            }
            .field-item:last-child { border-bottom: none; }
            .field-dot {
                width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0;
            }
            .field-item .remove-btn {
                background: none; border: none; color: #ff6b6b;
                cursor: pointer; padding: 2px 6px; font-size: 0.9em;
                margin-left: auto;
            }

            /* (group-actions removed — no more split/merge) */

            /* Save section */
            .save-section {
                margin-top: 16px; padding: 12px;
                border: 1px solid #333; border-radius: 6px;
                display: flex; gap: 10px; align-items: center; flex-wrap: wrap;
            }

            /* Actions (ICS, Google Calendar) */
            .actions-section {
                margin-top: 12px; padding: 12px;
                border: 1px solid #333; border-radius: 6px;
            }
            .actions-section h3 { font-size: 0.95em; margin: 0 0 8px; }
            .actions-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
            .extracted-date {
                font-size: 1.1em; font-weight: 600; margin-bottom: 8px;
            }
            .extracted-date.past { color: #ff6b6b; }
            .config-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
            .config-row label { min-width: 80px; font-size: 0.85em; color: #ccc; }

            /* Match banner */
            .match-banner {
                padding: 10px;
                border: 2px solid #6f42c1;
                border-radius: 6px;
                background: rgba(111, 66, 193, 0.1);
                margin-bottom: 12px;
            }
            .match-banner .match-info { font-weight: 600; font-size: 0.95em; color: #a78bfa; }
            .match-banner .match-meta { font-size: 0.8em; color: #888; margin-top: 2px; }
            .match-actions { display: flex; gap: 8px; margin-top: 8px; }
            .btn-reject { background: #dc3545; color: white; font-size: 0.85em; padding: 6px 14px; }

            button {
                padding: 8px 16px; border: none; border-radius: 6px;
                cursor: pointer; font-size: 0.9em;
            }
            .btn-primary { background: #00C9A7; color: #000; font-weight: 600; }
            .btn-primary:hover { background: #00b396; }
            .btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }
            .btn-update { background: #ffa726; color: #000; font-weight: 600; }
            .btn-update:hover { background: #ff9800; }
            .btn-update:disabled { opacity: 0.4; cursor: not-allowed; }
            .btn-secondary { background: #333; color: #eee; }
            .btn-secondary:hover { background: #444; }
            .btn-danger { background: #dc3545; color: white; font-size: 0.8em; padding: 4px 10px; }
            .btn-download { background: #007BFF; color: white; }
            .btn-download:hover { background: #0056b3; }
            .btn-gcal { background: #4285F4; color: white; }
            .btn-gcal:hover { background: #3367D6; }
            select {
                padding: 6px 10px; border-radius: 4px;
                border: 1px solid #555; background: #222; color: #eee; font-size: 0.85em;
            }
            input[type="text"] {
                padding: 6px 10px; border-radius: 4px;
                border: 1px solid #555; background: #222; color: #eee; font-size: 0.85em;
                flex: 1; min-width: 120px;
            }
            .status { font-size: 0.8em; color: #888; min-height: 1.2em; margin-top: 4px; }
            progress { width: 100%; height: 6px; margin-top: 8px; border-radius: 3px; }
            .hint { font-size: 0.78em; color: #666; margin: 4px 0; }

            /* Re-OCR */
            .reocr-rect {
                position: absolute; border: 2px dashed #ffa726;
                background: rgba(255, 167, 38, 0.1);
                pointer-events: none; box-sizing: border-box;
            }
            .doc-container.reocr-mode { cursor: crosshair; }
            .doc-container.reocr-mode .word-overlay { pointer-events: none; }
            .btn-reocr { background: #ffa726; color: #000; font-size: 0.8em; padding: 6px 12px; }
            .btn-reocr:hover { background: #ff9800; }
            .btn-reocr.active { outline: 2px solid #fff; }

            /* Extraction preview & range sliders */
            .extraction-preview {
                background: #1a1a1a; border-radius: 4px;
                padding: 8px; margin: 6px 0;
            }
            .char-display {
                display: flex; flex-wrap: wrap; gap: 1px;
                font-family: monospace; font-size: 0.95em; line-height: 1;
                margin-bottom: 6px; user-select: none;
            }
            .char-box {
                min-width: 1.1em; height: 1.5em;
                display: inline-flex; align-items: center; justify-content: center;
                border-radius: 2px; background: #2a2a2a; color: #777;
                transition: background 0.1s, color 0.1s;
            }
            .char-box.in-range { background: rgba(0,201,167,0.35); color: #fff; }
            .range-row {
                display: flex; align-items: center; gap: 6px;
                margin: 3px 0; font-size: 0.82em; color: #999;
            }
            .range-row label { min-width: 32px; }
            .range-row input[type="range"] { flex: 1; accent-color: #00C9A7; height: 18px; }
            .range-row .range-val {
                min-width: 24px; text-align: right;
                font-family: monospace; color: #00C9A7; font-size: 0.9em;
            }
            .extracted-value {
                margin-top: 4px; padding: 4px 8px;
                border-left: 3px solid #00C9A7;
                font-size: 0.88em; color: #aaa;
            }
            .extracted-value strong { color: #00C9A7; }
            .preview-crop {
                position: relative; overflow: hidden;
                border-radius: 4px; border: 1px solid #333;
                margin-bottom: 6px; background: #000;
            }
            .preview-crop img { display: block; }

            /* Sticky bottom pane */
            .sticky-pane {
                position: sticky; bottom: 0;
                background: #111; border-top: 2px solid #00C9A7;
                padding: 10px; z-index: 20;
                box-shadow: 0 -4px 20px rgba(0,0,0,0.6);
                border-radius: 8px 8px 0 0;
                max-height: 50vh; overflow-y: auto;
            }
            .sticky-pane .save-section { margin-top: 8px; }

            /* History */
            .history-section { margin-top: 16px; }
            .history-section h3 { font-size: 0.95em; margin: 0 0 8px; }
            .history-item {
                display: flex; align-items: center; gap: 8px;
                padding: 8px; border: 1px solid #333; border-radius: 6px;
                margin-bottom: 6px; font-size: 0.82em;
            }
            .history-item .hi-summary { flex: 1; font-weight: 500; }
            .history-item .hi-meta { color: #888; font-size: 0.85em; }
            .history-item .hi-date { color: #ff6b6b; font-weight: 600; min-width: 80px; }
            .history-item button { padding: 3px 8px; font-size: 0.8em; }
            .hi-via {
                display: inline-block; padding: 1px 5px; border-radius: 3px;
                font-size: 0.75em; background: #333; color: #aaa;
            }

            details { margin-top: 1em; font-size: 0.8em; }
            details pre {
                white-space: pre-wrap; word-break: break-word;
                background: #1a1a1a; padding: 8px; border-radius: 4px;
                max-height: 200px; overflow-y: auto;
            }
        `;
    }

    static properties = {
        _pages: {state: true},
        _activePageIndex: {state: true},
        _words: {state: true},
        _wordGroups: {state: true},
        _selectedGroupIds: {state: true},
        _templateName: {state: true},
        _templateAction: {state: true},
        _reminderDays: {state: true},
        _reminderDirection: {state: true},
        _templates: {state: true},
        _editingTemplateId: {state: true},
        _appliedTemplate: {state: true},   // template applied to current doc
        _extractedFields: {state: true},   // fields extracted by applying template
        _autoMatch: {state: true},         // auto-matched template result
        _status: {state: true},
        _processing: {state: true},
        _ocrProgress: {state: true},
        _ocrText: {state: true},
        _imgScale: {state: true},
        _manualDate: {state: true},
        _reOcrMode: {state: true},
        _reOcrRect: {state: true},
        _history: {state: true},
        _sliceStart: {state: true},
        _sliceEnd: {state: true},
        _customFields: {state: true},       // [{value, label, color}] user-defined field types
        _newCustomName: {state: true},
        _assignedRanges: {state: true},    // [{start, end, type, color, label}] ranges assigned from current selection
        _brainModelId: {state: true},
        _brainBusy: {state: true},
        _brainVisual: {state: true},
        _brainReady: {state: true},
        _adjustOpen: {state: true},
        _adjustFile: {state: true},
    };

    constructor() {
        super();
        this._pages = [];
        this._activePageIndex = 0;
        this._words = [];
        this._wordGroups = [];
        this._selectedGroupIds = new Set();
        this._templateName = '';
        this._templateAction = 'Expires';
        this._reminderDays = 30;
        this._reminderDirection = 'before';
        this._templates = [];
        this._editingTemplateId = null;
        this._appliedTemplate = null;
        this._extractedFields = [];
        this._autoMatch = null;
        this._status = '';
        this._processing = false;
        this._ocrProgress = 0;
        this._ocrText = '';
        this._imgScale = 1;
        this._manualDate = '';
        this._reOcrMode = false;
        this._reOcrRect = null;
        this._dragStart = null;
        this._history = [];
        this._resizeObs = null;
        this._sliceStart = 0;
        this._sliceEnd = 0;
        this._customFields = JSON.parse(localStorage.getItem('expiry-scanner-custom-fields') || '[]');
        this._newCustomName = '';
        this._assignedRanges = [];  // ranges assigned from current selection
        this._brainModelId = null;
        this._brainBusy = false;
        this._brainVisual = false;
        this._brainReady = false;
        this._adjustOpen = false;
        this._adjustFile = null;
        this._sourceFile = null;
    }

    async _openAdjust() {
        const page = this._pages[this._activePageIndex];
        if (!page) return;
        let file = this._sourceFile;
        if (!file || !(file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf'))) {
            // Use current page image (e.g. after auto-crop or image upload)
            try {
                const resp = await fetch(page.url);
                const blob = await resp.blob();
                const name = this._sourceFile?.name || `page-${this._activePageIndex + 1}.png`;
                file = new File([blob], name, { type: blob.type || 'image/png', lastModified: Date.now() });
            } catch (err) {
                this._status = `Adjust error: ${err.message}`;
                return;
            }
        }
        this._adjustFile = file;
        this._adjustOpen = true;
    }

    _closeAdjust() {
        this._adjustOpen = false;
        this._adjustFile = null;
    }

    async _onAdjustSave(e) {
        const outFile = e.detail?.file;
        this._closeAdjust();
        if (!outFile) return;
        this._sourceFile = outFile;
        if (outFile.type === 'application/pdf' || outFile.name?.toLowerCase().endsWith('.pdf')) {
            await this._processPdf(outFile);
        } else {
            await this._processImage(outFile);
        }
        this._status = 'Adjusted document & re-ran OCR';
    }

    async _autoCrop() {
        if (!this._pages.length) return;
        this._processing = true;
        this._status = 'Auto-cropping...';
        try {
            const page = this._pages[this._activePageIndex];
            const img = new Image();
            img.src = page.url;
            await new Promise(r => img.onload = r);
            
            const croppedCanvas = await cropDocument(img);
            if (croppedCanvas === img) {
                this._status = 'No document detected for cropping';
                return;
            }
            
            const croppedUrl = croppedCanvas.toDataURL('image/png');
            const blob = await (await fetch(croppedUrl)).blob();
            
            // Replace the page with cropped version and re-OCR
            this._status = 'Re-running OCR on cropped image...';
            const {words, width, height} = await this._runOcr(blob, this._activePageIndex);
            
            this._pages[this._activePageIndex] = {
                ...page,
                url: croppedUrl,
                width,
                height,
                words
            };
            this._pages = [...this._pages];
            this._status = 'Auto-crop complete';
            this._onPageChange();
        } catch (err) {
            console.error(err);
            this._status = `Crop error: ${err.message}`;
        } finally {
            this._processing = false;
        }
    }

    async _extractViaBrain() {
        if (!this._brainModelId) { this._status = 'Pick a brain model first'; return; }
        if (!this._pages.length) { this._status = 'Upload a document first'; return; }

        this._brainBusy = true;
        this._status = 'Brain is thinking...';

        try {
            if (!this._brainReady) {
                this._status = 'Initializing brain...';
                await loadModel(this._brainModelId);
                this._brainReady = true;
            }

            const page = this._pages[this._activePageIndex];
            const ocrText = (this._words || [])
                .filter(w => (w.pageIndex ?? 0) === this._activePageIndex)
                .map(w => w.text)
                .join(' ') || this._ocrText || '';
            const prompt = `Extract document info in JSON format.
Fields: issuer, expiry_date, total, amount, title.
Use YYYY-MM-DD for dates if possible.
Document text:
${ocrText.slice(0, 1500)}`;

            let response;
            if (this._brainVisual && page?.url) {
                const imgBlob = await (await fetch(page.url)).blob();
                response = await brain(imgBlob, this._brainModelId, { prompt });
            } else {
                response = await brain(prompt, this._brainModelId, {});
            }

            console.log('[Brain Response]', response);
            const jsonMatch = String(response || '').match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                const data = JSON.parse(jsonMatch[0]);
                this._status = 'Brain extracted info!';
                if (data.issuer) this._templateName = data.issuer;
                if (data.expiry_date) this._manualDate = data.expiry_date;
            } else {
                this._status = 'Brain replied, but no JSON found.';
            }

        } catch (err) {
            console.error(err);
            this._status = `Brain error: ${err.message}`;
        } finally {
            this._brainBusy = false;
        }
    }

    async _restoreBrainSelection() {
        try {
            const saved = await getSavedModelId();
            if (!saved || this._brainModelId) return;
            const preset = Object.values(MODEL_PRESETS).find(p => p.id === saved);
            this._brainModelId = saved;
            this._brainVisual = Boolean(preset?.visual);
        } catch (err) {
            console.warn('Could not restore brain model selection:', err);
        }
    }

    _onBrainModelChange(e) {
        const nextId = e.detail?.modelId || null;
        if (nextId !== this._brainModelId) this._brainReady = false;
        this._brainModelId = nextId;
        this._brainVisual = Boolean(e.detail?.visual);
    }

    async _onLoadModel(e) {
        const modelId = e.detail?.modelId || this._brainModelId;
        if (!modelId) {
            this._status = 'Pick a brain model first';
            return;
        }
        this._brainModelId = modelId;
        this._brainBusy = true;
        this._brainReady = false;
        this._status = 'Initializing brain...';
        try {
            await loadModel(modelId);
            const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
            if (preset?.remote || preset?.builtin) {
                await brain('Reply with OK', modelId, { max_new_tokens: 16 });
            }
            this._brainReady = true;
            this._status = '✅ Brain ready';
        } catch (err) {
            console.error(err);
            this._brainReady = false;
            this._status = `Brain error: ${err.message}`;
        } finally {
            this._brainBusy = false;
        }
    }

    /** All field types: builtins + user-defined custom fields */
    get _allFieldTypes() {
        return [...BUILTIN_FIELD_TYPES, ...this._customFields];
    }

    _addCustomField() {
        const name = this._newCustomName.trim();
        if (!name) return;
        const value = 'custom_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (this._allFieldTypes.some(f => f.value === value)) {
            this._status = `Field "${name}" already exists`;
            return;
        }
        const color = CUSTOM_COLORS[this._customFields.length % CUSTOM_COLORS.length];
        this._customFields = [...this._customFields, {value, label: name, color}];
        localStorage.setItem('expiry-scanner-custom-fields', JSON.stringify(this._customFields));
        this._newCustomName = '';
    }

    _removeCustomField(value) {
        this._customFields = this._customFields.filter(f => f.value !== value);
        localStorage.setItem('expiry-scanner-custom-fields', JSON.stringify(this._customFields));
    }

    _renameCustomField(value, newLabel) {
        this._customFields = this._customFields.map(f =>
            f.value === value ? {...f, label: newLabel} : f
        );
        localStorage.setItem('expiry-scanner-custom-fields', JSON.stringify(this._customFields));
    }

    connectedCallback() {
        super.connectedCallback();
        this._loadTemplates();
        this._loadHistory();
        this._restoreBrainSelection();
        this._unsubBrainStatus = onBrainStatus((msg) => {
            if (msg) this._status = msg;
        });
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        this._unsubBrainStatus?.();
        this._resizeObs?.disconnect();
        this._pages.forEach(p => { if (p.url) URL.revokeObjectURL(p.url); });
    }

    async updated(changed) {
        if (changed.has('_pages') || changed.has('_activePageIndex')) {
            await this.updateComplete;
            this._observeImageSize();
        }
    }

    // ── OCR via PaddleOCR ──

    async _runOcr(imageSource, pageIndex = 0) {
        onOcrStatus((s) => { this._status = s; });
        return await ocrRecognize(imageSource, pageIndex);
    }

    // ── Re-OCR region ──

    _toggleReOcrMode() {
        this._reOcrMode = !this._reOcrMode;
        this._reOcrRect = null;
        this._dragStart = null;
        this._status = this._reOcrMode ? 'Draw a rectangle on the document to re-OCR that region' : '';
    }

    _onDocMouseDown(e) {
        if (!this._reOcrMode) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const s = this._imgScale;
        this._dragStart = {x: (e.clientX - rect.left) / s, y: (e.clientY - rect.top) / s};
        this._reOcrRect = null;
    }

    _onDocMouseMove(e) {
        if (!this._reOcrMode || !this._dragStart) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const s = this._imgScale;
        const cx = (e.clientX - rect.left) / s;
        const cy = (e.clientY - rect.top) / s;
        this._reOcrRect = {
            x0: Math.min(this._dragStart.x, cx), y0: Math.min(this._dragStart.y, cy),
            x1: Math.max(this._dragStart.x, cx), y1: Math.max(this._dragStart.y, cy),
        };
    }

    _onDocMouseUp(e) {
        if (!this._reOcrMode || !this._dragStart) return;
        this._dragStart = null;
        if (this._reOcrRect) {
            const w = this._reOcrRect.x1 - this._reOcrRect.x0;
            const h = this._reOcrRect.y1 - this._reOcrRect.y0;
            if (w > 10 && h > 10) {
                this._reOcrRegion();
            } else {
                this._reOcrRect = null;
            }
        }
    }

    async _reOcrRegion() {
        if (!this._reOcrRect || !this._pages.length) return;
        const page = this._pages[this._activePageIndex];
        const r = this._reOcrRect;

        this._status = 'Re-OCR region...';
        this._processing = true;

        // Fetch the page image and crop the selected region
        const resp = await fetch(page.url);
        const pageBlob = await resp.blob();
        const bitmap = await createImageBitmap(pageBlob);

        const cx = Math.max(0, Math.round(r.x0));
        const cy = Math.max(0, Math.round(r.y0));
        const cw = Math.min(bitmap.width - cx, Math.round(r.x1 - r.x0));
        const ch = Math.min(bitmap.height - cy, Math.round(r.y1 - r.y0));

        // Crop the region
        const canvas = new OffscreenCanvas(cw, ch);
        canvas.getContext('2d').drawImage(bitmap, cx, cy, cw, ch, 0, 0, cw, ch);
        const cropBlob = await canvas.convertToBlob({type: 'image/png'});

        // OCR the crop
        const {words: cropWords} = await this._runOcr(cropBlob, this._activePageIndex);

        // Remove old words that fall within the selected region
        const oldInRegion = new Set();
        this._words.forEach((w, i) => {
            if (w.pageIndex !== this._activePageIndex) return;
            const wcx = (w.bbox.x0 + w.bbox.x1) / 2;
            const wcy = (w.bbox.y0 + w.bbox.y1) / 2;
            if (wcx >= r.x0 && wcx <= r.x1 && wcy >= r.y0 && wcy <= r.y1) {
                oldInRegion.add(i);
            }
        });

        // Map crop bboxes back to full-page coordinates
        const newWords = cropWords.map(w => ({
            ...w,
            bbox: {x0: cx + w.bbox.x0, y0: cy + w.bbox.y0, x1: cx + w.bbox.x1, y1: cy + w.bbox.y1},
        }));

        // Merge: keep words outside region, add new words
        const keptWords = this._words.filter((_, i) => !oldInRegion.has(i));
        this._words = [...keptWords, ...newWords];

        // Rebuild OCR text
        this._ocrText = this._words.map(w => w.text).join(' ');

        // Rebuild all word groups from scratch (simplest way to keep indices correct)
        this._wordGroups = this._autoGroup(this._words);
        this._reOcrMode = false;
        this._reOcrRect = null;
        this._processing = false;
        this._status = `Re-OCR found ${newWords.length} words — re-matching templates...`;

        // Re-run template matching with updated OCR text
        await this._tryAutoMatch();
    }

    // ── File handling ──

    _triggerUpload() {
        this.renderRoot.querySelector('#template-file-input').click();
    }

    async _handleFile(e) {
        const file = e.target.files?.[0];
        if (!file || this._processing) return;
        e.target.value = '';
        this._sourceFile = file;

        if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
            await this._processPdf(file);
        } else {
            await this._processImage(file);
        }
    }

    async _processImage(file) {
        this._processing = true;
        this._ocrProgress = 0;
        this._clearState();

        const bitmap = await createImageBitmap(file);
        const url = URL.createObjectURL(file);
        this._pages = [{url, width: bitmap.width, height: bitmap.height, pageIndex: 0}];
        this._activePageIndex = 0;

        const {text, words} = await this._runOcr(file, 0);

        this._ocrText = text;
        this._words = words;
        this._wordGroups = this._autoGroup(this._words);

        this._processing = false;
        this._status = `Found ${this._words.length} words`;

        await this._tryAutoMatch();
    }

    async _processPdf(file) {
        this._processing = true;
        this._ocrProgress = 0;
        this._clearState();

        const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';

        const pdf = await pdfjsLib.getDocument({data: await file.arrayBuffer()}).promise;
        const numPages = pdf.numPages;
        const SCALE = 2;

        let allText = '';
        let allWords = [];
        const pages = [];

        for (let i = 1; i <= numPages; i++) {
            this._status = `Processing page ${i}/${numPages}...`;
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({scale: SCALE});

            const canvas = new OffscreenCanvas(viewport.width, viewport.height);
            await page.render({canvasContext: canvas.getContext('2d'), viewport}).promise;
            const blob = await canvas.convertToBlob({type: 'image/png'});
            pages.push({url: URL.createObjectURL(blob), width: viewport.width, height: viewport.height, pageIndex: i - 1});

            const content = await page.getTextContent();
            const pageText = content.items.map(item => item.str).join(' ');
            const needsOcr = pageText.trim().length < 50;
            const pageOffset = allText.length;

            if (needsOcr) {
                this._status = `OCR page ${i}/${numPages}...`;
                const {text: pageOcrText, words: pageOcrWords} = await this._runOcr(blob, i - 1);
                allText += pageOcrText + '\n';
                // Adjust textStart/textEnd for page offset
                allWords = allWords.concat(pageOcrWords.map(w => ({
                    ...w, textStart: pageOffset + w.textStart, textEnd: pageOffset + w.textEnd,
                })));
            } else {
                allText += pageText + '\n';
                for (const item of content.items) {
                    if (!item.str.trim()) continue;
                    const tx = item.transform[4] * SCALE;
                    const ty = viewport.height - item.transform[5] * SCALE;
                    const w = item.width * SCALE;
                    const h = item.height * SCALE;
                    const textIdx = allText.indexOf(item.str, pageOffset);
                    allWords.push({
                        text: item.str,
                        bbox: {x0: tx, y0: ty - h, x1: tx + w, y1: ty},
                        pageIndex: i - 1,
                        textStart: textIdx >= 0 ? textIdx : pageOffset,
                        textEnd: textIdx >= 0 ? textIdx + item.str.length : pageOffset + item.str.length,
                    });
                }
            }
            this._ocrProgress = Math.round((i / numPages) * 100);
        }

        this._pages = pages;
        this._activePageIndex = 0;
        this._ocrText = allText;
        this._words = allWords;
        this._wordGroups = this._autoGroup(allWords);

        this._processing = false;
        this._status = `${numPages} page(s), ${allWords.length} words`;

        await this._tryAutoMatch();
    }

    // _extractWords removed — OCR engine wrapper handles word extraction

    _clearState() {
        this._pages.forEach(p => { if (p.url) URL.revokeObjectURL(p.url); });
        this._pages = [];
        this._words = [];
        this._wordGroups = [];
        this._ocrText = '';
        this._selectedGroupIds = new Set();
        this._appliedTemplate = null;
        this._extractedFields = [];
        this._autoMatch = null;
        this._editingTemplateId = null;
        this._templateName = '';
        this._manualDate = '';
    }

    // ── Word grouping ──

    _autoGroup(words) {
        if (!words.length) return [];
        const groups = [];
        const byPage = new Map();
        words.forEach((w, i) => {
            const list = byPage.get(w.pageIndex) || [];
            list.push({word: w, index: i});
            byPage.set(w.pageIndex, list);
        });

        for (const [pageIndex, pageWords] of byPage) {
            pageWords.sort((a, b) => {
                const aY = (a.word.bbox.y0 + a.word.bbox.y1) / 2;
                const bY = (b.word.bbox.y0 + b.word.bbox.y1) / 2;
                const aH = a.word.bbox.y1 - a.word.bbox.y0;
                const bH = b.word.bbox.y1 - b.word.bbox.y0;
                const lineThreshold = Math.min(aH, bH) * 0.5;
                if (Math.abs(aY - bY) > lineThreshold) return aY - bY;
                return a.word.bbox.x0 - b.word.bbox.x0;
            });

            let currentGroup = null;
            for (const {word, index} of pageWords) {
                const wHeight = word.bbox.y1 - word.bbox.y0;
                const wWidth = word.bbox.x1 - word.bbox.x0;
                const avgCharW = wWidth / Math.max(word.text.length, 1);

                if (!currentGroup) {
                    currentGroup = {wordIndices: [index], pageIndex};
                    continue;
                }

                const lastIdx = currentGroup.wordIndices[currentGroup.wordIndices.length - 1];
                const lastWord = words[lastIdx];
                const lastY = (lastWord.bbox.y0 + lastWord.bbox.y1) / 2;
                const curY = (word.bbox.y0 + word.bbox.y1) / 2;
                const lastH = lastWord.bbox.y1 - lastWord.bbox.y0;
                const sameLine = Math.abs(curY - lastY) < Math.min(lastH, wHeight) * 0.5;
                const gap = word.bbox.x0 - lastWord.bbox.x1;
                const closeEnough = gap < avgCharW * 2.5;

                if (sameLine && closeEnough) {
                    currentGroup.wordIndices.push(index);
                } else {
                    groups.push(this._finalizeGroup(currentGroup, words));
                    currentGroup = {wordIndices: [index], pageIndex};
                }
            }
            if (currentGroup) groups.push(this._finalizeGroup(currentGroup, words));
        }
        return groups;
    }

    _finalizeGroup(raw, words) {
        const indices = raw.wordIndices;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const texts = [];
        for (const i of indices) {
            const w = words[i];
            if (w.bbox.x0 < x0) x0 = w.bbox.x0;
            if (w.bbox.y0 < y0) y0 = w.bbox.y0;
            if (w.bbox.x1 > x1) x1 = w.bbox.x1;
            if (w.bbox.y1 > y1) y1 = w.bbox.y1;
            texts.push(w.text);
        }
        return {
            id: crypto.randomUUID(),
            wordIndices: indices,
            combinedText: texts.join(' '),
            bbox: {x0, y0, x1, y1},
            pageIndex: raw.pageIndex,
            fieldType: null,
            dateFormat: null,
        };
    }

    // ── Selection helpers ──

    /** Get combined text from currently selected groups, joined with spaces. */
    get _selectionText() {
        const selected = this._wordGroups.filter(g => this._selectedGroupIds.has(g.id));
        // Sort by page, then top-to-bottom, then left-to-right
        selected.sort((a, b) =>
            a.pageIndex !== b.pageIndex ? a.pageIndex - b.pageIndex :
            Math.abs(a.bbox.y0 - b.bbox.y0) < (a.bbox.y1 - a.bbox.y0) * 0.5 ? a.bbox.x0 - b.bbox.x0 :
            a.bbox.y0 - b.bbox.y0
        );
        return selected.map(g => g.combinedText).join(' ');
    }

    // ── Field assignment ──

    _assignField(type) {
        if (this._selectedGroupIds.size === 0) return;
        const fullText = this._selectionText;
        const text = (this._sliceStart > 0 || this._sliceEnd < fullText.length)
            ? fullText.slice(this._sliceStart, this._sliceEnd) : fullText;
        if (!text) return;

        // Compute bounding box from selected groups so position is preserved for template matching
        const selectedGroups = this._wordGroups.filter(g => this._selectedGroupIds.has(g.id));
        const bbox = {
            x0: Math.min(...selectedGroups.map(g => g.bbox.x0)),
            y0: Math.min(...selectedGroups.map(g => g.bbox.y0)),
            x1: Math.max(...selectedGroups.map(g => g.bbox.x1)),
            y1: Math.max(...selectedGroups.map(g => g.bbox.y1)),
        };
        const pageIndex = selectedGroups[0]?.pageIndex ?? this._activePageIndex;
        const wordIndices = selectedGroups.flatMap(g => g.wordIndices);

        // Always create a new annotated field (allow same type multiple times)
        this._wordGroups = [...this._wordGroups, {
            id: crypto.randomUUID(),
            wordIndices,
            combinedText: text,
            bbox,
            pageIndex,
            fieldType: type,
            dateFormat: type.endsWith('_date') ? 'DD.MM.YYYY' : null,
        }];

        // Clear selection so clicking the same placeholder reopens fresh
        this._selectedGroupIds = new Set();
        this._sliceStart = 0;
        this._sliceEnd = 0;
        this._assignedRanges = [];
    }

    _setDateFormat(groupId, format) {
        this._wordGroups = this._wordGroups.map(g => g.id === groupId ? {...g, dateFormat: format} : g);
    }

    _updateExtractedField(index, value) {
        const f = this._extractedFields[index];
        if (!f) return;
        f.anchor = value;
        if (f.type.endsWith('_date')) {
            // Try to parse the edited value as a date
            const m = value.match(/(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{2,4})/);
            if (m) {
                const year = +m[3] < 100 ? 2000 + +m[3] : +m[3];
                f.date = new Date(year, +m[2] - 1, +m[1]);
                f.dateStr = fmtDate(f.date);
                f.matched = true;
            }
            const iso = value.match(/(\d{4})[\/.\-\s](\d{1,2})[\/.\-\s](\d{1,2})/);
            if (iso) {
                f.date = new Date(+iso[1], +iso[2] - 1, +iso[3]);
                f.dateStr = fmtDate(f.date);
                f.matched = true;
            }
        } else {
            f.matched = !!value.trim();
        }
        this._extractedFields = [...this._extractedFields];
    }

    _updateGroupText(groupId, value) {
        this._wordGroups = this._wordGroups.map(g =>
            g.id === groupId ? {...g, combinedText: value} : g
        );
    }

    /** Auto-apply all matched extracted fields into annotated fields. */
    _autoApplyExtractedFields() {
        for (const f of this._extractedFields) {
            if (!f.matched) continue;
            const val = f.dateStr || f.anchor || '';
            if (!val) continue;
            // Convert content-relative relBbox back to pixel bbox
            const pi = f.pageIndex || 0;
            const cb = this._getContentBbox(pi);
            const cw = (cb.x1 - cb.x0) || 1;
            const ch = (cb.y1 - cb.y0) || 1;
            const rb = f.relBbox || {x: 0, y: 0, w: 0, h: 0};
            const bbox = {
                x0: cb.x0 + rb.x * cw,
                y0: cb.y0 + rb.y * ch,
                x1: cb.x0 + (rb.x + rb.w) * cw,
                y1: cb.y0 + (rb.y + rb.h) * ch,
            };
            this._applyExtractedField(f.type, val, f.dateFormat, bbox, pi);
        }
    }

    /** Copy an extracted field value into an annotated field (always creates new). */
    _applyExtractedField(type, value, dateFormat, bbox, pageIndex) {
        this._wordGroups = [...this._wordGroups, {
            id: crypto.randomUUID(),
            wordIndices: [],
            combinedText: value,
            bbox: bbox || {x0: 0, y0: 0, x1: 0, y1: 0},
            pageIndex: pageIndex || 0,
            fieldType: type,
            dateFormat: dateFormat || (type.endsWith('_date') ? 'DD.MM.YYYY' : null),
        }];
    }

    _unassignField(groupId) {
        const g = this._wordGroups.find(g => g.id === groupId);
        if (g && g.wordIndices.length === 0) {
            this._wordGroups = this._wordGroups.filter(g => g.id !== groupId);
        } else {
            this._wordGroups = this._wordGroups.map(g => g.id === groupId ? {...g, fieldType: null, dateFormat: null} : g);
        }
    }

    /** Move an annotated field up/down among assigned fields (order matters for date concatenation). */
    _moveField(groupId, direction) {
        const assigned = this._wordGroups.filter(g => g.fieldType);
        const idx = assigned.findIndex(g => g.id === groupId);
        if (idx < 0) return;
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= assigned.length) return;

        // Swap in the assigned list
        [assigned[idx], assigned[targetIdx]] = [assigned[targetIdx], assigned[idx]];

        // Rebuild full list: unassigned in original order, then assigned in new order
        const unassigned = this._wordGroups.filter(g => !g.fieldType);
        this._wordGroups = [...unassigned, ...assigned];
    }

    /** Add a manual field with no word group — user types the value by hand. */
    _addManualField(type) {
        const group = {
            id: crypto.randomUUID(),
            wordIndices: [],
            combinedText: '',
            bbox: {x0: 0, y0: 0, x1: 0, y1: 0},
            pageIndex: 0,
            fieldType: type,
            dateFormat: type.endsWith('_date') ? 'DD.MM.YYYY' : null,
        };
        this._wordGroups = [...this._wordGroups, group];
    }

    /** Bounding box of all OCR text on a given page — the "content frame". */
    _getContentBbox(pageIndex) {
        const pageWords = this._words.filter(w => w.pageIndex === pageIndex);
        if (!pageWords.length) {
            const page = this._pages[pageIndex];
            return {x0: 0, y0: 0, x1: page?.width || 1, y1: page?.height || 1};
        }
        return {
            x0: Math.min(...pageWords.map(w => w.bbox.x0)),
            y0: Math.min(...pageWords.map(w => w.bbox.y0)),
            x1: Math.max(...pageWords.map(w => w.bbox.x1)),
            y1: Math.max(...pageWords.map(w => w.bbox.y1)),
        };
    }

    /** Find the nearest non-field word group to use as a stable anchor label. */
    _findNearestLabel(group) {
        const cx = (group.bbox.x0 + group.bbox.x1) / 2;
        const cy = (group.bbox.y0 + group.bbox.y1) / 2;
        let best = null, bestDist = Infinity;
        for (const g of this._wordGroups) {
            if (g.fieldType) continue; // skip assigned groups — they're values, not labels
            if (g.pageIndex !== group.pageIndex) continue;
            const gx = (g.bbox.x0 + g.bbox.x1) / 2;
            const gy = (g.bbox.y0 + g.bbox.y1) / 2;
            const dist = Math.hypot(gx - cx, gy - cy);
            if (dist < bestDist && dist > 0) { bestDist = dist; best = g; }
        }
        return best;
    }

    _buildTemplateFields() {
        return this._wordGroups.filter(g => g.fieldType).map(g => {
            const cb = this._getContentBbox(g.pageIndex);
            const cw = (cb.x1 - cb.x0) || 1;
            const ch = (cb.y1 - cb.y0) || 1;
            // Store position relative to content bbox, not page
            const relBbox = {
                x: (g.bbox.x0 - cb.x0) / cw,
                y: (g.bbox.y0 - cb.y0) / ch,
                w: (g.bbox.x1 - g.bbox.x0) / cw,
                h: (g.bbox.y1 - g.bbox.y0) / ch,
            };
            // Find nearest label text as a stable anchor
            const label = this._findNearestLabel(g);
            const labelAnchor = label ? label.combinedText.slice(0, 40) : '';
            // Store label's position relative to content bbox too
            const labelRelPos = label ? {
                x: ((label.bbox.x0 + label.bbox.x1) / 2 - cb.x0) / cw,
                y: ((label.bbox.y0 + label.bbox.y1) / 2 - cb.y0) / ch,
            } : null;

            return {
                id: g.id, type: g.fieldType, dateFormat: g.dateFormat || '',
                pageIndex: g.pageIndex,
                relBbox,
                anchor: g.combinedText.slice(0, 60),
                labelAnchor,
                labelRelPos,
                relTextPos: this._ocrText.length > 0 ? (this._words[g.wordIndices[0]]?.textStart || 0) / this._ocrText.length : 0,
            };
        });
    }

    // ── Selection ──

    _toggleGroupSelection(groupId, e) {
        e?.stopPropagation();
        const next = new Set(this._selectedGroupIds);
        if (next.has(groupId)) {
            next.delete(groupId);
        } else {
            next.add(groupId);
        }
        this._selectedGroupIds = next;
        const text = next.size ? this._selectionText : '';
        this._sliceStart = 0;
        this._sliceEnd = text.length;
        this._assignedRanges = [];
    }

    _clearSelection() {
        this._selectedGroupIds = new Set();
        this._sliceStart = 0;
        this._sliceEnd = 0;
        this._assignedRanges = [];
    }

    // ── Image scale tracking ──

    _observeImageSize() {
        this._resizeObs?.disconnect();
        const img = this.renderRoot.querySelector('.doc-image');
        if (!img) return;
        this._resizeObs = new ResizeObserver(() => {
            const page = this._pages[this._activePageIndex];
            if (page) this._imgScale = img.clientWidth / page.width;
        });
        this._resizeObs.observe(img);
        const page = this._pages[this._activePageIndex];
        if (page && img.clientWidth) this._imgScale = img.clientWidth / page.width;
    }

    // ── Template persistence ──

    async _loadTemplates() {
        this._templates = await getAllTemplates();
    }

    async _saveCurrentTemplate() {
        if (!this._templateName.trim()) { this._status = 'Enter a template name'; return; }
        const fields = this._buildTemplateFields();
        if (fields.length === 0) { this._status = 'Assign at least one field'; return; }

        this._status = 'Saving template...';
        onModelStatus((s) => { this._status = s; });

        const template = {
            name: this._templateName.trim(),
            action: this._templateAction,
            reminderDays: this._reminderDays,
            reminderDirection: this._reminderDirection,
            fields,
            ocrSnippet: this._ocrText.slice(0, 500),
            pageCount: this._pages.length,
        };
        if (this._editingTemplateId) template.id = this._editingTemplateId;

        await saveTemplate(template, this._brainModelId);
        await this._loadTemplates();
        this._editingTemplateId = template.id;
        this._appliedTemplate = template;
        this._status = `Template "${template.name}" saved (${fields.length} fields)`;

        // Refresh extracted fields without resetting word group assignments
        this._refreshExtractedFields(template);
    }

    async _updateAppliedTemplate() {
        if (!this._appliedTemplate) return;
        const fields = this._buildTemplateFields();
        if (fields.length === 0) { this._status = 'Assign at least one field'; return; }

        this._status = 'Updating template...';
        onModelStatus((s) => { this._status = s; });

        const template = {
            ...this._appliedTemplate,
            name: this._templateName.trim() || this._appliedTemplate.name,
            action: this._templateAction,
            reminderDays: this._reminderDays,
            reminderDirection: this._reminderDirection,
            fields,
            ocrSnippet: this._ocrText.slice(0, 500),
            embedding: null, // force re-embedding in saveTemplate
        };

        await saveTemplate(template, this._brainModelId);
        await this._loadTemplates();
        this._appliedTemplate = template;
        this._status = `Template "${template.name}" updated (${fields.length} fields)`;

        // Refresh extracted fields without clearing word group assignments
        this._refreshExtractedFields(template);
    }

    /** Re-extract field values from OCR text without resetting word group assignments. */
    _refreshExtractedFields(template) {
        const extracted = [];
        for (const field of template.fields || []) {
            const result = {type: field.type, anchor: field.anchor, relBbox: field.relBbox, pageIndex: field.pageIndex, dateFormat: field.dateFormat};
            const found = this._extractFieldByText(field);

            if (found.matched) {
                result.matched = true;
                result.anchor = found.text;
                if (found.date) {
                    result.date = found.date;
                    result.dateStr = fmtDate(found.date, found.incomplete);
                    result.incomplete = found.incomplete;
                }
            } else {
                result.matched = false;
            }
            extracted.push(result);
        }
        this._extractedFields = extracted;
    }

    async _deleteTemplateById(id, e) {
        e?.stopPropagation();
        const tmpl = this._templates.find(t => t.id === id);
        if (!confirm(`Delete template "${tmpl?.name || id}"?`)) return;
        await deleteTemplate(id);
        await this._loadTemplates();
        if (this._editingTemplateId === id) this._editingTemplateId = null;
        if (this._appliedTemplate?.id === id) { this._appliedTemplate = null; this._extractedFields = []; this._autoMatch = null; }
        this._status = 'Template deleted';
    }

    /** Deselect the current template, return to edit mode. */
    _deselectTemplate() {
        if (this._appliedTemplate) {
            this._selectTemplate(this._appliedTemplate); // toggles off
        }
    }

    /** Reject the current match as a false positive and deselect. */
    async _rejectCurrentMatch() {
        if (this._appliedTemplate && this._ocrText) {
            this._status = 'Recording false positive...';
            await rejectMatch(this._appliedTemplate.id, this._ocrText, this._brainModelId);
        }
        this._appliedTemplate = null;
        this._extractedFields = [];
        this._autoMatch = null;
        this._editingTemplateId = null;
        this._templateName = '';
        this._wordGroups = this._wordGroups.map(g => ({...g, fieldType: null, dateFormat: null}));
        this._status = 'False positive recorded — this document type will not match that template again';
    }

    // ── Template matching / applying ──

    async _tryAutoMatch() {
        if (!this._ocrText) return;
        if (this._templates.length === 0) {
            this._status = `${this._words.length} words found — click on word groups to annotate fields and create a template`;
            return;
        }
        this._status = 'Matching against templates...';
        onModelStatus((s) => { this._status = s; });
        try {
            const match = await matchTemplate(this._ocrText, 0.65, this._brainModelId);
            if (match) {
                this._autoMatch = match;
                this._selectTemplate(match.template);

                // Verify fields were actually found — reject if none matched
                const matchedFields = this._extractedFields.filter(f => f.matched);
                if (matchedFields.length === 0 && this._extractedFields.length > 0) {
                    // Embedding matched but no fields found — false positive
                    this._appliedTemplate = null;
                    this._extractedFields = [];
                    this._autoMatch = null;
                    this._editingTemplateId = null;
                    this._templateName = '';
                    this._wordGroups = this._wordGroups.map(g => ({...g, fieldType: null, dateFormat: null}));
                    this._status = `"${match.template.name}" matched at ${(match.score * 100).toFixed(0)}% but no fields found — likely wrong document type`;
                    return;
                }

                // Auto-apply found values into annotated fields
                this._autoApplyExtractedFields();

                this._status = `Auto-matched: "${match.template.name}" (${(match.score * 100).toFixed(0)}%, ${matchedFields.length}/${this._extractedFields.length} fields)`;
                return;
            }
        } catch { /* embedding model not ready */ }
        // No match — stay in edit mode
        this._appliedTemplate = null;
        this._status = `No template matched — click on word groups to annotate fields and create a template`;
    }

    _selectTemplate(template) {
        if (this._appliedTemplate?.id === template.id) {
            // Deselect — if this was an auto-match, record as false positive
            if (this._autoMatch?.template?.id === template.id && this._ocrText) {
                rejectMatch(template.id, this._ocrText, this._brainModelId).then(() => {
                    this._status = 'Template deselected — this document will not match it again';
                });
            } else {
                this._status = 'Template deselected — click on word groups to annotate';
            }
            this._appliedTemplate = null;
            this._extractedFields = [];
            this._autoMatch = null;
            this._editingTemplateId = null;
            this._templateName = '';
            this._wordGroups = this._wordGroups.map(g => ({...g, fieldType: null, dateFormat: null}));
            return;
        }
        this._applyTemplate(template);
        this._editingTemplateId = template.id;
        this._templateName = template.name;
        this._templateAction = template.action;
        this._reminderDays = template.reminderDays;
        this._reminderDirection = template.reminderDirection || 'before';
    }

    _applyTemplate(template) {
        this._appliedTemplate = template;
        this._extractedFields = [];

        if (!this._ocrText) return;

        // Clear existing field assignments on word groups
        this._wordGroups = this._wordGroups.map(g => ({...g, fieldType: null, dateFormat: null}));

        const extracted = [];
        for (const field of template.fields || []) {
            const result = {type: field.type, anchor: field.anchor, relBbox: field.relBbox, pageIndex: field.pageIndex, dateFormat: field.dateFormat};
            const found = this._extractFieldByText(field);

            if (found.group) {
                this._wordGroups = this._wordGroups.map(g =>
                    g.id === found.group.id ? {...g, fieldType: field.type, dateFormat: field.dateFormat || null} : g
                );
            }

            if (found.matched) {
                result.matched = true;
                result.anchor = found.text;
                if (found.date) {
                    result.date = found.date;
                    result.dateStr = fmtDate(found.date, found.incomplete);
                    result.incomplete = found.incomplete;
                }
            } else {
                result.matched = false;
            }
            extracted.push(result);
        }
        this._extractedFields = extracted;
    }

    /** Text-based field extraction. Finds the labelAnchor in OCR text, then grabs
     *  the nearest word group that is NOT the label itself. Falls back to relTextPos. */
    _extractFieldByText(field) {
        const pi = field.pageIndex ?? 0;
        const ocrLower = this._ocrText.toLowerCase();

        // Step 1: find the label anchor in the OCR text
        let labelGroup = null;
        if (field.labelAnchor) {
            const labelLower = field.labelAnchor.toLowerCase();
            for (const g of this._wordGroups) {
                if (g.pageIndex !== pi) continue;
                const gt = g.combinedText.toLowerCase();
                if (gt.includes(labelLower) || labelLower.includes(gt)) {
                    labelGroup = g;
                    break;
                }
            }
        }

        // Step 2: find the value near the label
        let valueGroup = null;
        if (labelGroup) {
            // Get the word group closest to the label that isn't the label itself
            const lcx = (labelGroup.bbox.x0 + labelGroup.bbox.x1) / 2;
            const lcy = (labelGroup.bbox.y0 + labelGroup.bbox.y1) / 2;
            let bestDist = Infinity;
            for (const g of this._wordGroups) {
                if (g.pageIndex !== pi) continue;
                if (g.id === labelGroup.id) continue;
                const cx = (g.bbox.x0 + g.bbox.x1) / 2;
                const cy = (g.bbox.y0 + g.bbox.y1) / 2;
                // Prefer groups to the right or below the label (typical layout)
                const dx = cx - lcx;
                const dy = cy - lcy;
                // Weight: prefer same line (small dy) and to the right (positive dx)
                const dist = Math.hypot(dx, dy * 2);
                if (dist < bestDist) { bestDist = dist; valueGroup = g; }
            }
        }

        // Step 3: fallback — use bbox position if no label found
        if (!valueGroup) {
            valueGroup = this._findClosestGroup(field);
        }

        const text = valueGroup?.combinedText || '';

        // Step 4: for date fields, try to parse
        if (field.type.endsWith('_date') && field.dateFormat) {
            const dateResult = extractDateAtPosition(
                text || this._ocrText,
                text ? 0.5 : field.relTextPos,
                field.dateFormat,
                text || field.anchor
            );
            if (dateResult) {
                return {matched: true, text: text || field.anchor, group: valueGroup, date: dateResult.date, incomplete: dateResult.incomplete};
            }
        } else if (text) {
            return {matched: true, text, group: valueGroup};
        }

        return {matched: false, text: '', group: valueGroup};
    }

    /** Find the word group closest to a template field's stored position.
     *  Uses content-relative coordinates. If the field has a labelAnchor,
     *  tries to find that label first and offset from it. */
    _findClosestGroup(field) {
        const pi = field.pageIndex ?? 0;
        const page = this._pages[pi];
        if (!page) return null;

        // Content bbox of the new document's page
        const cb = this._getContentBbox(pi);
        const cw = (cb.x1 - cb.x0) || 1;
        const ch = (cb.y1 - cb.y0) || 1;

        // Convert content-relative field position to pixel coords on new doc
        const rb = field.relBbox || {x: 0, y: 0, w: 0, h: 0};
        let fieldCx = cb.x0 + (rb.x + rb.w / 2) * cw;
        let fieldCy = cb.y0 + (rb.y + rb.h / 2) * ch;

        // Strategy 1: anchor label matching — find the stored label text on the new doc,
        // then apply the same offset from label → field
        if (field.labelAnchor && field.labelRelPos) {
            const labelLower = field.labelAnchor.toLowerCase();
            // Find the label text on the new document
            let labelGroup = null;
            for (const g of this._wordGroups) {
                if (g.pageIndex !== pi) continue;
                if (g.combinedText.toLowerCase().includes(labelLower) ||
                    labelLower.includes(g.combinedText.toLowerCase())) {
                    labelGroup = g;
                    break;
                }
            }
            if (labelGroup) {
                // Label found — compute where the field should be relative to this label
                const origLabelCx = cb.x0 + field.labelRelPos.x * cw;
                const origLabelCy = cb.y0 + field.labelRelPos.y * ch;
                const offsetX = fieldCx - origLabelCx;
                const offsetY = fieldCy - origLabelCy;

                const newLabelCx = (labelGroup.bbox.x0 + labelGroup.bbox.x1) / 2;
                const newLabelCy = (labelGroup.bbox.y0 + labelGroup.bbox.y1) / 2;
                fieldCx = newLabelCx + offsetX;
                fieldCy = newLabelCy + offsetY;
            }
        }

        // Strategy 2: find nearest word group to the (possibly anchor-adjusted) position
        let best = null;
        let bestDist = Infinity;
        for (const g of this._wordGroups) {
            if (g.pageIndex !== pi) continue;
            const cx = (g.bbox.x0 + g.bbox.x1) / 2;
            const cy = (g.bbox.y0 + g.bbox.y1) / 2;
            const dist = Math.hypot(cx - fieldCx, cy - fieldCy);
            if (dist < bestDist) { bestDist = dist; best = g; }
        }
        // Allow within 20% of content diagonal (more generous than page diagonal)
        const contentDiag = Math.hypot(cw, ch);
        return bestDist < contentDiag * 0.2 ? best : null;
    }

    // ── ICS / Calendar ──

    /** Parse a date from extracted fields or manual input.
     *  Concatenates all annotated fields of this type in order,
     *  using their dateFormat tokens to assemble the date. */
    _getDateField(type) {
        // Check extracted fields (from applied template)
        const ext = this._extractedFields.find(f => f.type === type && f.date);
        if (ext) return ext.date;

        // Collect all annotated groups of this type, in order
        const groups = this._wordGroups.filter(g => g.fieldType === type);
        if (!groups.length) return null;

        // Build date parts from format tokens
        let day = null, month = null, year = null;
        for (const g of groups) {
            const val = g.combinedText.trim();
            if (!val) continue;
            const fmt = g.dateFormat || '';
            if (fmt === 'DD') day = parseInt(val, 10);
            else if (fmt === 'MM') month = parseInt(val, 10);
            else if (fmt === 'YYYY') year = parseInt(val, 10);
            else if (fmt === 'YY') year = 2000 + parseInt(val, 10);
            else if (fmt === 'MMM') {
                const upper = val.toUpperCase().trim();
                month = MONTH_MAP[upper] || MONTH_MAP[upper.slice(0, 4)] || MONTH_MAP[upper.slice(0, 3)] || month;
            } else {
                // Full date string — try to parse directly
                const m = val.match(/(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{2,4})/);
                if (m) {
                    day = day || +m[1]; month = month || +m[2];
                    year = year || (+m[3] < 100 ? 2000 + +m[3] : +m[3]);
                }
                const iso = val.match(/(\d{4})[\/.\-\s](\d{1,2})[\/.\-\s](\d{1,2})/);
                if (iso) {
                    year = year || +iso[1]; month = month || +iso[2]; day = day || +iso[3];
                }
            }
        }
        if (year && month) return new Date(year, month - 1, day || 1);
        return null;
    }

    get _expiryDate() {
        if (this._manualDate) {
            const m = this._manualDate.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
            if (m) return new Date(+m[1], +m[2] - 1, +(m[3] || 1));
        }
        return this._getDateField('expiry_date');
    }

    get _issueDate() {
        return this._getDateField('issue_date');
    }

    get _docTitle() {
        return this._getTextField('title') || this._templateName || '';
    }

    /** Collect all values for a field type, concatenated. */
    _getTextField(type) {
        const extParts = this._extractedFields.filter(f => f.type === type && f.anchor).map(f => f.anchor);
        if (extParts.length) return extParts.join(' ');
        const groupParts = this._wordGroups.filter(g => g.fieldType === type).map(g => g.combinedText);
        return groupParts.join(' ');
    }

    get _docIssuer() { return this._getTextField('issuer'); }
    get _docRecipient() { return this._getTextField('recipient'); }
    get _docAmount() { return this._getTextField('amount'); }

    get _docSerials() {
        const extParts = this._extractedFields.filter(f => f.type === 'serial' && f.anchor).map(f => f.anchor);
        if (extParts.length) return extParts.join(' / ');
        const groupParts = this._wordGroups.filter(g => g.fieldType === 'serial').map(g => g.combinedText);
        return groupParts.join(' / ');
    }

    _buildSummary(action) {
        const issuer = this._docIssuer;
        const recipient = this._docRecipient;
        const amount = this._docAmount;
        const title = this._docTitle || this._appliedTemplate?.name || 'Document';
        const act = action || this._appliedTemplate?.action || this._templateAction || 'Expires';
        const parts = [issuer, title, recipient, amount].filter(Boolean);
        return `${parts.join(' — ')} — ${act}`;
    }

    _buildDescription() {
        const parts = [];
        if (this._docIssuer) parts.push(`Issuer: ${this._docIssuer}`);
        if (this._docRecipient) parts.push(`Recipient: ${this._docRecipient}`);
        if (this._docAmount) parts.push(`Amount: ${this._docAmount}`);
        if (this._docSerials) parts.push(`ID/Serial: ${this._docSerials}`);
        if (this._expiryDate) parts.push(`Expiry: ${fmtDate(this._expiryDate)}`);
        if (this._issueDate) parts.push(`Issued: ${fmtDate(this._issueDate)}`);
        parts.push(`Scanned with Expiry Scanner on ${fmtDate(new Date())}`);
        return parts.join('\n');
    }

    async _loadHistory() {
        this._history = await getAllHistory();
    }

    async _saveToHistory(date, summary, via) {
        await addHistoryEntry({
            summary,
            description: this._buildDescription(),
            expiryDate: this._expiryDate ? fmtDate(this._expiryDate) : '',
            issueDate: this._issueDate ? fmtDate(this._issueDate) : '',
            templateName: this._appliedTemplate?.name || this._templateName || '',
            action: this._appliedTemplate?.action || this._templateAction || '',
            via,
        });
        await this._loadHistory();
    }

    async _deleteHistory(id) {
        await deleteHistoryEntry(id);
        await this._loadHistory();
    }

    _openGoogleCalendar(date, summary, via = 'gcal') {
        if (!date) return;
        const pad = n => String(n).padStart(2, '0');
        const fmt = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
        const nextDay = new Date(date); nextDay.setDate(nextDay.getDate() + 1);
        const params = new URLSearchParams({
            action: 'TEMPLATE', text: summary,
            dates: `${fmt(date)}/${fmt(nextDay)}`,
            details: this._buildDescription(),
        });
        window.open(`https://calendar.google.com/calendar/render?${params}`, '_blank', 'noopener,noreferrer');
        this._saveToHistory(date, summary, via);
    }

    _downloadIcs() {
        const date = this._expiryDate;
        if (!date) return;
        const summary = this._buildSummary();
        const ics = generateIcs({
            summary,
            description: this._buildDescription(),
            expiryDate: date,
            reminderDays: this._appliedTemplate?.reminderDays || this._reminderDays,
            reminderDirection: this._appliedTemplate?.reminderDirection || this._reminderDirection,
        });
        const slug = summary.replace(/\n/g, ' ').toLowerCase().replace(/\s+/g, '-').slice(0, 40);
        downloadIcs(ics, `${slug}_${fmtDate(date)}.ics`);
        this._saveToHistory(date, summary, 'ics');
    }

    _addExpiryToCalendar() {
        this._openGoogleCalendar(this._expiryDate, this._buildSummary(), 'gcal-expiry');
    }

    _addIssueDateToCalendar() {
        this._openGoogleCalendar(this._issueDate, this._buildSummary('Issued'), 'gcal-issue');
    }

    /** Re-open a history entry in Google Calendar */
    _replayHistory(entry) {
        const date = entry.expiryDate ? new Date(entry.expiryDate + 'T00:00:00') : null;
        if (!date || isNaN(date)) return;
        const pad = n => String(n).padStart(2, '0');
        const fmt = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
        const nextDay = new Date(date); nextDay.setDate(nextDay.getDate() + 1);
        const params = new URLSearchParams({
            action: 'TEMPLATE', text: entry.summary,
            dates: `${fmt(date)}/${fmt(nextDay)}`,
            details: entry.description || '',
        });
        window.open(`https://calendar.google.com/calendar/render?${params}`, '_blank', 'noopener,noreferrer');
    }

    _replayHistoryIcs(entry) {
        const date = entry.expiryDate ? new Date(entry.expiryDate + 'T00:00:00') : null;
        if (!date || isNaN(date)) return;
        const ics = generateIcs({
            summary: entry.summary,
            description: entry.description || '',
            expiryDate: date,
            reminderDays: 30,
            reminderDirection: 'before',
        });
        const slug = entry.summary.replace(/\n/g, ' ').toLowerCase().replace(/\s+/g, '-').slice(0, 40);
        downloadIcs(ics, `${slug}_${entry.expiryDate}.ics`);
    }

    // ── Render ──

    render() {
        const page = this._pages[this._activePageIndex];
        const pageGroups = this._wordGroups.filter(g => g.pageIndex === this._activePageIndex);
        const assigned = this._wordGroups.filter(g => g.fieldType);
        const selectedGroup = this._selectedGroupIds.size === 1
            ? this._wordGroups.find(g => this._selectedGroupIds.has(g.id)) : null;
        const hasDoc = this._pages.length > 0;
        const expiryDate = this._expiryDate;
        const issueDate = this._issueDate;
        const now = new Date();

        return html`
            <!-- Brain selector -->
            <div class="template-selector" style="border-bottom: none; padding-bottom: 0;">
                <tc-brain-selector
                    ?disabled=${this._brainBusy}
                    @model-change=${this._onBrainModelChange}
                    @load-model=${this._onLoadModel}>
                </tc-brain-selector>
            </div>

            <!-- Template selector -->
            ${this._templates.length ? html`
                <div class="template-selector">
                    <span class="template-selector-label">Templates:</span>
                    ${this._templates.map(t => html`
                        <div class="template-chip
                                    ${this._appliedTemplate?.id === t.id ? 'active' : ''}
                                    ${this._autoMatch?.template?.id === t.id && this._appliedTemplate?.id !== t.id ? 'matched' : ''}"
                             @click=${() => this._selectTemplate(t)}>
                            ${t.name}
                            ${t.fields?.length ? html`<span style="color:#666; font-size:0.85em">(${t.fields.length})</span>` : ''}
                            <button class="delete-btn" @click=${(e) => this._deleteTemplateById(t.id, e)}>&times;</button>
                        </div>
                    `)}
                </div>
            ` : ''}

            <!-- Match banner (shown when any template is applied) -->
            ${this._appliedTemplate ? html`
                <div class="match-banner">
                    <div class="match-info">Matched: ${this._appliedTemplate.name} — ${this._appliedTemplate.action}</div>
                    <div class="match-meta">
                        ${this._autoMatch ? `Confidence: ${(this._autoMatch.score * 100).toFixed(0)}% | ` : ''}
                        ${this._extractedFields.filter(f => f.matched).length}/${this._extractedFields.length} fields found
                    </div>
                    <div class="match-actions">
                        <button class="btn-secondary" @click=${() => this._deselectTemplate()}>Deselect</button>
                        <button class="btn-reject" @click=${() => this._rejectCurrentMatch()}>Wrong match</button>
                    </div>
                </div>
            ` : ''}
<!-- Upload -->
            <div class="upload-row">
                <div class="upload-area" @click=${this._triggerUpload}>
                    ${hasDoc ? 'Upload another document' : 'Upload image or PDF to start'}
                </div>
                ${hasDoc ? html`
                    <button class="btn-primary" @click=${this._extractViaBrain} ?disabled=${this._brainBusy || !this._brainModelId}>
                        🧠 Brain Extract
                    </button>
                    <button class="btn-secondary" @click=${this._openAdjust} ?disabled=${this._processing} title="Crop, perspective deskew, rotate or edit pages">
                        ✂️ Adjust
                    </button>
                    <button class="btn-secondary" @click=${this._autoCrop} ?disabled=${this._processing}>
                        ✨ Auto-Crop
                    </button>
                ` : ''}
                <input id="template-file-input" type="file" accept="image/*,.pdf,application/pdf" hidden
                       @change=${this._handleFile}>
            </div>

            ${this._processing ? html`<progress value="${this._ocrProgress}" max="100"></progress>` : ''}
            <div class="status">${this._status}</div>

            <!-- Add field (dropdown + custom inline) -->
            ${hasDoc ? html`
                <div style="display:flex; gap:6px; align-items:center; margin-bottom:8px; flex-wrap:wrap">
                    <select id="field-type-select" style="padding:4px 8px; font-size:0.82em">
                        ${this._allFieldTypes.map(ft => html`
                            <option value="${ft.value}" style="color:${ft.color}">${ft.label}</option>
                        `)}
                    </select>
                    <button class="btn-primary" style="padding:4px 12px; font-size:0.82em"
                            @click=${() => { const sel = this.renderRoot.querySelector('#field-type-select'); this._addManualField(sel.value); }}>+ Add</button>
                    <span style="color:#444; font-size:0.8em">|</span>
                    <input type="text" placeholder="New custom field..." .value=${this._newCustomName}
                           @input=${e => this._newCustomName = e.target.value}
                           @keydown=${e => { if (e.key === 'Enter') this._addCustomField(); }}
                           style="min-width:100px; max-width:150px; padding:4px 8px; font-size:0.82em">
                    <button class="btn-secondary" style="padding:4px 10px; font-size:0.82em"
                            @click=${this._addCustomField}>+ Custom</button>
                    ${this._customFields.map(cf => html`
                        <span style="font-size:0.75em; color:${cf.color}; display:inline-flex; align-items:center; gap:2px; padding:2px 4px; border:1px solid ${cf.color}33; border-radius:3px">
                            ${cf.label}
                            <button style="background:none;border:none;color:#ff6b6b;cursor:pointer;padding:0 2px;font-size:1em;line-height:1"
                                    @click=${() => this._removeCustomField(cf.value)}>&times;</button>
                        </span>
                    `)}
                </div>
            ` : ''}

            <!-- Page navigation -->
            ${this._pages.length > 1 ? html`
                <div class="page-nav">
                    ${this._pages.map((p, i) => html`
                        <img class="page-thumb ${i === this._activePageIndex ? 'active' : ''}"
                             src="${p.url}" @click=${() => this._activePageIndex = i}>
                    `)}
                </div>
            ` : ''}

            <!-- Toolbar -->
            ${page ? html`
                <div style="margin-bottom:8px">
                    <button class="btn-reocr ${this._reOcrMode ? 'active' : ''}"
                            @click=${this._toggleReOcrMode}
                            ?disabled=${this._processing}>
                        ${this._reOcrMode ? 'Cancel re-OCR' : 'Re-OCR region'}
                    </button>
                </div>
            ` : ''}

            <!-- Document with overlays -->
            ${page ? html`
                <div class="doc-container ${this._reOcrMode ? 'reocr-mode' : ''}"
                     @mousedown=${this._onDocMouseDown}
                     @mousemove=${this._onDocMouseMove}
                     @mouseup=${this._onDocMouseUp}>
                    <img class="doc-image" src="${page.url}" @load=${() => this._observeImageSize()}
                         draggable="false">

                    <!-- Word group overlays (only OCR groups, not manually created field entries) -->
                    ${(() => {
                        // Build a map of OCR group id → assigned field color (from field entries that reference them)
                        const assignedColors = new Map();
                        for (const g of this._wordGroups) {
                            if (!g.fieldType) continue;
                            for (const wi of g.wordIndices) {
                                // Find which OCR group contains this word index
                                for (const og of pageGroups) {
                                    if (!og.fieldType && og.wordIndices.includes(wi)) {
                                        assignedColors.set(og.id, fieldColor(g.fieldType, this._customFields));
                                    }
                                }
                            }
                            // Also color by matching group id directly
                            if (g.fieldType && g.wordIndices.length > 0) {
                                assignedColors.set(g.id, fieldColor(g.fieldType, this._customFields));
                            }
                        }
                        // Only render OCR-originated groups (those without a fieldType, or with wordIndices from OCR)
                        const ocrGroups = pageGroups.filter(g => !g.fieldType);
                        return ocrGroups.map(g => {
                            const s = this._imgScale;
                            const color = assignedColors.get(g.id) || null;
                            const isSelected = this._selectedGroupIds.has(g.id);
                            return html`
                                <div class="word-overlay ${isSelected ? 'in-selection' : ''} ${color ? 'assigned' : ''}"
                                     style="left:${g.bbox.x0 * s}px; top:${g.bbox.y0 * s}px;
                                            width:${(g.bbox.x1 - g.bbox.x0) * s}px; height:${(g.bbox.y1 - g.bbox.y0) * s}px;
                                            ${color ? `border-color:${color}; background:${color}22;` : ''}"
                                     title="${g.combinedText}"
                                     @click=${(e) => this._toggleGroupSelection(g.id, e)}>
                                </div>`;
                        });
                    })()}

                    <!-- Re-OCR selection rectangle -->
                    ${this._reOcrRect ? (() => {
                        const s = this._imgScale;
                        const r = this._reOcrRect;
                        return html`<div class="reocr-rect"
                            style="left:${r.x0 * s}px; top:${r.y0 * s}px;
                                   width:${(r.x1 - r.x0) * s}px; height:${(r.y1 - r.y0) * s}px">
                        </div>`;
                    })() : ''}
                </div>
            ` : ''}

            <!-- Extracted fields & actions (when template is applied) -->
            ${this._appliedTemplate && this._extractedFields.length ? html`
                <div class="fields-summary">
                    <h3>Extracted Fields</h3>
                    ${this._extractedFields.map((f, i) => {
                        const color = fieldColor(f.type, this._customFields);
                        const label = this._allFieldTypes.find(ft => ft.value === f.type)?.label || f.type;
                        const val = f.dateStr || f.anchor || '';
                        return html`
                            <div class="field-item">
                                <span class="field-dot" style="background:${color}"></span>
                                <span style="min-width:80px">${label}:</span>
                                <input type="text" .value=${val}
                                       placeholder="${f.matched ? '' : 'not found — type value'}"
                                       style="border-color:${f.matched ? '#555' : '#ff6b6b'}"
                                       @input=${e => this._updateExtractedField(i, e.target.value)}>
                                ${val ? html`<button class="btn-secondary" style="padding:3px 8px; font-size:0.75em; white-space:nowrap"
                                       @click=${() => this._applyExtractedField(f.type, val, f.dateFormat)}
                                       title="Copy to annotated fields">Apply</button>` : ''}
                            </div>`;
                    })}
                </div>

                <!-- Calendar actions -->
                <div class="actions-section">
                    <h3>Create Reminder</h3>
                    ${expiryDate ? html`
                        <div class="extracted-date ${expiryDate < now ? 'past' : ''}">
                            Expiry: ${fmtDate(expiryDate)} ${expiryDate < now ? '(past)' : ''}
                        </div>
                    ` : html`
                        <div class="config-row">
                            <label>Manual date:</label>
                            <input type="text" placeholder="YYYY-MM-DD" .value=${this._manualDate}
                                   @input=${e => this._manualDate = e.target.value}>
                        </div>
                    `}
                    ${issueDate ? html`
                        <div style="font-size:0.85em; color:#4285F4; margin-bottom:6px">
                            Issue date: ${fmtDate(issueDate)}
                        </div>
                    ` : ''}
                    <div class="actions-row">
                        <button class="btn-download" @click=${this._downloadIcs}
                                title="100% offline calendar file — no third-party data transfer"
                                ?disabled=${!expiryDate && !this._manualDate}>Download .ics (offline)</button>
                        <button class="btn-gcal" @click=${this._addExpiryToCalendar}
                                title="External third party: opens calendar.google.com and transfers title, date &amp; details to Google"
                                ?disabled=${!expiryDate && !this._manualDate}>Expiry → Google Calendar ↗</button>
                        ${issueDate ? html`
                            <button class="btn-gcal" style="background:#1a73e8" @click=${this._addIssueDateToCalendar}
                                    title="External third party: opens calendar.google.com and transfers title, date &amp; details to Google">
                                Issue → Google Calendar ↗</button>
                        ` : ''}
                    </div>
                </div>
            ` : ''}

            <!-- (selection panel moved to sticky pane) -->

            <!-- Annotated fields -->
            ${assigned.length ? html`
                <div class="fields-summary">
                    <h3>Annotated Fields</h3>
                    ${assigned.map((g, ai) => {
                        const ft = this._allFieldTypes.find(f => f.value === g.fieldType);
                        const label = ft?.label || g.fieldType;
                        const isCustom = g.fieldType?.startsWith('custom_');
                        const isDate = g.fieldType?.endsWith('_date');
                        return html`
                            <div class="field-item">
                                <!-- Reorder arrows -->
                                <div style="display:flex; flex-direction:column; gap:1px; margin-right:2px">
                                    <button style="background:none;border:none;color:${ai === 0 ? '#333' : '#888'};cursor:pointer;padding:0;font-size:0.7em;line-height:1"
                                            @click=${() => this._moveField(g.id, -1)} ?disabled=${ai === 0}>&#9650;</button>
                                    <button style="background:none;border:none;color:${ai === assigned.length - 1 ? '#333' : '#888'};cursor:pointer;padding:0;font-size:0.7em;line-height:1"
                                            @click=${() => this._moveField(g.id, 1)} ?disabled=${ai === assigned.length - 1}>&#9660;</button>
                                </div>
                                <span class="field-dot" style="background:${fieldColor(g.fieldType, this._customFields)}"></span>
                                ${isCustom ? html`
                                    <input type="text" .value=${label}
                                           @change=${e => this._renameCustomField(g.fieldType, e.target.value)}
                                           style="min-width:60px; max-width:90px; font-weight:600; font-size:0.82em; padding:2px 4px">
                                ` : html`
                                    <span style="min-width:70px; font-size:0.82em">${label}</span>
                                `}
                                <!-- Date format selector -->
                                ${isDate ? html`
                                    <select .value=${g.dateFormat || 'DD.MM.YYYY'}
                                            @change=${e => this._setDateFormat(g.id, e.target.value)}
                                            style="padding:2px 4px; font-size:0.75em; max-width:100px">
                                        ${DATE_FORMAT_TOKENS.map(t => html`
                                            <option value="${t}" ?selected=${g.dateFormat === t}>${t}</option>
                                        `)}
                                    </select>
                                ` : ''}
                                <input type="text" .value=${g.combinedText}
                                       placeholder="Type value..."
                                       @input=${e => this._updateGroupText(g.id, e.target.value)}>
                                <button class="remove-btn" @click=${() => this._unassignField(g.id)}>&times;</button>
                            </div>`;
                    })}
                </div>
            ` : ''}

            <!-- (add field moved to top) -->

            <!-- (save section moved to sticky pane) -->

            <!-- Calendar actions -->
            ${hasDoc ? html`
                <div class="actions-section">
                    <h3>Create Reminder</h3>
                    ${expiryDate ? html`
                        <div class="extracted-date ${expiryDate < now ? 'past' : ''}">
                            Expiry: ${fmtDate(expiryDate)} ${expiryDate < now ? '(past)' : ''}
                        </div>
                    ` : ''}
                    ${issueDate ? html`
                        <div style="font-size:0.85em; color:#4285F4; margin-bottom:6px">
                            Issue date: ${fmtDate(issueDate)}
                        </div>
                    ` : ''}
                    <div class="config-row">
                        <label>Manual date:</label>
                        <input type="text" placeholder="YYYY-MM-DD" .value=${this._manualDate}
                               @input=${e => this._manualDate = e.target.value}>
                    </div>
                    <div class="actions-row">
                        <button class="btn-download" @click=${this._downloadIcs}
                                title="100% offline calendar file — no third-party data transfer"
                                ?disabled=${!expiryDate && !this._manualDate}>Download .ics (offline)</button>
                        <button class="btn-gcal" @click=${this._addExpiryToCalendar}
                                title="External third party: opens calendar.google.com and transfers title, date &amp; details to Google"
                                ?disabled=${!expiryDate && !this._manualDate}>Expiry → Google Calendar ↗</button>
                        ${issueDate ? html`
                            <button class="btn-gcal" style="background:#1a73e8" @click=${this._addIssueDateToCalendar}
                                    title="External third party: opens calendar.google.com and transfers title, date &amp; details to Google">
                                Issue → Google Calendar ↗</button>
                        ` : ''}
                    </div>
                </div>
            ` : ''}

            <!-- History -->
            ${this._history.length ? html`
                <div class="history-section">
                    <h3>History (${this._history.length})</h3>
                    ${this._history.map(h => html`
                        <div class="history-item">
                            <span class="hi-date">${h.expiryDate || '—'}</span>
                            <span class="hi-summary">${h.summary}</span>
                            <span class="hi-via">${h.via || '?'}</span>
                            <span class="hi-meta">${h.createdAt?.slice(0, 10)}</span>
                            <button class="btn-gcal" style="padding:3px 8px" @click=${() => this._replayHistory(h)}
                                    title="External third party: opens calendar.google.com with this event">GCal ↗</button>
                            <button class="btn-download" style="padding:3px 8px" @click=${() => this._replayHistoryIcs(h)}
                                    title="Download .ics">.ics</button>
                            <button class="btn-danger" style="padding:3px 6px" @click=${() => this._deleteHistory(h.id)}
                                    title="Remove from history">&times;</button>
                        </div>
                    `)}
                </div>
            ` : ''}

            ${this._ocrText ? html`
                <details>
                    <summary>Raw OCR Text</summary>
                    <pre>${this._ocrText}</pre>
                </details>
            ` : ''}

            <!-- Sticky bottom pane: selection + save -->
            ${(this._selectedGroupIds.size > 0 || hasDoc) ? html`
                <div class="sticky-pane">
                    ${this._selectedGroupIds.size > 0 ? (() => {
                        const fullText = this._selectionText;
                        const chars = [...fullText];
                        const start = this._sliceStart;
                        const end = this._sliceEnd;
                        const extracted = fullText.slice(start, end);

                        // Crop preview of selected region
                        const selectedGroups = this._wordGroups.filter(g => this._selectedGroupIds.has(g.id));
                        const cropPageIdx = selectedGroups[0]?.pageIndex ?? this._activePageIndex;
                        const cropPage = this._pages[cropPageIdx];
                        let cropHtml = '';
                        if (cropPage && selectedGroups.length) {
                            const pad = 15;
                            const ub = {
                                x0: Math.max(0, Math.min(...selectedGroups.map(g => g.bbox.x0)) - pad),
                                y0: Math.max(0, Math.min(...selectedGroups.map(g => g.bbox.y0)) - pad),
                                x1: Math.min(cropPage.width, Math.max(...selectedGroups.map(g => g.bbox.x1)) + pad),
                                y1: Math.min(cropPage.height, Math.max(...selectedGroups.map(g => g.bbox.y1)) + pad),
                            };
                            const rw = ub.x1 - ub.x0, rh = ub.y1 - ub.y0;
                            const ps = Math.min(280 / rw, 70 / rh, 3);
                            cropHtml = html`
                                <div class="preview-crop" style="width:${rw * ps}px; height:${rh * ps}px">
                                    <img src="${cropPage.url}" draggable="false"
                                         style="position:absolute; left:${-ub.x0 * ps}px; top:${-ub.y0 * ps}px; width:${cropPage.width * ps}px">
                                </div>`;
                        }

                        // Build per-char color map from assigned ranges
                        const charColors = new Array(chars.length).fill(null);
                        for (const r of this._assignedRanges) {
                            for (let ci = r.start; ci < r.end && ci < chars.length; ci++) {
                                charColors[ci] = r.color;
                            }
                        }

                        return html`
                            <div class="field-panel">
                                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap">
                                    <div style="display:flex; align-items:baseline; gap:8px; flex-wrap:wrap">
                                        <h3 style="margin:0">${this._selectedGroupIds.size} selected</h3>
                                        <span style="font-size:0.75em; color:#94a3b8">Click a highlighted block again to deselect</span>
                                    </div>
                                    <button class="btn-secondary" style="padding:3px 10px; font-size:0.8em"
                                            @click=${this._clearSelection}>Clear / Done</button>
                                </div>

                                ${cropHtml}

                                <div class="extraction-preview">
                                    <div class="char-display">
                                        ${chars.map((c, i) => {
                                            const inRange = i >= start && i < end;
                                            const assigned = charColors[i];
                                            const bg = assigned
                                                ? assigned + '55'
                                                : inRange ? 'rgba(0,201,167,0.35)' : null;
                                            const clr = (assigned || inRange) ? '#fff' : null;
                                            const border = assigned ? `1px solid ${assigned}` : null;
                                            return html`<span class="char-box"
                                                style="${bg ? `background:${bg};` : ''}${clr ? `color:${clr};` : ''}${border ? `border-bottom:${border};` : ''}"
                                            >${c === ' ' ? '\u00B7' : c}</span>`;
                                        })}
                                    </div>
                                    <div class="range-row">
                                        <label>From</label>
                                        <input type="range" min="0" .max=${String(chars.length)} .value=${String(start)}
                                               @input=${e => { this._sliceStart = Math.min(+e.target.value, this._sliceEnd); }}>
                                        <span class="range-val">${start}</span>
                                    </div>
                                    <div class="range-row">
                                        <label>To</label>
                                        <input type="range" min="0" .max=${String(chars.length)} .value=${String(end)}
                                               @input=${e => { this._sliceEnd = Math.max(+e.target.value, this._sliceStart); }}>
                                        <span class="range-val">${end}</span>
                                    </div>
                                    <div class="extracted-value">
                                        ${extracted ? html`Extracted: <strong>${extracted}</strong>` : html`(adjust sliders to extract a sub-range)`}
                                    </div>
                                </div>

                                <!-- Assigned ranges from this selection -->
                                ${this._assignedRanges.length ? html`
                                    <div style="margin-bottom:6px; font-size:0.8em">
                                        ${this._assignedRanges.map((r, ri) => html`
                                            <span style="display:inline-flex; align-items:center; gap:3px; margin-right:8px;
                                                         padding:2px 6px; border-radius:3px; border:1px solid ${r.color}; color:${r.color}">
                                                ${r.label}: "${fullText.slice(r.start, r.end)}"
                                                <button style="background:none;border:none;color:#ff6b6b;cursor:pointer;padding:0;font-size:1.1em;line-height:1"
                                                        @click=${() => { this._assignedRanges = this._assignedRanges.filter((_, j) => j !== ri); }}>&times;</button>
                                            </span>
                                        `)}
                                    </div>
                                ` : ''}

                                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap">
                                    <select id="assign-field-select" style="padding:4px 8px; font-size:0.85em; flex:1; min-width:120px">
                                        ${this._allFieldTypes.map(ft => html`
                                            <option value="${ft.value}" style="color:${ft.color}">${ft.label}</option>
                                        `)}
                                    </select>
                                    <button class="btn-primary" style="padding:5px 14px; font-size:0.85em"
                                            @click=${() => { const sel = this.renderRoot.querySelector('#assign-field-select'); this._assignField(sel.value); }}>Assign</button>
                                    <span style="color:#444; font-size:0.8em">|</span>
                                    <input type="text" placeholder="New custom..." .value=${this._newCustomName}
                                           @input=${e => this._newCustomName = e.target.value}
                                           @keydown=${e => { if (e.key === 'Enter') this._addCustomField(); }}
                                           style="min-width:80px; max-width:120px; padding:4px 6px; font-size:0.82em">
                                    <button class="btn-secondary" style="padding:4px 8px; font-size:0.82em"
                                            @click=${this._addCustomField}>+</button>
                                </div>
                            </div>`;
                    })() : ''}

                    ${hasDoc ? html`
                        <div class="save-section">
                            <input type="text" placeholder="Template name"
                                   .value=${this._templateName}
                                   @input=${e => this._templateName = e.target.value}
                                   style="min-width:100px">
                            <select @change=${e => this._templateAction = e.target.value}>
                                ${DEFAULT_ACTIONS.map(a => html`
                                    <option value="${a}" ?selected=${a === this._templateAction}>${a}</option>`)}
                            </select>
                            <select @change=${e => this._reminderDays = +e.target.value}>
                                <option value="7" ?selected=${this._reminderDays === 7}>1w</option>
                                <option value="14" ?selected=${this._reminderDays === 14}>2w</option>
                                <option value="30" ?selected=${this._reminderDays === 30}>1m</option>
                                <option value="90" ?selected=${this._reminderDays === 90}>3m</option>
                            </select>
                            <select @change=${e => this._reminderDirection = e.target.value}>
                                <option value="before" ?selected=${this._reminderDirection === 'before'}>before</option>
                                <option value="after" ?selected=${this._reminderDirection === 'after'}>after</option>
                            </select>
                            ${this._appliedTemplate ? html`
                                <button class="btn-update" @click=${this._updateAppliedTemplate}
                                        ?disabled=${!assigned.length}>Update</button>
                            ` : html`
                                <button class="btn-primary" @click=${this._saveCurrentTemplate}
                                        ?disabled=${!this._templateName.trim() || !assigned.length}>Save</button>
                            `}
                        </div>
                    ` : ''}
                </div>
            ` : ''}

            ${this._adjustOpen && this._adjustFile ? html`
                <div class="adjust-dialog" @click=${e => { if (e.target === e.currentTarget) this._closeAdjust(); }}>
                    <div class="adjust-shell" @click=${e => e.stopPropagation()}>
                        <tc-pdf-adjust
                            .file=${this._adjustFile}
                            .pageNum=${(this._activePageIndex || 0) + 1}
                            .embedded=${true}
                            @pdf-adjust-save=${this._onAdjustSave}
                            @pdf-adjust-close=${this._closeAdjust}>
                        </tc-pdf-adjust>
                    </div>
                </div>
            ` : ''}
        `;
    }
}

if (!customElements.get('tc-template-editor')) {
    customElements.define('tc-template-editor', TemplateEditor);
}
