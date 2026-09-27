/**
 * Doc Organizer — scan management tool.
 *
 * Select a folder via File System Access API → list all PDFs/images →
 * preview thumbnails or table → select, reorder, crop, rotate, OCR,
 * and save as named scan or bundle set.
 */

import {css, html, LitElement, nothing} from 'lit';
import {unsafeHTML} from 'lit/directives/unsafe-html.js';
import {live} from 'lit/directives/live.js';
import {onOcrStatus, recognize as ocrRecognize, renderPdfPage} from '/components/ocr-engine/ocr-engine.js';
import {saveScanSet, getAllScanSets, deleteScanSet, getConfig, setConfig} from './scan-store.js';
import {
    loadHistory, recordSeries, forgetSeries, suggestSeries, seriesPatch, seriesLabel,
    seriesKey, seriesDiff,
} from './series-history.js';
import {PDFDocument, rgb, StandardFonts} from 'pdf-lib';
import {brain} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';
import '/website-commons/js/button.js';

/* ── helpers ── */

const IMG_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'tiff', 'tif', 'avif']);
const PDF_EXT = 'pdf';
const DOC_EXTS = new Set(['docx', 'xlsx', 'xls', 'txt', 'md', 'odt']);

function ext(name) { return (name.split('.').pop() || '').toLowerCase(); }
function isImage(name) { return IMG_EXTS.has(ext(name)); }
function isPdf(name) { return ext(name) === PDF_EXT; }
function isDoc(name) { return DOC_EXTS.has(ext(name)); }
function isMd(name) { return ext(name) === 'md'; }
/** Supported for renaming/moving even if preview is unavailable */
function isSupported(name) { return isImage(name) || isPdf(name) || isDoc(name); }

/* ── document markdown ──
 * Fields + OCR text travel *inside* the PDF as an attached .md, so a filed
 * document is one file, never a document plus a sidecar.
 */

/** Every form field, as `yaml_key` → organize property. Custom fields go in as `x_<name>`. */
const MD_FIELDS = [
    ['category', 'category'], ['subcategory', 'subCategory'], ['thirdlevel', 'thirdLevel'], ['fourthlevel', 'fourthLevel'],
    ['title', 'title'], ['date', 'date'], ['time', 'time'],
    ['what', 'what'], ['who', 'who'], ['to_whom', 'toWhom'],
    ['amount', 'amount'], ['ids', 'ids'], ['expiry_date', 'expiryDate'],
    ['due_date', 'dueDate'], ['additional', 'additional'],
];
const MD_DATE_KEYS = new Set(['date', 'expiryDate', 'dueDate']);
const MD_CUSTOM_PREFIX = 'x_';

const mdQuote = (v) => `"${String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const mdUnquote = (v) => String(v).trim()
    .replace(/^['"]|['"]$/g, '')          // drop the wrapping quotes …
    .replace(/\\(["\\])/g, '$1')          // … and undo the escaping the writer added
    .trim();

/** Read the YAML front matter of a document markdown back into organize props. */
function parseMdFrontMatter(text) {
    if (!text) return null;
    const match = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!match) return null;

    const byKey = new Map(MD_FIELDS);
    const props = {};
    const metadata = [];
    for (const line of match[1].split('\n')) {
        const at = line.indexOf(':');
        if (at < 0) continue;
        const rawKey = line.slice(0, at).trim();
        const value = mdUnquote(line.slice(at + 1));

        if (rawKey.startsWith(MD_CUSTOM_PREFIX)) {
            const field = rawKey.slice(MD_CUSTOM_PREFIX.length).replace(/_/g, ' ').trim();
            if (field) metadata.push({field, value});
            continue;
        }
        const key = byKey.get(rawKey);
        if (!key) continue;
        props[key] = MD_DATE_KEYS.has(key) ? (toIsoDate(value) || value) : value;
    }
    if (metadata.length) props.metadata = metadata;
    props.mdLoaded = true;
    return props;
}

/**
 * Options for a folder <select>.
 *
 * Two traps, both of which broke loading a series:
 *  - `?selected` writes the *attribute*, i.e. `defaultSelected`. Once a select has
 *    been touched the browser ignores it, so a programmatic change never showed.
 *    `.selected` writes the property and does move the selection.
 *  - A value that isn't among the options can't be selected at all. A series can
 *    name a folder that doesn't exist in this destination yet, so the current
 *    value is always offered, marked as not-yet-created.
 */
function folderOptions(list, current, emptyLabel = 'None') {
    const value = current || '';
    const known = list || [];
    const missing = value && !known.includes(value);
    return html`
        <option value="" .selected=${!value}>${emptyLabel}</option>
        ${known.map(c => html`<option value=${c} .selected=${c === value}>${c}</option>`)}
        ${missing ? html`<option value=${value} .selected=${true}>${value} (new)</option>` : nothing}
    `;
}

/** Form label with a big emoji up front — the part you spot without reading. */
function fieldLabel(emoji, text, fixed = false) {
    return html`<span class="field-label${fixed ? ' fixed' : ''}"><span class="emo">${emoji}</span>${text}</span>`;
}

function humanSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
}

/** Loose date-like check for initial listing: digit...digit...digit */
const NAMING_RE = /[\d]+.+[\d]+.+[\d].+/;
function isNamedProperly(filename) {
    return NAMING_RE.test(filename);
}

/** Target category folders for filing documents. */
const CATEGORY_FOLDERS = [
    '01_Finanzamt_Tax',
    '02_Employment_Education',
    '03_Insurance',
    '04_Housing_Utilities',
    '05_Health',
    '06_Invoices_Receipts',
    '07_Identity_Legal',
    '08_Transportation',
];

/** Match a "NN_…" prefix; returns the digits string, or null if not prefixed. */
function categoryPrefix(name) {
    const m = String(name).match(/^(\d+)_/);
    return m ? m[1] : null;
}

/** Merge the predefined category list with the actual top-level folder names.
 *  When an actual folder shares a digit prefix with a predefined entry, the
 *  actual folder name wins (e.g. "01_Legal" replaces "01_Finanzamt_Tax").
 *  Returns {categories, rootSubs} where rootSubs are top-level folders that
 *  do not look like categories (no digit prefix). */
function mergeCategories(predefined, actual) {
    const byPrefix = new Map();
    const noPrefix = [];
    for (const p of predefined) {
        const pfx = categoryPrefix(p);
        if (pfx) byPrefix.set(pfx, p);
        else noPrefix.push(p);
    }
    const rootSubs = [];
    for (const a of actual) {
        const pfx = categoryPrefix(a);
        if (pfx) byPrefix.set(pfx, a);           // actual wins by shared prefix
        else rootSubs.push(a);
    }
    const withPrefix = [...byPrefix.entries()]
        .sort((a, b) => parseInt(a[0], 10) - parseInt(b[0], 10))
        .map(([, name]) => name);
    return {
        categories: [...withPrefix, ...noPrefix.sort()],
        rootSubs: rootSubs.sort(),
    };
}

function baseName(name) { return name.replace(/\.[^.]+$/, ''); }

/** Sanitize a string for safe use as a filename component.
 * Spaces → _, other non-alphanumeric → -, diacritics preserved.
 * Mixed runs of -_ (e.g. "-_-", "_-_") collapse to a single dash.
 */
function slugifyTitle(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/\s+/g, '_')
        .replace(/[^\p{L}\p{N}_-]/gu, '-')
        .replace(/[-_]{2,}/g, m => m.includes('-') ? '-' : '_')
        .replace(/^[-_]+|[-_]+$/g, '')
        .slice(0, 80);
}

/* ── dates ──
 * Everything ends up as YYYY-MM-DD: it reads unambiguously and it is the only
 * shape that sorts correctly in a file listing. Day-first documents (11.04.2024)
 * sort by day-of-month otherwise, which is useless.
 */

const MONTH_NAMES = {
    jan: 1, january: 1, januar: 1, janner: 1,
    feb: 2, february: 2, februar: 2,
    mar: 3, march: 3, marz: 3, mrz: 3, maerz: 3,
    apr: 4, april: 4,
    may: 5, mai: 5,
    jun: 6, june: 6, juni: 6,
    jul: 7, july: 7, juli: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, okt: 10, oktober: 10,
    nov: 11, november: 11,
    dec: 12, december: 12, dez: 12, dezember: 12,
};

const WEEKDAY_NAMES = new Set([
    'mon', 'monday', 'montag', 'tue', 'tues', 'tuesday', 'dienstag',
    'wed', 'wednesday', 'mittwoch', 'thu', 'thur', 'thurs', 'thursday', 'donnerstag',
    'fri', 'friday', 'freitag', 'sat', 'saturday', 'samstag', 'sonnabend',
    'sun', 'sunday', 'sonntag',
]);

/** 2-digit year → the century that makes sense: 98 → 1998, 26 → 2026, 40 → 1940. */
function expandYear(y) {
    const n = +y;
    if (String(y).length === 4) return n;
    const cutoff = new Date().getFullYear() + 10;
    return 2000 + n <= cutoff ? 2000 + n : 1900 + n;
}

/** Format y/m/d as ISO, or null when it isn't a real calendar date (31.02 …). */
function isoIfValid(y, m, d) {
    if (!(y >= 1000 && y <= 9999) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Parse a whole string that is meant to be a date into YYYY-MM-DD.
 *   "11.04.2024" "11/4/24" "11042024" "110424"  → 2024-04-11
 *   "11 Apr 2024" "11. April 2024" "Apr 11, 2024" "11th April 2024" → 2024-04-11
 *   "2024-04-11" "2024/4/11" "20240411"         → 2024-04-11
 * Day-first when the numbers alone are ambiguous — that is what European
 * documents mean; a first number above 12, or a month name, settles it.
 * With `allowPartial` (typing into a date field) missing parts fall back to
 * today: "11 3" → this year, "11" → this year and month.
 * Returns null when the string is not a date; callers keep the user's text.
 */
function parseDateToIso(raw, {allowPartial = false} = {}) {
    if (raw === null || raw === undefined) return null;
    let s = String(raw).trim().toLowerCase();
    if (!s) return null;

    s = s.replace(/[äàâ]/g, 'a').replace(/[öô]/g, 'o').replace(/[üû]/g, 'u').replace(/ß/g, 'ss');
    s = s.replace(/(\d)\s*(st|nd|rd|th)\b/g, '$1');            // 11th → 11
    s = s.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2');   // 11apr24

    const nums = [];
    let month = 0;
    for (const token of s.split(/[^a-z0-9]+/).filter(Boolean)) {
        if (/^\d+$/.test(token)) { nums.push(token); continue; }
        if (WEEKDAY_NAMES.has(token)) continue;
        const named = MONTH_NAMES[token];
        if (!named || month) return null;      // a word we don't know, or two months
        month = named;
    }
    if (!nums.length && !month) return null;

    const thisYear = new Date().getFullYear();

    if (month) {
        if (nums.length >= 2) {
            const [a, b] = nums;
            return a.length === 4
                ? isoIfValid(+a, month, +b)                     // 2024 Apr 11
                : isoIfValid(expandYear(b), month, +a);         // 11 Apr 2024 / Apr 11, 2024
        }
        if (nums.length === 1) {
            const n = nums[0];
            if (n.length === 4) return isoIfValid(+n, month, 1);            // Apr 2024
            return allowPartial ? isoIfValid(thisYear, month, +n) : null;   // 11 Apr
        }
        return allowPartial ? isoIfValid(thisYear, month, 1) : null;        // April
    }

    // One unbroken run of digits.
    if (nums.length === 1) {
        const n = nums[0];
        if (n.length === 8) {
            const y = +n.slice(0, 4);
            if (y >= 1900 && y <= 2099) {
                const iso = isoIfValid(y, +n.slice(4, 6), +n.slice(6, 8));   // 20240411
                if (iso) return iso;
            }
            return isoIfValid(expandYear(n.slice(4, 8)), +n.slice(2, 4), +n.slice(0, 2)); // 11042024
        }
        if (n.length === 6) return isoIfValid(expandYear(n.slice(4, 6)), +n.slice(2, 4), +n.slice(0, 2));
        if (n.length <= 2 && allowPartial) return isoIfValid(thisYear, new Date().getMonth() + 1, +n);
        return null;
    }

    if (nums.length >= 3) {
        const [a, b, c] = nums;
        // 2024-04-11 — and if the middle number can't be a month, the two were
        // swapped somewhere upstream (2002-17-08), so try it the other way round.
        if (a.length === 4) return isoIfValid(+a, +b, +c) || isoIfValid(+a, +c, +b);
        if (c.length !== 4 && c.length !== 2) return null;
        let d = +a, m = +b;
        if (d <= 12 && m > 12) { [d, m] = [m, d]; }             // 04/25/2024 is US order
        return isoIfValid(expandYear(c), m, d);
    }

    // Two numbers: month + year, or (while typing) day + month.
    const [a, b] = nums;
    if (b.length === 4) return isoIfValid(+b, +a, 1);           // 04 2024
    if (!allowPartial) return null;
    let d = +a, m = +b;
    if (d <= 12 && m > 12) { [d, m] = [m, d]; }
    return isoIfValid(thisYear, m, d);
}

/* Date shapes worth hunting for inside a filename or a page of OCR text.
 * `\b` is useless here — filenames are full of underscores, which count as word
 * characters — so each pattern eats a non-alphanumeric lead-in instead. */
const EDGE = '(?:^|[^\\dA-Za-z])';
const END = '(?![\\dA-Za-z])';
const DATE_PATTERNS = [
    new RegExp(`${EDGE}\\d{4}[-.\/]\\d{1,2}[-.\/]\\d{1,2}${END}`),                         // 2024-04-11
    new RegExp(`${EDGE}\\d{1,2}[-.\/]\\d{1,2}[-.\/]\\d{2,4}${END}`),                       // 11.04.2024
    new RegExp(`${EDGE}\\d{1,2}\\.?\\s*[a-zäöü]{3,9}\\.?,?\\s*\\d{2,4}${END}`, 'i'),       // 11. April 2024
    new RegExp(`${EDGE}[a-zäöü]{3,9}\\.?\\s*\\d{1,2}(?:st|nd|rd|th)?,?\\s*\\d{2,4}${END}`, 'i'), // Apr 11, 2024
    new RegExp(`${EDGE}\\d{8}${END}`),                                                     // 11042024
];

/** First parsable date inside a longer string, or null. */
function findDateInText(text) {
    if (!text) return null;
    const s = String(text);
    for (const re of DATE_PATTERNS) {
        const hit = s.match(re);
        if (hit) {
            const iso = parseDateToIso(hit[0]);
            if (iso) return iso;
        }
    }
    return null;
}

/** Normalize free-form user input to YYYY-MM-DD, or hand back what they typed. */
function normalizeDateInput(str) {
    if (!str) return str;
    const s = String(str).trim();
    if (!s) return s;
    return parseDateToIso(s, {allowPartial: true}) || findDateInText(s) || str;
}

/** Normalize a date string (or find one inside it) to YYYY-MM-DD, or null. */
function toIsoDate(raw) {
    if (!raw) return null;
    return parseDateToIso(raw) || findDateInText(raw);
}

/** A real YYYY-MM-DD, not just something shaped like one (2002-17-81 is not). */
function isIsoDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
    const [y, m, d] = value.split('-').map(Number);
    return isoIfValid(y, m, d) === value;
}

export class DocOrganizer extends LitElement {

    /* ─────────── styles ─────────── */

    static get styles() {
        return css`
            :host {
                display: block; font-family: system-ui, sans-serif;
                width: 100%; margin: 0 auto; padding: 4px 8px 200px;
                box-sizing: border-box;
                --accent: #00C9A7;
                --surface: #1a1a1a;
                --surface2: #222;
                --border: #333;
                --border-hover: #555;
                --text: #eee;
                --text-muted: #999;
                --text-dim: #666;
                --danger: #dc3545;
                --blue: #4285F4;
                --red: #ff6b6b;
                --purple: #a78bfa;
            }

            /* ── toolbar ── */
            .toolbar {
                display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
                padding: 10px 0; border-bottom: 1px solid var(--border); margin-bottom: 12px;
            }
            .toolbar-group {
                display: flex; align-items: center; gap: 6px;
            }
            .toolbar-group label { font-size: 0.8em; color: var(--text-muted); }

            /* ── buttons ── */
            button {
                padding: 8px 16px; border: none; border-radius: 6px;
                cursor: pointer; font-size: 0.9em;
            }
            .btn-primary { background: var(--accent); color: #000; font-weight: 600; }
            .btn-primary:hover { background: #00b396; }
            .btn-primary:disabled { opacity: 0.4; cursor: not-allowed; }
            .btn-secondary { background: var(--border); color: var(--text); }
            .btn-secondary:hover { background: #444; }
            .btn-danger { background: var(--danger); color: white; font-size: 0.8em; padding: 4px 10px; }
            .btn-icon {
                background: var(--surface2); border: 1px solid #444; color: #ccc;
                width: 32px; height: 32px; padding: 0;
                display: inline-flex; align-items: center; justify-content: center;
                border-radius: 4px; font-size: 1.1em;
            }
            .btn-icon:hover { border-color: var(--accent); color: #fff; }
            .btn-icon.active { border-color: var(--accent); background: rgba(0,201,167,0.15); color: var(--accent); }

            /* ── thumb size slider ── */
            input[type="range"] { accent-color: var(--accent); height: 18px; width: 100px; }

            /* ── source cards grid ── */
            .source-grid {
                display: grid; gap: 16px;
                grid-template-columns: repeat(auto-fill, minmax(var(--card-w, 280px), 1fr));
            }

            /* ── polaroid source card ── */
            .source-card {
                background: #fff; border-radius: 8px;
                box-shadow: 0 2px 12px rgba(0,0,0,0.35), 0 1px 3px rgba(0,0,0,0.2);
                cursor: pointer;
                transition: box-shadow 0.2s, transform 0.15s;
                position: relative;
                min-width: 340px;
                max-width: 960px;
            }
            .source-card:hover {
                box-shadow: 0 4px 20px rgba(0,0,0,0.5);
                transform: translateY(-2px);
            }
            .source-card.active {
                box-shadow: 0 0 0 2px var(--accent), 0 4px 20px rgba(0,201,167,0.25);
            }
            .source-card.filed {
                filter: grayscale(1) opacity(0.5);
                border: 1px dashed #ccc;
            }
            .source-card.modified {
                border: 2px solid #ffa726;
            }
            .source-card.modified.active {
                box-shadow: 0 0 0 2px #ffa726, 0 4px 20px rgba(255,167,38,0.25);
            }
            .source-card .card-preview {
                width: 100%; aspect-ratio: 3/4;
                background: #f0f0f0; display: flex;
                align-items: center; justify-content: center;
                overflow: hidden; position: relative;
                border-radius: 8px 8px 0 0;
            }
            .source-card .card-preview img {
                max-width: 100%; max-height: 100%;
                object-fit: contain; display: block;
            }
            .text-layer {
                position: absolute; inset: 0;
                pointer-events: none;
                user-select: text;
                overflow: hidden;
            }
            .text-item {
                position: absolute;
                color: transparent;
                pointer-events: auto;
                cursor: text;
                white-space: nowrap;
                transform-origin: left top;
                line-height: 1;
            }
            .text-item::selection {
                background: rgba(66, 133, 244, 0.3);
            }
            .card-preview .loading-placeholder {
                display: flex; flex-direction: column; align-items: center; gap: 8px;
                color: #aaa; font-size: 0.7em; text-align: center; padding: 10px;
            }
            .spinner {
                width: 20px; height: 20px; border: 2px solid #ccc; border-top-color: var(--accent);
                border-radius: 50%; animation: spin 1s linear infinite;
            }
            @keyframes spin { to { transform: rotate(360deg); } }
            .source-card .card-check-all {
                position: absolute; top: 8px; left: 8px; z-index: 5;
                width: 20px; height: 20px; accent-color: var(--accent);
                cursor: pointer;
            }
            .source-card .used-badge {
                position: absolute; top: 8px; right: 8px; z-index: 5;
                background: rgba(0,201,167,0.85); color: #000;
                font-size: 0.65em; font-weight: 700;
                padding: 2px 6px; border-radius: 8px;
                text-transform: uppercase;
            }
            .source-card .card-footer {
                padding: 8px 10px;
                background: #fff; color: #333;
            }
            .source-card .card-source-name {
                font-size: 0.78em; font-weight: 600; color: #444;
                margin-bottom: 4px;
                display: flex; align-items: center; gap: 5px;
            }
            .source-card .name-badge {
                flex: none;
                width: 8px; height: 8px; border-radius: 50%;
            }
            .source-card .name-badge.ok { background: #22c55e; }
            .source-card .name-badge.bad { background: #ef4444; }
            .date-square {
                display: inline-block; flex: none;
                width: 10px; height: 10px;
                border-radius: 2px; margin-right: 6px;
                vertical-align: middle;
                border: 1px solid rgba(0,0,0,0.2);
            }
            .date-square.ok { background: #22c55e; }
            .date-square.bad { background: #ffa726; }
            .date-square.empty { background: #555; }
            .date-input-row { display: flex; align-items: center; gap: 4px; }
            .date-input-row > input { flex: 1; min-width: 0; }
            .revert-btn {
                flex: none;
                width: 22px; height: 22px; padding: 0;
                --tc-button-height: 22px;
                display: inline-flex; align-items: center; justify-content: center;
                cursor: pointer; font-size: 0.85em;
            }
            .editor-section .row-field .date-input-row > input {
                padding: 4px 6px;
                background: #111; color: var(--text);
                border: 1px solid var(--border); border-radius: 3px;
                font-size: 0.9em;
            }
            .editor-section .row-field .date-input-row > input:focus {
                border-color: var(--accent); outline: none;
            }
            .organize-panel .date-input-row > input {
                padding: 4px 6px; border: 1px solid #ccc; border-radius: 3px;
                font-size: 0.9em; background: white; color: #333;
            }

            /* ── brain row (toolbar) ── */
            .brain-row {
                display: flex; align-items: center; gap: 8px;
                padding: 6px 0 10px; margin-bottom: 8px;
                border-bottom: 1px dashed var(--border);
            }
            .brain-row label { font-size: 0.8em; color: var(--text-muted); white-space: nowrap; }
            .brain-row tc-brain-selector { flex: 1; min-width: 0; }

            /* ── organize panel (per-source) ── */
            .organize-panel {
                margin-top: 6px; padding: 10px;
                background: #fafafa; border: 1px solid #ddd; border-radius: 4px;
                display: flex; flex-direction: column; gap: 7px;
                font-size: 0.8em;
            }
            .organize-panel label {
                display: flex; flex-direction: column; gap: 2px;
                color: #666; font-size: 0.85em;
            }
            .organize-panel label > .field-label {
                color: #666; font-size: 0.85em;
                text-transform: uppercase; letter-spacing: 0.04em;
                font-weight: 600;
                display: flex; align-items: center; gap: 4px; white-space: nowrap;
            }
            /* The emoji is the thing you spot without reading the label. */
            .field-label > .emo {
                font-size: 1.7em; line-height: 1;
                text-transform: none; letter-spacing: normal;
            }
            .editor-section .row-field > .field-label {
                display: flex; align-items: center; gap: 5px;
            }

            /* Folder rows: label and control on one line, no wasted height. */
            .organize-panel .folder-rows { display: flex; flex-direction: column; gap: 4px; }
            .organize-panel .folder-row {
                display: flex; align-items: center; gap: 6px; flex-direction: row;
            }
            .organize-panel .folder-row > .field-label.fixed { width: 88px; flex: 0 0 88px; }
            .organize-panel .folder-row > .field-label.fixed > .emo { font-size: 1.3em; }
            .organize-panel .folder-row > input,
            .organize-panel .folder-row > select { flex: 1; min-width: 0; }

            .organize-panel .field-grid {
                display: grid; grid-template-columns: 1fr 1fr; gap: 7px 10px;
            }
            .organize-panel .field { display: flex; flex-direction: column; gap: 2px; }
            .organize-panel .field-row { display: flex; align-items: center; gap: 4px; }
            .organize-panel .field-row > input { flex: 1; min-width: 0; }
            .organize-panel .pull-btn { flex: 0 0 auto; opacity: 0.75; }
            .organize-panel .pull-btn:hover { opacity: 1; }
            .organize-panel .dest-preview {
                font-family: monospace; font-size: 0.85em; color: #555;
                background: #f0f0f0; border: 1px solid #e0e0e0; border-radius: 4px;
                padding: 3px 6px; word-break: break-all;
            }
            /* Readable on the light organize panel and in the dark editor alike. */
            .conflict-note {
                background: rgba(220, 53, 69, 0.12);
                border: 1px solid rgba(220, 53, 69, 0.55);
                color: #d9534f; border-radius: 4px; padding: 4px 8px;
                font-size: 0.85em; word-break: break-all;
            }

            /* ── series history ── */
            .series-row {
                display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
                padding: 6px 8px; border-radius: 4px;
                background: #eef4ff; border: 1px solid #c7d9f7;
            }
            .series-row .series-title {
                font-size: 0.85em; font-weight: 600; color: #3b5b96; white-space: nowrap;
            }
            .organize-panel .series-row select, .series-row select {
                flex: 1; width: auto; min-width: 140px; max-width: 100%;
                padding: 4px 6px; border: 1px solid #c7d9f7; border-radius: 4px;
                background: #fff; color: #333; font-size: 0.9em;
            }
            .series-hint {
                font-size: 0.8em; color: #3b5b96; padding: 0 8px;
            }
            .organize-panel input, .organize-panel select {
                padding: 5px 8px; border: 1px solid #ccc; border-radius: 4px;
                font-size: 1em; background: white; color: #333;
                box-sizing: border-box; width: 100%;
            }
            .organize-panel .row-field-split > label > input,
            .organize-panel .row-field-split > label > select { width: 100%; }
            .organize-panel .preview {
                padding: 6px 10px; background: #f0f0f0; border-radius: 4px;
                font-family: monospace; font-size: 0.85em; color: #555;
                word-break: break-all;
                border: 1px solid #ddd;
            }
            .organize-panel .ocr-preview {
                margin-top: 4px; padding: 6px; background: #fff; border: 1px solid #eee;
                border-radius: 4px; font-size: 0.75em; color: #444;
                max-height: 80px; overflow-y: auto; white-space: pre-wrap;
                line-height: 1.3;
            }
            .organize-panel .actions {
                display: flex; gap: 8px; flex-wrap: wrap;
                margin-top: 4px;
            }
            .organize-panel button {
                font-size: 0.9em; padding: 8px 16px; border-radius: 4px;
            }
            .organize-panel .btn-file {
                background: var(--accent); color: #000; font-weight: 600; border: none;
            }
            .organize-panel .btn-cancel {
                background: #eee; color: #333; border: 1px solid #ccc;
            }
            .organize-panel.needs-work { background: #fff4e6; border-color: #ffa726; }
            .organize-panel.ready { background: #e6ffed; border-color: #22c55e; }
            .organize-panel .status-row { display: flex; }
            .organize-panel .status-badge {
                font-size: 0.75em; font-weight: 700; padding: 2px 8px; border-radius: 10px;
            }
            .organize-panel .status-badge.ready { background: #22c55e; color: #fff; }
            .organize-panel .status-badge.needs-work { background: #ffa726; color: #000; }
            .source-card .card-page-count {
                font-size: 0.68em; color: #999; margin-top: 2px;
            }

            .metadata-section { margin-top: 8px; border-top: 1px solid #eee; padding-top: 6px; }
            .metadata-row { display: flex; gap: 4px; margin-bottom: 4px; }
            .metadata-row input { flex: 1; min-width: 0; font-size: 0.8em; }

            /* ── filmstrip within source card ── */
            .filmstrip-container {
                position: relative;
                background: #f7f7f7;
                border-top: 1px solid #e0e0e0;
            }
            .filmstrip {
                display: flex; gap: 4px; padding: 6px 28px;
                overflow-x: auto; scroll-behavior: smooth;
                scrollbar-width: thin;
                scrollbar-color: #ccc transparent;
            }
            .filmstrip::-webkit-scrollbar { height: 4px; }
            .filmstrip::-webkit-scrollbar-thumb { background: #ccc; border-radius: 2px; }
            .filmstrip-item {
                flex: 0 0 auto; width: 44px;
                border: 2px solid transparent; border-radius: 4px;
                overflow: hidden; cursor: pointer;
                transition: border-color 0.15s;
                position: relative;
            }
            .filmstrip-item:hover { border-color: #aaa; }
            .filmstrip-item.active-page { border-color: var(--accent); }
            .filmstrip-item.selected-page { border-color: var(--blue); }
            .filmstrip-item img {
                width: 100%; aspect-ratio: 3/4;
                object-fit: cover; display: block;
            }
            .filmstrip-item .fs-check {
                position: absolute; top: 1px; left: 1px;
                width: 14px; height: 14px; accent-color: var(--accent);
                cursor: pointer;
            }
            .filmstrip-arrow {
                position: absolute; top: 50%; transform: translateY(-50%);
                z-index: 3; background: rgba(255,255,255,0.9);
                border: 1px solid #ddd; border-radius: 50%;
                width: 22px; height: 22px; padding: 0;
                display: flex; align-items: center; justify-content: center;
                cursor: pointer; font-size: 0.7em; color: #555;
            }
            .filmstrip-arrow:hover { background: #fff; border-color: var(--accent); }
            .filmstrip-arrow.left { left: 2px; }
            .filmstrip-arrow.right { right: 2px; }

            /* ── fullscreen editor dialog ── */
            .editor-dialog {
                position: fixed; inset: 0; z-index: 1000;
                background: rgba(0,0,0,0.92);
                display: flex; align-items: stretch; justify-content: stretch;
            }
            .editor-shell {
                display: flex; flex-direction: column;
                width: 100%; height: 100%;
                background: var(--surface);
                color: var(--text);
            }
            .editor-body {
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                overflow: hidden;
            }
            .editor-header {
                display: flex; align-items: center; gap: 12px;
                padding: 8px 14px;
                background: #111; border-bottom: 1px solid var(--border);
                flex: none;
            }
            .editor-title {
                font-size: 0.9em; color: #ddd;
                overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
                flex: 1;
            }
            .zoom-controls,
            .page-nav {
                display: flex; align-items: center; gap: 4px;
            }
            .page-nav { border-left: 1px solid var(--border); padding-left: 10px; }
            .editor-canvas {
                flex: 1 1 auto;
                min-height: 0;
                overflow: auto;
                background: #0a0a0a;
                position: relative;
                display: flex; align-items: center; justify-content: center;
            }
            .editor-canvas.picking, .editor-canvas.picking * { cursor: crosshair !important; }
            .fill-swatch {
                display: inline-block; width: 18px; height: 18px;
                border-radius: 3px; border: 1px solid #555;
                vertical-align: middle;
            }
            .rotated-bbox {
                position: relative;
                margin: auto;
                flex: none;
            }
            .rotated-content {
                position: absolute;
                top: 50%; left: 50%;
                transform-origin: center center;
            }
            .rotated-content img {
                display: block;
                width: 100%; height: 100%;
                user-select: none;
                -webkit-user-drag: none;
            }
            .doc-preview-container {
                width: 100%; height: 100%; background: #222;
                overflow: auto; padding: 40px 20px; box-sizing: border-box;
                display: flex; flex-direction: column; align-items: center;
            }
            .doc-preview-content {
                width: 100%; max-width: 900px; background: #fff; color: #333;
                padding: 40px; min-height: 100%; text-align: left;
                box-shadow: 0 10px 30px rgba(0,0,0,0.5);
                box-sizing: border-box; border-radius: 4px;
            }
            .excel-preview table { border-collapse: collapse; width: 100%; font-size: 12px; color: #333; }
            .excel-preview th, .excel-preview td { border: 1px solid #ccc; padding: 4px 8px; }
            .excel-preview th { background: #eee; font-weight: bold; }
            .text-preview pre { white-space: pre-wrap; font-family: 'Cascadia Code', monospace; font-size: 13px; margin: 0; color: #333; }
            .md-preview { font-family: system-ui, sans-serif; line-height: 1.6; color: #333; }
            .md-preview h1, .md-preview h2 { border-bottom: 1px solid #eee; padding-bottom: 0.3em; margin-top: 1.5em; }
            .md-preview code { background: #f0f0f0; padding: 2px 4px; border-radius: 3px; }
            .md-preview pre { background: #f8f8f8; padding: 16px; border-radius: 6px; overflow-x: auto; }
            .editor-controls {
                flex: none;
                width: 360px;
                overflow-y: auto;
                padding: 12px 14px;
                background: var(--surface);
                border-left: 1px solid var(--border);
                display: flex; flex-direction: column; gap: 10px;
            }
            .editor-section {
                padding: 8px 10px;
                background: var(--surface2);
                border: 1px solid var(--border);
                border-radius: 6px;
            }
            .editor-section h4 {
                margin: 0 0 6px; font-size: 0.75em; color: var(--accent);
                text-transform: uppercase; letter-spacing: 0.06em;
            }
            .editor-section .row-field {
                display: flex; flex-direction: column; gap: 3px; margin-bottom: 6px;
                font-size: 0.78em;
            }
            .editor-section .row-field > span { color: var(--text-muted); }
            .editor-section .row-field > input,
            .editor-section .row-field > select {
                padding: 4px 6px;
                background: #111; color: var(--text);
                border: 1px solid var(--border); border-radius: 3px;
                font-size: 0.9em;
            }
            .editor-section .row-field > input:focus,
            .editor-section .row-field > select:focus {
                border-color: var(--accent); outline: none;
            }
            .editor-section .preview-name {
                padding: 4px 6px; background: #111; border-radius: 3px;
                font-family: monospace; font-size: 0.75em; color: #999;
                word-break: break-all;
            }
            .editor-section .actions-row {
                display: flex; gap: 6px; margin-top: 6px;
            }
            .editor-section .actions-row button { flex: 1; }
            .status-pill {
                display: inline-block; font-size: 0.7em; font-weight: 700;
                padding: 2px 8px; border-radius: 10px;
            }
            .status-pill.ready { background: #22c55e; color: #000; }
            .status-pill.needs-work { background: #ffa726; color: #000; }
            .status-pill.none { background: #444; color: #aaa; }
            @media (max-width: 900px) {
                .editor-body { flex-direction: column; }
                .editor-controls { width: auto; border-left: none; border-top: 1px solid var(--border); max-height: 45vh; }
            }

            /* ── corner quad ── */
            .corner-knob {
                position: absolute; z-index: 11;
                width: 16px; height: 16px; border-radius: 50%;
                border: 2px solid #111;
                cursor: grab; pointer-events: auto;
                transform: translate(-50%, -50%);
                box-shadow: 0 0 6px rgba(0,0,0,0.7);
            }
            .corner-knob:hover { filter: brightness(1.4); }
            .corner-knob:active { cursor: grabbing; }
            .corner-knob.tl { background: var(--accent); }
            .corner-knob.tr { background: var(--blue); }
            .corner-knob.br { background: var(--red); }
            .corner-knob.bl { background: var(--purple); }
            .corner-knob.center {
                background: #fff; width: 18px; height: 18px;
                border: 2px solid #00C9A7;
            }
            .corner-knob.center::after {
                content: ''; position: absolute;
                left: 50%; top: 50%; width: 6px; height: 6px;
                border-radius: 50%; background: #00C9A7;
                transform: translate(-50%, -50%);
            }
            .rotate-handle {
                position: absolute; z-index: 11;
                width: 18px; height: 18px; border-radius: 50%;
                border: 2px solid #111; background: #ffd54a;
                cursor: grab; pointer-events: auto;
                transform: translate(-50%, -50%);
                box-shadow: 0 0 6px rgba(0,0,0,0.7);
                display: flex; align-items: center; justify-content: center;
                font-size: 11px; color: #111; font-weight: 700;
            }
            .rotate-handle:hover { filter: brightness(1.15); }
            .rotate-handle:active { cursor: grabbing; }
            .corner-nudge-grid {
                display: grid; grid-template-columns: auto 1fr; gap: 3px 8px;
                font-size: 0.75em; color: #888; align-items: center;
            }
            .corner-nudge-grid .corner-label {
                display: flex; align-items: center; gap: 4px;
            }
            .corner-nudge-grid .corner-dot {
                width: 8px; height: 8px; border-radius: 50%; display: inline-block;
            }
            .corner-nudge-grid .nudge-btns {
                display: flex; gap: 2px; align-items: center;
            }

            /* ── micro adjust ── */
            .micro-btn {
                width: 26px; height: 26px; padding: 0;
                --tc-button-height: 26px;
                display: inline-flex; align-items: center; justify-content: center;
                border-radius: 3px; font-size: 0.75em; cursor: pointer;
            }
            .badge-btn {
                --tc-button-height: 18px;
                padding: 0 4px;
                font-size: 0.65em;
                border-radius: 3px;
                border: 1px solid var(--border);
            }
            .badge-btn:hover {
                border-color: var(--accent);
            }

            /* ── editor tool row ── */
            .tool-row {
                display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px;
                align-items: center;
            }
            .tool-row label { font-size: 0.8em; color: #888; min-width: 60px; }

            .ml-auto { margin-left: auto; }
            .full-width { width: 100%; }

            /* ── OCR panel ── */
            .ocr-text {
                background: #111; border-radius: 4px; padding: 8px;
                font-family: monospace; font-size: 0.78em; color: #ccc;
                max-height: 320px; overflow-y: auto;
                white-space: pre-wrap; word-break: break-word;
                line-height: 1.4;
            }
            .ocr-fields {
                display: flex; flex-direction: column; gap: 2px;
                margin-bottom: 6px; font-size: 0.78em;
            }
            .ocr-field {
                display: flex; gap: 8px; padding: 3px 6px;
                background: #111; border-radius: 3px;
            }
            .ocr-field .field-label { color: #888; min-width: 56px; flex: none; }
            .ocr-field .field-value { color: var(--text); word-break: break-all; }

            /* ── selection filmstrip (sticky bottom) ── */
            .selection-bar {
                position: fixed; bottom: 0; left: 0; right: 0;
                z-index: 100;
                background: #111; border-top: 2px solid var(--accent);
                box-shadow: 0 -4px 16px rgba(0,0,0,0.5);
                padding: 0;
                max-height: 210px;
                display: flex; flex-direction: column;
            }
            .selection-header {
                display: flex; align-items: center; gap: 8px;
                padding: 6px 16px;
                border-bottom: 1px solid var(--border);
                flex-shrink: 0;
            }
            .selection-header .sel-count {
                font-size: 0.82em; color: var(--text-muted); font-weight: 600;
            }
            .selection-strip-wrapper {
                position: relative; flex: 1; overflow: hidden;
            }
            .selection-strip {
                display: flex; gap: 8px; padding: 8px 32px;
                overflow-x: auto; scroll-behavior: smooth;
                scrollbar-width: thin;
                scrollbar-color: var(--accent) transparent;
            }
            .selection-strip::-webkit-scrollbar { height: 6px; }
            .selection-strip::-webkit-scrollbar-thumb { background: var(--accent); border-radius: 3px; }
            .sel-item {
                flex: 0 0 auto; width: 110px;
                background: var(--surface); border: 1px solid var(--border);
                border-radius: 6px; overflow: hidden;
                position: relative;
            }
            .sel-item img {
                width: 100%; aspect-ratio: 4/3;
                object-fit: cover; display: block;
                background: #000;
            }
            .sel-item-info {
                padding: 4px 6px;
            }
            .sel-item-source {
                font-size: 0.65em; color: var(--text-muted);
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .sel-item-ocr {
                font-size: 0.6em; color: var(--text-dim);
                white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                margin-top: 1px;
            }
            .sel-item-searchable {
                display: inline-block; width: 7px; height: 7px;
                border-radius: 50%; margin-right: 3px;
                vertical-align: middle;
            }
            .sel-item-searchable.yes { background: #22c55e; }
            .sel-item-searchable.no { background: var(--red); }
            .sel-item-actions {
                display: flex; align-items: center; justify-content: center;
                gap: 2px; padding: 2px 4px;
            }
            .sel-item-actions button {
                background: var(--surface2); border: 1px solid #444; color: #aaa;
                width: 20px; height: 20px; padding: 0;
                display: inline-flex; align-items: center; justify-content: center;
                border-radius: 3px; font-size: 0.65em; cursor: pointer;
            }
            .sel-item-actions button:hover { border-color: var(--accent); color: #fff; }
            .sel-item-actions input[type="number"] {
                width: 30px; height: 20px; padding: 0 2px;
                text-align: center; font-size: 0.65em;
                background: var(--surface2); border: 1px solid #444;
                color: #fff; border-radius: 3px;
                -moz-appearance: textfield;
            }
            .sel-item-actions input::-webkit-outer-spin-button,
            .sel-item-actions input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }

            /* ── auto-order section ── */
            .auto-order {
                display: flex; gap: 6px; align-items: center; flex-wrap: wrap;
                padding: 4px 0; margin-bottom: 4px;
            }
            .auto-order-btn {
                background: var(--surface2); border: 1px solid var(--border);
                color: var(--text-muted); border-radius: 4px;
                padding: 3px 8px; font-size: 0.7em; cursor: pointer;
                display: inline-flex; align-items: center; gap: 4px;
            }
            .auto-order-btn:hover { border-color: var(--accent); color: #fff; }
            .auto-order-btn svg { width: 40px; height: 18px; }
            .order-diagram {
                display: inline-flex; gap: 1px; align-items: flex-end;
                font-size: 0.55em; color: var(--text-dim);
            }
            .order-diagram .pg {
                display: inline-flex; align-items: center; justify-content: center;
                width: 14px; height: 18px; border: 1px solid var(--border);
                border-radius: 2px; font-weight: 600;
            }
            .order-diagram .pg.front { background: rgba(0,201,167,0.15); color: var(--accent); }
            .order-diagram .pg.back { background: rgba(255,107,107,0.15); color: var(--red); }
            .order-diagram .arrow { color: #555; font-size: 1.2em; }
            .sel-remove {
                position: absolute; top: 2px; right: 2px;
                background: rgba(0,0,0,0.7); border: none; color: #fff;
                width: 18px; height: 18px; padding: 0;
                border-radius: 50%; font-size: 0.65em;
                display: flex; align-items: center; justify-content: center;
                cursor: pointer; z-index: 2;
            }
            .sel-remove:hover { background: var(--danger); }
            .selection-strip-arrow {
                position: absolute; top: 50%; transform: translateY(-50%);
                z-index: 3; background: rgba(17,17,17,0.9);
                border: 1px solid var(--border); border-radius: 50%;
                width: 24px; height: 24px; padding: 0;
                display: flex; align-items: center; justify-content: center;
                cursor: pointer; font-size: 0.8em; color: var(--text-muted);
            }
            .selection-strip-arrow:hover { border-color: var(--accent); color: #fff; }
            .selection-strip-arrow.left { left: 4px; }
            .selection-strip-arrow.right { right: 4px; }

            /* ── date chips ── */
            .date-chips {
                display: flex; gap: 4px; flex-wrap: wrap;
                padding: 0 16px 4px;
            }
            .date-chip {
                background: var(--surface2); border: 1px solid #444;
                color: var(--accent); font-size: 0.72em; font-weight: 600;
                padding: 2px 8px; border-radius: 12px;
                cursor: pointer; transition: background 0.15s;
            }
            .date-chip:hover { background: #333; border-color: var(--accent); }

            /* ── save/download bar ── */
            .save-bar {
                display: flex; gap: 8px; align-items: center;
                padding: 6px 16px; flex-wrap: wrap;
                border-top: 1px solid var(--border);
                flex-shrink: 0;
            }
            select, input[type="text"] {
                padding: 6px 10px; border-radius: 4px;
                border: 1px solid #555; background: var(--surface2); color: var(--text); font-size: 0.85em;
            }
            input[type="text"] { flex: 1; min-width: 120px; }

            /* ── scan sets list ── */
            .sets-section { margin-top: 16px; }
            .sets-section h3 { font-size: 0.95em; margin: 0 0 8px; }
            .set-item {
                display: flex; align-items: center; gap: 8px;
                padding: 8px; border: 1px solid var(--border); border-radius: 6px;
                margin-bottom: 6px; font-size: 0.82em; cursor: pointer;
            }
            .set-item:hover { border-color: var(--border-hover); }
            .set-item.active { border-color: var(--accent); }
            .set-item .set-name { flex: 1; font-weight: 500; }
            .set-item .set-meta { color: #888; font-size: 0.85em; }
            .set-type-badge {
                padding: 2px 6px; border-radius: 3px;
                font-size: 0.75em; text-transform: uppercase;
            }
            .set-type-badge.generic { background: var(--border); color: var(--accent); }
            .set-type-badge.bundle { background: var(--border); color: var(--purple); }

            .status { font-size: 0.8em; color: #888; min-height: 1.2em; margin: 4px 0; }
            progress { width: 100%; height: 6px; margin: 4px 0; border-radius: 3px; }
            .empty-state { text-align: center; padding: 40px 20px; color: var(--text-dim); }
            .page-count { font-size: 0.75em; color: #888; }

            /* ── ocr expand overlay ── */
            .ocr-overlay {
                position: fixed; inset: 0; z-index: 200;
                background: rgba(0,0,0,0.85);
                display: flex; align-items: center; justify-content: center;
                padding: 20px;
            }
            .ocr-overlay-content {
                background: var(--surface); border-radius: 8px;
                padding: 16px; max-width: 800px; width: 100%;
                max-height: 80vh; overflow-y: auto;
                color: var(--text); font-family: monospace; font-size: 0.85em;
                white-space: pre-wrap; word-break: break-word;
            }
            .ocr-overlay-close {
                position: fixed; top: 20px; right: 20px;
                background: var(--danger); color: #fff;
                border: none; border-radius: 50%;
                width: 36px; height: 36px; font-size: 1.2em;
                cursor: pointer; z-index: 201;
                display: flex; align-items: center; justify-content: center;
            }

            /* ── brain logs ── */
            .brain-logs {
                margin: 20px 0; padding: 16px; background: #111; border: 1px solid #333; border-radius: 8px;
            }
            .brain-logs h3 { margin: 0 0 12px; font-size: 0.9em; color: var(--accent); display: flex; align-items: center; gap: 8px; }
            .brain-log-item {
                margin-bottom: 16px; padding-bottom: 16px; border-bottom: 1px solid #222;
            }
            .brain-log-item:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: none; }
            .log-header { font-size: 0.75em; color: #555; margin-bottom: 8px; font-weight: bold; text-transform: uppercase; }
            .log-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
            @media (max-width: 800px) { .log-grid { grid-template-columns: 1fr; } }
            .log-column { display: flex; flex-direction: column; gap: 4px; }
            .log-label { font-size: 0.7em; color: #888; font-weight: bold; }
            .log-content {
                background: #0a0a0a; border: 1px solid #222; border-radius: 4px; padding: 10px;
                font-size: 0.8em; line-height: 1.4; overflow: auto; max-height: 250px;
            }
            .log-content.prompt { color: #aaa; white-space: pre-wrap; font-family: inherit; }
            .log-content.reply { color: var(--accent); white-space: pre-wrap; margin: 0; font-family: 'Cascadia Code', monospace; }
            .valid-tag { font-size: 0.7em; background: rgba(0,201,167,0.2); color: var(--accent); padding: 1px 4px; border-radius: 3px; margin-left: 8px; }
            .invalid-tag { font-size: 0.7em; background: rgba(255,107,107,0.2); color: var(--red); padding: 1px 4px; border-radius: 3px; margin-left: 8px; }

            /* ── split layout ── */
            .split-layout {
                display: flex; gap: 16px; height: calc(100vh - 120px); min-height: 600px; margin-top: 10px;
                border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
            }
            .split-left {
                flex: 2; min-width: 60%; display: flex; flex-direction: column;
                background: #f1f5f9; position: relative;
            }
            .split-iframe-container {
                flex: 1; min-height: 0; width: 100%; position: relative;
            }
            .split-iframe-container iframe, .split-iframe-container img {
                width: 100%; height: 100%; border: none; object-fit: contain;
            }
            .split-right {
                flex: 1; min-width: 350px; background: #fff; border-left: 1px solid var(--border);
                overflow-y: auto; padding: 0;
            }
        `;
    }

    /* ─────────── properties ─────────── */

    static properties = {
        _files: {state: true},           // [{name, handle, thumbUrl, size, type, pages?, ocrData?, source, pageNum}]
        _selectedPages: {state: true},   // ordered Array of file indices
        _usedPages: {state: true},       // Set of indices that have been saved/downloaded
        _thumbSize: {state: true},       // px
        _editorFile: {state: true},      // file object being edited (from _files)
        _editorIndex: {state: true},     // index into _files
        _activeSourceIdx: {state: true}, // which source card is open
        _activePageInSource: {state: true}, // which page within active source is shown
        _docPreviewContent: {state: true}, // HTML or string content for doc previews
        _status: {state: true},
        _processing: {state: true},
        _progress: {state: true},
        _viewMode: {state: true},
        _sets: {state: true},            // saved scan sets
        _setName: {state: true},
        _setType: {state: true},         // 'generic' | 'bundle'
        _editingSetId: {state: true},
        _rotation: {state: true},        // degrees for current editor
        _quality: {state: true},         // 0.1-1.0
        _ocrResult: {state: true},       // {text, words, fields}
        _folderHandle: {state: true},
        _corners: {state: true},         // [TL, TR, BR, BL] each {x%, y%}
        _showCorners: {state: true},
        _snap: {state: true},            // snap adjacent corners on shared axis
        _showOcrOverlay: {state: true},
        _brainModelId: {state: true},    // currently selected brain model
        _brainVisual: {state: true},     // if currently selected brain is visual
        _brainBusy: {state: true},       // brain inference in progress
        _brainLog: {state: true},        // [{prompt, reply, isJson}] for debugging/UI
        _organize: {state: true},        // {[srcName]: {title, date, category, subCategory, status}}
        _categories: {state: true},      // merged category list (predefined + actual folders)
        _subCategories: {state: true},   // { [category]: ['sub1', 'sub2'] }
        _subSubCategories: {state: true}, // { [category/subCategory]: ['subsub1'] }
        _editorDialogOpen: {state: true},// fullscreen editor dialog
        _folderHandle: {state: true},    // Scan folder
        _destFolderHandle: {state: true}, // Master structure folder
        _zoom: {state: true},            // 0.1 .. 8
        _imgNatW: {state: true},         // natural width of current editor image (px)
        _imgNatH: {state: true},         // natural height of current editor image (px)
        _bgFillColor: {state: true},     // {r,g,b} background used for out-of-image crop area, or null = auto
        _pickingFillColor: {state: true},// true while user is in eyedropper mode
        _seriesHistory: {state: true},   // [{key, who, what, category, ...}] previously filed series
        _seriesPick: {state: true},      // {[srcName]: seriesKey} manual dropdown choice
        _conflicts: {state: true},       // {[srcName]: 'path/name.ext'} destination already taken
    };

    constructor() {
        super();
        this._viewMode = 'split';
        this._prompts = {
            visual_prompt: `Extract doc info to JSON.\nSchema:\n{\n  "category": "string",\n  "subcategory": "string",\n  "what": "string",\n  "who": "string",\n  "to_whom": "string",\n  "amount": "string",\n  "ids": "string",\n  "expiry_date": "YYYY-MM-DD",\n  "due_date": "YYYY-MM-DD",\n  "date": "YYYY-MM-DD",\n  "additional": "string"\n}`,
            text_step1: "Extract basic details from text: date, what, who, to_whom, amount, ids. Text: {{text}}",
            text_step2: "Context: {{step1}}\nChoose best category from list:\n{{catList}}\nIdentify expiry_date and due_date if any.",
            text_step3: "Based on:\n{{step1}}\n{{step2}}\nGenerate JSON:\n{\"category\":\"\", \"subcategory\":\"\", \"date\":\"\", \"what\":\"\", \"who\":\"\", \"to_whom\":\"\", \"amount\":\"\", \"ids\":\"\", \"expiry_date\":\"\", \"due_date\":\"\", \"additional\":\"\"}"
        };
        fetch('./prompts.json').then(r => r.json()).then(data => {
            if (data && data.visual_prompt) this._prompts = data;
        }).catch(err => console.warn('Could not load prompts.json', err));

        this._files = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._thumbSize = 340;
        this._editorFile = null;
        this._editorIndex = -1;
        this._activePageInSource = 0;
        this._docPreviewContent = null;
        this._categories = [...CATEGORY_FOLDERS];
        this._subCategories = {};
        this._subSubCategories = {};
        this._lastUsedCategory = '';
        this._lastUsedSubCategory = '';
        this._lastUsedThirdLevel = '';
        this._lastUsedFourthLevel = '';
        this._status = '';
        this._processing = false;
        this._progress = 0;
        this._sets = [];
        this._brainLog = [];
        this._setName = '';
        this._setType = 'generic';
        this._editingSetId = null;
        this._rotation = 0;
        this._quality = 1.0;
        this._ocrResult = null;
        this._folderHandle = null;
        this._destFolderHandle = null;
        this._allEntries = [];
        this._sidecars = new Map();      // legacy "<doc>.md" files, by filename
        this._loadedEntriesCount = 0;
        // 4 corners: TL, TR, BR, BL — near edges by default
        this._corners = [
            {x: 3, y: 3},    // TL
            {x: 97, y: 3},   // TR
            {x: 97, y: 97},  // BR
            {x: 3, y: 97},   // BL
        ];
        this._showCorners = true;
        this._snap = true;
        this._draggingCorner = null; // index 0-3
        this._dragStart = null;      // {corners, mouse} snapshot for modifier-aware drag
        this._showOcrOverlay = false;
        this._brainModelId = null;
        this._brainVisual = false;
        this._brainBusy = false;
        this._organize = {};
        this._editorDialogOpen = false;
        this._zoom = 1;
        this._imgNatW = 0;
        this._imgNatH = 0;
        this._bgFillColor = null;
        this._pickingFillColor = false;
        this._seriesHistory = [];
        this._seriesPick = {};
        this._conflicts = {};
        loadHistory()
            .then(list => { this._seriesHistory = list; })
            .catch(err => console.warn('Could not load series history', err));

        // Initialize Thumb Worker Pool
        this._workerPoolSize = 4;
        this._workerPool = [];
        this._workerStates = new Array(this._workerPoolSize).fill(false); // false = busy
        this._taskQueue = [];
        for (let i = 0; i < this._workerPoolSize; i++) {
            const worker = new Worker(new URL('./thumb-worker.js', import.meta.url), { type: 'module' });
            worker.onmessage = (e) => this._handleWorkerMessage(e.data, i);
            this._workerPool.push(worker);
        }
        this._pendingTasks = new Map();
    }

    async connectedCallback() {
        super.connectedCallback();
        this._loadSets();
        this._loadFolderHandle();
        this._onKeyDown = (e) => {

            if (!this._editorDialogOpen) return;
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === 'Escape') this._closeEditor();
            else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') this._gotoRelativePage(-1);
            else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') this._gotoRelativePage(1);
        };
        window.addEventListener('keydown', this._onKeyDown);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        if (this._onKeyDown) window.removeEventListener('keydown', this._onKeyDown);
    }

    _onBrainModelChange(e) {
        this._brainModelId = e.detail.modelId;
        this._brainVisual = e.detail.visual;
        this._hasLocalBrain = e.detail.hasLocal;
    }

    async _onLoadModel(e) {
        this._brainBusy = true;
        this._status = 'Initializing brain from disk...';
        try {
            await brain('Warm up', e.detail.modelId, { rootHandle: this._dirHandle });
            this._status = 'Brain ready';
        } catch (err) {
            this._status = `Brain error: ${err.message}`;
        } finally {
            this._brainBusy = false;
        }
    }

    /* ─────────── computed: group files by source ─────────── */

    get _sources() {
        const map = new Map();
        this._files.forEach((f, index) => {
            const key = baseName(f.source || f.name);
            if (!map.has(key)) map.set(key, {name: key, pages: []});
            map.get(key).pages.push({index, ...f});
        });
        
        // Sort pages within each group: PDF/Images first, then maintain internal order
        for (const src of map.values()) {
            src.pages.sort((a, b) => {
                const aIsVisual = isImage(a.source || a.name) || isPdf(a.source || a.name);
                const bIsVisual = isImage(b.source || b.name) || isPdf(b.source || b.name);
                if (aIsVisual && !bIsVisual) return -1;
                if (!aIsVisual && bIsVisual) return 1;
                // If same type, maintain relative order
                const nameComp = (a.source || a.name).localeCompare(b.source || b.name);
                if (nameComp !== 0) return nameComp;
                return (a.pageNum || 0) - (b.pageNum || 0);
            });
        }

        // Sort overall grid: Unfiled first, then Filed.
        return [...map.values()].sort((a, b) => {
            const filedA = !!this._organize[a.name]?.filed;
            const filedB = !!this._organize[b.name]?.filed;
            if (filedA !== filedB) return filedA ? 1 : -1;
            return a.name.localeCompare(b.name);
        });
    }

    get _readyCount() {
        return Object.values(this._organize).filter(o => o.status === 'ready').length;
    }

    get _needsWorkCount() {
        return Object.values(this._organize).filter(o => o.status === 'needs-work').length;
    }

    /* ─────────── collected dates from selected pages ─────────── */

    get _collectedDates() {
        const dates = [];
        const seen = new Set();
        for (const idx of this._selectedPages) {
            const f = this._files[idx];
            if (f?.ocrData?.text) {
                const fields = extractFields(f.ocrData.text);
                for (const field of fields) {
                    if (field.label === 'Date' && !seen.has(field.value)) {
                        seen.add(field.value);
                        dates.push(field.value);
                    }
                }
            }
        }
        return dates;
    }

    async _loadFolderHandle() {
        try {
            const handle = await getConfig('scan-folder-handle');
            if (handle) {
                this._folderHandle = handle;
                if (await handle.queryPermission({mode: 'readwrite'}) === 'granted') {
                    await this._scanFolder(handle);
                }
            }
        } catch (err) {
            console.warn('Failed to load saved scan folder:', err);
            this._folderHandle = null;
        }

        try {
            const destHandle = await getConfig('dest-folder-handle');
            if (destHandle) {
                this._destFolderHandle = destHandle;
                if (await destHandle.queryPermission({mode: 'readwrite'}) === 'granted') {
                    await this._scanMasterStructure(destHandle);
                }
            }
        } catch (err) {
            console.warn('Failed to load saved master folder:', err);
            this._destFolderHandle = null;
        }
    }

    async _scanMasterStructure(destHandle) {
        // 1. Enumerate top-level folders in the master dir.
        const topDirs = [];
        try {
            for await (const [name, handle] of destHandle) {
                if (handle.kind === 'directory') topDirs.push(name);
            }
        } catch {}

        // 2. Merge predefined categories with what's actually on disk.
        //    Actual folder names win when they share a digit prefix with a predefined entry.
        const {categories, rootSubs} = mergeCategories(CATEGORY_FOLDERS, topDirs);
        this._categories = categories;

        // 3. Scan each category for its subcategories.
        const subs = {'': rootSubs.slice().reverse()};
        const subSubs = {};
        for (const cat of categories) {
            try {
                const catDir = await destHandle.getDirectoryHandle(cat);
                const subDirs = [];
                for await (const [name, handle] of catDir) {
                    if (handle.kind === 'directory') {
                        subDirs.push(name);
                        const ssDirs = [];
                        try {
                            const subCatDir = await catDir.getDirectoryHandle(name);
                            for await (const [ssName, ssHandle] of subCatDir) {
                                if (ssHandle.kind === 'directory') ssDirs.push(ssName);
                            }
                        } catch {}
                        subSubs[`${cat}/${name}`] = ssDirs.sort().reverse();
                    }
                }
                subs[cat] = subDirs.sort().reverse();
            } catch {
                subs[cat] = [];
            }
        }
        for (const rootSub of rootSubs) {
            try {
                const subCatDir = await destHandle.getDirectoryHandle(rootSub);
                const ssDirs = [];
                for await (const [ssName, ssHandle] of subCatDir) {
                    if (ssHandle.kind === 'directory') ssDirs.push(ssName);
                }
                subSubs[`/${rootSub}`] = ssDirs.sort().reverse();
            } catch {}
        }
        this._subCategories = subs;
        this._subSubCategories = subSubs;
    }

    /** Re-scan the master folder to refresh categories/subcategories without reopening the picker. */
    async _refreshMasterStructure() {
        if (!this._destFolderHandle) { this._status = 'No master folder set'; return; }
        try {
            const perm = await this._destFolderHandle.queryPermission({mode: 'read'});
            if (perm !== 'granted' && (await this._destFolderHandle.requestPermission({mode: 'read'})) !== 'granted') {
                this._status = 'Read permission denied on master folder';
                return;
            }
            await this._scanMasterStructure(this._destFolderHandle);
            this._status = `Refreshed master structure (${this._categories.length} categor${this._categories.length === 1 ? 'y' : 'ies'})`;
        } catch (e) {
            this._status = `Refresh failed: ${e.message}`;
        }
    }

    /* ─────────── FSA folder picker ─────────── */

    async _openFolder() {
        try {
            const dirHandle = await window.showDirectoryPicker({mode: 'readwrite'});
            this._folderHandle = dirHandle;
            await setConfig('scan-folder-handle', dirHandle);
            await this._scanFolder(dirHandle);
        } catch (e) {
            if (e.name !== 'AbortError') this._status = `Error: ${e.message}`;
        }
    }

    async _generateDocThumbnail(file, ext) {
        try {
            const canvas = new OffscreenCanvas(200, 260);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, 200, 260);

            let contentText = '';

            if (ext === 'docx') {
                // For Word, we show a nice icon and first 200 chars of text if possible
                ctx.fillStyle = '#2b579a'; // Word Blue
                ctx.fillRect(0, 0, 200, 30);
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText('WORD DOCUMENT', 10, 20);
                
                // Try to extract raw text for the thumbnail
                // We won't use the full docx-preview here as it requires a DOM element
                // Instead, we just use a generic representation for the thumbnail
                contentText = 'Word document content...';
            } else if (ext.includes('xls')) {
                ctx.fillStyle = '#217346'; // Excel Green
                ctx.fillRect(0, 0, 200, 30);
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText('EXCEL SPREADSHEET', 10, 20);
                
                // Draw a simple grid
                ctx.strokeStyle = '#eee';
                for(let i=1; i<10; i++) {
                    ctx.beginPath(); ctx.moveTo(0, 30 + i*25); ctx.lineTo(200, 30 + i*25); ctx.stroke();
                    ctx.beginPath(); ctx.moveTo(i*40, 30); ctx.lineTo(i*40, 260); ctx.stroke();
                }
            } else if (ext === 'txt' || ext === 'md' || ext === 'odt') {
                ctx.fillStyle = '#666';
                ctx.fillRect(0, 0, 200, 30);
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 12px sans-serif';
                ctx.fillText(ext.toUpperCase() + ' FILE', 10, 20);
                
                const text = await file.text();
                contentText = text.slice(0, 300);
            }

            if (contentText) {
                ctx.fillStyle = '#333';
                ctx.font = '8px monospace';
                const lines = contentText.split('\n');
                let y = 45;
                for (const line of lines) {
                    if (y > 240) break;
                    // Wrap long lines simple
                    const wrapped = line.match(/.{1,35}/g) || [];
                    for (const w of wrapped) {
                        ctx.fillText(w, 10, y);
                        y += 10;
                        if (y > 240) break;
                    }
                }
            }

            const blob = await canvas.convertToBlob({type: 'image/png'});
            return URL.createObjectURL(blob);
        } catch (err) {
            console.warn('Thumbnail generation failed:', err);
            return null;
        }
    }

    async _openDestFolder() {
        try {
            const dirHandle = await window.showDirectoryPicker({mode: 'readwrite'});
            this._destFolderHandle = dirHandle;
            await setConfig('dest-folder-handle', dirHandle);
            await this._scanMasterStructure(dirHandle);
            // Destinations moved — every "already exists" verdict is stale.
            this._conflicts = {};
            for (const key of Object.keys(this._organize)) this._scheduleConflictCheck(key);
            this._status = `Master folder set to: ${dirHandle.name}`;
        } catch (e) {
            if (e.name !== 'AbortError') this._status = `Error: ${e.message}`;
        }
    }

    _handleWorkerMessage(data, workerIndex) {
        this._workerStates[workerIndex] = false; // Mark idle
        this._processTaskQueue();

        const task = this._pendingTasks.get(data.id);
        if (!task) return;
        this._pendingTasks.delete(data.id);
        
        if (!this._workerMessageBatch) {
            this._workerMessageBatch = [];
            setTimeout(() => this._flushWorkerMessages(), 250);
        }
        this._workerMessageBatch.push({data, task});
    }

    _flushWorkerMessages() {
        if (!this._workerMessageBatch) return;
        const batch = this._workerMessageBatch;
        this._workerMessageBatch = null;

        let nextFiles = [...this._files];
        let groupsToStage = new Set();

        for (const {data, task} of batch) {
            if (!data.success) {
                console.error(`Worker failed for ${data.id}:`, data.error);
                nextFiles = nextFiles.map(f => (f.source === task.source && f.pageNum === data.pageNum) ? { ...f, loading: false } : f);
                continue;
            }

            const { blob, totalPages, text, items, pageNum } = data;
            const thumbUrl = URL.createObjectURL(blob);
            const groupKey = baseName(task.source);
            groupsToStage.add(groupKey);

            
            if (pageNum === 1 && !this._organize[groupKey]?.mdLoaded) {
                // Preferred: the markdown the PDF carries inside itself (see _rebuildBlobWithTransformations).
                const embedded = data.mdText ? parseMdFrontMatter(data.mdText) : null;
                if (embedded) {
                    this._updateOrganize(groupKey, embedded);
                } else {
                    // Fall back to a legacy .md sidecar sitting next to the document.
                    const mdEntry = this._sidecars.get(`${groupKey}.md`);
                    if (mdEntry) {
                        mdEntry.handle.getFile()
                            .then(f => f.text())
                            .then(txt => {
                                const props = parseMdFrontMatter(txt);
                                if (props) this._updateOrganize(groupKey, props);
                            })
                            .catch(err => console.warn(`Could not read sidecar for ${groupKey}`, err));
                    }
                }
            }

            if (pageNum === 1) {
                nextFiles = nextFiles.map(f => {
                    if (f.source === task.source && f.pageNum === 1) {
                        let ocrData = f.ocrData;
                        if (text && text.length > 10) {
                            const cleanText = text.replace(/([A-Za-zÄÖÜäöüß])(\d)/g, '$1 $2')
                                                .replace(/(\d)([A-Za-zÄÖÜäöüß])/g, '$1 $2')
                                                .replace(/([:;,])([A-Za-z0-9])/g, '$1 $2')
                                                .replace(/ +/g, ' ');
                            ocrData = { text: cleanText, items, words: [], fields: extractFields(cleanText) };
                        }
                        return { ...f, thumbUrl, totalPages, loading: totalPages > 1, ocrData, meta: task.meta };
                    }
                    return f;
                });
            } else {
                const newPage = {
                    name: `${task.source} — p${pageNum}`, handle: task.handle, thumbUrl, size: blob.size,
                    type: 'image', source: task.source, pageNum, totalPages,
                    file: new File([blob], `${task.source}_p${pageNum}.png`, { type: 'image/png' }),
                    rotation: 0, meta: task.meta, loading: false,
                    ocrData: (text && text.length > 10) ? { text, items, words: [], fields: extractFields(text) } : null
                };
                nextFiles.push(newPage);
                
                const allPagesLoaded = nextFiles.filter(f => f.source === task.source).length === totalPages;
                if (allPagesLoaded) {
                    nextFiles = nextFiles.map(f => f.source === task.source && f.pageNum === 1 ? { ...f, loading: false } : f);
                }
            }
        }
        
        this._files = nextFiles;
        for (const group of groupsToStage) {
            this._autoStage(group);
        }
    }

    _enqueueTask(taskData) {
        this._taskQueue.push(taskData);
        this._processTaskQueue();
    }

    _processTaskQueue() {
        for (let i = 0; i < this._workerPoolSize; i++) {
            if (!this._workerStates[i] && this._taskQueue.length > 0) {
                const taskData = this._taskQueue.shift();
                this._workerStates[i] = true; // Mark busy
                this._workerPool[i].postMessage(taskData);
            }
        }
    }

    async _scanFolder(dirHandle) {
        this._processing = true;
        this._status = 'Listing files...';
        this._files = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._editorFile = null;
        this._editorIndex = -1;
        this._editorDialogOpen = false;
        this._activeSourceIdx = -1;
        this._activePageInSource = 0;
        this._organize = {};
        this._pendingTasks.clear();

        const entries = [];
        for await (const [name, handle] of dirHandle) {
            if (handle.kind === 'file' && isSupported(name)) {
                entries.push({name, handle});
            }
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));

        // A .md next to a document of the same name is that document's metadata,
        // not a document of its own — otherwise every filed scan shows up twice
        // and gets written out twice. Newer files carry it inside the PDF instead.
        const documentBases = new Set(entries.filter(e => !isMd(e.name)).map(e => baseName(e.name)));
        const documents = [];
        this._sidecars = new Map();
        for (const entry of entries) {
            if (isMd(entry.name) && documentBases.has(baseName(entry.name))) {
                this._sidecars.set(entry.name, entry);
            } else {
                documents.push(entry);
            }
        }

        this._allEntries = documents;
        this._loadedEntriesCount = 0;
        this._processing = false;
        this._status = `Found ${entries.length} documents. Generating thumbnails...`;

        await this._loadMoreEntries();

        this._startRemainingPagesQueue();
    }

    async _loadMoreEntries() {
        if (!this._allEntries || this._loadedEntriesCount >= this._allEntries.length) return;
        
        this._processing = true;
        const limit = 20;
        const start = this._loadedEntriesCount;
        const end = Math.min(start + limit, this._allEntries.length);
        const chunk = this._allEntries.slice(start, end);
        this._loadedEntriesCount = end;
        
        const newFiles = [];
        for (const {name, handle} of chunk) {
            const groupKey = baseName(name);
            const isImg = isImage(name);
            const isPdfFile = isPdf(name);
            const isDocFile = isDoc(name);
            
            const placeholder = {
                name, 
                handle, 
                thumbUrl: null, 
                source: name, 
                pageNum: 1, 
                totalPages: 1,
                loading: true,
                type: isImg ? 'image' : (isPdfFile ? 'pdf' : (isDocFile ? 'doc' : 'other')),
                rotation: 0,
                meta: { size: 0, lastModified: Date.now() } // Temp meta
            };
            newFiles.push(placeholder);
            this._autoStage(groupKey, [placeholder]);
        }
        this._files = [...this._files, ...newFiles];
        
        for (const entry of chunk) {
            const {name, handle} = entry;
            const file = await handle.getFile();
            this._files = this._files.map(f => f.source === name && f.pageNum === 1 ? { ...f, file } : f);
            const taskId = `${name}_p1`;
            this._pendingTasks.set(taskId, { source: name, handle, meta: { size: file.size, lastModified: file.lastModified } });
            
            if (isDoc(name)) {
                const thumbUrl = await this._generateDocThumbnail(file, ext(name));
                this._handleWorkerMessage({
                    id: taskId,
                    success: true,
                    blob: await (await fetch(thumbUrl)).blob(),
                    totalPages: 1,
                    text: '',
                    pageNum: 1
                }, 0); // Use dummy worker index 0 for main thread tasks
            } else {
                this._enqueueTask({
                    id: taskId,
                    name,
                    file,
                    type: isPdf(name) ? 'pdf' : 'image',
                    pageNum: 1
                });
            }
        }
        this._processing = false;
    }

    async _startRemainingPagesQueue() {
        const check = async () => {
            const pdfsWithMorePages = this._files.filter(f => f.type === 'pdf' && f.pageNum === 1 && f.totalPages > 1 && !f.queueStarted);
            for (const f of pdfsWithMorePages) {
                f.queueStarted = true;
                const entry = this._allEntries.find(e => e.name === f.source);
                if (!entry) continue;
                const file = await entry.handle.getFile();
                
                for (let p = 2; p <= f.totalPages; p++) {
                    const taskId = `${f.source}_p${p}`;
                    this._pendingTasks.set(taskId, { source: f.source, handle: entry.handle, meta: f.meta });
                    this._enqueueTask({
                        id: taskId,
                        name: f.source,
                        file,
                        type: 'pdf',
                        pageNum: p
                    });
                }
            }
            if (this._files.some(f => f.loading) || (this._allEntries && this._loadedEntriesCount < this._allEntries.length)) {
                setTimeout(check, 1000);
            } else {
                this._status = 'All documents loaded.';
            }
        };
        setTimeout(check, 1000);
    }

    _autoStage(groupKey, currentPages = null) {
        // If already staged (e.g. another extension in this group was processed), just update OCR dates if needed
        const existing = this._organize[groupKey];

        // A document that belongs to a series we filed before starts from that series.
        const series = this._seriesDefaultsFor(groupKey, currentPages);
        const seriesExtra = {};
        for (const [k, v] of Object.entries(series.extra || {})) if (!existing?.[k]) seriesExtra[k] = v;

        // 1. Try a precise match for our YYYY-MM-DD[_HH-mm]_Title format
        const specificMatch = groupKey.match(/^(\d{4}-\d{2}-\d{2})(?:_(\d{2}-\d{2}))?_(.+)$/);
        
        if (specificMatch) {
            const [, date, time, title] = specificMatch;
            this._updateOrganize(groupKey, {
                ...seriesExtra,
                title: slugifyTitle(title),
                date: date,
                time: time || '',
                category: existing?.category || series.category || this._lastUsedCategory || this._categories[0],
                subCategory: existing?.subCategory || series.subCategory || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedSubCategory : ''),
                thirdLevel: existing?.thirdLevel || series.thirdLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedThirdLevel : ''),
            fourthLevel: existing?.fourthLevel || series.fourthLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedFourthLevel : ''),
                metadata: existing?.metadata || [{field: '', value: ''}]
            });
            return;
        }

        // 2. Fallback to loose heuristic parsing
        const dateMatch = toIsoDate(groupKey);
        const timeMatch = groupKey.match(/_(\d{2}-\d{2})(_|$)/)?.[1];

        let title = groupKey;
        if (dateMatch) {
            const rawDatePart = groupKey.match(/(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4})/)?.[0];
            if (rawDatePart) title = title.replace(rawDatePart, '');
        }
        if (timeMatch) {
            title = title.replace(`_${timeMatch}`, '').replace(timeMatch, '');
        }
        
        title = title.replace(/^[_-]+|[_-]+$/g, '').replace(/[_-]{2,}/g, '_');
        if (!title.trim()) title = groupKey;

        // Try to get dates from OCR if pages are provided
        let finalDate = existing?.date || dateMatch || '';
        if (!finalDate && currentPages) {
            const ocrDates = [...this._collectedDatesFromSource({name: groupKey, pages: currentPages})];
            finalDate = toIsoDate(ocrDates[0]) || '';
        }
        
        this._updateOrganize(groupKey, {
            ...seriesExtra,
            title: existing?.title || slugifyTitle(title),
            date: finalDate,
            category: existing?.category || series.category || this._lastUsedCategory || this._categories[0],
            subCategory: existing?.subCategory || series.subCategory || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedSubCategory : ''),
            thirdLevel: existing?.thirdLevel || series.thirdLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedThirdLevel : ''),
            fourthLevel: existing?.fourthLevel || series.fourthLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedFourthLevel : ''),
            metadata: existing?.metadata || [{field: '', value: ''}],
            time: existing?.time || timeMatch || ''
        });
    }

    /* ─────────── selection (ordered array) ─────────── */

    _toggleSelect(index, e) {
        e?.stopPropagation();
        const pos = this._selectedPages.indexOf(index);
        if (pos >= 0) {
            // Remove from selection
            this._selectedPages = this._selectedPages.filter((_, i) => i !== pos);
        } else {
            // Add to selection and auto-extract fields
            this._selectedPages = [...this._selectedPages, index];
            const f = this._files[index];
            if (f?.ocrData?.text) {
                // Dates collected automatically via getter
            }
        }
    }

    _toggleSourceSelect(sourcePages, e) {
        e?.stopPropagation();
        const indices = sourcePages.map(p => p.index);
        const allSelected = indices.every(i => this._selectedPages.includes(i));
        if (allSelected) {
            // Remove all pages of this source
            const removeSet = new Set(indices);
            this._selectedPages = this._selectedPages.filter(i => !removeSet.has(i));
        } else {
            // Add missing pages of this source
            const current = new Set(this._selectedPages);
            const toAdd = indices.filter(i => !current.has(i));
            this._selectedPages = [...this._selectedPages, ...toAdd];
        }
    }

    _selectAll() {
        this._selectedPages = this._files.map((_, i) => i);
    }

    _selectNone() {
        this._selectedPages = [];
    }

    _isSelected(index) {
        return this._selectedPages.includes(index);
    }

    _removeFromSelection(index) {
        this._selectedPages = this._selectedPages.filter(i => i !== index);
    }

    /* ─────────── reorder within selection ─────────── */

    _moveUp(index) {
        const pos = this._selectedPages.indexOf(index);
        if (pos <= 0) return;
        const arr = [...this._selectedPages];
        [arr[pos - 1], arr[pos]] = [arr[pos], arr[pos - 1]];
        this._selectedPages = arr;
    }

    _moveDown(index) {
        const pos = this._selectedPages.indexOf(index);
        if (pos < 0 || pos >= this._selectedPages.length - 1) return;
        const arr = [...this._selectedPages];
        [arr[pos], arr[pos + 1]] = [arr[pos + 1], arr[pos]];
        this._selectedPages = arr;
    }

    /** Move a page to an exact position (1-based input from user) */
    _moveToPosition(fileIdx, newPos1Based) {
        const pos = this._selectedPages.indexOf(fileIdx);
        if (pos < 0) return;
        const target = Math.max(0, Math.min(this._selectedPages.length - 1, newPos1Based - 1));
        if (target === pos) return;
        const arr = [...this._selectedPages];
        arr.splice(pos, 1);
        arr.splice(target, 0, fileIdx);
        this._selectedPages = arr;
    }

    /**
     * Auto-order: flatbed non-duplex (fronts then backs, interleaved).
     * Input: pages scanned as [front1, front2, ..., frontN, backN, backN-1, ..., back1]
     * Output: [front1, back1, front2, back2, ..., frontN, backN]
     * The backs are in reverse order because you flip the stack.
     */
    _autoOrderFlatbed() {
        const arr = [...this._selectedPages];
        const n = arr.length;
        if (n < 2) return;
        const half = Math.ceil(n / 2);
        const fronts = arr.slice(0, half);
        const backs = arr.slice(half).reverse();
        const result = [];
        for (let i = 0; i < half; i++) {
            result.push(fronts[i]);
            if (i < backs.length) result.push(backs[i]);
        }
        this._selectedPages = result;
    }

    /**
     * Auto-order: booklet/magazine (scanned as spreads: first+last, second+second-to-last, ...).
     * Input: [p1, pN, p2, pN-1, p3, pN-2, ...]
     * Output: [p1, p2, p3, ..., pN]
     */
    _autoOrderBooklet() {
        const arr = [...this._selectedPages];
        const n = arr.length;
        if (n < 2) return;
        // Separate: even positions = front of spread, odd positions = back of spread
        const fronts = arr.filter((_, i) => i % 2 === 0);
        const backs = arr.filter((_, i) => i % 2 === 1).reverse();
        this._selectedPages = [...fronts, ...backs];
    }

    /** Reverse the order of all selected pages */
    _autoOrderReverse() {
        this._selectedPages = [...this._selectedPages].reverse();
    }

    /** Rotate all pages of a source by deg (90, 180, 270) */
    _rotateAllPages(sourcePages, deg) {
        const arr = [...this._files];
        for (const pg of sourcePages) {
            const f = arr[pg.index];
            arr[pg.index] = {...f, rotation: ((f.rotation || 0) + deg + 360) % 360, modified: true};
        }
        this._files = arr;
        // Update editor if it's showing one of these pages
        if (this._editorFile && sourcePages.some(p => p.index === this._editorIndex)) {
            this._editorFile = arr[this._editorIndex];
            this._rotation = arr[this._editorIndex].rotation;
        }
    }

    /* ─────────── editor ─────────── */

    _openEditor(index) {
        const f = this._files[index];
        this._editorFile = f;
        this._editorIndex = index;
        this._rotation = f.rotation || 0;
        this._ocrResult = f.ocrData || null;
        this._imgNatW = 0;
        this._imgNatH = 0;
        this._zoom = 1;
        this._editorDialogOpen = true;
        this._docPreviewContent = null;

        if (isDoc(f.name)) {
            this._loadDocPreview(f);
        }

        // Measure image natural size then compute fit zoom
        this.updateComplete.then(() => {
            const img = this.renderRoot?.querySelector('.editor-dialog img.editor-img');
            if (!img) return;
            const apply = () => {
                this._imgNatW = img.naturalWidth;
                this._imgNatH = img.naturalHeight;
                this._zoom = this._computeFitZoom();
            };
            if (img.complete) apply(); else img.addEventListener('load', apply, {once: true});
        });
    }

    async _loadDocPreview(f) {
        const e = ext(f.name);
        try {
            if (e === 'docx') {
                const docx = await import('docx-preview');
                const blob = await f.file.arrayBuffer();
                this._docPreviewContent = true; // Marker for Word
                this.updateComplete.then(async () => {
                    const container = this.renderRoot.querySelector('#docx-container');
                    // docx-preview ESM might export renderAsync directly or via default
                    const renderer = docx.renderAsync || docx.default?.renderAsync;
                    if (container && renderer) await renderer(blob, container);
                });
            } else if (e.includes('xls')) {
                const XLSX = await import('xlsx');
                const ab = await f.file.arrayBuffer();
                const wb = XLSX.read(ab);
                const firstSheet = wb.Sheets[wb.SheetNames[0]];
                const htmlStr = XLSX.utils.sheet_to_html(firstSheet);
                this._docPreviewContent = unsafeHTML(htmlStr);
            } else if (e === 'txt' || e === 'md') {
                const text = await f.file.text();
                if (e === 'md') {
                    const mod = await import('markdown-it');
                    const MarkdownIt = mod.default;
                    const md = new MarkdownIt();
                    this._docPreviewContent = unsafeHTML(md.render(text));
                } else {
                    this._docPreviewContent = html`<div class="text-preview"><pre>${text}</pre></div>`;
                }
            }
        } catch (err) {
            console.error('Failed to load doc preview:', err);
            this._docPreviewContent = html`<div style="color:red;padding:20px">Failed to load preview: ${err.message}</div>`;
        }
    }

    _renderDocPreview(f) {
        if (!this._docPreviewContent) return html`<div style="padding:40px;color:#888;background:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center">Loading preview...</div>`;
        
        const type = f.type;
        if (type === 'word') {
            return html`<div class="doc-preview-container"><div id="docx-container" class="doc-preview-content"></div></div>`;
        } else if (type === 'excel') {
            return html`<div class="doc-preview-container excel-preview"><div class="doc-preview-content">${this._docPreviewContent}</div></div>`;
        } else if (type === 'text') {
            const isMd = f.name.toLowerCase().endsWith('.md');
            return html`
                <div class="doc-preview-container ${isMd ? 'md-preview' : 'text-preview'}">
                    <div class="doc-preview-content">${this._docPreviewContent}</div>
                </div>`;
        } else if (type === 'odt') {
            return html`<div style="padding:40px;color:#aaa;background:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center">ODT Preview not supported yet (files can still be filed).</div>`;
        }
        return html`<div style="padding:40px;color:#555;background:#fff;width:100%;height:100%;display:flex;align-items:center;justify-content:center">No preview available for this format.</div>`;
    }

    _closeEditor() {
        this._editorDialogOpen = false;
    }

    /** Pages belonging to the same source as the current editor file, ordered by pageNum. */
    _editorSiblings() {
        const f = this._editorFile;
        if (!f) return [];
        const src = f.source || f.name;
        return this._files
            .map((fi, index) => ({...fi, index}))
            .filter(fi => (fi.source || fi.name) === src)
            .sort((a, b) => (a.pageNum || 0) - (b.pageNum || 0));
    }

    _gotoRelativePage(delta) {
        const siblings = this._editorSiblings();
        if (siblings.length < 2) return;
        const curIdx = siblings.findIndex(s => s.index === this._editorIndex);
        const nextIdx = curIdx + delta;
        if (nextIdx < 0 || nextIdx >= siblings.length) return;
        this._openEditor(siblings[nextIdx].index);
    }

    _computeFitZoom() {
        if (!this._imgNatW || !this._imgNatH) return 1;
        const bboxPad = 40; // breathing room
        const rect = this.renderRoot?.querySelector('.editor-canvas')?.getBoundingClientRect();
        const vw = (rect?.width || window.innerWidth) - bboxPad;
        const vh = (rect?.height || window.innerHeight) - bboxPad;
        const {bboxW, bboxH} = this._rotatedBbox(this._imgNatW, this._imgNatH, this._rotation);
        return Math.min(vw / bboxW, vh / bboxH, 1);
    }

    _rotatedBbox(w, h, deg) {
        const a = deg * Math.PI / 180;
        const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
        return {bboxW: w * c + h * s, bboxH: w * s + h * c};
    }

    _zoomBy(factor) {
        this._zoom = Math.max(0.05, Math.min(8, this._zoom * factor));
    }

    _onEditorWheel(e) {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        this._zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    }

    /* ── rotate ── */

    _rotate(deg) {
        this._rotation = Math.round((this._rotation + deg + 360) * 100) / 100 % 360;
        // The corner knobs live inside the CSS-rotated container, so they would spin with
        // the image. Counter-rotate their image-local coords by -deg around the image
        // centre so the quad stays visually stationary while the document rotates underneath.
        if (deg !== 0) {
            const a = deg * Math.PI / 180;
            const cos = Math.cos(a), sin = Math.sin(a);
            this._corners = this._corners.map(p => {
                const dx = p.x - 50, dy = p.y - 50;
                return {
                    x: Math.round((cos * dx + sin * dy + 50) * 10) / 10,
                    y: Math.round((-sin * dx + cos * dy + 50) * 10) / 10,
                };
            });
        }
        if (this._editorIndex >= 0) {
            const arr = [...this._files];
            arr[this._editorIndex] = {...arr[this._editorIndex], rotation: this._rotation, modified: true};
            this._files = arr;
        }
        if (this._editorDialogOpen) this.updateComplete.then(() => this._zoom = this._computeFitZoom());
    }

    _setRotation(val) {
        const prev = this._rotation;
        this._rotation = Math.max(0, Math.min(359.99, parseFloat(val) || 0));
        const delta = this._rotation - prev;
        if (delta !== 0) {
            const a = delta * Math.PI / 180;
            const cos = Math.cos(a), sin = Math.sin(a);
            this._corners = this._corners.map(p => {
                const dx = p.x - 50, dy = p.y - 50;
                return {
                    x: Math.round((cos * dx + sin * dy + 50) * 10) / 10,
                    y: Math.round((-sin * dx + cos * dy + 50) * 10) / 10,
                };
            });
        }
        if (this._editorIndex >= 0) {
            const arr = [...this._files];
            arr[this._editorIndex] = {...arr[this._editorIndex], rotation: this._rotation, modified: true};
            this._files = arr;
        }
        if (this._editorDialogOpen) this.updateComplete.then(() => this._zoom = this._computeFitZoom());
    }

    /* ── corner quad (unified crop + perspective) ── */

    // Corner indices: 0=TL, 1=TR, 2=BR, 3=BL
    // Snap: moving TL left/right → BL.x follows; moving TL up/down → TR.y follows
    // Adjacency: TL↔TR share Y (top), TL↔BL share X (left), TR↔BR share X (right), BL↔BR share Y (bottom)

    _onCornerDown(index, e) {
        e.preventDefault();
        e.stopPropagation();
        this._draggingCorner = index;
        this._dragStart = {
            corners: this._corners.map(p => ({...p})),
            mouse: this._screenToLocalPct(e.clientX, e.clientY),
        };
        const moveHandler = (ev) => this._onCornerDrag(ev);
        const upHandler = () => {
            window.removeEventListener('mousemove', moveHandler);
            window.removeEventListener('mouseup', upHandler);
            this._draggingCorner = null;
            this._dragStart = null;
        };
        window.addEventListener('mousemove', moveHandler);
        window.addEventListener('mouseup', upHandler);
    }

    /** Corner drag with modifier support:
     *   Shift    → proportional scale around the diagonally opposite corner
     *   Ctrl     → symmetric: opposite corner moves the opposite direction (centre fixed)
     *   Shift+Ctrl → proportional scale around the quad's centre
     *   (no modifier) → free drag, with optional snap on adjacent corners
     */
    _onCornerDrag(e) {
        if (this._draggingCorner == null || !this._dragStart || !this._dragStart.mouse) return;
        const m = this._screenToLocalPct(e.clientX, e.clientY);
        if (!m) return;

        const i = this._draggingCorner;
        const opp = (i + 2) % 4;
        const start = this._dragStart.corners;
        const dx = m.x - this._dragStart.mouse.x;
        const dy = m.y - this._dragStart.mouse.y;
        const targetX = start[i].x + dx;
        const targetY = start[i].y + dy;

        const shift = e.shiftKey;
        const ctrl = e.ctrlKey || e.metaKey;

        const c = start.map(p => ({...p}));

        // Scale uniformly around an anchor, choosing the axis with the larger magnitude change.
        const uniformScale = (anchorX, anchorY) => {
            const v0x = start[i].x - anchorX;
            const v0y = start[i].y - anchorY;
            const proposedX = targetX - anchorX;
            const proposedY = targetY - anchorY;
            const sx = Math.abs(v0x) > 1e-6 ? proposedX / v0x : 1;
            const sy = Math.abs(v0y) > 1e-6 ? proposedY / v0y : 1;
            return Math.abs(sx) > Math.abs(sy) ? sx : sy;
        };
        const applyScaleAround = (anchorX, anchorY, s) => {
            for (let k = 0; k < 4; k++) {
                c[k].x = anchorX + (start[k].x - anchorX) * s;
                c[k].y = anchorY + (start[k].y - anchorY) * s;
            }
        };

        if (shift && ctrl) {
            // Proportional + symmetric: scale around quad centre
            const ax = (start[0].x + start[1].x + start[2].x + start[3].x) / 4;
            const ay = (start[0].y + start[1].y + start[2].y + start[3].y) / 4;
            applyScaleAround(ax, ay, uniformScale(ax, ay));
        } else if (shift) {
            // Proportional: scale around the diagonally opposite corner
            const ax = start[opp].x;
            const ay = start[opp].y;
            applyScaleAround(ax, ay, uniformScale(ax, ay));
        } else if (ctrl) {
            // Symmetric: move opposite corner the opposite direction (centre fixed)
            c[i].x = targetX; c[i].y = targetY;
            c[opp].x = start[opp].x - dx;
            c[opp].y = start[opp].y - dy;
        } else {
            // Free drag + optional snap on adjacent corners
            c[i].x = targetX; c[i].y = targetY;
            if (this._snap) {
                if (i === 0) { c[1].y = start[1].y + dy; c[3].x = start[3].x + dx; }
                else if (i === 1) { c[0].y = start[0].y + dy; c[2].x = start[2].x + dx; }
                else if (i === 2) { c[3].y = start[3].y + dy; c[1].x = start[1].x + dx; }
                else if (i === 3) { c[0].x = start[0].x + dx; c[2].y = start[2].y + dy; }
            }
        }

        this._corners = c.map(p => ({
            x: Math.round(p.x * 10) / 10,
            y: Math.round(p.y * 10) / 10,
        }));
    }

    /** Micro-nudge a corner by delta % */
    _nudgeCorner(index, dx, dy) {
        const c = this._corners.map(p => ({...p}));
        c[index].x = Math.round((c[index].x + dx) * 10) / 10;
        c[index].y = Math.round((c[index].y + dy) * 10) / 10;

        if (this._snap) {
            if (index === 0) { c[1].y += dy; c[3].x += dx; }
            else if (index === 1) { c[0].y += dy; c[2].x += dx; }
            else if (index === 2) { c[3].y += dy; c[1].x += dx; }
            else if (index === 3) { c[0].x += dx; c[2].y += dy; }
            for (const p of c) {
                p.x = Math.round(p.x * 10) / 10;
                p.y = Math.round(p.y * 10) / 10;
            }
        }
        this._corners = c;
    }

    /** Reset corners to near-edge defaults */
    _resetCorners() {
        this._corners = [
            {x: 3, y: 3}, {x: 97, y: 3}, {x: 97, y: 97}, {x: 3, y: 97},
        ];
    }

    /** Centroid of current quad, in image-local % coords */
    _quadCenter() {
        const c = this._corners;
        return {
            x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4,
            y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4,
        };
    }

    async _runU2NetAutoCrop() {
        const f = this._editorFile;
        if (!f) return;
        this._processing = true;
        this._status = 'Running u2net auto-crop...';
        try {
            const { getMask } = await import('/components/u2net/u2net.js');
            const bitmap = await this._getBitmap();
            if (!bitmap) throw new Error('Could not get bitmap');
            
            const maskInfo = await getMask(bitmap);
            const { data, width, height } = maskInfo;
            const threshold = 127;

            // Find 4 extreme points to approximate the document quadrilateral
            // Heuristic: points that minimize/maximize (x+y) and (x-y)
            let tl = {x: width, y: height, val: Infinity};  // min x+y
            let tr = {x: 0, y: height, val: -Infinity};     // max x-y
            let br = {x: 0, y: 0, val: -Infinity};          // max x+y
            let bl = {x: width, y: 0, val: Infinity};       // min x-y

            let hasPoints = false;
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    if (data[(y * width + x) * 4] > threshold) {
                        hasPoints = true;
                        if (x + y < tl.val) { tl = {x, y, val: x + y}; }
                        if (x - y > tr.val) { tr = {x, y, val: x - y}; }
                        if (x + y > br.val) { br = {x, y, val: x + y}; }
                        if (x - y < bl.val) { bl = {x, y, val: x - y}; }
                    }
                }
            }

            if (!hasPoints) {
                this._status = 'u2net: No document found';
            } else {
                // Convert to percentages
                const toPct = (p) => ({
                    x: (p.x / width) * 100,
                    y: (p.y / height) * 100
                });

                let c = [toPct(tl), toPct(tr), toPct(br), toPct(bl)];
                
                // Add a small padding (1.5%) by moving corners away from the quad center
                const cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4;
                const cy = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
                const pad = 1.5;
                c = c.map(p => {
                    const dx = p.x - cx;
                    const dy = p.y - cy;
                    const len = Math.hypot(dx, dy) || 1;
                    return {
                        x: Math.max(0, Math.min(100, Math.round((p.x + (dx / len) * pad) * 10) / 10)),
                        y: Math.max(0, Math.min(100, Math.round((p.y + (dy / len) * pad) * 10) / 10))
                    };
                });

                this._corners = c;
                this._status = 'u2net: Auto-crop applied';
            }
        } catch (err) {
            this._status = `u2net error: ${err.message}`;
            console.error(err);
        } finally {
            this._processing = false;
        }
    }

    /** Set corners to a paper-size preset (centered in image with the paper aspect ratio). */
    _applyPreset(preset) {
        const imgW = this._imgNatW || 1;
        const imgH = this._imgNatH || 1;
        const imgAR = imgW / imgH;
        let paperAR, scale;
        if (preset === 'a4') { paperAR = 210 / 297; scale = 0.97; }
        else if (preset === 'a5') { paperAR = 148 / 210; scale = 0.7; }
        else if (preset === 'card') { paperAR = 85.6 / 54; scale = 0.4; }
        else return;

        let wPct, hPct;
        if (paperAR < imgAR) {
            hPct = 100 * scale;
            wPct = hPct * paperAR / imgAR;
        } else {
            wPct = 100 * scale;
            hPct = wPct * imgAR / paperAR;
        }
        wPct = Math.min(97, wPct);
        hPct = Math.min(97, hPct);
        const left = (100 - wPct) / 2;
        const top = (100 - hPct) / 2;
        this._corners = [
            {x: +left.toFixed(1), y: +top.toFixed(1)},
            {x: +(left + wPct).toFixed(1), y: +top.toFixed(1)},
            {x: +(left + wPct).toFixed(1), y: +(top + hPct).toFixed(1)},
            {x: +left.toFixed(1), y: +(top + hPct).toFixed(1)},
        ];
    }

    /** Map a screen mouse point to image-local % coords (inverting _rotation and zoom). */
    _screenToLocalPct(clientX, clientY) {
        const content = this.renderRoot.querySelector('.rotated-content');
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
        const imgW = (this._imgNatW || 1) * this._zoom;
        const imgH = (this._imgNatH || 1) * this._zoom;
        return {
            x: (localX / imgW) * 100 + 50,
            y: (localY / imgH) * 100 + 50,
        };
    }

    /** Translate all 4 corners together. */
    _onCenterDown(e) {
        e.preventDefault();
        e.stopPropagation();
        const startCorners = this._corners.map(p => ({...p}));
        const startMouse = this._screenToLocalPct(e.clientX, e.clientY);
        if (!startMouse) return;

        const move = (ev) => {
            const m = this._screenToLocalPct(ev.clientX, ev.clientY);
            if (!m) return;
            const dx = m.x - startMouse.x;
            const dy = m.y - startMouse.y;
            this._corners = startCorners.map(p => ({
                x: Math.round((p.x + dx) * 10) / 10,
                y: Math.round((p.y + dy) * 10) / 10,
            }));
        };
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    }

    /** Rotate the quad around its centroid. */
    _onQuadRotateDown(e) {
        e.preventDefault();
        e.stopPropagation();
        const startCorners = this._corners.map(p => ({...p}));
        const center = this._quadCenter();
        const startMouse = this._screenToLocalPct(e.clientX, e.clientY);
        if (!startMouse) return;
        const startAngle = Math.atan2(startMouse.y - center.y, startMouse.x - center.x);

        const move = (ev) => {
            const m = this._screenToLocalPct(ev.clientX, ev.clientY);
            if (!m) return;
            const ang = Math.atan2(m.y - center.y, m.x - center.x);
            const delta = ang - startAngle;
            const cos = Math.cos(delta), sin = Math.sin(delta);
            this._corners = startCorners.map(p => {
                const dx = p.x - center.x;
                const dy = p.y - center.y;
                const nx = cos * dx - sin * dy + center.x;
                const ny = sin * dx + cos * dy + center.y;
                return {
                    x: Math.round(nx * 10) / 10,
                    y: Math.round(ny * 10) / 10,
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

    /** Return the effective fill color as {r,g,b} for the out-of-image area.
     *  If the user hasn't picked one explicitly, sample pixel (5, 5) of the bitmap. */
    async _resolveFillColor(bitmap) {
        if (this._bgFillColor) return this._bgFillColor;
        try {
            const cv = new OffscreenCanvas(Math.min(20, bitmap.width), Math.min(20, bitmap.height));
            const c2 = cv.getContext('2d', {willReadFrequently: true});
            c2.drawImage(bitmap, 0, 0);
            const sx = Math.min(5, bitmap.width - 1);
            const sy = Math.min(5, bitmap.height - 1);
            const d = c2.getImageData(Math.max(0, sx), Math.max(0, sy), 1, 1).data;
            return {r: d[0], g: d[1], b: d[2]};
        } catch {
            return {r: 255, g: 255, b: 255};
        }
    }

    _fillRgbCss(c) { return `rgb(${c.r},${c.g},${c.b})`; }

    /** Activate eyedropper mode — next click on the image sets _bgFillColor. */
    _toggleFillPicker() {
        this._pickingFillColor = !this._pickingFillColor;
        if (this._pickingFillColor) this._status = 'Click on the document to pick the outside-fill colour';
    }

    /** Handle a click inside the editor image while _pickingFillColor is true. */
    async _onPickFillColor(e) {
        if (!this._pickingFillColor) return;
        // Only pick when clicking directly on the image (ignore corner knobs, rotate handle, etc.)
        if (!e.target?.classList?.contains('editor-img')) return;
        e.preventDefault();
        e.stopPropagation();
        const pct = this._screenToLocalPct(e.clientX, e.clientY);
        if (!pct) return;
        const bitmap = await this._getBitmap();
        if (!bitmap) { this._pickingFillColor = false; return; }
        const px = Math.max(0, Math.min(bitmap.width - 1, Math.round(pct.x / 100 * bitmap.width)));
        const py = Math.max(0, Math.min(bitmap.height - 1, Math.round(pct.y / 100 * bitmap.height)));
        const cv = new OffscreenCanvas(bitmap.width, bitmap.height);
        const c2 = cv.getContext('2d', {willReadFrequently: true});
        c2.drawImage(bitmap, 0, 0);
        const d = c2.getImageData(px, py, 1, 1).data;
        this._bgFillColor = {r: d[0], g: d[1], b: d[2]};
        this._pickingFillColor = false;
        this._status = `Fill colour picked: rgb(${d[0]}, ${d[1]}, ${d[2]})`;
        bitmap.close?.();
    }

    _clearFillColor() {
        this._bgFillColor = null;
        this._status = 'Fill colour reset (will auto-pick from top-left)';
    }

    /** Load a bitmap from the current editor file (works for both images and PDFs via thumbUrl) */
    async _getBitmap() {
        const f = this._editorFile;
        if (!f) return null;
        // For PDFs or if file is undecodable, fetch from the rendered thumbUrl
        if (f.type === 'pdf' || !f.file.type.startsWith('image/')) {
            if (!f.thumbUrl) return null;
            const resp = await fetch(f.thumbUrl);
            return createImageBitmap(await resp.blob());
        }
        try {
            return await createImageBitmap(f.file);
        } catch {
            // Fallback to thumbUrl if file decode fails
            if (!f.thumbUrl) return null;
            const resp = await fetch(f.thumbUrl);
            return createImageBitmap(await resp.blob());
        }
    }

    /** Check if corners form a roughly axis-aligned rectangle (< 2% skew) */
    _isRectangular() {
        const c = this._corners;
        const tol = 2; // percent tolerance
        const topFlat = Math.abs(c[0].y - c[1].y) < tol;
        const botFlat = Math.abs(c[2].y - c[3].y) < tol;
        const leftFlat = Math.abs(c[0].x - c[3].x) < tol;
        const rightFlat = Math.abs(c[1].x - c[2].x) < tol;
        return topFlat && botFlat && leftFlat && rightFlat;
    }

    /** Single "Apply" — auto-detects: rectangular corners → crop, skewed → perspective+crop */
    async _applyCorners() {
        const f = this._editorFile;
        if (!f) return;
        this._processing = true;

        const bitmap = await this._getBitmap();
        if (!bitmap) { this._processing = false; this._status = 'Could not decode image'; return; }

        const c = this._corners;
        const bg = await this._resolveFillColor(bitmap);
        let resultBlob;
        let statusMsg;

        if (this._isRectangular()) {
            // Simple crop. Corners may fall outside the bitmap → fill the gap with bg.
            this._status = 'Cropping...';
            const sx = Math.round(Math.min(c[0].x, c[3].x) / 100 * bitmap.width);
            const sy = Math.round(Math.min(c[0].y, c[1].y) / 100 * bitmap.height);
            const ex = Math.round(Math.max(c[1].x, c[2].x) / 100 * bitmap.width);
            const ey = Math.round(Math.max(c[2].y, c[3].y) / 100 * bitmap.height);
            const sw = Math.max(10, ex - sx);
            const sh = Math.max(10, ey - sy);

            const canvas = new OffscreenCanvas(sw, sh);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = this._fillRgbCss(bg);
            ctx.fillRect(0, 0, sw, sh);
            // Clip source rect to bitmap bounds, draw the visible portion at its offset
            const csx = Math.max(sx, 0);
            const csy = Math.max(sy, 0);
            const cex = Math.min(sx + sw, bitmap.width);
            const cey = Math.min(sy + sh, bitmap.height);
            const csw = cex - csx;
            const csh = cey - csy;
            if (csw > 0 && csh > 0) {
                ctx.drawImage(bitmap, csx, csy, csw, csh, csx - sx, csy - sy, csw, csh);
            }
            resultBlob = await canvas.convertToBlob({type: 'image/png'});
            statusMsg = `Cropped to ${sw}x${sh}`;
        } else {
            // Perspective warp; pixels mapping outside the bitmap use bg.
            this._status = 'Perspective + crop...';
            const src = c.map(p => ({x: p.x / 100 * bitmap.width, y: p.y / 100 * bitmap.height}));

            const dstW = Math.max(
                Math.hypot(src[1].x - src[0].x, src[1].y - src[0].y),
                Math.hypot(src[2].x - src[3].x, src[2].y - src[3].y)
            );
            const dstH = Math.max(
                Math.hypot(src[3].x - src[0].x, src[3].y - src[0].y),
                Math.hypot(src[2].x - src[1].x, src[2].y - src[1].y)
            );
            const w = Math.round(dstW);
            const h = Math.round(dstH);
            const dst = [{x: 0, y: 0}, {x: w, y: 0}, {x: w, y: h}, {x: 0, y: h}];

            const srcCanvas = new OffscreenCanvas(bitmap.width, bitmap.height);
            srcCanvas.getContext('2d').drawImage(bitmap, 0, 0);
            const srcData = srcCanvas.getContext('2d').getImageData(0, 0, bitmap.width, bitmap.height);
            const outCanvas = new OffscreenCanvas(w, h);
            const outCtx = outCanvas.getContext('2d');
            const outData = outCtx.createImageData(w, h);

            const matrix = computePerspectiveMatrix(
                src[0], src[1], src[2], src[3],
                dst[0], dst[1], dst[2], dst[3]
            );

            for (let py = 0; py < h; py++) {
                for (let px = 0; px < w; px++) {
                    const denom = matrix[6] * px + matrix[7] * py + 1;
                    const sxf = (matrix[0] * px + matrix[1] * py + matrix[2]) / denom;
                    const syf = (matrix[3] * px + matrix[4] * py + matrix[5]) / denom;
                    const sxi = Math.round(sxf);
                    const syi = Math.round(syf);
                    const di = (py * w + px) * 4;
                    if (sxi >= 0 && sxi < bitmap.width && syi >= 0 && syi < bitmap.height) {
                        const si = (syi * bitmap.width + sxi) * 4;
                        outData.data[di]     = srcData.data[si];
                        outData.data[di + 1] = srcData.data[si + 1];
                        outData.data[di + 2] = srcData.data[si + 2];
                        outData.data[di + 3] = srcData.data[si + 3];
                    } else {
                        outData.data[di]     = bg.r;
                        outData.data[di + 1] = bg.g;
                        outData.data[di + 2] = bg.b;
                        outData.data[di + 3] = 255;
                    }
                }
            }
            outCtx.putImageData(outData, 0, 0);
            resultBlob = await outCanvas.convertToBlob({type: 'image/png'});
            statusMsg = `Perspective corrected (${w}x${h})`;
        }

        const url = URL.createObjectURL(resultBlob);
        const newFile = new File([resultBlob], f.name.replace(/\.\w+$/, '.png'), {type: 'image/png'});

        if (f.thumbUrl) URL.revokeObjectURL(f.thumbUrl);
        const arr = [...this._files];
        arr[this._editorIndex] = {
            ...arr[this._editorIndex],
            thumbUrl: url, file: newFile, size: resultBlob.size, type: 'image', modified: true,
        };
        this._files = arr;
        this._editorFile = arr[this._editorIndex];
        this._processing = false;
        this._resetCorners();
        this._status = statusMsg;
    }

    /** Extract the current corner selection at source resolution as a new PDF saved to the scan folder. */
    async _extractToNewPdf() {
        const f = this._editorFile;
        if (!f) return;
        if (!this._folderHandle) { this._status = 'Open a scan folder first'; return; }
        this._processing = true;
        this._status = 'Extracting at source resolution...';

        try {
            const bitmap = await this._getBitmap();
            if (!bitmap) throw new Error('Could not decode image');

            const c = this._corners;
            const bg = await this._resolveFillColor(bitmap);
            let jpegBlob;

            if (this._isRectangular()) {
                const sx = Math.round(Math.min(c[0].x, c[3].x) / 100 * bitmap.width);
                const sy = Math.round(Math.min(c[0].y, c[1].y) / 100 * bitmap.height);
                const ex = Math.round(Math.max(c[1].x, c[2].x) / 100 * bitmap.width);
                const ey = Math.round(Math.max(c[2].y, c[3].y) / 100 * bitmap.height);
                const sw = Math.max(10, ex - sx);
                const sh = Math.max(10, ey - sy);
                const canvas = new OffscreenCanvas(sw, sh);
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = this._fillRgbCss(bg);
                ctx.fillRect(0, 0, sw, sh);
                const csx = Math.max(sx, 0);
                const csy = Math.max(sy, 0);
                const cex = Math.min(sx + sw, bitmap.width);
                const cey = Math.min(sy + sh, bitmap.height);
                const csw = cex - csx;
                const csh = cey - csy;
                if (csw > 0 && csh > 0) {
                    ctx.drawImage(bitmap, csx, csy, csw, csh, csx - sx, csy - sy, csw, csh);
                }
                jpegBlob = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.95});
            } else {
                const src = c.map(p => ({x: p.x / 100 * bitmap.width, y: p.y / 100 * bitmap.height}));
                const dstW = Math.max(
                    Math.hypot(src[1].x - src[0].x, src[1].y - src[0].y),
                    Math.hypot(src[2].x - src[3].x, src[2].y - src[3].y)
                );
                const dstH = Math.max(
                    Math.hypot(src[3].x - src[0].x, src[3].y - src[0].y),
                    Math.hypot(src[2].x - src[1].x, src[2].y - src[1].y)
                );
                const w = Math.round(dstW);
                const h = Math.round(dstH);
                const dst = [{x: 0, y: 0}, {x: w, y: 0}, {x: w, y: h}, {x: 0, y: h}];

                const srcCanvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                srcCanvas.getContext('2d').drawImage(bitmap, 0, 0);
                const srcData = srcCanvas.getContext('2d').getImageData(0, 0, bitmap.width, bitmap.height);
                const outCanvas = new OffscreenCanvas(w, h);
                const outCtx = outCanvas.getContext('2d');
                const outData = outCtx.createImageData(w, h);
                const matrix = computePerspectiveMatrix(
                    src[0], src[1], src[2], src[3],
                    dst[0], dst[1], dst[2], dst[3]
                );
                for (let py = 0; py < h; py++) {
                    for (let px = 0; px < w; px++) {
                        const denom = matrix[6] * px + matrix[7] * py + 1;
                        const sxf = (matrix[0] * px + matrix[1] * py + matrix[2]) / denom;
                        const syf = (matrix[3] * px + matrix[4] * py + matrix[5]) / denom;
                        const sxi = Math.round(sxf);
                        const syi = Math.round(syf);
                        const di = (py * w + px) * 4;
                        if (sxi >= 0 && sxi < bitmap.width && syi >= 0 && syi < bitmap.height) {
                            const si = (syi * bitmap.width + sxi) * 4;
                            outData.data[di]     = srcData.data[si];
                            outData.data[di + 1] = srcData.data[si + 1];
                            outData.data[di + 2] = srcData.data[si + 2];
                            outData.data[di + 3] = srcData.data[si + 3];
                        } else {
                            outData.data[di]     = bg.r;
                            outData.data[di + 1] = bg.g;
                            outData.data[di + 2] = bg.b;
                            outData.data[di + 3] = 255;
                        }
                    }
                }
                outCtx.putImageData(outData, 0, 0);
                jpegBlob = await outCanvas.convertToBlob({type: 'image/jpeg', quality: 0.95});
            }
            bitmap.close?.();

            this._status = 'Building PDF...';
            const pdfDoc = await PDFDocument.create();
            const img = await pdfDoc.embedJpg(await jpegBlob.arrayBuffer());
            const page = pdfDoc.addPage([img.width, img.height]);
            page.drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});
            const pdfBytes = await pdfDoc.save();

            // Find a unique filename in the scan folder
            const sourceBase = baseName(f.source || f.name);
            let outName = `${sourceBase}_extract.pdf`;
            let n = 2;
            while (true) {
                try {
                    await this._folderHandle.getFileHandle(outName);
                    outName = `${sourceBase}_extract_${n}.pdf`;
                    n++;
                } catch {
                    break;
                }
            }

            this._status = `Saving ${outName}...`;
            const newHandle = await this._folderHandle.getFileHandle(outName, {create: true});
            const writable = await newHandle.createWritable();
            await writable.write(new Blob([pdfBytes], {type: 'application/pdf'}));
            await writable.close();

            // Ingest into state, preserving source file's lastModified in meta
            await this._addFileToState(newHandle, f.meta);

            this._status = `Extracted to ${outName}`;
        } catch (err) {
            this._status = `Extract failed: ${err.message}`;
            console.error(err);
        } finally {
            this._processing = false;
        }
    }

    /* ── quality reduction ── */

    async _applyQuality() {
        const f = this._editorFile;
        if (!f) return;
        this._processing = true;
        this._status = 'Reducing quality...';

        const bitmap = await this._getBitmap();
        if (!bitmap) { this._processing = false; this._status = 'Could not decode image'; return; }
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({type: 'image/jpeg', quality: this._quality});
        const url = URL.createObjectURL(blob);

        const newFile = new File([blob], f.name.replace(/\.\w+$/, '.jpg'), {type: 'image/jpeg'});
        if (f.thumbUrl) URL.revokeObjectURL(f.thumbUrl);

        const arr = [...this._files];
        arr[this._editorIndex] = {
            ...arr[this._editorIndex],
            thumbUrl: url, file: newFile, size: blob.size, modified: true,
        };
        this._files = arr;
        this._editorFile = arr[this._editorIndex];
        this._processing = false;
        this._status = `Quality reduced to ${Math.round(this._quality * 100)}% — ${humanSize(blob.size)}`;
    }

    /* (crop + perspective handled via corner quad above) */

    /* ─────────── OCR ─────────── */

    async _runOcr() {
        const f = this._editorFile;
        if (!f) return;
        this._processing = true;
        this._ocrResult = null;
        onOcrStatus(s => { this._status = s; });

        try {
            if (f.type === 'pdf') {
                const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
                pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
                const pdf = await pdfjsLib.getDocument({data: await f.file.arrayBuffer()}).promise;
                let allText = '';
                let allWords = [];
                for (let i = 1; i <= pdf.numPages; i++) {
                    this._status = `OCR page ${i}/${pdf.numPages}...`;
                    const result = await renderPdfPage(await pdf.getPage(i), i - 1, 2);
                    allText += result.text + '\n';
                    allWords = allWords.concat(result.words);
                }
                this._ocrResult = {text: allText, words: allWords, fields: extractFields(allText)};
            } else {
                const result = await ocrRecognize(f.file, 0);
                this._ocrResult = {text: result.text, words: result.words, fields: extractFields(result.text)};
            }
            // Persist OCR to file entry
            const arr = [...this._files];
            arr[this._editorIndex] = {...arr[this._editorIndex], ocrData: this._ocrResult};
            this._files = arr;
            this._status = `OCR complete — ${this._ocrResult.words.length} words`;
        } catch (e) {
            this._status = `OCR error: ${e.message}`;
        }
        this._processing = false;
    }

    /** Run OCR on all pages of a source */
    async _runOcrAll(sourcePages) {
        this._processing = true;
        onOcrStatus(s => { this._status = s; });
        const arr = [...this._files];
        for (let i = 0; i < sourcePages.length; i++) {
            const pg = sourcePages[i];
            const f = arr[pg.index];
            if (f.ocrData?.text) continue; // skip already OCR'd
            this._status = `OCR ${i + 1}/${sourcePages.length}: ${f.name}...`;
            try {
                const result = await ocrRecognize(f.file, 0);
                const ocrData = {text: result.text, words: result.words, fields: extractFields(result.text)};
                arr[pg.index] = {...f, ocrData};
            } catch (e) {
                this._status = `OCR error on ${f.name}: ${e.message}`;
            }
        }
        this._files = arr;
        // Update editor if open
        if (this._editorFile && sourcePages.some(p => p.index === this._editorIndex)) {
            this._editorFile = arr[this._editorIndex];
            this._ocrResult = arr[this._editorIndex].ocrData || null;
        }
        this._processing = false;
        this._status = `OCR complete for ${sourcePages.length} pages`;
    }

    /* ─────────── save to original file ─────────── */

    /** Save modifications (rotation, crop, OCR text layer) back to the original file.
     *  For images: writes the modified image. For multi-page PDFs: rebuilds the PDF.
     *  Uses the FSA file handle for write access. */
    /* ─────────── brain-assisted organize ─────────── */

    _collectSourceText(src, maxChars = 2000) {
        let text = '';
        for (const p of src.pages) {
            const t = this._files[p.index]?.ocrData?.text;
            if (t) { text += t + '\n'; if (text.length >= maxChars) break; }
        }
        return text.slice(0, maxChars).trim();
    }

    /** Clean up OCR text to reduce garbage and payload size */
    _cleanOcrText(text) {
        if (!text) return '';
        return text
            .replace(/[^\x00-\x7F]/g, ' ') // Strip non-ASCII noise chars
            .split('\n')
            .map(line => line.trim().replace(/\s+/g, ' ')) // Normalize inner spaces
            .filter(line => {
                // Filter out lines that are too short or mostly garbage
                if (line.length < 3) return false;
                // Filter out lines that are just numbers/punctuation clusters
                if (/^[0-9\W_]+$/.test(line)) return false;
                return true;
            })
            .join('\n')
            .replace(/\n{2,}/g, '\n') // Remove excessive newlines
            .slice(0, 3000); // Caps payload at 3k chars
    }

    async _stageOne(src) {
        if (!this._brainModelId) { this._status = 'Pick a brain model first'; return; }

        this._brainBusy = true;
        this._status = `Preparing ${src.name}...`;

        try {
            let title = '';
            let category = '';
            let date = '';
            const groupKey = baseName(src.name);

            if (this._brainVisual) {
                // For visual models, we pass the blob of the first page
                const blob = await this._getPageBlob(src.pages[0]);
                this._status = `Analyzing image for ${src.name}...`;
                
                const visualPrompt = this._prompts.visual_prompt;

                const raw = await brain(blob, this._brainModelId, {
                    max_new_tokens: 512,
                    prompt: visualPrompt, // Pass task to remote bridge
                    temperature: 0.0,
                    top_p: 1.0
                });

                // Logging for UI
                let isJson = false;
                try {
                    const jsonMatch = raw.match(/\{[\s\S]*\}/);
                    if (jsonMatch) {
                        const p = JSON.parse(jsonMatch[0]);
                        isJson = true;
                        
                        // Apply results
                        title = p.what || '';
                        date = toIsoDate(p.date) || '';
                        category = this._categories.find(c => c.toLowerCase().includes(String(p.category || '').toLowerCase())) || this._categories[0];
                        let parsedSubCat = p.subcategory || '';
                        const pfx = categoryPrefix(category);
                        if (pfx && parsedSubCat.trim() === pfx) parsedSubCat = '';
                        this._updateOrganize(groupKey, {
                            subCategory: parsedSubCat,
                            thirdLevel: p.thirdLevel || '',
                            fourthLevel: p.fourthLevel || '',
                            what: p.what || '',
                            who: p.who || '',
                            toWhom: p.to_whom || '',
                            amount: p.amount || '',
                            ids: p.ids || '',
                            expiryDate: toIsoDate(p.expiry_date) || p.expiry_date || '',
                            dueDate: toIsoDate(p.due_date) || p.due_date || '',
                            additional: p.additional || ''
                        });
                    }
                } catch (e) {
                    console.warn('Failed to parse Visual Brain JSON:', e);
                }

                this._brainLog = [{prompt: visualPrompt, reply: raw, isJson}, ...this._brainLog].slice(0, 10);

                if (!title) {
                    title = raw.split('\n')[0].trim().slice(0, 50);
                }
            } else {
                // Ensure OCR text exists for every page
                const needsOcr = src.pages.some(p => !this._files[p.index]?.ocrData?.text);
                if (needsOcr) await this._runOcrAll(src.pages);

                const rawText = this._collectSourceText(src);
                const text = this._cleanOcrText(rawText);
                
                if (!text) {
                    this._updateOrganize(groupKey, {title: '', date: '', category: this._categories[0]});
                    this._status = `${src.name}: no text found`;
                    return;
                }

                // ─── Phase 1: Entity Extraction ───
                this._status = `Identifying entities for ${src.name}...`;
                const step1Response = await brain(this._prompts.text_step1.replace("{{text}}", text), this._brainModelId, {max_new_tokens: 128, temperature: 0.0, top_p: 1.0});

                // ─── Phase 2: Refinement & Category ───
                this._status = `Classifying ${src.name}...`;
                const catList = this._categories.map(c => `- ${c}`).join('\\n');
                const step2Response = await brain(this._prompts.text_step2.replace("{{step1}}", step1Response).replace("{{catList}}", catList), this._brainModelId, {max_new_tokens: 128, temperature: 0.0, top_p: 1.0});

                // ─── Phase 3: Final JSON Output ───
                this._status = `Generating final format for ${src.name}...`;
                const step3Response = await brain(this._prompts.text_step3.replace("{{step1}}", step1Response).replace("{{step2}}", step2Response), this._brainModelId, {max_new_tokens: 256, temperature: 0.0, top_p: 1.0});


                try {
                    const jsonMatch = step3Response.match(/\{[\s\S]*\}/);
                    if (jsonMatch) {
                        const p = JSON.parse(jsonMatch[0]);
                        
                        // Construct title from who/what/to_whom instead of old schema keys
                        const issuer = p.who || 'Unknown';
                        const subject = p.what || 'Document';
                        const recipient = p.to_whom || 'Me';
                        title = `${issuer}_[${subject}]_${recipient}`;
                        
                        date = toIsoDate(p.date) || toIsoDate(p.expiry_date) || '';
                        category = this._categories.find(c =>
                            c.toLowerCase().includes(String(p.category || '').toLowerCase())
                        ) || this._categories[0];

                        let parsedSubCat = p.subcategory || '';
                        const pfx = categoryPrefix(category);
                        if (pfx && parsedSubCat.trim() === pfx) parsedSubCat = '';
                        this._updateOrganize(groupKey, {
                            subCategory: parsedSubCat,
                            thirdLevel: p.thirdLevel || '',
                            fourthLevel: p.fourthLevel || '',
                            what: p.what || '',
                            who: p.who || '',
                            toWhom: p.to_whom || '',
                            amount: p.amount || '',
                            ids: p.ids || '',
                            expiryDate: toIsoDate(p.expiry_date) || p.expiry_date || '',
                            dueDate: toIsoDate(p.due_date) || p.due_date || '',
                            additional: p.additional || ''
                        });
                    }
                } catch (e) {
                    console.warn('Failed to parse Brain JSON:', e);
                }
                
                this._brainLog = [
                    {prompt: "Step 1 (Extract)", reply: step1Response},
                    {prompt: "Step 2 (Classify)", reply: step2Response},
                    {prompt: "Step 3 (JSON)", reply: step3Response, isJson: true},
                    ...this._brainLog
                ].slice(0, 10);
            }

            // Fallback to regex if needed
            if (!date) {
                const dates = [...this._collectedDatesFromSource(src)];
                date = toIsoDate(dates[0]) || '';
            }

            this._updateOrganize(groupKey, {title, date, category: category || this._categories[0]});
            this._status = `Staged: ${title}`;
        } catch (err) {
            this._status = `${src.name}: ${err.message}`;
            console.error(err);
        } finally {
            this._brainBusy = false;
        }
    }

    async _getPageBlob(page) {
        const f = this._files[page.index];
        if (!f) return null;
        // f.file is always an image (raw File for images, PNG File for PDF pages)
        if (f.file) return f.file;
        if (f.handle) {
            const file = await f.handle.getFile();
            if (isImage(file.name)) return file;
        }
        return null;
    }

    async _getPageImage(page) {
        const blob = await this._getPageBlob(page);
        return blob ? URL.createObjectURL(blob) : '';
    }

    async _brainAll() {
        const sources = this._sources;
        for (let i = 0; i < sources.length; i++) {
            const src = sources[i];
            this._status = `Brain (${i + 1}/${sources.length}) ${src.name}...`;
            await this._stageOne(src);
        }
        const ready = Object.values(this._organize).filter(o => o.status === 'ready').length;
        const needs = Object.values(this._organize).filter(o => o.status === 'needs-work').length;
        this._status = `Staged ${ready} ready, ${needs} need work`;
    }

    _updateOrganize(srcName, patch) {
        const prev = this._organize[srcName] || {metadata: [], time: ''};
        const cleanPatch = {};
        for (const [k, v] of Object.entries(patch)) {
            let value = (typeof v === 'string') ? v.replace(/^['"]+|['"]+$/g, '') : v;
            // Wherever a date comes from — filename, OCR, brain, markdown, series,
            // the user — it ends up as YYYY-MM-DD if we can read it at all.
            if (MD_DATE_KEYS.has(k) && typeof value === 'string' && value) value = toIsoDate(value) || value;
            cleanPatch[k] = value;
        }
        const next = {...prev, ...cleanPatch};
        // Time validation: HH-mm
        if (cleanPatch.time !== undefined) {
            next.time = cleanPatch.time.replace(/[^0-9-]/g, '').slice(0, 5);
        }
        // A date we can't verify is worse than no date — it becomes the filename.
        next.status = (isIsoDate(next.date) && next.category && next.what && next.who) ? 'ready' : 'needs-work';
        this._organize = {...this._organize, [srcName]: next};
        this._scheduleConflictCheck(srcName);
    }

    /* ─────────── destination naming + collisions ─────────── */

    /** The filename (without extension) this document will be filed as. */
    _buildFileBaseName(o) {
        const bracket = (v) => (v ? `[${slugifyTitle(v)}]` : '');
        const base = [o.date, slugifyTitle(o.what || ''), slugifyTitle(o.who || ''), slugifyTitle(o.toWhom || '')]
            .filter(Boolean).join('_');
        return `${base}${bracket(o.amount)}${bracket(o.ids)}${bracket(o.additional)}`;
    }

    /** Folder path (no filename) this document will be filed into. */
    _destPathFor(o) {
        return [o.category, o.subCategory, o.thirdLevel, o.fourthLevel].filter(Boolean).join('/');
    }

    _scheduleConflictCheck(srcName) {
        this._conflictTimers ??= {};
        clearTimeout(this._conflictTimers[srcName]);
        this._conflictTimers[srcName] = setTimeout(() => this._checkConflict(srcName), 400);
    }

    /**
     * Is there already a file where this one wants to go? Filing over it would
     * silently replace someone's document, so the button gets disabled instead.
     */
    async _checkConflict(srcName) {
        const o = this._organize[srcName];
        const src = this._sources.find(s => s.name === srcName);
        const destRoot = this._destFolderHandle || this._folderHandle;
        const base = o ? this._buildFileBaseName(o) : '';
        if (!o || !src || !destRoot || !base) return this._setConflict(srcName, null);

        const path = this._destPathFor(o);
        let dir = destRoot;
        try {
            for (const part of [o.category, o.subCategory, o.thirdLevel, o.fourthLevel].filter(Boolean)) {
                dir = await dir.getDirectoryHandle(part);   // no create: a missing folder can't clash
            }
        } catch {
            return this._setConflict(srcName, null);
        }

        const extensions = new Set(src.pages
            .map(p => (p.source || p.name).match(/\.[^.]+$/)?.[0]?.toLowerCase())
            .filter(Boolean));
        const ownPath = `${path ? `${path}/` : ''}${base}`;

        for (const extension of extensions) {
            try {
                await dir.getFileHandle(`${base}${extension}`);
            } catch {
                continue;                                   // not there — no clash
            }
            // A document already filed at exactly this name is its own file, not a clash.
            if (o.filed && o.filedPath === ownPath) continue;
            return this._setConflict(srcName, `${ownPath}${extension}`);
        }
        this._setConflict(srcName, null);
    }

    _setConflict(srcName, path) {
        if ((this._conflicts[srcName] || null) === (path || null)) return;
        this._conflicts = {...this._conflicts, [srcName]: path || null};
    }

    /** Normalize the title of a source; remember the raw value so the user can revert. */
    _onTitleCommit(srcName, raw) {
        const normalized = slugifyTitle(raw);
        if (normalized !== raw) {
            this._updateOrganize(srcName, {title: normalized, titleOriginal: raw});
        } else {
            this._updateOrganize(srcName, {titleOriginal: null});
        }
    }

    /** Normalize the date of a source; remember the raw value so the user can revert. */
    _onDateCommit(srcName, raw) {
        this._onDateFieldCommit(srcName, 'date', raw);
    }

    /**
     * Commit any date field, auto-fixing it to YYYY-MM-DD — the only format that
     * sorts right in a file listing. Whatever was typed is kept for one-click revert.
     */
    _onDateFieldCommit(srcName, field, raw) {
        const normalized = normalizeDateInput(raw);
        const originalKey = `${field}Original`;
        this._updateOrganize(srcName, {
            [field]: normalized,
            [originalKey]: normalized !== raw ? raw : null,
        });
    }

    /** Date input with a validity square, a revert button and a series pull. */
    _renderDateField(srcName, o, field, emoji, label, series = null) {
        const value = o[field] || '';
        const original = o[`${field}Original`];
        const state = !value ? 'empty' : isIsoDate(value) ? 'ok' : 'bad';
        const hint = state === 'ok' ? 'YYYY-MM-DD'
            : state === 'empty' ? 'No date yet'
                : /^\d{4}-\d{2}-\d{2}$/.test(value)
                    ? `${value} is not a real date — month or day out of range`
                    : 'Not recognised as a date — left exactly as typed';
        return html`
            <label class="field">
                ${fieldLabel(emoji, label)}
                <div class="field-row">
                    <span class="date-square ${state}" title=${hint}></span>
                    <input type="text" .value=${live(value)}
                           placeholder="2026-11-28 · 28.11.26 · 28 Nov 2026"
                           @change=${e => this._onDateFieldCommit(srcName, field, e.target.value)}>
                    ${original != null ? html`
                        <tc-button variant="icon" class="revert-btn" title="Revert to: ${original}"
                                   @click=${() => this._revertField(srcName, field)}>↶</tc-button>` : nothing}
                    ${this._renderPull(srcName, field, series)}
                </div>
            </label>`;
    }

    /** Revert a field to the user's pre-normalization value. */
    _revertField(srcName, field) {
        const originalKey = field + 'Original';
        const o = this._organize[srcName];
        if (!o || o[originalKey] == null) return;
        this._updateOrganize(srcName, {[field]: o[originalKey], [originalKey]: null});
    }

    _clearOrganize(srcName) {
        const {[srcName]: _, ...rest} = this._organize;
        this._organize = rest;
    }

    async _writeAll() {
        const sources = this._sources;
        // Only write things that are ready and NOT yet filed (unless modified, but ready covers that)
        const readySources = sources.filter(s => {
            const o = this._organize[s.name];
            const isStillLoading = s.pages.some(p => this._files[p.index]?.loading);
            return o?.status === 'ready' && !o?.filed && !isStillLoading;
        });
        if (!readySources.length) { this._status = 'Nothing new ready to write (or still loading pages)'; return; }

        this._processing = true;
        let done = 0;
        for (const src of readySources) {
            this._status = `Writing ${++done}/${readySources.length}: ${src.name}...`;
            try {
                await this._writeOne(src);
            } catch (err) {
                this._status = `Failed on ${src.name}: ${err.message}`;
                this._processing = false;
                return;
            }
        }
        this._status = `Wrote ${done} file(s)`;
        this._processing = false;
    }

    _collectedDatesFromSource(src) {
        const dates = new Set();
        if (!src?.pages) return dates;
        for (const p of src.pages) {
            const fields = this._files[p.index]?.ocrData?.fields || [];
            for (const f of fields) if (f.label === 'Date') dates.add(f.value);
        }
        return dates;
    }

    /** Write all files in a source group to disk. */
    async _writeOne(src) {
        const o = this._organize[src.name];
        if (!o) throw new Error('Not staged');
        if (o.status !== 'ready') throw new Error('Entry is not ready');
        
        const scanRoot = this._folderHandle;
        const destRoot = this._destFolderHandle || scanRoot;
        if (!scanRoot) throw new Error('No scan folder open');

        const perm = await destRoot.queryPermission({mode: 'readwrite'});
        if (perm !== 'granted' && (await destRoot.requestPermission({mode: 'readwrite'})) !== 'granted') {
            throw new Error('Write permission denied on destination');
        }

        const targetDir = await destRoot.getDirectoryHandle(o.category, {create: true});
        
        // Group pages by their original source file
        const filesInGroup = new Map();
        for (const pg of src.pages) {
            const originalName = pg.source || pg.name;
            if (!filesInGroup.has(originalName)) filesInGroup.set(originalName, []);
            filesInGroup.get(originalName).push(pg);
        }

        const baseNewName = this._buildFileBaseName(o);

        let finalDir = destRoot;
        if (o.category) {
            finalDir = await finalDir.getDirectoryHandle(o.category, {create: true});
        }
        if (o.subCategory) {
            finalDir = await finalDir.getDirectoryHandle(o.subCategory, {create: true});
        }
        if (o.thirdLevel) {
            finalDir = await finalDir.getDirectoryHandle(o.thirdLevel, {create: true});
        }
        if (o.fourthLevel) {
            finalDir = await finalDir.getDirectoryHandle(o.thirdLevel, {create: true});
        }
        
        let finalDestPath = o.category ? `${o.category}/` : '';
        if (o.subCategory) finalDestPath += `${o.subCategory}/`;
        if (o.thirdLevel) finalDestPath += `${o.thirdLevel}/`;
        if (o.fourthLevel) finalDestPath += `${o.fourthLevel}/`;
        finalDestPath += baseNewName;

        // Track updates to apply at the end
        const fileUpdates = [];

        // Process each unique file in the group
        for (const [origName, pages] of filesInGroup) {
            const extMatch = origName.match(/\.[^.]+$/);
            const extension = extMatch ? extMatch[0].toLowerCase() : '';
            const finalName = `${baseNewName}${extension}`;

            this._status = `Processing ${origName}...`;

            try {
                // Build keywords list from new metadata fields
                const keywordPairs = [];
                if (o.amount) keywordPairs.push(`amount: ${o.amount}`);
                if (o.ids) keywordPairs.push(`ids: ${o.ids}`);
                if (o.expiryDate) keywordPairs.push(`expiryDate: ${o.expiryDate}`);
                if (o.dueDate) keywordPairs.push(`dueDate: ${o.dueDate}`);
                if (o.additional) keywordPairs.push(`additional: ${o.additional}`);
                const keywords = keywordPairs.length ? keywordPairs : undefined;
                
                const origModTimes = pages
                    .map(pg => this._files[pg.index]?.meta?.lastModified)
                    .filter(Boolean);
                
                const titleStr = [o.what, o.who, o.toWhom].filter(Boolean).join(' - ');
                
                const pdfMeta = {
                    title: titleStr || undefined,
                    subject: `${o.category || ''}${o.subCategory ? '/' + o.subCategory : ''}`.trim() || undefined,
                    keywords: keywords,
                    creationDate: origModTimes.length ? new Date(Math.min(...origModTimes)) : undefined,
                    modDate: new Date(),
                };
                const transformedBlob = await this._rebuildBlobWithTransformations({
                    name: origName,
                    pages: pages
                }, pdfMeta, o);

                // If it was already filed, remove previous location
                if (o.filed && o.filedPath) {
                    try {
                        const parts = o.filedPath.split('/');
                        const oldDir = await destRoot.getDirectoryHandle(parts[0]);
                        await oldDir.removeEntry(parts[1].replace(/\.[^.]+$/, '') + extension);
                    } catch (e) { /* ignore if old file missing */ }
                }

                // Checked after the refile-cleanup above, so refiling to the same
                // name is fine while landing on someone else's file is not.
                const taken = await finalDir.getFileHandle(finalName).then(() => true, () => false);
                if (taken) {
                    this._setConflict(src.name, `${finalDestPath}${extension}`);
                    throw new Error(`${finalName} already exists in ${finalDestPath || 'the destination'}`);
                }

                const newHandle = await finalDir.getFileHandle(finalName, {create: true});
                const writable = await newHandle.createWritable();
                await writable.write(transformedBlob);
                await writable.close();

                // If it's the original location, remove it
                if (!o.filed) {
                    try { await scanRoot.removeEntry(origName); } catch (e) { console.warn(`Could not remove original ${origName}:`, e); }
                }

                // Record updates for this specific file
                fileUpdates.push({pages, newHandle, finalName});
            } catch (err) {
                console.error(`Failed to move ${origName}:`, err);
                throw new Error(`Failed to move ${origName}: ${err.message}`);
            }
        }

        // The fields and OCR text are attached inside the PDF now, so a leftover
        // sidecar would just be a second copy of the same document.
        await this._removeSidecar(src.name);

        // Apply all file updates to the master state atomically
        const newFiles = [...this._files];
        for (const update of fileUpdates) {
            for (const pg of update.pages) {
                newFiles[pg.index] = {
                    ...newFiles[pg.index],
                    handle: update.newHandle,
                    name: update.finalName,
                    source: update.finalName,
                    modified: false
                };
            }
        }
        this._files = newFiles;

        // Finalize state update
        const {[src.name]: currentData, ...restOrganize} = this._organize;
        this._organize = {
            ...restOrganize,
            [baseNewName]: {
                ...currentData,
                filed: true,
                filedPath: finalDestPath,
            }
        };

        // The document lives under a new key now; its old verdict means nothing.
        this._setConflict(src.name, null);
        this._scheduleConflictCheck(baseNewName);
    }

    /**
     * The markdown that gets attached to the PDF: YAML front matter with every
     * field, then the OCR text page by page. `parseMdFrontMatter` reads it back
     * when the document is scanned again.
     */
    _buildDocumentMd(src, o) {
        const lines = ['---', 'reviewed: true'];
        for (const [mdKey, field] of MD_FIELDS) lines.push(`${mdKey}: ${mdQuote(o[field])}`);
        for (const m of (o.metadata || [])) {
            const field = (m.field || '').trim();
            if (field) lines.push(`${MD_CUSTOM_PREFIX}${field.replace(/\s+/g, '_')}: ${mdQuote(m.value)}`);
        }
        lines.push(`original_file: ${mdQuote(src.name)}`, '---', '', `# OCR Result: ${src.name}`, '');

        for (const pg of src.pages) {
            const text = this._files[pg.index]?.ocrData?.text;
            if (text) lines.push(`## Page ${pg.pageNum}`, '', text, '', '---', '');
        }
        return lines.join('\n');
    }

    /** Delete a legacy "<doc>.md" sidecar from the scan folder, if there is one. */
    async _removeSidecar(groupKey) {
        const name = `${groupKey}.md`;
        if (!this._sidecars?.has(name)) return;
        try {
            await this._folderHandle?.removeEntry(name);
        } catch (e) {
            console.warn(`Could not remove sidecar ${name}:`, e);
        }
        this._sidecars.delete(name);
    }

    /** Rebuilds an image or PDF with rotations, OCR text layer, and optional PDF info-dict metadata. */
    async _rebuildBlobWithTransformations(src, pdfMeta = null, o = null) {
        if (isDoc(src.name)) {
            // Docs are moved as-is (no rotation or text layer injection supported yet)
            return src.pages[0].handle.getFile();
        }
        const isPdfSource = src.name.toLowerCase().endsWith('.pdf');
        
        if (src.pages.length === 1 && !isPdfSource) {
            // Single image
            const f = this._files[src.pages[0].index];
            const bitmap = await this._getBitmapForPage(f);
            if (!bitmap) return f.file;

            let w = bitmap.width, h = bitmap.height;
            const rot = f.rotation || 0;
            if (rot === 90 || rot === 270) { [w, h] = [h, w]; }

            const canvas = new OffscreenCanvas(w, h);
            const ctx = canvas.getContext('2d');
            if (rot) {
                ctx.translate(w / 2, h / 2);
                ctx.rotate(rot * Math.PI / 180);
                ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
            } else {
                ctx.drawImage(bitmap, 0, 0);
            }
            const blob = await canvas.convertToBlob({type: f.file.type || 'image/png', quality: 1.0});
            bitmap.close();
            return blob;
        } else {
            // Rebuild as PDF (even if single page if it was originally PDF, to keep text layer)
            const pdfDoc = await PDFDocument.create();
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

            for (const pg of src.pages) {
                const f = this._files[pg.index];
                const bitmap = await this._getBitmapForPage(f);
                if (!bitmap) continue;

                let w = bitmap.width, h = bitmap.height;
                const rot = f.rotation || 0;
                if (rot === 90 || rot === 270) { [w, h] = [h, w]; }

                const canvas = new OffscreenCanvas(w, h);
                const ctx = canvas.getContext('2d');
                if (rot) {
                    ctx.translate(w / 2, h / 2);
                    ctx.rotate(rot * Math.PI / 180);
                    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
                } else {
                    ctx.drawImage(bitmap, 0, 0);
                }
                
                const jpegBlob = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.92});
                const img = await pdfDoc.embedJpg(await jpegBlob.arrayBuffer());
                const page = pdfDoc.addPage([img.width, img.height]);
                page.drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});

                // Add invisible OCR layer
                const ocr = f.ocrData;
                if (ocr?.words?.length) {
                    const scaleX = img.width / w;
                    const scaleY = img.height / h;
                    for (const word of ocr.words) {
                        if (!word.text?.trim()) continue;
                        const bx = word.bbox.x0 * scaleX;
                        const by = img.height - word.bbox.y1 * scaleY;
                        const bh = (word.bbox.y1 - word.bbox.y0) * scaleY;
                        const bw = (word.bbox.x1 - word.bbox.x0) * scaleX;
                        try {
                            page.drawText(word.text, {
                                x: bx, y: by, size: Math.max(2, Math.min(bh * 0.8, 24)),
                                font, color: rgb(0, 0, 0), opacity: 0, maxWidth: bw,
                            });
                        } catch { /* skip unencodable */ }
                    }
                }
                bitmap.close();
            }
            if (pdfMeta) {
                if (pdfMeta.title) pdfDoc.setTitle(pdfMeta.title);
                if (pdfMeta.keywords?.length) pdfDoc.setKeywords(pdfMeta.keywords);
                if (pdfMeta.subject) pdfDoc.setSubject(pdfMeta.subject);
                if (pdfMeta.creationDate) pdfDoc.setCreationDate(pdfMeta.creationDate);
                if (pdfMeta.modDate) pdfDoc.setModificationDate(pdfMeta.modDate);
            }
            
            if (o) {
                // The document's own metadata rides inside it — no sidecar file.
                try {
                    await pdfDoc.attach(new TextEncoder().encode(this._buildDocumentMd(src, o)), `${baseName(src.name)}.md`, {
                        mimeType: 'text/markdown',
                        description: 'Document metadata and OCR text',
                        creationDate: new Date(),
                        modificationDate: new Date()
                    });
                } catch (e) {
                    console.warn('Failed to attach markdown:', e);
                }
            }
            const pdfBytes = await pdfDoc.save();
            return new Blob([pdfBytes], {type: 'application/pdf'});
        }
    }

    /** Per-card "File it" — writes just this source, NO rescan. */
    async _fileAway(src) {
        const o = this._organize[src.name];
        if (o) {
            this._lastUsedCategory = o.category || '';
            this._lastUsedSubCategory = o.subCategory || '';
            this._lastUsedThirdLevel = o.thirdLevel || '';
            this._lastUsedFourthLevel = o.fourthLevel || '';
        }
        this._processing = true;
        try {
            await this._writeOne(src);
            // Remember this document's fields so the next one in the series can reuse them.
            try {
                this._seriesHistory = await recordSeries(o, src.name);
                this._suggestCache?.clear();
            } catch (e) {
                console.warn('Could not record series history', e);
            }
            this._status = `Filed ${src.name}`;
        } catch (err) {
            this._status = `File failed: ${err.message}`;
            console.error(err);
        } finally {
            this._processing = false;
        }
    }

    async _saveToOriginal(src) {
        const firstHandle = src.pages[0]?.handle;
        if (!firstHandle) { this._status = 'No file handle — cannot save'; return; }

        this._processing = true;
        this._status = `Saving ${src.name}...`;

        try {
            const perm = await firstHandle.queryPermission({mode: 'readwrite'});
            if (perm !== 'granted' && (await firstHandle.requestPermission({mode: 'readwrite'})) !== 'granted') {
                this._status = 'Write permission denied'; this._processing = false; return;
            }

            const o = this._organize[src.name];
            const blob = await this._rebuildBlobWithTransformations(src, null, o);
            const writable = await firstHandle.createWritable();
            await writable.write(blob);
            await writable.close();

            const arr = [...this._files];
            for (const pg of src.pages) arr[pg.index] = {...arr[pg.index], modified: false};
            this._files = arr;
            this._status = `Saved ${src.name} (${humanSize(blob.size)})`;
        } catch (e) {
            this._status = `Save error: ${e.message}`;
        }
        this._processing = false;
    }

    /** Get bitmap from any page entry (not just editor) */
    async _getBitmapForPage(f) {
        if (!f) return null;
        try {
            return await createImageBitmap(f.file);
        } catch {
            if (!f.thumbUrl) return null;
            const resp = await fetch(f.thumbUrl);
            return createImageBitmap(await resp.blob());
        }
    }

    /** Build a new multi-page PDF from the current selection, copying metadata from all
     *  contributing source organize entries. Modification date = latest source mod time,
     *  creation date = earliest source mod time. Writes to the scan folder. */
    async _createPdf() {
        const selectedIndices = [...this._selectedPages];
        if (selectedIndices.length === 0) { this._status = 'Select at least one page'; return; }
        if (!this._folderHandle) { this._status = 'Open a scan folder first'; return; }
        const rawName = this._setName.trim();
        if (!rawName) { this._status = 'Give the new PDF a filename'; return; }

        this._processing = true;
        this._status = 'Creating PDF...';

        try {
            // Collect metadata from every source that contributes a selected page.
            // Merge by field name; first-seen non-empty value wins.
            const files = selectedIndices.map(i => this._files[i]).filter(Boolean);
            const sourceKeys = new Set(files.map(f => baseName(f.source || f.name)));
            const metaByField = new Map();
            const titles = [];
            for (const gk of sourceKeys) {
                const o = this._organize[gk];
                if (!o) continue;
                if (o.title) titles.push(o.title);
                for (const m of (o.metadata || [])) {
                    const field = (m.field || '').trim();
                    if (!field) continue;
                    const value = (m.value || '').trim();
                    if (!metaByField.has(field) || (!metaByField.get(field) && value)) {
                        metaByField.set(field, value);
                    }
                }
            }
            const keywords = [...metaByField.entries()]
                .map(([k, v]) => v ? `${k}: ${v}` : k);

            // Created date = earliest source mod time; Modified date = latest source mod time.
            const modTimes = files.map(f => f.meta?.lastModified).filter(Boolean);
            const creationDate = modTimes.length ? new Date(Math.min(...modTimes)) : new Date();
            const modDate = modTimes.length ? new Date(Math.max(...modTimes)) : new Date();

            const pdfDoc = await PDFDocument.create();
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

            for (const fileIdx of selectedIndices) {
                const f = this._files[fileIdx];
                const bitmap = await this._getBitmapForPage(f);
                if (!bitmap) continue;

                let w = bitmap.width, h = bitmap.height;
                const rot = f.rotation || 0;
                if (rot === 90 || rot === 270) { [w, h] = [h, w]; }
                const canvas = new OffscreenCanvas(w, h);
                const ctx = canvas.getContext('2d');
                if (rot) {
                    ctx.translate(w / 2, h / 2);
                    ctx.rotate(rot * Math.PI / 180);
                    ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
                } else {
                    ctx.drawImage(bitmap, 0, 0);
                }
                const jpegBlob = await canvas.convertToBlob({type: 'image/jpeg', quality: 0.92});
                const img = await pdfDoc.embedJpg(await jpegBlob.arrayBuffer());
                const page = pdfDoc.addPage([img.width, img.height]);
                page.drawImage(img, {x: 0, y: 0, width: img.width, height: img.height});

                const ocr = f.ocrData;
                if (ocr?.words?.length) {
                    const scaleX = img.width / w;
                    const scaleY = img.height / h;
                    for (const word of ocr.words) {
                        if (!word.text?.trim()) continue;
                        const bx = word.bbox.x0 * scaleX;
                        const by = img.height - word.bbox.y1 * scaleY;
                        const bw = (word.bbox.x1 - word.bbox.x0) * scaleX;
                        const bh = (word.bbox.y1 - word.bbox.y0) * scaleY;
                        try {
                            page.drawText(word.text, {
                                x: bx, y: by, size: Math.max(2, Math.min(bh * 0.8, 24)),
                                font, color: rgb(0, 0, 0), opacity: 0, maxWidth: bw,
                            });
                        } catch {}
                    }
                }
                bitmap.close();
            }

            const baseOut = rawName.replace(/\.pdf$/i, '');
            pdfDoc.setTitle(baseOut);
            if (titles.length) pdfDoc.setSubject(titles.join(' | '));
            if (keywords.length) pdfDoc.setKeywords(keywords);
            pdfDoc.setCreationDate(creationDate);
            pdfDoc.setModificationDate(modDate);

            const pdfBytes = await pdfDoc.save();
            const fileName = `${baseOut}.pdf`;
            const newHandle = await this._folderHandle.getFileHandle(fileName, {create: true});
            const writable = await newHandle.createWritable();
            await writable.write(new Blob([pdfBytes], {type: 'application/pdf'}));
            await writable.close();

            // Record as used and ingest
            const nextUsed = new Set(this._usedPages);
            for (const idx of selectedIndices) nextUsed.add(idx);
            this._usedPages = nextUsed;
            await this._addFileToState(newHandle, {lastModified: modDate.getTime()});

            this._status = `Created ${fileName} (${selectedIndices.length} page${selectedIndices.length > 1 ? 's' : ''})`;
            this._setName = '';
            this._selectedPages = [];
        } catch (err) {
            this._status = `Create PDF failed: ${err.message}`;
            console.error(err);
        } finally {
            this._processing = false;
        }
    }

    async _addFileToState(handle, overrideMeta = null) {
        const file = await handle.getFile();
        const fileMeta = overrideMeta
            ? { ...overrideMeta, size: file.size, type: file.type }
            : { lastModified: file.lastModified, size: file.size, type: file.type };
        const name = handle.name;
        
        const pagesToAdd = [];

        if (isImage(name)) {
            pagesToAdd.push({
                name, handle, thumbUrl: URL.createObjectURL(file),
                size: file.size, type: 'image', source: name, pageNum: 1, totalPages: 1,
                file, rotation: 0, meta: fileMeta,
            });
        } else if (isPdf(name)) {
            const pdfjsLib = await import('/node_modules/pdfjs-dist/build/pdf.mjs');
            pdfjsLib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
            
            // We use the worker pool for consistency even for single manual additions
            const taskId = `${name}_p1`;
            this._pendingTasks.set(taskId, { source: name, handle, meta: fileMeta });
            this._enqueueTask({
                id: taskId,
                name,
                file,
                type: 'pdf',
                pageNum: 1
            });
            
            // Add a temporary placeholder so something shows up immediately
            pagesToAdd.push({
                name: `${name} — p1`, handle, thumbUrl: null,
                size: 0, type: 'pdf', source: name, pageNum: 1, totalPages: 1,
                loading: true, rotation: 0, meta: fileMeta, file
            });

            // The remaining pages logic is already handled by _startRemainingPagesQueue
            // which runs periodically as long as any file is 'loading'.
        }

        this._files = [...this._files, ...pagesToAdd];
        const groupKey = baseName(name);
        this._autoStage(groupKey, pagesToAdd);
    }

    async _moveToTrash(src) {
        const destRoot = this._destFolderHandle || this._folderHandle;
        if (!destRoot) return;
        this._processing = true;
        this._status = `Moving ${src.name} to trash...`;

        try {
            const trashDir = await destRoot.getDirectoryHandle('trash', {create: true});
            const groupKey = baseName(src.name);
            const o = this._organize[groupKey];
            
            const fileNames = new Set();
            src.pages.forEach(p => fileNames.add(p.source || p.name));

            for (const fileName of fileNames) {
                let sourceHandle;
                if (o?.filed && o.filedPath) {
                    const parts = o.filedPath.split('/');
                    const oldDir = await destRoot.getDirectoryHandle(parts[0]);
                    const nameInDest = parts[1].replace(/\.[^.]+$/, '') + fileName.match(/\.[^.]+$/)[0];
                    sourceHandle = await oldDir.getFileHandle(nameInDest);
                    const newHandle = await trashDir.getFileHandle(nameInDest, {create: true});
                    const writable = await newHandle.createWritable();
                    await writable.write(await sourceHandle.getFile());
                    await writable.close();
                    await oldDir.removeEntry(nameInDest);
                } else {
                    sourceHandle = await this._folderHandle.getFileHandle(fileName);
                    const newHandle = await trashDir.getFileHandle(fileName, {create: true});
                    const writable = await newHandle.createWritable();
                    await writable.write(await sourceHandle.getFile());
                    await writable.close();
                    await this._folderHandle.removeEntry(fileName);
                }
            }

            await this._removeSidecar(groupKey);   // don't leave its metadata behind

            this._files = this._files.filter(f => baseName(f.source || f.name) !== groupKey);
            const {[groupKey]: _, ...rest} = this._organize;
            this._organize = rest;
            this._status = `Moved to trash: ${src.name}`;
        } catch (err) {
            this._status = `Trash error: ${err.message}`;
            console.error(err);
        } finally { this._processing = false; }
    }

    async _loadSets() {
        this._sets = await getAllScanSets();
    }

    async _loadSet(set) {
        this._editingSetId = set.id;
        this._setName = set.name;
        this._setType = set.type;

        // Restore files from stored blobs
        const files = [];
        for (const page of set.pages || []) {
            const blob = new Blob([page.data], {type: page.mimeType});
            const file = new File([blob], page.name, {type: page.mimeType});
            const thumbUrl = URL.createObjectURL(blob);
            files.push({
                name: page.name,
                handle: null,
                thumbUrl,
                size: page.size,
                type: page.mimeType?.includes('pdf') ? 'pdf' : 'image',
                file,
                rotation: page.rotation || 0,
                ocrData: page.ocrText ? {text: page.ocrText, words: [], fields: page.ocrFields || []} : null,
                source: page.name,
                pageNum: 1,
                totalPages: 1,
            });
        }
        this._files = files;
        this._selectedPages = files.map((_, i) => i);
        this._usedPages = new Set();
        this._editorFile = null;
        this._editorIndex = -1;
        this._activeSourceIdx = -1;
        this._activePageInSource = 0;
        this._status = `Loaded "${set.name}" — ${files.length} page(s)`;
    }

    async _deleteSet(id, e) {
        e?.stopPropagation();
        await deleteScanSet(id);
        await this._loadSets();
        if (this._editingSetId === id) this._editingSetId = null;
        this._status = 'Set deleted';
    }

    /* ─────────── utility ─────────── */

    _isSearchable(f) {
        return f.ocrData?.text?.length > 0;
    }

    _prefixDate(dateStr) {
        const current = this._setName.trim();
        if (current.startsWith(dateStr)) return;
        this._setName = dateStr + (current ? ' ' + current : '');
    }

    _scrollFilmstrip(cardEl, dir) {
        const strip = cardEl?.querySelector('.filmstrip');
        if (strip) strip.scrollBy({left: dir * 120, behavior: 'smooth'});
    }

    _scrollSelectionStrip(dir) {
        const strip = this.renderRoot.querySelector('.selection-strip');
        if (strip) strip.scrollBy({left: dir * 140, behavior: 'smooth'});
    }

    /* ─────────── render ─────────── */

    render() {
        const hasFiles = this._files.length > 0;
        const selCount = this._selectedPages.length;
        const sources = this._sources;

        return html`
            <!-- Toolbar -->
            <div class="toolbar" style="padding: 4px; margin-bottom: 4px;">
                <tc-button variant="primary" @click=${this._openFolder} title="Folder with raw scans">
                    ${this._folderHandle ? `📂 Scans: ${this._folderHandle.name}` : 'Open Scan Folder'}
                </tc-button>
                <tc-button variant="secondary" @click=${this._openDestFolder} title="Your filing system root">
                    ${this._destFolderHandle ? `📁 Master: ${this._destFolderHandle.name}` : 'Set Master Folder'}
                </tc-button>
                ${this._destFolderHandle ? html`
                    <tc-button variant="icon" @click=${this._refreshMasterStructure}
                            ?disabled=${this._processing}
                            style="font-size:0.85em;width:30px;height:30px"
                            title="Re-scan master folder">↻</tc-button>
                ` : nothing}
                
                <tc-button variant="secondary" @click=${() => this._viewMode = this._viewMode === 'grid' ? 'split' : 'grid'} style="margin-left: 16px;">
                    ${this._viewMode === 'grid' ? '🗂 Split View' : '🖼 Grid View'}
                </tc-button>

                ${hasFiles ? html`
                    <div class="toolbar-group">
                        <label>Size</label>
                        <input type="range" min="340" max="960" .value=${String(this._thumbSize)}
                               @input=${e => this._thumbSize = +e.target.value}>
                    </div>

                    <div class="toolbar-group" style="margin-left:auto">
                        <tc-button variant="secondary"
                                @click=${this._selectAll}>All</tc-button>
                        <tc-button variant="secondary"
                                @click=${this._selectNone}>None</tc-button>
                        <span class="page-count">${selCount}/${this._files.length} sel</span>
                    </div>
                ` : nothing}
            </div>

            <!-- Brain model selector -->
            <details class="brain-details">
                <summary style="cursor:pointer; padding: 4px; font-weight: bold; margin-left: 8px;">🧠 AI Settings (Collapsible)</summary>
                <div class="brain-row">
                    <tc-brain-selector
                        ?disabled=${this._processing || this._brainBusy}
                        @model-change=${this._onBrainModelChange}
                        @load-model=${this._onLoadModel}></tc-brain-selector>
                    ${hasFiles ? html`
                        <tc-button variant="secondary"
                                ?disabled=${this._processing || this._brainBusy || !this._brainModelId}
                                @click=${this._brainAll}
                                title="Run brain extraction on every source (staged, not written)">
                            🧠 Brain All
                        </tc-button>
                        <tc-button variant="primary"
                                ?disabled=${this._processing || this._brainBusy || this._readyCount === 0}
                                @click=${this._writeAll}
                                title="Write all ready entries to disk">
                            💾 Write All (${this._readyCount})
                        </tc-button>
                        ${this._needsWorkCount ? html`
                            <span style="font-size:0.75em; color:#ffa726">⚠ ${this._needsWorkCount} need work</span>
                        ` : nothing}
                    ` : nothing}
                </div>
            </details>

            ${this._processing ? html`<progress value="${this._progress}" max="100"></progress>` : nothing}
            <div class="status">${this._status}</div>

            ${!hasFiles ? html`
                <div class="empty-state">
                    <p>Select a folder to begin. All PDFs and images will be listed.</p>
                    <p style="font-size:0.85em">Files never leave your device.</p>
                </div>
            ` : nothing}

            ${hasFiles && sources.length > 0 ? (this._viewMode === 'split' ? (() => {
                const srcIdx = Math.max(0, Math.min(this._activeSourceIdx === -1 ? 0 : this._activeSourceIdx, sources.length - 1));
                const src = sources[srcIdx];
                const activePage = src.pages[0];
                const fileItem = this._files[activePage.index];
                
                if (!fileItem.blobUrl && fileItem.file) {
                    try {
                        const blob = fileItem.type === 'pdf' ? new Blob([fileItem.file], {type: 'application/pdf'}) : fileItem.file;
                        fileItem.blobUrl = URL.createObjectURL(blob);
                    } catch (e) {
                        console.error('Failed to create blob URL', e);
                    }
                }
                
                const isPdf = fileItem.type === 'pdf';
                const fileUrl = fileItem.blobUrl || activePage.thumbUrl;
                
                return html`
                    <div class="split-layout">
                        <div class="split-left">
                            <div class="split-nav" style="display:flex; justify-content:center; align-items:center; gap:16px; padding:8px; background:#fff; border-bottom:1px solid var(--border);">
                                <tc-button variant="icon" @click=${() => this._activeSourceIdx = Math.max(0, srcIdx - 1)} ?disabled=${srcIdx === 0}>&#9664;</tc-button>
                                <strong>${srcIdx + 1} of ${sources.length}</strong> <span style="color:#666;">${src.name}</span>
                                <tc-button variant="icon" @click=${() => this._activeSourceIdx = Math.min(sources.length - 1, srcIdx + 1)} ?disabled=${srcIdx === sources.length - 1}>&#9654;</tc-button>
                            </div>
                            <div class="split-iframe-container">
                                ${fileUrl 
                                    ? (isPdf ? html`<iframe src="${fileUrl}#toolbar=1&view=FitH"></iframe>` : html`<img src="${fileUrl}">`) 
                                    : html`<div style="color:#888; font-family:monospace; padding: 20px;">Loading file contents...</div>`}
                            </div>
                        </div>
                        <div class="split-right">
                            ${this._renderSourceCard(src, srcIdx)}
                        </div>
                    </div>
                `;
            })() : html`
                <div class="source-grid" style="display:grid; grid-template-columns: repeat(auto-fill, minmax(${this._thumbSize}px, 1fr)); gap: 16px; margin-top: 10px;">
                    ${sources.map((src, srcIdx) => this._renderGridCard(src, srcIdx))}
                </div>
            `) : nothing}

            ${this._allEntries && this._loadedEntriesCount < this._allEntries.length ? html`
                <div style="text-align:center; margin: 20px 0;">
                    <tc-button variant="primary" @click=${this._loadMoreEntries} ?disabled=${this._processing}>Load More (${this._allEntries.length - this._loadedEntriesCount} remaining)</tc-button>
                </div>
            ` : nothing}

            <!-- Brain Logs (Visual Agents) -->
            ${this._brainLog.length ? this._renderBrainLog() : nothing}

            <!-- Saved sets -->
            ${this._sets.length ? html`
                <div class="sets-section">
                    <h3>Saved Sets (${this._sets.length})</h3>
                    ${this._sets.map(s => html`
                        <div class="set-item ${this._editingSetId === s.id ? 'active' : ''}"
                             @click=${() => this._loadSet(s)}>
                            <span class="set-type-badge ${s.type}">${s.type}</span>
                            <span class="set-name">${s.name}</span>
                            <span class="set-meta">${s.pageCount || 0} page(s)</span>
                            <span class="set-meta">${s.updatedAt?.slice(0, 10)}</span>
                            <tc-button variant="danger" @click=${e => this._deleteSet(s.id, e)}>Del</tc-button>
                        </div>
                    `)}
                </div>
            ` : nothing}

            <!-- Selection filmstrip (sticky bottom) -->
            ${selCount > 0 ? this._renderSelectionBar() : nothing}

            <!-- OCR overlay -->
            ${this._showOcrOverlay ? this._renderOcrOverlay() : nothing}

            <!-- Fullscreen editor dialog -->
            ${this._editorDialogOpen && this._editorFile ? this._renderEditorDialog() : nothing}
        `;
    }

    /* ── polaroid source card ── */

    _addMetadata(srcName) {
        const o = this._organize[srcName];
        if (!o) return;
        const metadata = [...(o.metadata || []), {field: '', value: ''}];
        this._updateOrganize(srcName, {metadata});
    }

    /** Propagate this source's metadata *field names* to every other organized source (values not copied). */
    _applyMetadataFieldsToAll(srcName) {
        const src = this._organize[srcName];
        if (!src) return;
        const fields = (src.metadata || [])
            .map(m => (m.field || '').trim())
            .filter(Boolean);
        if (!fields.length) { this._status = 'No named fields to propagate'; return; }

        const nextOrganize = {...this._organize};
        let touched = 0;
        for (const [otherName, other] of Object.entries(nextOrganize)) {
            if (otherName === srcName) continue;
            const existing = other.metadata || [];
            const existingByField = new Map(existing.map(m => [(m.field || '').trim(), m]));
            let changed = false;
            for (const field of fields) {
                if (!existingByField.has(field)) {
                    existing.push({field, value: ''});
                    existingByField.set(field, {field, value: ''});
                    changed = true;
                }
            }
            if (changed) {
                nextOrganize[otherName] = {...other, metadata: [...existing]};
                touched++;
            }
        }
        this._organize = nextOrganize;
        this._status = touched ? `Applied ${fields.length} field(s) to ${touched} document(s)` : 'All documents already have these fields';
    }

    _removeMetadata(srcName, index) {
        const o = this._organize[srcName];
        if (!o) return;
        const metadata = (o.metadata || []).filter((_, i) => i !== index);
        this._updateOrganize(srcName, {metadata});
    }

    _updateMetadata(srcName, index, patch) {
        const o = this._organize[srcName];
        if (!o) return;
        const metadata = [...(o.metadata || [])];
        while (metadata.length <= index) metadata.push({field: '', value: ''});
        metadata[index] = {...metadata[index], ...patch};
        this._updateOrganize(srcName, {metadata});
    }

    _renderOrganizePanel(src, o, isReady) {
        if (!o) return nothing;
        const isStillLoading = src.pages.some(p => this._files[p.index]?.loading);
        const ocrText = this._collectSourceText(src, 1000);

        const entry = this._activeSeries(src, o);
        const series = entry ? {entry, diff: seriesDiff(entry, o)} : null;
        const conflict = this._conflicts[src.name];
        const destination = `${this._destPathFor(o)}/${this._buildFileBaseName(o)}`;

        return html`
            <div class="organize-panel ${isReady ? 'ready' : 'needs-work'}" @click=${e => e.stopPropagation()}>
                <div class="status-row">
                    <span class="status-badge ${o.status}">
                        ${isReady ? (isStillLoading ? '⏳ loading pages...' : '✓ ready') : '⚠ needs work'}
                    </span>
                </div>
                ${conflict ? html`
                    <div class="conflict-note" title="Filing would overwrite it">
                        🚫 <b>${conflict}</b> already exists — change the date, what or who first
                    </div>` : nothing}
                ${this._renderSeriesRow(src, o)}
                <div class="folder-rows">
                    <label class="folder-row">
                        ${fieldLabel('📁', 'Category', true)}
                        <select @change=${e => this._updateOrganize(src.name, {category: e.target.value, subCategory: '', thirdLevel: '', fourthLevel: ''})}>
                            ${folderOptions(this._categories, o.category)}
                        </select>
                        ${this._renderPull(src.name, 'category', series)}
                    </label>
                    <label class="folder-row">
                        ${fieldLabel('📂', 'Subcategory', true)}
                        <select @change=${e => this._updateOrganize(src.name, {subCategory: e.target.value, thirdLevel: '', fourthLevel: ''})}>
                            ${folderOptions(this._subCategories[o.category || ''], o.subCategory)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new Subcategory"
                                   @click=${() => this._promptSubCategory(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'subCategory', series)}
                    </label>
                    <label class="folder-row">
                        ${fieldLabel('🗂', '3rd Folder', true)}
                        <select @change=${e => this._updateOrganize(src.name, {thirdLevel: e.target.value, fourthLevel: ''})}>
                            ${folderOptions(this._thirdLevelsFor(o), o.thirdLevel)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new 3rd folder name"
                                   @click=${() => this._promptThirdLevel(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'thirdLevel', series)}
                    </label>
                    ${o.thirdLevel ? html`
                    <label class="folder-row">
                        ${fieldLabel('📁', '4th Folder', true)}
                        <select @change=${e => this._updateOrganize(src.name, {fourthLevel: e.target.value})}>
                            ${folderOptions(this._fourthLevelsFor(o), o.fourthLevel)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new 4th folder name"
                                   @click=${() => this._promptFourthLevel(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'fourthLevel', series)}
                    </label>` : nothing}
                </div>
                <div class="field-grid">
                    ${this._renderDateField(src.name, o, 'date', '📅', 'Date', series)}
                    ${this._renderTextField(src.name, o, 'amount', '💶', 'Amount', series)}
                    ${this._renderDateField(src.name, o, 'expiryDate', '⌛', 'Expiry Date', series)}
                    ${this._renderDateField(src.name, o, 'dueDate', '⏰', 'Due Date', series)}
                    ${this._renderTextField(src.name, o, 'what', '📝', 'What', series)}
                    ${this._renderTextField(src.name, o, 'who', '🙋', 'Who', series)}
                    ${this._renderTextField(src.name, o, 'toWhom', '📨', 'To Whom', series)}
                    ${this._renderTextField(src.name, o, 'ids', '🔢', 'IDs', series)}
                </div>
                ${this._renderTextField(src.name, o, 'additional', '➕', 'Additional', series)}
                <div class="dest-preview" title="Where this document will be filed">📄 ${destination}</div>

                <div class="actions">
                    <tc-button variant="danger" @click=${() => this._moveToTrash(src)} ?disabled=${this._processing}>Trash</tc-button>
                    <tc-button variant="primary"
                               title=${conflict ? `Blocked: ${conflict} already exists` : 'Write into the destination folder'}
                               @click=${() => this._fileAway(src)}
                               ?disabled=${this._processing || !isReady || isStillLoading || !!conflict}>${o.filed ? 'Refile' : 'File it'}</tc-button>
                    <tc-button variant="secondary" @click=${e => { e.stopPropagation(); this._activeSourceIdx = this._sources.indexOf(src); this._openEditor(src.pages[0].index); }}>Adjust</tc-button>
                    <tc-button variant="secondary" title="Rotate all pages counter-clockwise" @click=${e => { e.stopPropagation(); this._rotateAllPages(src.pages, -90); }}>⤿</tc-button>
                    <tc-button variant="secondary" title="Rotate all pages clockwise" @click=${e => { e.stopPropagation(); this._rotateAllPages(src.pages, 90); }}>⤾</tc-button>
                </div>

                ${ocrText ? html`<div class="ocr-preview" style="font-size:0.75em;color:#555;max-height:80px;overflow-y:auto;background:var(--bg-card);padding:4px;border:1px solid var(--border-light);border-radius:4px;white-space:pre-wrap;user-select:text;cursor:text;margin-top:8px;">${ocrText}</div>` : nothing}
            </div>
        `;
    }

    /* ─────────── series history ─────────── */

    /** Best previously-filed series for this document, memoised per render key. */

    _applySeriesByLabel(srcName, label) {
        const entry = this._seriesHistory.find(e => seriesLabel(e) === label);
        if (entry) {
            // Save state for revert
            if (!this._preSeriesState) this._preSeriesState = {};
            this._preSeriesState[srcName] = {...this._organize[srcName]};
            this._applySeries(srcName, entry.key);
            this._seriesSearchTerm = '';
            this.requestUpdate();
        }
    }

    _hasAppliedSeries(srcName) {
        return this._preSeriesState && this._preSeriesState[srcName];
    }

    _revertSeries(srcName) {
        if (this._hasAppliedSeries(srcName)) {
            this._updateOrganize(srcName, this._preSeriesState[srcName]);
            delete this._preSeriesState[srcName];
            this.requestUpdate();
        }
    }

    _seriesSuggestion(src, o) {
        if (!this._seriesHistory.length) return null;
        this._suggestCache ??= new Map();
        const cacheKey = `${src.name}|${this._seriesHistory.length}|${o?.who || ''}|${o?.what || ''}|${o?.category || ''}`;
        if (this._suggestCache.has(cacheKey)) return this._suggestCache.get(cacheKey);

        const match = suggestSeries(this._seriesHistory, {
            name: src.name,
            text: this._collectSourceText(src, 1500),
            organize: o || {},
        });
        this._suggestCache.set(cacheKey, match);
        return match;
    }

    /** Load a remembered series onto this document — the whole form except the date. */
    _applySeries(srcName, key, opts = {}) {
        const entry = this._seriesHistory.find(e => e.key === key);
        if (!entry) { this._status = 'Pick a series to load'; return; }
        const current = this._organize[srcName] || {};
        const patch = seriesPatch(entry, current, opts);
        if (!Object.keys(patch).length) {
            this._status = `Already identical to ${seriesLabel(entry)}`;
            return;
        }
        this._updateOrganize(srcName, patch);
        this._seriesPick = {...this._seriesPick, [srcName]: key};
        this._status = opts.only
            ? `Took ${opts.only} from ${seriesLabel(entry)}`
            : `Loaded ${Object.keys(patch).length} field(s) from ${seriesLabel(entry)}`;
    }

    /**
     * Remember this form as a series without filing — this is how the *first*
     * document of a series gets into the history, before anything is filed.
     */
    async _saveSeries(srcName) {
        const o = this._organize[srcName];
        if (!o) return;
        const key = seriesKey(o);
        if (key.replace(/\|/g, '') === '') {
            this._status = 'Fill in a folder, who or what first — a series needs something to recognise it by';
            return;
        }
        this._seriesHistory = await recordSeries(o, srcName);
        this._suggestCache?.clear();
        this._seriesPick = {...this._seriesPick, [srcName]: key};
        this._status = `Saved series: ${seriesLabel(o)}`;
    }

    /**
     * The series in play for a source: what the user picked, else whatever the
     * document looks like, else simply the last one saved — filing a run of
     * related documents shouldn't need a pick every time.
     */
    _activeSeriesKey(src, o) {
        return this._seriesPick[src.name]
            ?? this._seriesSuggestion(src, o)?.entry.key
            ?? this._seriesHistory[0]?.key
            ?? '';
    }

    _activeSeries(src, o) {
        const key = this._activeSeriesKey(src, o);
        return this._seriesHistory.find(e => e.key === key) || null;
    }

    async _forgetSeries(key) {
        if (!key) return;
        this._seriesHistory = await forgetSeries(key);
        this._suggestCache?.clear();
        this._status = 'Series forgotten';
    }

    /** Fields a matching series contributes while a source is being staged. */
    _seriesDefaultsFor(groupKey, pages) {
        if (!this._seriesHistory.length) return {};
        const text = pages?.length ? this._collectSourceText({name: groupKey, pages}, 1500) : '';
        const match = suggestSeries(this._seriesHistory, {
            name: groupKey, text, organize: this._organize[groupKey] || {},
        });
        if (!match) return {};
        const e = match.entry;
        const extra = {};
        for (const f of ['what', 'who', 'toWhom', 'ids', 'additional']) if (e[f]) extra[f] = e[f];
        return {category: e.category || '', subCategory: e.subCategory || '', thirdLevel: e.thirdLevel || '', fourthLevel: e.fourthLevel || '', extra};
    }

    _renderSeriesRow(src, o) {
        const history = this._seriesHistory;
        const suggestion = history.length ? this._seriesSuggestion(src, o) : null;
        const picked = this._activeSeriesKey(src, o);

        return html`
            <div class="series-row" @click=${e => e.stopPropagation()}>
                <span class="series-title" title="Reuse the form of a document you already filed">🔁 Series</span>

                <span class="series-title" title="Search past filings">🔍 Search past filings:</span>
                <input type="text" list="past-series-list" placeholder="Search by name, path..."
                       @change=${e => this._applySeriesByLabel(src.name, e.target.value)}
                       @input=${e => this._seriesSearchTerm = e.target.value}
                       .value=${this._seriesSearchTerm || ''} />
                <datalist id="past-series-list">
                    ${this._seriesHistory.map(e => html`<option value="${seriesLabel(e)}"></option>`)}
                </datalist>
                ${this._hasAppliedSeries(src.name) ? html`
                    <tc-button variant="secondary" title="Revert prefill" @click=${() => this._revertSeries(src.name)}>Revert</tc-button>
                ` : nothing}

                ${history.length ? html`
                    <select @change=${e => { this._seriesPick = {...this._seriesPick, [src.name]: e.target.value}; }}>
                        <option value="" .selected=${!picked}>— previous document —</option>
                        ${history.map(e => html`<option value=${e.key} .selected=${e.key === picked}>${seriesLabel(e)}${e.count > 1 ? ` ×${e.count}` : ''}</option>`)}
                    </select>
                    <tc-button variant="secondary" title="Put this whole form back — everything except the date, which belongs to this document"
                               @click=${() => this._applySeries(src.name, picked)}>↺ Load</tc-button>
                ` : html`<span class="series-hint">nothing remembered yet</span>`}
                <tc-button variant="secondary" title="Remember this form for the next document in the series (filing does this too)"
                           @click=${() => this._saveSeries(src.name)}>💾 Save</tc-button>
                ${history.length ? html`
                    <tc-button variant="icon" title="Forget this series"
                               @click=${() => this._forgetSeries(picked)}>⌫</tc-button>` : nothing}
            </div>
            ${suggestion && this._seriesPick[src.name] === undefined ? html`
                <div class="series-hint">✨ looks like <b>${seriesLabel(suggestion.entry)}</b> — ↺ Load to reuse it</div>` : nothing}
        `;
    }

    /** Known 3rd-level folders for a document's category/subcategory pair. */

    _promptSubCategory(srcName, o) {
        const next = window.prompt('Subcategory name (leave empty for none):', o?.subCategory || '');
        if (next !== null) {
            this._updateOrganize(srcName, {subCategory: next.trim(), thirdLevel: '', fourthLevel: ''});
        }
    }

    _thirdLevelsFor(o) {
        const k = `${o?.category || ''}/${o?.subCategory || ''}`;
        return this._subSubCategories[k] || [];
    }

    _promptThirdLevel(srcName, o) {
        const next = window.prompt('3rd folder name (leave empty for none):', o?.thirdLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {thirdLevel: next.trim(), fourthLevel: ''});
        }
    }
    
    _fourthLevelsFor(o) {
        // As a simple approach, we can just return an empty array if we don't have deeper scanning yet,
        // so it only shows the currently typed value or 'None'
        return [];
    }

    _promptFourthLevel(srcName, o) {
        const next = window.prompt('4th folder name (leave empty for none):', o?.fourthLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {fourthLevel: next.trim()});
        }
    }

    /** The ↺ that pulls one field out of the selected series. */
    _renderPull(srcName, field, series) {
        if (!series?.entry || !series.diff.has(field)) return nothing;
        return html`
            <tc-button variant="icon" class="pull-btn"
                       title="Use “${series.entry[field]}” from ${seriesLabel(series.entry)}"
                       @click=${() => this._applySeries(srcName, series.entry.key, {only: field})}>↺</tc-button>`;
    }

    _renderTextField(srcName, o, field, emoji, label, series) {
        return html`
            <label class="field">
                ${fieldLabel(emoji, label)}
                <div class="field-row">
                    <input type="text" .value=${live(o[field] || '')}
                           @change=${e => this._updateOrganize(srcName, {[field]: e.target.value})}>
                    ${this._renderPull(srcName, field, series)}
                </div>
            </label>`;
    }

    /** Grid card click → open that document side by side with its form. */
    _openSplit(srcIdx) {
        this._activeSourceIdx = srcIdx;
        this._viewMode = 'split';
    }

    _renderGridCard(src, srcIdx) {
        const isActive = this._activeSourceIdx === srcIdx;
        const o = this._organize[src.name];
        const isFiled = !!o?.filed;
        const activePage = src.pages[0];
        const allSelected = src.pages.every(p => this._selectedPages.includes(p.index));

        return html`
            <div class="source-card ${isActive ? 'active' : ''} ${isFiled ? 'filed' : ''}"
                 title="Open in split view"
                 @click=${() => this._openSplit(srcIdx)}>
                <div class="card-preview" style="height: ${this._thumbSize}px; position:relative; overflow:hidden; border-radius: 8px 8px 0 0; background: #eee;">
                    <input type="checkbox" style="position:absolute; top:8px; left:8px; z-index:10; transform:scale(1.5)"
                           .checked=${allSelected}
                           @click=${e => this._toggleSourceSelect(src.pages, e)}>
                    ${activePage.thumbUrl
                        ? html`<img src="${activePage.thumbUrl}" style="width:100%; height:100%; object-fit:contain;">`
                        : html`<div class="loading-placeholder"><span>Loading...</span></div>`}
                </div>
                ${this._renderOrganizePanel(src, o, o?.status === 'ready')}
            </div>
        `;
    }


    _renderBrainLog() {
        return html`
            <div class="brain-logs">
                <h3>🧠 Brain Activity Log</h3>
                ${this._brainLog.map((log, i) => html`
                    <div class="brain-log-item">
                        <div class="log-header">Extraction #${this._brainLog.length - i}</div>
                        <div class="log-grid">
                            <div class="log-column">
                                <div class="log-label">Interface Prompt</div>
                                <div class="log-content prompt">${log.prompt}</div>
                            </div>
                            <div class="log-column">
                                <div class="log-label">Bot Reply ${log.isJson ? html`<span class="valid-tag">✓ VALID JSON</span>` : html`<span class="invalid-tag">⚠ RAW TEXT</span>`}</div>
                                <pre class="log-content reply">${log.reply}</pre>
                            </div>
                        </div>
                    </div>
                `)}
            </div>
        `;
    }

    _renderTextLayer(f) {
        if (!f?.ocrData?.items?.length) return nothing;
        return html`
            <div class="text-layer" @click=${e => e.stopPropagation()}>
                ${f.ocrData.items.map(it => html`
                    <div class="text-item" style="
                        left: ${it.x}%;
                        top: ${it.y}%;
                        width: ${it.w}%;
                        height: ${it.h}%;
                        font-size: ${it.h * 0.8}cqh;
                    ">${it.str}</div>
                `)}
            </div>
        `;
    }

    _renderSourceCard(src, srcIdx) {
        const isActive = this._activeSourceIdx === srcIdx;
        const anyModified = src.pages.some(p => this._files[p.index]?.modified);
        const o = this._organize[src.name];
        const isFiled = !!o?.filed;
        
        return html`
            <div class="source-card ${isActive ? 'active' : ''} ${anyModified ? 'modified' : ''} ${isFiled ? 'filed' : ''}">
                ${this._renderOrganizePanel(src, o, o?.status === 'ready')}
            </div>
        `;
    }

    /* ── fullscreen editor dialog ── */

    _renderEditorDialog() {
        const f = this._editorFile;
        const page = f;
        const hasOcr = !!f.ocrData;
        const c = this._corners;
        const LABELS = ['TL', 'TR', 'BR', 'BL'];
        const COLORS = ['#00C9A7', '#4285F4', '#ff6b6b', '#a78bfa'];

        // Compute rotated bbox; fall back to a neutral box while we don't know natural size
        const baseW = this._imgNatW || 800;
        const baseH = this._imgNatH || 600;
        const zoomedW = baseW * this._zoom;
        const zoomedH = baseH * this._zoom;
        const {bboxW, bboxH} = this._rotatedBbox(zoomedW, zoomedH, this._rotation);

        return html`
            <div class="editor-dialog" @click=${e => { if (e.target === e.currentTarget) this._closeEditor(); }}>
                <div class="editor-shell" @click=${e => e.stopPropagation()}>
                    <div class="editor-header">
                        <span class="editor-title">${f.name}</span>
                        ${this._renderPageNav(f)}
                        <div class="zoom-controls">
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._zoomBy(1/1.2)} title="Zoom out">−</tc-button>
                            <span style="font-size:0.8em;color:#aaa;min-width:44px;text-align:center">
                                ${Math.round(this._zoom * 100)}%
                            </span>
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._zoomBy(1.2)} title="Zoom in">+</tc-button>
                            <tc-button variant="secondary"
                                    @click=${() => this._zoom = this._computeFitZoom()}>Fit</tc-button>
                            <tc-button variant="secondary"
                                    @click=${() => this._zoom = 1}>100%</tc-button>
                        </div>
                        <tc-button variant="secondary"
                                @click=${this._closeEditor} title="Close (Esc)">Close ✕</tc-button>
                    </div>

                    <div class="editor-body">
                        <div class="editor-canvas ${this._pickingFillColor ? 'picking' : ''}"
                             @wheel=${this._onEditorWheel}
                             @click=${e => this._onPickFillColor(e)}>
                            ${f.thumbUrl ? html`
                                <div class="rotated-bbox" style="width:${bboxW}px;height:${bboxH}px">
                                    <div class="rotated-content"
                                         style="width:${zoomedW}px;height:${zoomedH}px;
                                                transform:translate(-50%,-50%) rotate(${this._rotation}deg);">
                                        <img class="editor-img" src="${f.thumbUrl}" alt="${f.name}"
                                                    @load=${this._onEditorImgLoad}>

                                        ${this._showCorners ? (() => {
                                            const cx = (c[0].x + c[1].x + c[2].x + c[3].x) / 4;
                                            const cy = (c[0].y + c[1].y + c[2].y + c[3].y) / 4;
                                            const topMidX = (c[0].x + c[1].x) / 2;
                                            const topMidY = (c[0].y + c[1].y) / 2;
                                            const tvx = c[1].x - c[0].x;
                                            const tvy = c[1].y - c[0].y;
                                            const tlen = Math.hypot(tvx, tvy) || 1;
                                            // Outward (away from quad) perpendicular in screen coords
                                            const nx = tvy / tlen;
                                            const ny = -tvx / tlen;
                                            const rotOffset = 8; // % away from top edge
                                            const rx = topMidX + nx * rotOffset;
                                            const ry = topMidY + ny * rotOffset;
                                            return html`
                                                <svg viewBox="0 0 100 100" preserveAspectRatio="none"
                                                     style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:10;overflow:visible">
                                                    <polygon points="${c.map(p => `${p.x},${p.y}`).join(' ')}"
                                                             fill="rgba(0,201,167,0.06)" stroke="#00C9A7" stroke-width="0.5"
                                                             stroke-dasharray="2 1"/>
                                                    <line x1="${c[0].x}" y1="${c[0].y}" x2="${c[2].x}" y2="${c[2].y}"
                                                          stroke="#fff" stroke-width="0.3" stroke-dasharray="0.8 2" opacity="0.2"/>
                                                    <line x1="${c[1].x}" y1="${c[1].y}" x2="${c[3].x}" y2="${c[3].y}"
                                                          stroke="#fff" stroke-width="0.3" stroke-dasharray="0.8 2" opacity="0.2"/>
                                                    <line x1="${topMidX}" y1="${topMidY}" x2="${rx}" y2="${ry}"
                                                          stroke="#ffd54a" stroke-width="0.4" opacity="0.8"/>
                                                </svg>
                                                ${c.map((p, i) => html`
                                                    <div class="corner-knob ${LABELS[i].toLowerCase()}"
                                                         style="left:${p.x}%;top:${p.y}%"
                                                         title="${LABELS[i]} — Shift: keep proportion · Ctrl: mirror opposite · Shift+Ctrl: uniform scale from centre"
                                                         @mousedown=${e => this._onCornerDown(i, e)}></div>
                                                `)}
                                                <div class="corner-knob center"
                                                     style="left:${cx}%;top:${cy}%"
                                                     title="Drag to move whole quad"
                                                     @mousedown=${e => this._onCenterDown(e)}></div>
                                                <div class="rotate-handle"
                                                     style="left:${rx}%;top:${ry}%"
                                                     title="Drag to rotate quad"
                                                     @mousedown=${e => this._onQuadRotateDown(e)}>↻</div>
                                            `;
                                        })() : nothing}
                                    </div>
                                </div>
                            ` : html`
                                <div style="width:100%; height:100%">
                                    ${this._renderDocPreview(f)}
                                </div>
                            `}
                        </div>

                        <div class="editor-controls">
                            ${this._renderEditorControls(page, hasOcr, c, LABELS, COLORS)}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    _onEditorImgLoad(e) {
        const img = e.currentTarget;
        this._imgNatW = img.naturalWidth;
        this._imgNatH = img.naturalHeight;
        if (!this._zoom || this._zoom === 1) this._zoom = this._computeFitZoom();
    }

    _renderPageNav(f) {
        const totalPages = f.totalPages || 1;
        if (totalPages < 2) return nothing;
        const siblings = this._editorSiblings();
        const curIdx = siblings.findIndex(s => s.index === this._editorIndex);
        return html`
            <div class="page-nav">
                <tc-button variant="icon" class="micro-btn" @click=${() => this._gotoRelativePage(-1)}
                        ?disabled=${curIdx <= 0} title="Previous page">&#9664;</tc-button>
                <span style="font-size:0.8em;color:#aaa;min-width:60px;text-align:center">
                    p ${f.pageNum}/${totalPages}
                </span>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._gotoRelativePage(1)}
                        ?disabled=${curIdx < 0 || curIdx >= siblings.length - 1} title="Next page">&#9654;</tc-button>
            </div>
        `;
    }

    _renderEditorControls(page, hasOcr, c, LABELS, COLORS) {
        const f = this._editorFile;
        const modDate = f.meta?.lastModified ? new Date(f.meta.lastModified).toISOString().slice(0, 10) : '';
        const groupKey = baseName(f.source || f.name);

        return html`
            <div class="editor-section">
                <h4>File Metadata</h4>
                <div class="ocr-fields">
                    <div class="ocr-field">
                        <span class="field-label">Modified:</span>
                        <span class="field-value">${f.meta?.lastModified ? new Date(f.meta.lastModified).toLocaleString() : 'Unknown'}</span>
                    </div>
                    ${modDate ? html`
                        <tc-button variant="secondary" class="date-chip"
                                @click=${() => this._updateOrganize(groupKey, {date: modDate})}>
                            Use file date (${modDate})
                        </tc-button>
                    ` : nothing}
                </div>
            </div>

            <div class="editor-section">
                <h4>Adjust</h4>
            <!-- Corner controls -->
            <div class="tool-row" style="margin-bottom:4px">
                <label>Corners</label>
                <tc-button variant="icon" class="${this._showCorners ? 'active' : ''}"
                        @click=${() => this._showCorners = !this._showCorners}
                        title="Toggle corners" style="font-size:0.8em;width:26px;height:26px">&#9638;</tc-button>
                <tc-button variant="icon" class="${this._snap ? 'active' : ''}"
                        @click=${() => this._snap = !this._snap}
                        title="Snap: adjacent corners follow on shared axis"
                        style="font-size:0.7em;width:26px;height:26px">S</tc-button>
                <tc-button variant="secondary"
                        @click=${this._resetCorners}>Reset</tc-button>
                <tc-button variant="secondary"
                        @click=${this._runU2NetAutoCrop}
                        ?disabled=${this._processing}
                        title="Run u2net model to automatically detect document boundaries">Auto-Crop</tc-button>
                <tc-button variant="primary"
                        @click=${this._applyCorners}
                        ?disabled=${this._processing}>Apply</tc-button>
            </div>
            <div class="tool-row" style="margin-bottom:4px">
                <label>Preset</label>
                <tc-button variant="secondary"
                        @click=${() => this._applyPreset('a4')}
                        title="Portrait rectangle matching A4 aspect ratio">A4</tc-button>
                <tc-button variant="secondary"
                        @click=${() => this._applyPreset('a5')}
                        title="A5 centered (half an A4)">A5</tc-button>
                <tc-button variant="secondary"
                        @click=${() => this._applyPreset('card')}
                        title="Business/ID card (landscape, centered)">Card</tc-button>
                <tc-button variant="primary" class="ml-auto"
                        @click=${this._extractToNewPdf}
                        ?disabled=${this._processing || !this._folderHandle}
                        title="Cut selection at source resolution → save as a new PDF in the scan folder">
                    Extract → PDF
                </tc-button>
            </div>
            <div class="tool-row" style="margin-bottom:4px">
                <label>Outside fill</label>
                <span class="fill-swatch"
                      style="background:${this._bgFillColor ? this._fillRgbCss(this._bgFillColor) : 'transparent'};
                             ${this._bgFillColor ? '' : 'background-image:linear-gradient(45deg,#999 25%,transparent 25%,transparent 75%,#999 75%),linear-gradient(45deg,#999 25%,transparent 25%,transparent 75%,#999 75%);background-size:8px 8px;background-position:0 0,4px 4px;'}"
                      title="${this._bgFillColor ? `rgb(${this._bgFillColor.r}, ${this._bgFillColor.g}, ${this._bgFillColor.b})` : 'Auto: pixel at (5,5) of current image'}"></span>
                <tc-button variant="icon" class="${this._pickingFillColor ? 'active' : ''}"
                        @click=${this._toggleFillPicker}
                        style="font-size:0.75em;padding:3px 8px;width:auto;height:auto"
                        title="Eyedropper: pick outside-fill colour by clicking the document">
                    ⌖ Pick
                </tc-button>
                <tc-button variant="secondary"
                        @click=${this._clearFillColor}
                        ?disabled=${!this._bgFillColor}
                        title="Use auto colour (pixel at top-5 left-5 of the image)">Auto</tc-button>
            </div>
            ${this._showCorners ? html`
                <div class="corner-nudge-grid" style="margin-bottom:10px">
                    ${c.map((p, i) => html`
                        <div class="corner-label">
                            <span class="corner-dot" style="background:${COLORS[i]}"></span>
                            <span>${LABELS[i]}</span>
                        </div>
                        <div class="nudge-btns">
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._nudgeCorner(i, -1, 0)} title="Left 1%">&#9664;</tc-button>
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._nudgeCorner(i, 0, -1)} title="Up 1%">&#9650;</tc-button>
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._nudgeCorner(i, 0, 1)} title="Down 1%">&#9660;</tc-button>
                            <tc-button variant="icon" class="micro-btn" @click=${() => this._nudgeCorner(i, 1, 0)} title="Right 1%">&#9654;</tc-button>
                        </div>
                    `)}
                </div>
            ` : nothing}

            <!-- Rotate with micro adjustments -->
            <div class="tool-row">
                <label>Rotate</label>
                <tc-button variant="icon" @click=${() => this._rotate(-90)} title="Rotate -90">&#8634;</tc-button>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(-1)} title="-1deg">-1</tc-button>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(-0.5)} title="-0.5deg">-.5</tc-button>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(-0.1)} title="-0.1deg">-.1</tc-button>
                <input type="number" step="0.1" min="0" max="359.9"
                       .value=${String(this._rotation)}
                       @change=${e => this._setRotation(e.target.value)}
                       style="width:56px;padding:3px 4px;font-size:0.8em;background:#222;color:#eee;border:1px solid #555;border-radius:3px;text-align:center">
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(0.1)} title="+0.1deg">+.1</tc-button>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(0.5)} title="+0.5deg">+.5</tc-button>
                <tc-button variant="icon" class="micro-btn" @click=${() => this._rotate(1)} title="+1deg">+1</tc-button>
                <tc-button variant="icon" @click=${() => this._rotate(90)} title="Rotate +90">&#8635;</tc-button>
            </div>

            <div class="tool-row">
                <label>Quality</label>
                <input type="range" min="10" max="100" step="5"
                       .value=${String(Math.round(this._quality * 100))}
                       @input=${e => this._quality = +e.target.value / 100}>
                <span style="font-size:0.75em;color:#888;min-width:36px">${Math.round(this._quality * 100)}%</span>
                <tc-button variant="secondary"
                        @click=${this._applyQuality}>Reduce</tc-button>
            </div>
            </div>

            <div class="editor-section">
                <h4>OCR</h4>
                <div class="tool-row" style="margin-bottom:6px">
                    <tc-button variant="primary"
                            @click=${this._runOcr}
                            ?disabled=${this._processing}>
                        ${hasOcr ? 'Re-run OCR' : 'Run OCR'}
                    </tc-button>
                </div>
                ${hasOcr ? html`
                    ${this._ocrResult?.fields?.length ? html`
                        <div class="ocr-fields">
                            ${this._ocrResult.fields.map(fld => html`
                                <div class="ocr-field">
                                    <span class="field-label">${fld.label}:</span>
                                    <span class="field-value">${fld.value}</span>
                                </div>
                            `)}
                        </div>
                    ` : nothing}
                    <details open>
                        <summary style="font-size:0.75em;color:#888;cursor:pointer;margin-bottom:4px">Raw text</summary>
                        <div class="ocr-text">${f.ocrData?.text || ''}</div>
                    </details>
                ` : html`<div style="font-size:0.78em;color:#666">Not processed yet.</div>`}
            </div>

            <div class="editor-section">
                <h4>File</h4>
                <div style="font-size:0.78em;color:#888">
                    ${humanSize(f.size)} · ${f.type}
                    ${f.totalPages > 1 ? ` · page ${f.pageNum}/${f.totalPages}` : ''}
                </div>
            </div>

            ${this._renderEditorDestination(f)}
        `;
    }

    _renderEditorDestination(f) {
        const groupKey = baseName(f.source || f.name);
        const src = this._sources.find(s => s.name === groupKey);
        const o = this._organize[groupKey];
        
        const title = o?.title || '';
        const date = o?.date || '';
        const category = o?.category || CATEGORY_FOLDERS[0];
        const status = o?.status || 'none';
        
        const extMatch = (f.source || f.name).match(/\.[^.]+$/);
        const ext = extMatch ? extMatch[0].toLowerCase() : '';
        
        let previewPath = category ? `${category}/` : '';
        if (o?.subCategory) previewPath += `${o.subCategory}/`;
        if (o?.thirdLevel) previewPath += `${o.thirdLevel}/`;
        if (o?.fourthLevel) previewPath += `${o.fourthLevel}/`;
        previewPath += `${date || '????-??-??'}_${title ? slugifyTitle(title) : '???'}${ext}`;
        
        const availableDates = src ? [...this._collectedDatesFromSource(src)].map(toIsoDate).filter(Boolean) : [];
        const metadata = o?.metadata || [];

        const update = (patch) => {
            this._updateOrganize(groupKey, patch);
        };

        const addMeta = () => update({metadata: [...metadata, {field: '', value: ''}]});
        const remMeta = (i) => update({metadata: metadata.filter((_, idx) => idx !== i)});
        const upMeta = (i, p) => {
            const next = [...metadata];
            next[i] = {...next[i], ...p};
            update({metadata: next});
        };

        return html`
            <div class="editor-section">
                <h4>
                    Destination
                    <span class="status-pill ${status}" style="margin-left:6px">
                        ${status === 'ready' ? '✓ ready' : status === 'needs-work' ? '⚠ needs work' : 'not staged'}
                    </span>
                </h4>
                <label class="row-field">
                    ${fieldLabel('🏷', 'Title')}
                    <div class="date-input-row">
                        <input type="text" .value=${live(title)}
                            @change=${e => this._onTitleCommit(groupKey, e.target.value)}
                            placeholder="e.g. Invoice_Apple_MacBookPro">
                        ${o?.titleOriginal != null ? html`
                            <tc-button variant="icon" class="revert-btn"
                                    title="Revert to: ${o.titleOriginal}"
                                    @click=${() => this._revertField(groupKey, 'title')}>↶</tc-button>
                        ` : nothing}
                    </div>
                </label>
                <label class="row-field">
                    ${fieldLabel('📅', 'Date issued')}
                    <div class="date-input-row">
                        <span class="date-square ${!date ? 'empty' : isIsoDate(date) ? 'ok' : 'bad'}"
                              title="${!date ? 'No date' : isIsoDate(date) ? 'Valid YYYY-MM-DD' : 'Not a real date — normalizes on change'}"></span>
                        <input type="text" .value=${live(date)}
                            @change=${e => this._onDateCommit(groupKey, e.target.value)}
                            list="editor-dates-${groupKey}"
                            placeholder="YYYY-MM-DD or 10.2.2000 / 10 2 / 10">
                        ${o?.dateOriginal != null ? html`
                            <tc-button variant="icon" class="revert-btn"
                                    title="Revert to: ${o.dateOriginal}"
                                    @click=${() => this._revertField(groupKey, 'date')}>↶</tc-button>
                        ` : nothing}
                    </div>
                    ${availableDates.length ? html`
                        <datalist id="editor-dates-${groupKey}">
                            ${availableDates.map(d => html`<option value=${d}></option>`)}
                        </datalist>` : nothing}
                </label>
                <label class="row-field">
                    ${fieldLabel('🕒', 'Time (HH-mm)')}
                    <input type="text" .value=${live(o?.time || '')}
                        @change=${e => update({time: e.target.value})}
                        placeholder="HH-mm">
                </label>
                <label class="row-field">
                    ${fieldLabel('📁', 'Category folder')}
                    <select @change=${e => update({category: e.target.value, subCategory: '', thirdLevel: '', fourthLevel: ''})}>
                        ${folderOptions(this._categories, category, 'None / Root')}
                    </select>
                </label>
                <label class="row-field">
                    ${fieldLabel('📂', 'Subcategory')}
                    <select @change=${e => update({subCategory: e.target.value, thirdLevel: '', fourthLevel: ''})}>
                        ${folderOptions(this._subCategories[category || ''], o?.subCategory, 'None / Root')}
                    </select>
                </label>
                <label class="row-field">
                    ${fieldLabel('🗂', '3rd Folder')}
                    <div class="date-input-row">
                        <select @change=${e => update({thirdLevel: e.target.value, fourthLevel: ''})}>
                            ${folderOptions(this._thirdLevelsFor({category, subCategory: o?.subCategory}), o?.thirdLevel, 'None / Root')}
                        </select>
                        <tc-button variant="icon" title="Type a new 3rd folder name"
                                   @click=${() => this._promptThirdLevel(groupKey, o)}>✎</tc-button>
                    </div>
                </label>

                ${this._seriesHistory.length && src ? html`
                    <tc-button variant="secondary" class="full-width"
                            title="Put the remembered form of this series back — everything except the date"
                            @click=${() => this._applySeries(groupKey, this._activeSeries(src, o)?.key)}>
                        🔁 Load from series
                    </tc-button>
                ` : nothing}

                <!-- Metadata in editor -->
                <div class="metadata-section">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px">
                        <span style="font-size:0.85em; color:#888">🏷 Metadata</span>
                        <tc-button variant="icon" class="micro-btn" @click=${addMeta}>+</tc-button>
                    </div>
                    ${(metadata.length ? metadata : [{field: '', value: ''}]).map((m, idx) => html`
                        <div class="metadata-row">
                            <input type="text" placeholder="field" .value=${live(m.field || '')}
                                @change=${e => upMeta(idx, {field: e.target.value})}>
                            <input type="text" placeholder="value" .value=${live(m.value || '')}
                                @change=${e => upMeta(idx, {value: e.target.value})}>
                            <tc-button variant="icon" class="micro-btn" @click=${() => remMeta(idx)}>×</tc-button>
                        </div>
                    `)}
                    <tc-button variant="secondary" class="full-width"
                            @click=${() => this._applyMetadataFieldsToAll(groupKey)}
                            title="Add these field names (not values) to every other document's metadata">
                        ↳ Apply these fields to all other documents
                    </tc-button>
                </div>

                <div class="preview-name">${previewPath}</div>
                ${this._conflicts[groupKey] ? html`
                    <div class="conflict-note">🚫 ${this._conflicts[groupKey]} already exists</div>` : nothing}
                <div class="actions-row">
                    <tc-button variant="secondary"
                            @click=${() => src && this._stageOne(src)}
                            ?disabled=${!src || this._processing || this._brainBusy || !this._brainModelId}
                            title="Auto-fill title + category via brain">🧠 Brain</tc-button>
                    <tc-button variant="primary"
                            @click=${() => src && this._fileAway(src)}
                            ?disabled=${!src || this._processing || status !== 'ready' || !!this._conflicts[groupKey]}
                            title=${this._conflicts[groupKey] ? `Blocked: ${this._conflicts[groupKey]} already exists` : 'Write renamed copy into category folder + remove original'}>
                        ${o?.filed ? 'Refile' : 'File it'}
                    </tc-button>
                </div>
            </div>
        `;
    }

    /* ── selection filmstrip (sticky bottom) ── */

    _renderSelectionBar() {
        const selCount = this._selectedPages.length;
        const dates = this._collectedDates;

        return html`
            <div class="selection-bar">
                <div class="selection-header">
                    <span class="sel-count">${selCount} page${selCount > 1 ? 's' : ''} selected</span>
                    <tc-button variant="secondary" class="done-btn"
                            @click=${() => this._showOcrOverlay = true}>View all OCR</tc-button>
                </div>

                ${dates.length ? html`
                    <div class="date-chips">
                        ${dates.map(d => html`
                            <tc-button variant="secondary" class="date-chip" @click=${() => this._prefixDate(d)}
                                    title="Prefix '${d}' to file name">${d}</tc-button>
                        `)}
                    </div>
                ` : nothing}

                <!-- Auto-order presets -->
                <div class="auto-order">
                    <span style="font-size:0.7em;color:var(--text-dim)">Order:</span>
                    <tc-button variant="secondary" class="auto-order-btn" @click=${this._autoOrderFlatbed} title="Flatbed non-duplex: fronts stacked, then flip stack for backs">
                        <span class="order-diagram">
                            <span class="pg front">1</span><span class="pg front">2</span><span class="pg front">3</span>
                            <span class="arrow">|</span>
                            <span class="pg back">3</span><span class="pg back">2</span><span class="pg back">1</span>
                            <span class="arrow">&#8594;</span>
                            <span class="pg front">1</span><span class="pg back">1</span>
                            <span class="pg front">2</span><span class="pg back">2</span>
                            <span class="pg front">3</span><span class="pg back">3</span>
                        </span>
                        Flatbed
                    </tc-button>
                    <tc-button variant="secondary" class="auto-order-btn" @click=${this._autoOrderBooklet} title="Booklet/magazine: scanned as spreads (first+last, second+second-to-last)">
                        <span class="order-diagram">
                            <span class="pg front">1</span><span class="pg back">N</span>
                            <span class="pg front">2</span><span class="pg back">N-1</span>
                            <span class="arrow">&#8594;</span>
                            <span class="pg front">1</span><span class="pg front">2</span>
                            <span class="arrow">...</span>
                            <span class="pg back">N-1</span><span class="pg back">N</span>
                        </span>
                        Booklet
                    </tc-button>
                    <tc-button variant="secondary" class="auto-order-btn" @click=${this._autoOrderReverse} title="Reverse page order">
                        <span class="order-diagram">
                            <span class="pg front">1</span><span class="pg front">2</span><span class="pg front">3</span>
                            <span class="arrow">&#8594;</span>
                            <span class="pg front">3</span><span class="pg front">2</span><span class="pg front">1</span>
                        </span>
                        Reverse
                    </tc-button>
                </div>

                <div class="selection-strip-wrapper">
                    <tc-button variant="icon"
                            @click=${() => this._scrollSelectionStrip(-1)}>&#9664;</tc-button>
                    <div class="selection-strip">
                        ${this._selectedPages.map((fileIdx, pos) => {
                            const f = this._files[fileIdx];
                            if (!f) return nothing;
                            const searchable = this._isSearchable(f);
                            const ocrSnippet = f.ocrData?.text?.slice(0, 50) || '';
                            return html`
                                <div class="sel-item">
                                    <tc-button variant="danger" class="sel-remove" @click=${() => this._removeFromSelection(fileIdx)}>x</tc-button>
                                    ${f.thumbUrl
                                        ? html`<img src="${f.thumbUrl}" alt="${f.name}" loading="lazy"
                                                    style="${f.rotation ? `transform:rotate(${f.rotation}deg)` : ''}"
                                                    @click=${() => {
                                                        const srcIdx = this._sources.findIndex(s => s.pages.some(p => p.index === fileIdx));
                                                        if (srcIdx >= 0) {
                                                            this._activeSourceIdx = srcIdx;
                                                            const pIdx = this._sources[srcIdx].pages.findIndex(p => p.index === fileIdx);
                                                            this._activePageInSource = pIdx >= 0 ? pIdx : 0;
                                                        }
                                                    }}`
                                        : html`<div style="aspect-ratio:4/3;background:#222;display:flex;align-items:center;justify-content:center;color:#555;font-size:0.7em">${f.type}</div>`}
                                    <div class="sel-item-info">
                                        <div class="sel-item-source" title="${f.source || f.name}">${f.source || f.name} p${f.pageNum || 1}</div>
                                        <div class="sel-item-ocr">
                                            <span class="sel-item-searchable ${searchable ? 'yes' : 'no'}"></span>
                                            ${ocrSnippet || 'No OCR'}
                                        </div>
                                    </div>
                                    <div class="sel-item-actions">
                                        <tc-button variant="icon"
                                                ?disabled=${pos === 0} title="Move left">&#9664;</tc-button>
                                        <input type="number" min="1" .max=${String(this._selectedPages.length)}
                                               .value=${String(pos + 1)}
                                               @change=${e => this._moveToPosition(fileIdx, +e.target.value)}
                                               title="Jump to position">
                                        <tc-button variant="icon"
                                                ?disabled=${pos >= this._selectedPages.length - 1} title="Move right">&#9654;</tc-button>
                                    </div>
                                </div>
                            `;
                        })}
                    </div>
                    <tc-button variant="icon"
                            @click=${() => this._scrollSelectionStrip(1)}>&#9654;</tc-button>
                </div>

                <!-- Composer save bar -->
                <div class="save-bar">
                    <input type="text" placeholder="New PDF filename..."
                           .value=${this._setName}
                           @input=${e => this._setName = e.target.value}>
                    <tc-button variant="primary" @click=${this._createPdf}
                            ?disabled=${this._processing || !this._setName.trim() || !this._folderHandle}
                            title="Combine selected pages into a new PDF in the scan folder (metadata + dates copied from sources)">
                        Create PDF (${selCount})
                    </tc-button>
                </div>
            </div>
        `;
    }

    /* ── OCR overlay (view all) ── */

    _renderOcrOverlay() {
        const allOcrText = this._selectedPages
            .map(idx => {
                const f = this._files[idx];
                if (!f?.ocrData?.text) return null;
                return `--- ${f.source || f.name} p${f.pageNum || 1} ---\n${f.ocrData.text}`;
            })
            .filter(Boolean)
            .join('\n\n');

        return html`
            <div class="ocr-overlay" @click=${() => this._showOcrOverlay = false}>
                <tc-button variant="icon" class="ocr-overlay-close" @click=${() => this._showOcrOverlay = false}>x</tc-button>
                <div class="ocr-overlay-content" @click=${e => e.stopPropagation()}>
                    ${allOcrText || 'No OCR data available for selected pages.'}
                </div>
            </div>
        `;
    }
}

/* ── Perspective matrix computation ── */

function computePerspectiveMatrix(s0, s1, s2, s3, d0, d1, d2, d3) {
    // Solve 8x8 system for perspective coefficients mapping dst→src
    // [s0..s3] = source corners, [d0..d3] = destination corners
    // a,b,c,d,e,f,g,h such that:
    //   srcX = (a*dstX + b*dstY + c) / (g*dstX + h*dstY + 1)
    //   srcY = (d*dstX + e*dstY + f) / (g*dstX + h*dstY + 1)

    const A = [
        [d0.x, d0.y, 1, 0, 0, 0, -s0.x * d0.x, -s0.x * d0.y],
        [0, 0, 0, d0.x, d0.y, 1, -s0.y * d0.x, -s0.y * d0.y],
        [d1.x, d1.y, 1, 0, 0, 0, -s1.x * d1.x, -s1.x * d1.y],
        [0, 0, 0, d1.x, d1.y, 1, -s1.y * d1.x, -s1.y * d1.y],
        [d2.x, d2.y, 1, 0, 0, 0, -s2.x * d2.x, -s2.x * d2.y],
        [0, 0, 0, d2.x, d2.y, 1, -s2.y * d2.x, -s2.y * d2.y],
        [d3.x, d3.y, 1, 0, 0, 0, -s3.x * d3.x, -s3.x * d3.y],
        [0, 0, 0, d3.x, d3.y, 1, -s3.y * d3.x, -s3.y * d3.y],
    ];
    const b = [s0.x, s0.y, s1.x, s1.y, s2.x, s2.y, s3.x, s3.y];

    // Gaussian elimination
    const n = 8;
    for (let col = 0; col < n; col++) {
        let maxRow = col;
        for (let row = col + 1; row < n; row++) {
            if (Math.abs(A[row][col]) > Math.abs(A[maxRow][col])) maxRow = row;
        }
        [A[col], A[maxRow]] = [A[maxRow], A[col]];
        [b[col], b[maxRow]] = [b[maxRow], b[col]];

        for (let row = col + 1; row < n; row++) {
            const factor = A[row][col] / A[col][col];
            for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
            b[row] -= factor * b[col];
        }
    }

    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
        x[i] = b[i];
        for (let j = i + 1; j < n; j++) x[i] -= A[i][j] * x[j];
        x[i] /= A[i][i];
    }

    return x; // [a, b, c, d, e, f, g, h]
}

/* ── Simple field extraction from OCR text ── */

function extractFields(text) {
    if (!text?.trim()) return [];
    const fields = [];

    // Dates (DD.MM.YYYY, DD/MM/YYYY, YYYY-MM-DD)
    const dateRe = /(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/g;
    let m;
    const seenDates = new Set();
    while ((m = dateRe.exec(text))) {
        const raw = m[0];
        if (!seenDates.has(raw)) {
            seenDates.add(raw);
            fields.push({label: 'Date', value: raw});
        }
    }

    // Amounts (numbers with currency symbols or decimal separators)
    const amountRe = /(?:EUR|USD|CHF|GBP|\$|€|£)\s*[\d.,]+|[\d.,]+\s*(?:EUR|USD|CHF|GBP|€|\$|£)/gi;
    while ((m = amountRe.exec(text))) {
        fields.push({label: 'Amount', value: m[0].trim()});
    }

    // IBANs
    const ibanRe = /[A-Z]{2}\d{2}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{4}\s?[\dA-Z]{0,4}/g;
    while ((m = ibanRe.exec(text))) {
        fields.push({label: 'IBAN', value: m[0].trim()});
    }

    // Emails
    const emailRe = /[\w.+-]+@[\w.-]+\.\w{2,}/g;
    while ((m = emailRe.exec(text))) {
        fields.push({label: 'Email', value: m[0]});
    }

    return fields;
}

/* ── register ── */

if (!customElements.get('tc-doc-organizer')) {
    customElements.define('tc-doc-organizer', DocOrganizer);
}
