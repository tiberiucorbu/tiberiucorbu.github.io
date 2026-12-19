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
import {saveScanSet, getAllScanSets, deleteScanSet, getConfig, setConfig} from './scan-store.js';
import {
    loadHistory, recordSeries, mergeSeriesBatch, forgetSeries, suggestSeries, seriesPatch, seriesLabel,
    seriesKey, seriesDiff,
} from './series-history.js';
import {brain, MODEL_PRESETS, getSavedModelId, hasLocalModel} from '/components/brain/brain.js';
import '/components/brain/brain-selector.js';
import '/website-commons/js/button.js';
import {FolderStore, generateFilename} from '/website-commons/js/folder-store.js';
import {HoardDb} from '/website-commons/js/hoard-db.js';
import {Fuzzysort} from '/components/fuzzysearch/fuzzysearch.js';
import {TcCombo, TcFolderPicker, matchCategory, matchFolder, categoryPrefix} from 'components/combo/combo.js';
import {showToast} from '/components/toast/toast.js';

// Lazy loaders for heavy optional modules (~770 KB saved on initial page boot)
let _pdfLibPromise = null;
function loadPdfLib() {
    if (!_pdfLibPromise) _pdfLibPromise = import('/node_modules/pdf-lib/dist/pdf-lib.esm.min.js');
    return _pdfLibPromise;
}

let _ocrEnginePromise = null;
function loadOcrEngine() {
    if (!_ocrEnginePromise) _ocrEnginePromise = import('/components/ocr-engine/ocr-engine.js');
    return _ocrEnginePromise;
}

let _pdfAdjustPromise = null;
function loadPdfAdjust() {
    if (!_pdfAdjustPromise) {
        _pdfAdjustPromise = import('../pdf-adjust/pdf-adjust.js').catch(err => {
            _pdfAdjustPromise = null;
            throw err;
        });
    }
    return _pdfAdjustPromise;
}

const HOARD_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function normalizeHoardCode(raw) {
    if (!raw) return '';
    return String(raw).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 4);
}

function generateHoardCode(usedCodes = new Set()) {
    for (let attempt = 0; attempt < 2000; attempt++) {
        let code = '';
        for (let i = 0; i < 3; i++) {
            code += HOARD_ALPHABET[Math.floor(Math.random() * HOARD_ALPHABET.length)];
        }
        if (!usedCodes.has(code)) return code;
    }
    return 'D' + Math.random().toString(36).slice(2, 4).toUpperCase();
}

function extractHoardCodeFromIds(idsStr) {
    if (!idsStr) return '';
    const m = String(idsStr).match(/#([2-9A-Za-z]{3,4})\b/);
    if (m) return normalizeHoardCode(m[1]);
    const tokens = String(idsStr).split(/[\s,;]+/).map(t => t.trim()).filter(Boolean);
    for (const tok of tokens) {
        if (/^[#]?[2-9A-HJ-NP-Z]{3}$/i.test(tok)) {
            return normalizeHoardCode(tok);
        }
    }
    return '';
}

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
const DOC_MD_SCHEMA_VERSION = 2;
const MD_FIELDS = [
    ['schema_version', 'schemaVersion'],
    ['category', 'category'], ['subcategory', 'subCategory'], ['thirdlevel', 'thirdLevel'], ['fourthlevel', 'fourthLevel'],
    ['title', 'title'], ['date', 'date'], ['time', 'time'],
    ['what', 'what'], ['who', 'who'], ['to_whom', 'toWhom'],
    ['amount', 'amount'], ['ids', 'ids'], ['expiry_date', 'expiryDate'],
    ['due_date', 'dueDate'], ['additional', 'additional'], ['importance', 'importance'],
];
const MD_DATE_KEYS = new Set(['date', 'expiryDate', 'dueDate']);
const MD_CUSTOM_PREFIX = 'x_';
const HOARD_INTERNAL_TAGS = new Set(['pending-physical-sort', 'to-scan', 'scan-only', 'filed', 'scanned', 'has-scan', 'virtual', 'virtual-binder']);

function normalizeTag(raw) {
    return String(raw ?? '')
        .trim()
        .replace(/^#+/, '')
        .replace(/\s+/g, '-')
        .replace(/[,;]+/g, '')
        .trim();
}

function normalizeTagList(input) {
    const arr = Array.isArray(input)
        ? input
        : typeof input === 'string'
            ? input.replace(/^\[|\]$/g, '').split(',')
            : [];
    const out = [];
    const seen = new Set();
    for (const item of arr) {
        const clean = normalizeTag(mdUnquote(item));
        if (!clean) continue;
        const low = clean.toLowerCase();
        if (seen.has(low)) continue;
        seen.add(low);
        out.push(clean);
    }
    return out;
}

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
        const rawVal = line.slice(at + 1).trim();
        const value = mdUnquote(rawVal);

        if (rawKey === 'tags') {
            const parsedTags = normalizeTagList(rawVal);
            if (parsedTags.length) props.tags = parsedTags;
            continue;
        }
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

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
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

/** Standard default subcategories for categories when no folder exists on disk yet. */
const DEFAULT_SUBCATEGORIES = {
    '01_Finanzamt_Tax': ['Einkommensteuer', 'Gewerbesteuer', 'Umsatzsteuer', 'Grundsteuer', 'Steuerberater', 'Bescheide', 'Elster'],
    '02_Employment_Education': ['Gehalt_Lohnabrechnung', 'Arbeitsvertrag', 'Zeugnisse', 'Rente_Altersvorsorge', 'Sozialversicherung', 'Bewerbung'],
    '03_Insurance': ['Haftpflicht', 'Hausrat', 'Rechtsschutz', 'KFZ_Versicherung', 'Krankenversicherung', 'Lebensversicherung', 'BU_Versicherung'],
    '04_Housing_Utilities': ['Miete_Mietvertrag', 'Nebenkosten', 'Strom', 'Gas_Heizung', 'Internet_Telefon', 'GEZ_Rundfunk', 'Wohnungsuebergabe', 'Hausverwaltung'],
    '05_Health': ['Krankenkasse', 'Arztberichte', 'Zahnarzt', 'Rezepte_Apotheke', 'Impfausweis', 'Brille_Optiker', 'Therapie'],
    '06_Invoices_Receipts': ['Elektronik', 'Moebel', 'Handwerker', 'Online_Shopping', 'Reisen_Urlaub', 'Garantien', 'Quittungen'],
    '07_Identity_Legal': ['Personalausweis_Pass', 'Geburtsurkunde', 'Vertraege', 'Bank_Konto', 'Vollmachten', 'Urkunden', 'Notar'],
    '08_Transportation': ['KFZ_Zulassung', 'Tuev_AU', 'Werkstatt_Reparatur', 'Fahrkarte_Bahn', 'Fuehrerschein', 'Bussgeld', 'Tanken'],
};

function isExcludedCategory(name) {
    const s = String(name || '');
    return s.startsWith('.') || /^00(?:[_.\s-]|$)/.test(s) || categoryPrefix(s) === '0';
}

/** Merge the predefined category list with the actual top-level folder names.
 *  When an actual folder shares a digit prefix or name with a predefined entry, the
 *  actual folder name wins (e.g. "Housing" or "04_Housing" replaces "04_Housing_Utilities").
 *  All actual top-level folders found on disk are kept in categories.
 *  Returns {categories, rootSubs, actualMap}. */
function mergeCategories(predefined, actual) {
    const byPrefix = new Map();
    const actualMap = new Map(); // actualName -> matchedPredefined
    for (const p of predefined) {
        if (isExcludedCategory(p)) continue;
        const pfx = categoryPrefix(p);
        if (pfx) byPrefix.set(parseInt(pfx, 10), p);
    }
    const extraCategories = [];
    const rootSubs = [];
    for (const a of actual) {
        if (isExcludedCategory(a)) continue;
        const pfx = categoryPrefix(a);
        if (pfx) {
            const num = parseInt(pfx, 10);
            byPrefix.set(num, a); // actual wins by shared prefix number
            actualMap.set(a, predefined.find(p => {
                const pp = categoryPrefix(p);
                return pp && parseInt(pp, 10) === num;
            }) || a);
        } else {
            // Check if actual folder name matches any predefined category (e.g. "Housing" matches "04_Housing_Utilities")
            const matched = matchCategory(a, predefined);
            if (matched) {
                const matchPfx = categoryPrefix(matched);
                if (matchPfx) {
                    byPrefix.set(parseInt(matchPfx, 10), a); // actual name wins for that category slot!
                    actualMap.set(a, matched);
                    continue;
                }
            }
            // Other top-level folders on disk are kept as categories too
            if (!extraCategories.includes(a)) {
                extraCategories.push(a);
            }
            rootSubs.push(a);
        }
    }
    const withPrefix = [...byPrefix.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, name]) => name);
    return {
        categories: [...withPrefix, ...extraCategories.sort()],
        rootSubs: rootSubs.sort(),
        actualMap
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


/** Compute ISO calendar week Monday (start) and Sunday (end) in YYYY-MM-DD. */
function isoWeekRange(week, year) {
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const jan4Day = jan4.getUTCDay() || 7;
    const week1Mon = new Date(jan4.getTime() - (jan4Day - 1) * 86400000);
    const monday = new Date(week1Mon.getTime() + (week - 1) * 7 * 86400000);
    const sunday = new Date(monday.getTime() + 6 * 86400000);
    const fmt = d => d.toISOString().slice(0, 10);
    return { start: fmt(monday), end: fmt(sunday), week, year };
}

/** Parse "KW 42", "kw42", "KW 42 2026", "2026 kw 42", etc. Returns {start, end, week, year} or null. */
function parseKwInput(str, fallbackYear = new Date().getFullYear()) {
    if (!str) return null;
    const s = String(str).trim();
    const m1 = s.match(/^kw\s*[-_:/]?\s*(\d{1,2})(?:\s*[-_/\s.]\s*(\d{4}))?$/i);
    const m2 = !m1 && s.match(/^(\d{4})\s*[-_/\s.]?\s*kw\s*[-_:/]?\s*(\d{1,2})$/i);
    let week = 0;
    let year = fallbackYear;
    if (m1) {
        week = parseInt(m1[1], 10);
        if (m1[2]) year = parseInt(m1[2], 10);
    } else if (m2) {
        year = parseInt(m2[1], 10);
        week = parseInt(m2[2], 10);
    } else {
        return null;
    }
    if (week < 1 || week > 53) return null;
    return isoWeekRange(week, year);
}

/** Normalize free-form user input to YYYY-MM-DD, or hand back what they typed. */
function normalizeDateInput(str) {
    if (!str) return str;
    const s = String(str).trim();
    if (!s) return s;
    const kw = parseKwInput(s);
    if (kw) return kw.start;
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
                display: flex;
                position: relative;
                flex-direction: column;
                font-family: system-ui, sans-serif;
                width: 100%;
                margin: 0 auto;
                padding: 4px 6px 0;
                box-sizing: border-box;
                height: 100vh;
                height: 100dvh;
                overflow: hidden;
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
            :host(.grid-mode) {
                height: auto;
                overflow: auto;
                padding-bottom: 120px;
            }

            /* ── toolbar ── */
            .toolbar {
                display: flex; flex-wrap: nowrap; gap: 6px; align-items: center;
                padding: 4px 4px; border-bottom: 1px solid var(--border); margin-bottom: 4px;
                overflow-x: auto; -webkit-overflow-scrolling: touch;
                scrollbar-width: none;
            }
            .toolbar::-webkit-scrollbar { display: none; }
            .toolbar-group {
                display: flex; align-items: center; gap: 6px;
            }
            .toolbar-group label { font-size: 0.78em; color: var(--text-muted); }
            .top-pill {
                padding: 5px 10px;
                border-radius: 6px;
                border: 1px solid #3a3a3a;
                background: var(--surface2);
                color: var(--text);
                font-size: 0.78em;
                font-weight: 600;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 4px;
                white-space: nowrap;
            }
            .top-pill:hover { border-color: var(--accent); color: var(--accent); }
            .top-pill.primary {
                background: var(--accent);
                color: #04110e;
                border-color: var(--accent);
                font-weight: 700;
            }
            .top-pill.active {
                background: rgba(0, 201, 167, 0.2);
                border-color: var(--accent);
                color: var(--accent);
            }
            .top-pill.warn {
                background: rgba(255, 183, 77, 0.16);
                color: #ffd54f;
                border-color: #ffb74d;
            }
            .top-pill.status-pill {
                display: inline-flex;
                align-items: center;
                gap: 5px;
            }
            .status-dot {
                display: inline-block;
                width: 8px;
                height: 8px;
                border-radius: 50%;
                margin: 0 1px 0 4px;
                flex-shrink: 0;
                vertical-align: middle;
            }
            .status-dot.green {
                background: #22c55e;
                box-shadow: 0 0 6px rgba(34, 197, 94, 0.85);
            }
            .status-dot.red {
                background: #ef4444;
                box-shadow: 0 0 6px rgba(239, 68, 68, 0.75);
            }
            .status-dot.warn {
                background: #f59e0b;
                box-shadow: 0 0 6px rgba(245, 158, 11, 0.75);
            }
            .status-dot.off {
                background: #64748b;
            }
            .grant-banner {
                display: flex;
                align-items: center;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 8px;
                padding: 8px 12px;
                margin-bottom: 8px;
                border-radius: 8px;
                background: rgba(0, 201, 167, 0.12);
                border: 1px solid var(--accent);
                font-size: 0.84em;
                color: #eee;
            }
            .settings-panel {
                background: var(--surface);
                border: 1px solid var(--border);
                border-radius: 6px;
                padding: 10px;
                margin-bottom: 8px;
                font-size: 0.82em;
                display: flex;
                flex-direction: column;
                gap: 10px;
            }
            :host:not(.grid-mode) .settings-panel {
                position: absolute;
                top: 38px;
                left: 8px;
                right: 8px;
                max-height: calc(100dvh - 48px);
                overflow-y: auto;
                -webkit-overflow-scrolling: touch;
                overscroll-behavior: contain;
                touch-action: pan-y;
                box-sizing: border-box;
                z-index: 100;
                box-shadow: 0 8px 32px rgba(0, 0, 0, 0.7);
            }
            .settings-panel > * {
                flex-shrink: 0;
            }
            .settings-panel-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding-bottom: 6px;
                border-bottom: 1px solid var(--border);
                gap: 8px;
            }
            .settings-panel-title {
                font-size: 0.88em;
                font-weight: 700;
                color: var(--accent);
                display: flex;
                align-items: center;
                gap: 6px;
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }
            .settings-group {
                background: var(--surface2, #222);
                border: 1px solid var(--border);
                border-radius: 6px;
                padding: 10px 12px;
                display: flex;
                flex-direction: column;
                gap: 8px;
                transition: outline 0.2s ease;
            }
            .settings-group-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                flex-wrap: wrap;
                gap: 6px;
                margin-bottom: 2px;
            }
            .settings-group-title {
                font-size: 0.86em;
                font-weight: 700;
                color: var(--accent);
                display: flex;
                align-items: center;
                gap: 6px;
                text-transform: uppercase;
                letter-spacing: 0.04em;
            }
            .settings-group-desc {
                font-size: 0.78em;
                color: var(--text-muted);
            }
            .folder-setup-grid {
                display: grid;
                grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
                gap: 10px;
            }
            .folder-card {
                background: #181818;
                border: 1px solid var(--border);
                border-radius: 6px;
                padding: 10px 12px;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }
            .folder-card.connected {
                border-color: rgba(34, 197, 94, 0.4);
            }
            .folder-card.needs-perm {
                border-color: rgba(245, 158, 11, 0.6);
                background: rgba(245, 158, 11, 0.05);
            }
            .folder-card.missing {
                border-color: rgba(239, 68, 68, 0.4);
            }
            .folder-card-top {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 6px;
            }
            .folder-card-label {
                font-weight: 700;
                font-size: 0.95em;
                color: #fff;
                display: flex;
                align-items: center;
                gap: 6px;
            }
            .folder-card-badge {
                font-size: 0.72em;
                font-weight: 600;
                padding: 2px 6px;
                border-radius: 4px;
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }
            .folder-card-badge.connected {
                background: rgba(34, 197, 94, 0.18);
                color: #4ade80;
                border: 1px solid rgba(34, 197, 94, 0.35);
            }
            .folder-card-badge.needs-perm {
                background: rgba(245, 158, 11, 0.2);
                color: #fde047;
                border: 1px solid rgba(245, 158, 11, 0.45);
            }
            .folder-card-badge.missing {
                background: rgba(239, 68, 68, 0.16);
                color: #f87171;
                border: 1px solid rgba(239, 68, 68, 0.35);
            }
            .folder-card-desc {
                font-size: 0.78em;
                color: var(--text-muted);
                line-height: 1.3;
            }
            .folder-card-path {
                font-family: monospace;
                font-size: 0.82em;
                color: #cbd5e1;
                background: #0a0a0a;
                padding: 4px 8px;
                border-radius: 4px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                border: 1px solid #282828;
            }
            .folder-card-actions {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
                margin-top: 4px;
            }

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
                display: grid; gap: 12px;
                grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--card-w, 280px)), 1fr));
            }

            /* ── polaroid source card ── */
            .source-card {
                background: #fff; border-radius: 8px;
                box-shadow: 0 2px 12px rgba(0,0,0,0.35), 0 1px 3px rgba(0,0,0,0.2);
                cursor: pointer;
                transition: box-shadow 0.2s, transform 0.15s;
                position: relative;
                min-width: 0;
                width: 100%;
                max-width: 960px;
                box-sizing: border-box;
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
            /* Date input tinting - replaces square emoji */
            input.date-input.ok {
                border-color: #22c55e !important;
                background: #f0fdf4 !important;
                color: #15803d !important;
            }
            input.date-input.bad {
                border-color: #f59e0b !important;
                background: #fffbeb !important;
                color: #b45309 !important;
            }
            input.date-input.empty {
                border-color: #d1d5db !important;
                background: #fafafa !important;
            }
            .editor-section input.date-input.ok {
                border-color: rgba(34, 197, 94, 0.7) !important;
                background: rgba(34, 197, 94, 0.12) !important;
                color: #86efac !important;
            }
            .editor-section input.date-input.bad {
                border-color: rgba(245, 158, 11, 0.7) !important;
                background: rgba(245, 158, 11, 0.12) !important;
                color: #fde047 !important;
            }
            .editor-section input.date-input.empty {
                border-color: #444 !important;
                background: #18181b !important;
                color: var(--text, #eee) !important;
            }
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
                font-size: 0.92em;
                line-height: 1.15;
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

            /* All field rows in organize panel: one-liner, fixed label width, aligned */
            .organize-panel .folder-rows,
            .organize-panel .field-grid {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .organize-panel .folder-row,
            .organize-panel .field {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-direction: row;
                min-height: 32px;
                height: 32px;
            }
            .organize-panel .field.tags-field {
                height: auto;
                align-items: flex-start;
                padding-top: 2px;
            }
            .organize-panel .field.tags-field > .field-label {
                height: 32px;
            }
            .tags-field-body {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }
            .tag-chips {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                align-items: center;
            }
            .tag-chip {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 2px 7px;
                border-radius: 999px;
                background: rgba(0, 201, 167, 0.16);
                border: 1px solid rgba(0, 201, 167, 0.55);
                color: #0f766e;
                font-size: 0.78em;
                font-weight: 600;
                line-height: 1.25;
                max-width: 100%;
            }
            .tag-chip-rm {
                background: none;
                border: none;
                color: inherit;
                cursor: pointer;
                padding: 0 2px;
                font-size: 1em;
                line-height: 1;
                opacity: 0.75;
            }
            .tag-chip-rm:hover {
                opacity: 1;
                color: #dc2626;
            }
            .organize-panel .folder-row > .field-label,
            .organize-panel .field > .field-label {
                width: 68px;
                flex: 0 0 68px;
                max-width: 68px;
                font-size: 0.9em;
                line-height: 1.05;
                font-weight: 700;
                color: #555;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                display: flex;
                align-items: center;
                gap: 4px;
                margin: 0;
            }
            .organize-panel .folder-row > .field-label.fixed,
            .organize-panel .field > .field-label.fixed {
                width: 68px;
                flex: 0 0 68px;
            }
            .organize-panel .folder-row > .field-label > .emo,
            .organize-panel .field > .field-label > .emo {
                font-size: 1.15em;
                line-height: 1;
                flex: 0 0 auto;
            }
            .organize-panel .field > .field-row {
                flex: 1;
                min-width: 0;
                display: flex;
                align-items: center;
                gap: 4px;
                height: 32px;
            }
            .organize-panel .folder-row > input,
            .organize-panel .folder-row > select,
            .organize-panel .folder-row > tc-combo,
            .organize-panel .folder-row > tc-folder-picker,
            .organize-panel .folder-row > .combo-row,
            .organize-panel .field-row > input,
            .organize-panel .field-row > tc-combo,
            .organize-panel .field-row > tc-folder-picker,
            .organize-panel .field-row > select {
                flex: 1;
                min-width: 0;
                height: 32px;
                box-sizing: border-box;
            }
            .organize-panel .field-row > input {
                padding: 0 8px;
                border: 1px solid #ccc;
                border-radius: 4px;
                background: white;
                color: #222;
                font-size: 1em;
                line-height: 1.1;
                font-family: inherit;
            }
            .organize-panel .field-row > input:focus {
                border-color: var(--accent, #00C9A7);
                outline: none;
            }

            .organize-panel tc-combo,
            .organize-panel tc-folder-picker {
                --input-bg: #fff;
                --input-color: #222;
                --input-border: #ccc;
            }
            .editor-section tc-combo,
            .editor-section tc-folder-picker {
                --input-bg: #111;
                --input-color: var(--text, #eee);
                --input-border: var(--border, #333);
            }
            .organize-panel .pull-btn,
            .organize-panel .revert-btn {
                flex: 0 0 32px; width: 32px; height: 32px; min-width: 32px;
                --tc-button-height: 32px; padding: 0;
                display: inline-flex; align-items: center; justify-content: center;
                box-sizing: border-box; border-radius: 4px; font-size: 0.95em;
                opacity: 0.8;
            }
            .organize-panel .pull-btn:hover,
            .organize-panel .revert-btn:hover { opacity: 1; }
            .organize-panel .dest-preview {
                font-family: monospace; font-size: 0.92em; line-height: 1.1; color: #555;
                background: #f0f0f0; border: 1px solid #e0e0e0; border-radius: 4px;
                padding: 3px 6px; word-break: break-all;
            }
            .orig-filename-bar {
                display: flex; flex-direction: column; gap: 3px;
                padding: 4px 6px; margin-bottom: 4px; border-radius: 4px;
                background: #f8fafc; border: 1px solid #cbd5e1;
                font-size: 0.9em; line-height: 1.1; color: #334155;
            }
            .orig-filename-top {
                display: flex; align-items: center; gap: 6px; min-width: 0;
            }
            .orig-filename-text {
                flex: 1; min-width: 0; font-family: monospace;
                word-break: break-all; user-select: text; -webkit-user-select: text;
                color: #1e293b;
            }
            .orig-filename-chips {
                display: flex; flex-wrap: wrap; gap: 4px; align-items: center;
            }
            .orig-chip {
                border: 1px solid #cbd5e1; background: #fff; color: #0f172a;
                border-radius: 4px; padding: 1px 6px; font-size: 0.92em;
                font-family: monospace; cursor: pointer; line-height: 1.35;
                transition: background 0.12s, border-color 0.12s;
            }
            .orig-chip:hover { border-color: var(--accent, #00C9A7); background: #ecfdf5; }
            .orig-chip.copied { border-color: #10b981; background: #d1fae5; color: #065f46; font-weight: 700; }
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
                height: 32px;
                padding: 4px 6px; border: 1px solid #c7d9f7; border-radius: 4px;
                background: #fff; color: #333; font-size: 0.9em; box-sizing: border-box;
            }
            .series-hint {
                font-size: 0.8em; color: #3b5b96; padding: 0 8px;
            }
            .organize-panel input, .organize-panel select {
                height: 32px;
                padding: 4px 8px; border: 1px solid #ccc; border-radius: 4px;
                font-size: 0.92em; background: white; color: #333;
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
                display: flex; gap: 6px; align-items: center; justify-content: space-between;
                flex-wrap: nowrap; margin-top: 4px;
            }
            .organize-panel .actions-left {
                display: flex; align-items: center; flex: 0 0 auto; gap: 8px;
            }
            .legal-links {
                display: flex; flex-direction: column; gap: 1px; font-size: 0.65em; line-height: 1.15;
            }
            .legal-links a {
                color: #64748b; text-decoration: none; white-space: nowrap;
            }
            .legal-links a:hover {
                color: #0f172a; text-decoration: underline;
            }
            .organize-panel .actions-center {
                display: flex; align-items: center; justify-content: center; gap: 6px;
                flex: 1 1 auto; min-width: 0; text-align: center;
            }
            .organize-panel .actions-right {
                display: flex; align-items: center; justify-content: flex-end; flex: 0 0 auto; gap: 6px;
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
            .mobile-top-bar {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 2px 6px;
                font-size: 0.72em;
                color: var(--text-muted);
                flex: 0 0 auto;
                box-sizing: border-box;
            }
            .mobile-top-bar a {
                color: var(--text-muted);
                text-decoration: none;
            }
            .mobile-top-bar a:hover {
                color: var(--accent);
                text-decoration: underline;
            }
            .mobile-top-sep {
                opacity: 0.4;
            }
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
            .brain-logs-backdrop {
                position: fixed; inset: 0; background: rgba(0, 0, 0, 0.72);
                z-index: 400; display: flex; align-items: center; justify-content: center;
                padding: 16px; box-sizing: border-box;
            }
            .brain-logs {
                width: 100%; max-width: 920px; max-height: 85vh; overflow: auto;
                padding: 16px; background: #111; border: 1px solid #333; border-radius: 10px;
                box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65);
            }
            .brain-logs-header {
                display: flex; align-items: center; justify-content: space-between; gap: 8px;
                margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #222;
                position: sticky; top: -16px; background: #111; z-index: 1; padding-top: 4px;
            }
            .brain-logs-header h3 { margin: 0; font-size: 0.95em; color: var(--accent); display: flex; align-items: center; gap: 8px; }
            .brain-logs-actions { display: flex; align-items: center; gap: 6px; }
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
                font-size: 0.8em; line-height: 1.4; overflow: auto; max-height: 420px;
            }
            .log-content.prompt { color: #ccc; white-space: pre-wrap; margin: 0; font-family: 'Cascadia Code', monospace; }
            .log-content.reply { color: var(--accent); white-space: pre-wrap; margin: 0; font-family: 'Cascadia Code', monospace; }
            .valid-tag { font-size: 0.7em; background: rgba(0,201,167,0.2); color: var(--accent); padding: 1px 4px; border-radius: 3px; margin-left: 8px; }
            .invalid-tag { font-size: 0.7em; background: rgba(255,107,107,0.2); color: var(--red); padding: 1px 4px; border-radius: 3px; margin-left: 8px; }

            /* ── per-field brain suggestion approval ── */
            .brain-suggest-banner {
                display: flex; align-items: center; justify-content: space-between; gap: 6px;
                padding: 4px 8px; margin-bottom: 4px; border-radius: 5px;
                background: rgba(0, 201, 167, 0.1); border: 1px solid rgba(0, 201, 167, 0.35);
                font-size: 0.78em; color: #0f766e;
            }
            .brain-suggest-banner-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
            .brain-suggest-row {
                display: flex; align-items: center; gap: 4px;
                margin: 2px 0 2px 72px; padding: 2px 6px; border-radius: 4px;
                background: rgba(0, 201, 167, 0.12); border: 1px dashed rgba(0, 201, 167, 0.45);
                font-size: 0.78em; min-height: 24px; box-sizing: border-box;
            }
            .brain-suggest-val {
                flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
                color: #0f766e; font-weight: 600;
            }
            .brain-suggest-btn {
                border: 1px solid transparent; border-radius: 4px; cursor: pointer;
                font-size: 0.85em; font-weight: 700; padding: 1px 6px; line-height: 1.3;
                background: transparent; flex-shrink: 0;
            }
            .brain-suggest-btn.approve {
                background: #00C9A7; color: #042f2e; border-color: #00a88b;
            }
            .brain-suggest-btn.approve:hover { filter: brightness(1.08); }
            .brain-suggest-btn.reject {
                color: #dc2626; border-color: rgba(220, 38, 38, 0.3);
            }
            .brain-suggest-btn.reject:hover { background: rgba(220, 38, 38, 0.12); }

            /* ── split layout ── */
            .split-layout {
                display: flex; gap: 8px; flex: 1 1 0%; min-height: 0; margin-top: 2px;
                border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
            }
            .split-left {
                flex: 1.3 1 0%; min-width: 0; display: flex; flex-direction: column;
                background: #f1f5f9; position: relative; overflow: hidden;
            }
            .split-iframe-container {
                flex: 1; min-height: 0; width: 100%; position: relative;
                display: flex; align-items: flex-start; justify-content: flex-start;
                overflow: auto; background: #1e293b;
                -webkit-overflow-scrolling: touch;
            }
            .split-iframe-container.fit {
                align-items: center;
                justify-content: center;
            }
            .split-iframe-container.width,
            .split-iframe-container.custom {
                align-items: flex-start;
                justify-content: flex-start;
            }
            .split-iframe-container.custom {
                cursor: grab;
            }
            .split-iframe-container.dragging {
                cursor: grabbing !important;
                user-select: none;
            }
            .split-iframe-container iframe {
                width: 100%; height: 100%; border: none;
            }
            .split-doc-img {
                transition: transform 0.12s ease-out;
                user-select: none;
                -webkit-user-drag: none;
                box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                touch-action: pan-x pan-y;
            }
            .split-doc-img.fit {
                width: 100%; height: 100%; object-fit: contain;
                margin: auto;
            }
            .split-doc-img.width {
                width: 100%; height: auto; min-width: 100%; max-width: none; display: block;
                margin: 0 auto;
            }
            .split-doc-img.custom {
                margin: auto;
            }
            .split-zoom-bar {
                display: flex; align-items: center; gap: 4px; padding: 4px 8px;
                background: #e2e8f0; border-bottom: 1px solid #cbd5e1;
                font-size: 0.8em; flex-wrap: nowrap; overflow-x: auto;
            }
            .zoom-btn {
                padding: 3px 8px; border-radius: 4px; border: 1px solid #cbd5e1;
                background: #fff; color: #1e293b; font-size: 0.82em; font-weight: 600;
                cursor: pointer; white-space: nowrap; display: inline-flex;
                align-items: center; justify-content: center; user-select: none;
            }
            .zoom-btn:hover { background: #f8fafc; border-color: #94a3b8; }
            .zoom-btn.active {
                background: var(--accent, #00C9A7); color: #04110e; border-color: var(--accent, #00C9A7);
            }
            .zoom-select {
                height: 26px;
                padding: 1px 6px;
                border-radius: 4px;
                border: 1px solid #cbd5e1;
                background: #fff;
                color: #1e293b;
                font-size: 0.82em;
                font-weight: 600;
                cursor: pointer;
                outline: none;
                max-width: 115px;
                display: inline-flex;
                align-items: center;
                box-sizing: border-box;
            }
            .zoom-select:focus {
                border-color: var(--accent, #00C9A7);
            }
            .split-tabs-bar {
                display: flex; align-items: center; gap: 6px; padding: 5px 8px;
                background: #0f172a; border-bottom: 1px solid #334155;
            }
            .split-tab-btn {
                padding: 4px 10px; border-radius: 4px; border: 1px solid #334155;
                background: #1e293b; color: #94a3b8; font-size: 0.82em; font-weight: 600;
                cursor: pointer; transition: all 0.15s ease; user-select: none;
                display: inline-flex; align-items: center; gap: 4px;
            }
            .split-tab-btn:hover { background: #334155; color: #f8fafc; }
            .split-tab-btn.active {
                background: var(--accent, #00C9A7); color: #04110e; border-color: var(--accent, #00C9A7);
            }
            .split-tab-action {
                margin-left: auto; padding: 4px 10px; border-radius: 4px; border: 1px solid #475569;
                background: #334155; color: #f8fafc; font-size: 0.8em; font-weight: 600;
                cursor: pointer; user-select: none;
            }
            .split-tab-action:hover { background: #475569; }
            .split-ocr-container {
                flex: 1; min-height: 0; width: 100%; overflow-y: auto; padding: 14px;
                box-sizing: border-box; background: #0f172a; color: #e2e8f0;
                -webkit-overflow-scrolling: touch;
            }
            .ocr-text-content {
                font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                font-size: 0.88em; line-height: 1.6; white-space: pre-wrap; user-select: text;
                word-break: break-word; background: #1e293b; padding: 12px; border-radius: 6px;
                border: 1px solid #334155;
            }
            .ocr-empty-state {
                display: flex; flex-direction: column; align-items: center; justify-content: center;
                height: 100%; min-height: 180px; text-align: center;
            }
            .split-right {
                flex: 1 1 380px; min-width: 320px; max-width: 520px; background: #fff; border-left: 1px solid var(--border);
                display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; padding: 0;
            }
            .split-right .source-card {
                border-radius: 0; box-shadow: none; max-width: none; height: 100%; display: flex; flex-direction: column; overflow: hidden;
            }
            .split-right .organize-panel {
                margin-top: 0; border: none; border-radius: 0; background: #fff;
                display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 0; overflow: hidden;
            }
            .split-right .organize-scroll-body {
                flex: 1 1 auto; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;
                padding: 10px 12px; display: flex; flex-direction: column; gap: 7px;
            }
            .split-right .organize-panel .actions {
                flex: 0 0 auto; min-height: 46px; padding: 6px 10px; background: #f8fafc;
                border-top: 1px solid var(--border); box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.06);
                z-index: 10; display: flex; align-items: center; justify-content: space-between; gap: 6px;
                flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin-top: 0;
            }
            .split-right .organize-panel .actions::-webkit-scrollbar { display: none; }
            .doc-nav-squeeze {
                display: inline-flex; align-items: center; gap: 2px;
                background: #e2e8f0; padding: 2px 4px; border-radius: 4px;
                border: 1px solid #cbd5e1; flex: 0 0 auto;
            }
            .doc-nav-count {
                font-size: 0.75em; font-weight: 700; color: #334155;
                padding: 0 4px; white-space: nowrap; user-select: none;
            }
            .dup-review-shell {
                display: flex; flex-direction: column; flex: 1 1 0%; min-height: 0;
                background: #0f172a; color: #e2e8f0; overflow: hidden;
            }
            .dup-review-bar {
                display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
                padding: 8px 12px; background: #1e293b; border-bottom: 1px solid #334155;
                flex: 0 0 auto;
            }
            .dup-side-by-side {
                display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
                flex: 1 1 auto; min-height: 0; padding: 10px; overflow: hidden;
            }
            @media (max-width: 900px) {
                .dup-side-by-side { grid-template-columns: 1fr; overflow-y: auto; }
            }
            .dup-pane {
                display: flex; flex-direction: column; min-height: 0;
                background: #1e293b; border: 1px solid #334155; border-radius: 8px; overflow: hidden;
            }
            .dup-pane-header {
                padding: 8px 12px; background: #0f172a; border-bottom: 1px solid #334155;
                font-size: 0.82em; display: flex; flex-direction: column; gap: 3px; flex: 0 0 auto;
            }
            .dup-pane-title { font-weight: 700; color: #f8fafc; word-break: break-word; }
            .dup-pane-path { color: #94a3b8; font-family: monospace; font-size: 0.9em; word-break: break-all; }
            .dup-pane-body {
                flex: 1 1 auto; min-height: 0; overflow: auto; padding: 10px;
                display: flex; align-items: flex-start; justify-content: center; background: #0b1220;
            }
            .dup-pane-body img {
                max-width: 100%; height: auto; border-radius: 4px; box-shadow: 0 2px 12px rgba(0,0,0,0.45);
            }
            .dup-badge {
                display: inline-block; padding: 2px 7px; border-radius: 999px;
                font-size: 0.78em; font-weight: 700; background: #334155; color: #e2e8f0;
            }
            .dup-badge.exact { background: #14532d; color: #bbf7d0; }
            .dup-badge.pdf_content { background: #1e3a8a; color: #bfdbfe; }
            .dup-badge.visual { background: #78350f; color: #fde68a; }
            /* ── Archive Explorer (Series & Rework) ── */
            .archive-split-panes {
                display: grid; grid-template-columns: 1fr; gap: 8px;
                flex: 1 1 0%; min-height: 0; padding: 8px; overflow: hidden;
            }
            .archive-split-panes.is-split {
                grid-template-columns: 1fr 1fr;
            }
            @media (max-width: 900px) {
                .archive-split-panes.is-split {
                    grid-template-columns: 1fr;
                    grid-template-rows: 1fr 1fr;
                }
            }
            .archive-pane {
                display: flex; flex-direction: row; min-height: 0; min-width: 0;
                background: #1e293b; border: 1px solid #334155; border-radius: 8px; overflow: hidden;
            }
            .archive-tree-pane {
                width: 250px; flex: 0 0 250px; border-right: 1px solid #334155;
                overflow: auto; padding: 6px; background: #0f172a; min-height: 0;
            }
            .archive-thumbs-pane {
                flex: 1 1 auto; min-width: 0; min-height: 0; overflow: auto;
                padding: 8px; background: #0b1220;
            }
            @media (max-width: 900px) {
                .archive-pane { flex-direction: column; }
                .archive-tree-pane {
                    width: 100%; flex: 0 0 44%; border-right: none; border-bottom: 1px solid #334155;
                }
                .archive-thumbs-pane { flex: 1 1 0%; }
            }
            .archive-tree-row {
                display: flex; align-items: center; gap: 4px; padding: 4px 6px;
                border-radius: 5px; cursor: pointer; font-size: 0.82em; color: #cbd5e1;
                user-select: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
            }
            .archive-tree-row:hover { background: #1e293b; }
            .archive-tree-row.active { background: #0f766e; color: #ffffff; font-weight: 600; }
            .archive-tree-toggle {
                width: 16px; text-align: center; flex: 0 0 16px; color: #94a3b8; font-size: 0.8em;
            }
            .archive-tree-count {
                margin-left: auto; font-size: 0.78em; color: #94a3b8; padding-left: 4px;
            }
            .archive-thumbs-grid {
                display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--archive-thumb-size, 150px), 1fr));
                gap: 8px; align-content: start;
            }
            .archive-thumb-slider {
                display: inline-flex; align-items: center; gap: 6px; font-size: 0.8em; color: #cbd5e1;
            }
            @media (max-width: 900px) {
                .archive-thumb-slider { display: none; }
            }
            .archive-thumb-card {
                position: relative; display: flex; flex-direction: column;
                background: #1e293b; border: 1px solid #334155; border-radius: 8px;
                overflow: hidden; cursor: pointer; transition: border-color 0.12s;
            }
            .archive-thumb-card:hover { border-color: #00C9A7; }
            .archive-thumb-card.selected { border-color: #00C9A7; box-shadow: 0 0 0 2px rgba(0,201,167,0.35); }
            .archive-thumb-check {
                position: absolute; top: 6px; left: 6px; z-index: 2;
                width: 18px; height: 18px; accent-color: #00C9A7; cursor: pointer;
            }
            .archive-thumb-img-wrap {
                height: calc(var(--archive-thumb-size, 150px) * 1.1); background: #0f172a;
                display: flex; align-items: center; justify-content: center; overflow: hidden;
            }
            .archive-thumb-img-wrap img { width: 100%; height: 100%; object-fit: contain; }
            .archive-thumb-meta {
                padding: 5px 7px; font-size: 0.75em; line-height: 1.25;
                color: #e2e8f0; word-break: break-word;
            }
            .archive-bottom-bar {
                display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
                padding: 8px 12px; background: #0f172a; border-top: 2px solid #00C9A7;
                flex: 0 0 auto; z-index: 10;
            }
            .archive-modal-backdrop {
                position: fixed; inset: 0; z-index: 9999;
                background: rgba(2, 6, 23, 0.8); display: flex; align-items: center; justify-content: center;
                padding: 12px;
            }
            .archive-modal {
                width: min(1150px, 100%); height: min(92vh, 900px);
                background: #0f172a; border: 1px solid #334155; border-radius: 10px;
                display: flex; flex-direction: column; overflow: hidden;
                box-shadow: 0 20px 50px rgba(0,0,0,0.65);
            }
            .archive-modal-body {
                flex: 1 1 0%; min-height: 0; overflow: auto; display: flex; flex-direction: column;
            }
            @media (max-width: 900px) {
                :host {
                    padding: 0;
                    margin: 0;
                    height: 100%;
                    height: 100dvh;
                    max-height: 100dvh;
                    overflow: hidden;
                    box-sizing: border-box;
                }
                .toolbar {
                    flex: 0 0 auto;
                    min-height: 36px;
                    margin: 0;
                    padding: 3px 6px;
                    box-sizing: border-box;
                    border-bottom: 1px solid var(--border);
                }
                .split-layout {
                    display: flex;
                    flex-direction: column;
                    flex: 1 1 0%;
                    min-height: 0;
                    height: auto;
                    overflow: hidden;
                    gap: 0;
                    margin: 0;
                    border: none;
                    border-radius: 0;
                }
                .split-right,
                .split-right .source-card,
                .split-right .organize-panel {
                    display: contents;
                }
                .split-left {
                    flex: 4 4 0%;
                    min-height: 0;
                    height: auto;
                    width: 100%;
                    overflow: hidden;
                    border-bottom: 1px solid var(--border);
                    box-sizing: border-box;
                }
                .split-right .organize-scroll-body {
                    flex: 6 6 0%;
                    min-height: 0;
                    height: auto;
                    width: 100%;
                    overflow-y: auto;
                    -webkit-overflow-scrolling: touch;
                    padding: 6px 8px;
                    box-sizing: border-box;
                    background: #fff;
                }
                .organize-panel .field-grid {
                    grid-template-columns: 1fr;
                    gap: 5px;
                }
                .split-right .organize-panel .actions {
                    flex: 0 0 46px;
                    height: 46px;
                    min-height: 46px;
                    max-height: 46px;
                    width: 100%;
                    padding: 3px 6px;
                    box-sizing: border-box;
                    z-index: 10;
                    background: #f8fafc;
                    border-top: 1px solid var(--border);
                }
                :host([keyboard-open]) .split-left {
                    flex: 6 6 0%;
                }
                :host([keyboard-open]) .split-right .organize-scroll-body {
                    flex: 4 4 0%;
                    padding: 4px 8px;
                }
                :host([combo-open]) .split-left {
                    flex: 4.5 4.5 0%;
                }
                :host([combo-open]) .split-right .organize-scroll-body {
                    flex: 5.5 5.5 0%;
                    padding: 4px 8px;
                }
                :host([keyboard-open]) .split-right .organize-panel .actions {
                    display: none;
                }
                :host([keyboard-open]) .organize-scroll-body .field:focus-within {
                    background: rgba(0, 201, 167, 0.08);
                    border-radius: 4px;
                }
                .settings-panel {
                    position: fixed !important;
                    top: 40px;
                    left: 6px;
                    right: 6px;
                    bottom: 8px;
                    max-height: calc(100dvh - 48px);
                    overflow-y: auto !important;
                    -webkit-overflow-scrolling: touch;
                    overscroll-behavior: contain;
                    touch-action: pan-y;
                    box-sizing: border-box;
                    z-index: 200;
                    margin-bottom: 0;
                    padding-bottom: 24px;
                    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.75);
                }
            }
            @media (max-width: 650px) {
                .organize-panel .folder-row,
                .organize-panel .field {
                    flex-direction: row;
                    align-items: center;
                    gap: 6px;
                    min-height: 32px;
                }
                .organize-panel .folder-row > .field-label,
                .organize-panel .field > .field-label {
                    width: 64px;
                    flex: 0 0 64px;
                    max-width: 64px;
                    font-size: 0.9em;
                    line-height: 1.05;
                    margin-bottom: 0;
                }
                .organize-panel .field-grid {
                    display: flex;
                    flex-direction: column;
                    gap: 4px;
                }
                .organize-panel .field-row > input {
                    min-width: 0;
                    width: 100%;
                }
                .dest-preview {
                    word-break: break-all;
                    font-size: 0.72em;
                }
            }

            /* ── Hoard Physical/Digital Document Tracker bar ── */
            .hoard-box {
                background: #f0fdfa;
                border: 1px solid #99f6e4;
                border-radius: 5px;
                padding: 4px 8px;
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: 0.8em;
                color: #134e4a;
                min-height: 28px;
            }
            .hoard-row {
                display: flex;
                align-items: center;
                gap: 6px;
                flex-wrap: wrap;
            }
            .hoard-code-badge {
                display: inline-flex;
                align-items: center;
                padding: 2px 7px;
                border-radius: 5px;
                font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
                font-weight: 800;
                font-size: 0.95em;
                letter-spacing: 0.05em;
                background: #0d9488;
                color: #fff;
            }
            .hoard-pill {
                display: inline-flex;
                align-items: center;
                gap: 4px;
                padding: 2px 8px;
                border-radius: 999px;
                border: 1px solid #cbd5e1;
                background: #fff;
                color: #334155;
                cursor: pointer;
                font-size: 0.92em;
                font-weight: 600;
                user-select: none;
            }
            .hoard-pill:hover {
                border-color: #0d9488;
                color: #0f766e;
            }
            .hoard-pill.active {
                background: #0d9488;
                border-color: #0d9488;
                color: #fff;
            }
            .hoard-pill.warn {
                background: #fef3c7;
                border-color: #f59e0b;
                color: #92400e;
            }
            .hoard-select {
                padding: 2px 6px;
                border-radius: 4px;
                border: 1px solid #99f6e4;
                background: #fff;
                color: #0f766e;
                font-size: 0.92em;
                font-weight: 600;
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
        _splitViewPdfMode: {state: true}, // 'auto' | 'iframe' | 'image'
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
        _brainLogOpen: {state: true},    // whether Brain Activity Log panel is visible
        _brainSuggestions: {state: true}, // {[srcName]: {field: suggestedValue}} pending per-field approval
        _organize: {state: true},        // {[srcName]: {title, date, category, subCategory, status}}
        _categories: {state: true},      // merged category list (predefined + actual folders)
        _subCategories: {state: true},   // { [category]: ['sub1', 'sub2'] }
        _subSubCategories: {state: true}, // { [category/subCategory]: ['subsub1'] }
        _fourthSubCategories: {state: true}, // { [category/subCategory/thirdLevel]: ['fourth1'] }
        _editorDialogOpen: {state: true},// fullscreen editor dialog
        _destFolderHandle: {state: true}, // Master structure folder
        _zoom: {state: true},            // 0.1 .. 8
        _imgNatW: {state: true},         // natural width of current editor image (px)
        _imgNatH: {state: true},         // natural height of current editor image (px)
        _bgFillColor: {state: true},     // {r,g,b} background used for out-of-image crop area, or null = auto
        _pickingFillColor: {state: true},// true while user is in eyedropper mode
        _seriesHistory: {state: true},   // [{key, who, what, category, ...}] previously filed series
        _draftSeries: {state: true},     // in-memory last 5 filed forms when Save is unchecked
        _seriesPick: {state: true},      // {[srcName]: seriesKey} manual dropdown choice
        _conflicts: {state: true},       // {[srcName]: 'path/name.ext'} destination already taken
        _hoardHandle: {state: true},     // Shared Hoard (VibeCheck) FolderStore directory handle
        _hoardAutoMint: {state: true},   // Auto-mint Hoard #ID when filing if hoard connected
        _hoardEntities: {state: true},   // Loaded Hoard entities from _hoardHandle
        _scanNeedsPermission: {state: true},
        _destNeedsPermission: {state: true},
        _hoardNeedsPermission: {state: true},
        _splitZoomMode: {state: true},   // 'width' | 'fit' | 'custom'
        _splitZoomScale: {state: true},  // number (1.0 = 100%)
        _splitExpanded: {state: true},   // boolean
        _isDemoMode: {state: true},      // boolean
        _settingsDrawerOpen: {state: true}, // boolean | undefined (when undefined, defaults to !bothAllowed)
        _activeSettingsSection: {state: true}, // string | null ('scans' | 'master' | 'hoard' | 'brain')
        _knownParties: {state: true},    // string[] shared senders/recipients list
        _knownTags: {state: true},       // string[] cross-project tags list (doc-organizer + Hoard)
        _doctorRunning: {state: true},   // Archive Doctor background run active
        _doctorOpen: {state: true},      // Archive Doctor status panel open
        _doctorAuto: {state: true},      // Auto-run Archive Doctor in background when Master connects
        _doctorStats: {state: true},     // { scanned, total, healthy, repairedMd, mintedCodes, migrated, hoardSynced, errors, currentFile }
        _doctorLog: {state: true},       // Recent Archive Doctor log entries
        _previewTab: {state: true},      // 'doc' | 'ocr'
        _keyboardOpen: {state: true},    // mobile virtual keyboard detected via visualViewport
        _mobileInputFocused: {state: true}, // editable input focused in organize-scroll-body
        _mobileComboOpen: {state: true}, // tc-combo open on mobile split view
        _rememberFolders: {state: true}, // persist folder handles in IndexedDB & auto-request rw on load
        _visualViewportH: {state: true}, // visualViewport.height when keyboard open
        _visualViewportTop: {state: true}, // visualViewport.offsetTop when keyboard open
        _copiedToken: {state: true}, // recently copied filename part for visual feedback
        _duplicatesData: {state: true}, // parsed Duplicates/duplicates.json
        _duplicatesIdx: {state: true}, // active pending duplicate index
        _dupPreview: {state: true}, // {id, loading, leftUrl, leftMeta, rightUrl, rightMeta, error}
        _dupBusy: {state: true}, // true while trashing/restoring duplicate
        _dupStatus: {state: true}, // inline status/error in duplicates bar
        _archiveDocs: {state: true}, // archived documents crawled from Master folder
        _archiveDirs: {state: true}, // all directory paths in Master folder
        _archiveExpandedDirs: {state: true}, // Set of expanded folder paths in explorer tree
        _archivePaneFolder: {state: true}, // [pane0Dir, pane1Dir] selected folder per explorer pane
        _archiveSplit: {state: true}, // boolean: show 2 explorer panes side-by-side / stacked
        _archiveSelected: {state: true}, // Set of selected relPaths for batch series assignment
        _archiveThumbUrls: {state: true}, // {[relPath]: url} lazy-rendered thumbnail cache
        _archiveThumbSize: {state: true}, // px width for archive explorer thumbnails on desktop
        _archiveModalDoc: {state: true}, // active archive doc open in rework popout
        _archiveIdx: {state: true}, // active index in filtered archive docs
        _archiveFilter: {state: true}, // text filter for archive docs
        _archiveCatFilter: {state: true}, // category filter for archive docs
        _archivePreview: {state: true}, // {loading, url, pageNum, totalPages, text, previewTab, error}
        _archiveForm: {state: true}, // editable metadata form for active archive doc
        _archiveSeriesKey: {state: true}, // selected series key for Add to Series
        _archiveBatchSeriesKey: {state: true}, // selected series key in bottom batch bar
        _archiveBusy: {state: true}, // true while scanning/saving archive doc
        _archiveThumbWarming: {state: true}, // true while pre-caching archive thumbnails
        _filingQueueCount: {state: true}, // number of background file-it writes currently queued/in-flight
    };

    constructor() {
        super();
        this._viewMode = 'split';
        this._prompts = {
            single_prompt: `You are an expert document archivist and organizer.
Analyze the following document OCR text and categorize it into the existing archive folder tree.

Current Archive Folder Structure:
{{tree}}

Document OCR Text:
"""
{{text}}
"""

CRITICAL INSTRUCTIONS:
1. LANGUAGE RULE: Output all textual metadata fields ("what", "who", "to_whom", "additional") in the EXACT SAME LANGUAGE as the document itself! (e.g., if the document is German, use German terms like "Rechnung", "Kontoauszug", "Arztbrief", "Mietvertrag", "Gehaltsabrechnung"; if French, use French; if English, use English).

2. FOLDER SELECTION RULES:
   - EXHAUST EXISTING FOLDERS FIRST: You MUST choose an existing category from the Archive Folder Tree above.
   - For "category": Select the EXACT name of the best-fitting top-level folder from the tree (e.g. "01_Finanzen"). Do NOT invent new top-level categories.
   - For "subcategory": First check all existing subfolders under the selected category in the tree. If any existing subfolder matches or is related, use that EXACT name.
   - ONLY if NO existing subfolder fits the document at all, you may suggest a new subfolder name. In that case, examine the existing sibling folders under that category and follow the EXACT SAME naming convention (language, capitalization, and style).
   - NEVER use slashes ("/" or "\\") in "category", "subcategory", or "thirdLevel". Return only single folder names.

3. METADATA EXTRACTION:
   - "date": Primary document or invoice date in YYYY-MM-DD format (leave empty string "" if none found).
   - "what": Concise document type / subject in the DOCUMENT'S LANGUAGE (e.g. "Rechnung", "Arztbrief", "Kontoauszug", "Invoice", "Contract").
   - "who": Issuer, organization, sender, doctor, or company (e.g. "Dr Mueller", "Telekom", "Sparkasse").
   - "to_whom": Recipient person or name (or empty string "" if self/unclear).
   - "amount": Total amount with currency symbol or code (e.g. "49.99 EUR", "120,00 €"), or empty string "".
   - "ids": Invoice number, customer number, or reference ID, or empty string "".
   - "expiry_date": Expiration / validity date in YYYY-MM-DD format, or empty string "".
   - "due_date": Payment due date in YYYY-MM-DD format, or empty string "".
   - "additional": Brief keyword or note in document's language if helpful, or empty string "".

Respond ONLY with a single valid JSON object in this schema (no markdown formatting, no preamble):
{
  "category": "exact top-level category from tree",
  "subcategory": "exact existing subfolder from tree or empty string",
  "thirdLevel": "matching 3rd level folder from tree or empty string",
  "date": "YYYY-MM-DD",
  "what": "string in document language",
  "who": "string in document language",
  "to_whom": "string",
  "amount": "string",
  "ids": "string",
  "expiry_date": "YYYY-MM-DD",
  "due_date": "YYYY-MM-DD",
  "additional": "string"
}`,
            visual_prompt: `Extract doc info to JSON.\nSchema:\n{\n  "category": "string",\n  "subcategory": "string",\n  "what": "string",\n  "who": "string",\n  "to_whom": "string",\n  "amount": "string",\n  "ids": "string",\n  "expiry_date": "YYYY-MM-DD",\n  "due_date": "YYYY-MM-DD",\n  "date": "YYYY-MM-DD",\n  "additional": "string"\n}`,
            text_step1: "Extract basic details from text: date, what, who, to_whom, amount, ids. Text: {{text}}",
            text_step2: "Context: {{step1}}\nChoose best category from list:\n{{catList}}\nIdentify expiry_date and due_date if any.",
            text_step3: "Based on:\n{{step1}}\n{{step2}}\nGenerate JSON:\n{\"category\":\"\", \"subcategory\":\"\", \"date\":\"\", \"what\":\"\", \"who\":\"\", \"to_whom\":\"\", \"amount\":\"\", \"ids\":\"\", \"expiry_date\":\"\", \"due_date\":\"\", \"additional\":\"\"}"
        };
        fetch('./prompts.json').then(r => r.json()).then(data => {
            if (data) this._prompts = {...this._prompts, ...data};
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
        this._subCategories = { ...DEFAULT_SUBCATEGORIES };
        this._subSubCategories = {};
        this._fourthSubCategories = {};
        this._knownParties = [];
        this._knownTags = [];
        this._doctorRunning = false;
        this._doctorOpen = false;
        this._doctorAuto = localStorage.getItem('doc-organizer-doctor-auto') !== 'false';
        this._doctorStats = { scanned: 0, total: 0, healthy: 0, repairedMd: 0, mintedCodes: 0, migrated: 0, hoardSynced: 0, errors: 0, currentFile: '' };
        this._doctorLog = [];
        this._doctorKnownCodes = new Set();
        this._doctorAbort = false;
        this._doctorAutoTimer = null;
        this._previewTab = 'doc';
        this._lastUsedCategory = '';
        this._lastUsedSubCategory = '';
        this._lastUsedThirdLevel = '';
        this._lastUsedFourthLevel = '';
        this._status = '';
        this._processing = false;
        this._progress = 0;
        this._sets = [];
        this._brainLog = [];
        this._brainLogOpen = false;
        this._brainSuggestions = {};
        this._setName = '';
        this._setType = 'generic';
        this._splitViewPdfMode = 'auto';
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
        this._draftSeries = [];
        this._seriesPick = {};
        this._conflicts = {};
        this._searchQuery = '';
        this._fuzzysort = new Fuzzysort();
        this._hoardHandle = null;
        this._hoardAutoMint = true;
        this._hoardDb = null;
        this._hoardEntities = [];
        this._scanNeedsPermission = false;
        this._destNeedsPermission = false;
        this._hoardNeedsPermission = false;
        const isMobileDevice = (typeof window !== 'undefined') && (window.innerWidth <= 650 || ('ontouchstart' in window && window.innerWidth <= 900));
        this._splitZoomMode = 'width'; // Preselect width mode
        this._splitZoomScale = 1.0;
        this._splitExpanded = false;
        this._isDemoMode = false;
        this._settingsDrawerOpen = undefined;
        this._activeSettingsSection = null;
        this._touchDistance = 0;
        this._lastDocTouchTime = 0;
        this._keyboardOpen = false;
        this._mobileInputFocused = false;
        this._mobileComboOpen = false;
        this._rememberFolders = (typeof localStorage !== 'undefined') ? localStorage.getItem('doc-organizer-remember-folders') !== 'false' : true;
        this._loadedSavedDocs = {};
        this._archiveDocs = [];
        this._archiveDirs = [];
        this._archiveExpandedDirs = new Set();
        this._archivePaneFolder = ['', ''];
        this._archiveSplit = false;
        this._archiveSelected = new Set();
        this._archiveThumbUrls = {};
        this._archiveThumbSize = 150;
        this._archiveModalDoc = null;
        this._archiveIdx = 0;
        this._archiveFilter = '';
        this._archiveCatFilter = '';
        this._archivePreview = null;
        this._archiveForm = null;
        this._archiveSeriesKey = '';
        this._archiveBatchSeriesKey = '';
        this._archiveBusy = false;
        this._archiveThumbWarming = false;
        this._visualViewportH = 0;
        this._visualViewportTop = 0;
        this._baseViewportHeight = (typeof window !== 'undefined') ? (window.visualViewport?.height || window.innerHeight || 0) : 0;
        this._focusedFieldTarget = null;
        this._activeComboEl = null;
        loadHistory()
            .then(list => {
                this._seriesHistory = list;
                this._mergeKnownParties(list.flatMap(s => [s?.who, s?.toWhom]));
                this._mergeKnownTags(list.flatMap(s => Array.isArray(s?.tags) ? s.tags : []));
            })
            .catch(err => console.warn('Could not load series history', err));

        // Lazy Image Thumb Worker Pool (spawned on demand) + Bounded PDF Worker Queue
        this._workerPoolSize = 2;
        this._workerPool = new Array(this._workerPoolSize).fill(null);
        this._workerStates = new Array(this._workerPoolSize).fill(false); // false = idle
        this._taskQueue = [];

        const hw = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
        this._pdfWorkerPoolSize = Math.min(2, Math.max(1, Math.floor(hw / 2)));
        this._pdfWorkerPool = null;
        this._pdfWorkerBusy = new Array(this._pdfWorkerPoolSize).fill(false);
        this._pdfTaskQueue = [];
        this._pdfInFlight = new Map();
        this._queueGen = {};
        this._memThumbCache = new Map();
        this._archiveDirHandles = new Map();
        this._archiveScannedDirs = new Set();
        this._pendingTasks = new Map();
        this._taskTimers = new Map();

        // Background PDF build worker & serialized filing queue
        this._pdfBuildWorker = null;
        this._pdfBuildPending = new Map();
        this._pdfBuildSeq = 0;
        this._filingQueue = [];
        this._filingActive = false;
        this._filingQueueCount = 0;

        // Memoization & I/O coalescing caches
        this._sourcesCache = null;
        this._seriesOptionsCache = null;
        this._origPartsCache = new Map();
        this._sourceTextCache = { filesRef: null, map: new Map() };
        this._usedCodesCache = null;
        this._hoardFlushTimer = null;
        this._hoardFlushDirty = false;
        this._pendingDoctorStamps = new Map();
        this._doctorStampTimer = null;
        this._jsonSaveInFlight = false;
        this._jsonSaveDirty = false;
        this._masterTreeHydrated = false;
        this._loadedJsonHandles = new WeakSet();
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
        this._onResize = () => {
            if (!this._keyboardOpen) {
                this._baseViewportHeight = Math.max(this._baseViewportHeight || 0, window.innerHeight || 0);
            }
            this.requestUpdate();
        };
        window.addEventListener('resize', this._onResize);

        if (typeof window !== 'undefined' && window.visualViewport) {
            this._onVisualViewportChange = () => {
                const vv = window.visualViewport;
                if (!this._baseViewportHeight || vv.height >= this._baseViewportHeight) {
                    this._baseViewportHeight = Math.max(this._baseViewportHeight || 0, vv.height, window.innerHeight || 0);
                }
                const wasKeyboardOpen = this._keyboardOpen;
                const shrunk = this._isMobileContext && (vv.height < this._baseViewportHeight - 120);
                this._keyboardOpen = shrunk;
                this._visualViewportH = shrunk ? Math.round(vv.height) : 0;
                this._visualViewportTop = shrunk ? Math.round(vv.offsetTop || 0) : 0;
                if (wasKeyboardOpen && !shrunk && !this._mobileComboOpen) {
                    // Keyboard was dismissed (e.g. Android Back button without input blur) -> restore bottom bar
                    this._mobileInputFocused = false;
                    this._focusedFieldTarget?.blur?.();
                    this._focusedFieldTarget = null;
                }
                if (shrunk && this._focusedFieldTarget) {
                    this._scrollFocusedFieldIntoView(this._focusedFieldTarget, 'auto');
                }
                if (this._mobileComboOpen) {
                    this._syncOpenComboPaneRect();
                }
            };
            window.visualViewport.addEventListener('resize', this._onVisualViewportChange);
            window.visualViewport.addEventListener('scroll', this._onVisualViewportChange);
        }

        this._onComboOpen = (e) => {
            if (!this._isMobileContext || this._viewMode !== 'split') return;
            const combo = e.detail?.combo || e.target;
            const path = e.composedPath ? e.composedPath() : [];
            const inOrganize = path.some(node => node?.classList?.contains('organize-scroll-body'));
            if (!inOrganize) return;
            clearTimeout(this._focusBlurTimer);
            this._activeComboEl = combo;
            this._mobileComboOpen = true;
            this.updateComplete.then(() => this._syncOpenComboPaneRect());
        };
        this._onComboClose = (e) => {
            const combo = e.detail?.combo || e.target;
            if (combo && 'paneRect' in combo) combo.paneRect = null;
            if (this._activeComboEl && 'paneRect' in this._activeComboEl) this._activeComboEl.paneRect = null;
            this._activeComboEl = null;
            this._mobileComboOpen = false;
            this._mobileInputFocused = false;
            this._keyboardOpen = false;
        };
        this.shadowRoot.addEventListener('combo-open', this._onComboOpen);
        this.shadowRoot.addEventListener('combo-close', this._onComboClose);

        this._onShadowFocusIn = (e) => {
            if (!this._isMobileContext || this._viewMode !== 'split') return;
            const path = e.composedPath ? e.composedPath() : [e.target];
            const target = path[0];
            if (!target || !target.matches) return;
            const isEditable = target.matches('input:not([readonly]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea');
            const inOrganize = path.some(node => node?.classList?.contains('organize-scroll-body'));
            if (isEditable && inOrganize) {
                clearTimeout(this._focusBlurTimer);
                this._mobileInputFocused = true;
                this._focusedFieldTarget = target;
                this._scrollFocusedFieldIntoView(target, 'auto');
            }
        };
        this._onShadowFocusOut = () => {
            clearTimeout(this._focusBlurTimer);
            this._focusBlurTimer = setTimeout(() => {
                const active = this.shadowRoot?.activeElement;
                const stillEditable = active?.matches?.('input:not([readonly]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea')
                    && active.closest?.('.organize-scroll-body');
                if (!stillEditable) {
                    this._mobileInputFocused = false;
                    this._focusedFieldTarget = null;
                }
            }, 90);
        };
        this.shadowRoot.addEventListener('focusin', this._onShadowFocusIn);
        this.shadowRoot.addEventListener('focusout', this._onShadowFocusOut);

        this._onWindowError = (e) => {
            const msg = e?.error?.message || e?.message || 'Unexpected runtime error';
            this._reportError('Runtime error', msg);
        };
        this._onUnhandledRejection = (e) => {
            const reason = e?.reason;
            if (reason?.name === 'AbortError') return;
            const msg = reason?.message || String(reason || 'Unhandled promise rejection');
            this._reportError('Async error', msg);
        };
        window.addEventListener('error', this._onWindowError);
        window.addEventListener('unhandledrejection', this._onUnhandledRejection);
        this._onBeforeUnload = (e) => {
            if (this._filingQueueCount > 0) {
                e.preventDefault();
                e.returnValue = '';
            }
        };
        window.addEventListener('beforeunload', this._onBeforeUnload);
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        if (this._onKeyDown) window.removeEventListener('keydown', this._onKeyDown);
        if (this._onResize) window.removeEventListener('resize', this._onResize);
        if (this._onVisualViewportChange && typeof window !== 'undefined' && window.visualViewport) {
            window.visualViewport.removeEventListener('resize', this._onVisualViewportChange);
            window.visualViewport.removeEventListener('scroll', this._onVisualViewportChange);
        }
        if (this._onComboOpen) this.shadowRoot?.removeEventListener('combo-open', this._onComboOpen);
        if (this._onComboClose) this.shadowRoot?.removeEventListener('combo-close', this._onComboClose);
        if (this._onShadowFocusIn) this.shadowRoot?.removeEventListener('focusin', this._onShadowFocusIn);
        if (this._onShadowFocusOut) this.shadowRoot?.removeEventListener('focusout', this._onShadowFocusOut);
        if (this._onWindowError) window.removeEventListener('error', this._onWindowError);
        if (this._onUnhandledRejection) window.removeEventListener('unhandledrejection', this._onUnhandledRejection);
        if (this._onBeforeUnload) window.removeEventListener('beforeunload', this._onBeforeUnload);
        clearTimeout(this._focusBlurTimer);
        this._stopArchiveDoctor();
        for (const w of (this._workerPool || [])) {
            try { w?.terminate?.(); } catch {}
        }
        try { this._pdfBuildWorker?.terminate?.(); } catch {}
    }

    _reportError(context, err) {
        const msg = err?.message || String(err || 'Unknown error');
        console.error(`[${context}]`, err);
        this._status = `${context}: ${msg}`;
        showToast(`❌ ${context}`, msg, { type: 'error', duration: 10000 });
    }

    get _isMobileKeyboardOpen() {
        return Boolean(this._isMobileContext && this._viewMode === 'split' && (this._keyboardOpen || this._mobileInputFocused || this._mobileComboOpen));
    }

    _syncOpenComboPaneRect() {
        if (!this._activeComboEl || !this._mobileComboOpen) return;
        const sync = () => {
            if (!this._activeComboEl || !this._mobileComboOpen) return;
            const pane = this.shadowRoot?.querySelector('.organize-scroll-body');
            if (!pane) return;
            const r = pane.getBoundingClientRect();
            this._activeComboEl.paneRect = {
                top: Math.round(r.top),
                left: Math.round(r.left),
                width: Math.round(r.width),
                height: Math.round(r.height),
            };
        };
        requestAnimationFrame(sync);
        setTimeout(sync, 60);
    }

    _scrollFocusedFieldIntoView(target, behavior = 'auto') {
        if (!target) return;
        const doScroll = () => {
            if (!target.isConnected) return;
            const row = target.closest('.field, .folder-row, .series-row') || target;
            row.scrollIntoView({block: 'center', behavior});
        };
        requestAnimationFrame(doScroll);
        setTimeout(doScroll, 80);
    }

    updated(changed) {
        super.updated?.(changed);
        const kbOpen = this._isMobileKeyboardOpen;
        const comboOpen = Boolean(this._isMobileContext && this._viewMode === 'split' && this._mobileComboOpen);
        this.toggleAttribute('keyboard-open', kbOpen);
        this.toggleAttribute('combo-open', comboOpen);
        if (kbOpen) {
            const vvH = this._visualViewportH || Math.round(window.visualViewport?.height || window.innerHeight || 0);
            const vvTop = this._visualViewportTop || Math.round(window.visualViewport?.offsetTop || 0);
            if (vvH > 0) {
                this.style.position = 'fixed';
                this.style.top = `${vvTop}px`;
                this.style.left = '0';
                this.style.right = '0';
                this.style.height = `${vvH}px`;
                this.style.maxHeight = `${vvH}px`;
            }
            if (this._mobileComboOpen) {
                this._syncOpenComboPaneRect();
            }
        } else {
            this.style.position = '';
            this.style.top = '';
            this.style.left = '';
            this.style.right = '';
            this.style.height = '';
            this.style.maxHeight = '';
        }
    }

    async _restoreBrainSelection() {
        try {
            const saved = await getSavedModelId();
            if (!saved || this._brainModelId) return;
            const preset = Object.values(MODEL_PRESETS).find(p => p.id === saved);
            this._brainModelId = saved;
            this._brainVisual = Boolean(preset?.visual);
            this._hasLocalBrain = await hasLocalModel(saved).catch(() => false);
        } catch (err) {
            console.warn('Could not restore brain model selection:', err);
        }
    }

    _onBrainModelChange(e) {
        this._brainModelId = e.detail.modelId;
        this._brainVisual = e.detail.visual;
        this._hasLocalBrain = e.detail.hasLocal;
    }

    async _onLoadModel(e) {
        const modelId = e.detail?.modelId || this._brainModelId;
        if (!modelId) return;
        this._brainModelId = modelId;
        this._brainBusy = true;
        this._status = 'Initializing brain...';
        try {
            await brain('Warm up', modelId, {});
            this._status = 'Brain ready';
        } catch (err) {
            this._status = `Brain error: ${err.message}`;
        } finally {
            this._brainBusy = false;
        }
    }

    get _isMobileContext() {
        if (typeof window === 'undefined') return false;
        const uaMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        const smallScreen = window.innerWidth <= 900 || (window.matchMedia && window.matchMedia('(max-width: 900px)').matches);
        return uaMobile || smallScreen;
    }

    get _usePdfIframe() {
        if (this._splitViewPdfMode === 'iframe') return true;
        if (this._splitViewPdfMode === 'image') return false;
        return !this._isMobileContext;
    }

    /* ─────────── computed: group files by source ─────────── */

    get _sources() {
        const q = (this._searchQuery || '').trim();
        let filedSig = '';
        if (this._organize) {
            for (const k in this._organize) {
                if (this._organize[k]?.filed) filedSig += k + '\0';
            }
        }
        if (
            this._sourcesCache
            && this._sourcesCache.files === this._files
            && this._sourcesCache.q === q
            && this._sourcesCache.filedSig === filedSig
            && (!q || this._sourcesCache.organize === this._organize)
        ) {
            return this._sourcesCache.result;
        }

        const map = new Map();
        this._files.forEach((f, index) => {
            const key = baseName(f.source || f.name);
            if (!map.has(key)) map.set(key, {name: key, pages: []});
            map.get(key).pages.push({index, ...f});
        });
        
        // Sort pages within each group: PDF/Images first, then maintain internal order
        for (const src of map.values()) {
            if (src.pages.length > 1) {
                src.pages.sort((a, b) => {
                    const aIsVisual = isImage(a.source || a.name) || isPdf(a.source || a.name);
                    const bIsVisual = isImage(b.source || b.name) || isPdf(b.source || b.name);
                    if (aIsVisual && !bIsVisual) return -1;
                    if (!aIsVisual && bIsVisual) return 1;
                    const nameComp = (a.source || a.name).localeCompare(b.source || b.name);
                    if (nameComp !== 0) return nameComp;
                    return (a.pageNum || 0) - (b.pageNum || 0);
                });
            }
        }

        // Sort overall grid: Unfiled first, then Filed.
        const allSources = [...map.values()].sort((a, b) => {
            const filedA = !!this._organize[a.name]?.filed;
            const filedB = !!this._organize[b.name]?.filed;
            if (filedA !== filedB) return filedA ? 1 : -1;
            return a.name.localeCompare(b.name);
        });

        let result = allSources;
        if (q) {
            const preparedTargets = allSources.map(src => {
                const o = this._organize[src.name] || {};
                const ocr = this._collectSourceText(src, 600);
                return {
                    src,
                    name: src.name,
                    who: o.who || '',
                    what: o.what || o.title || '',
                    category: o.category || '',
                    subCategory: o.subCategory || '',
                    ids: o.ids || '',
                    ocr,
                };
            });

            const fuzzy = this._fuzzysort.go(q, preparedTargets, {
                keys: ['name', 'who', 'what', 'ids', 'category', 'subCategory', 'ocr'],
                threshold: -10000,
            });

            if (fuzzy.length > 0) {
                result = fuzzy.map(r => r.obj.src);
            } else {
                const low = q.toLowerCase();
                result = allSources.filter(src => {
                    const o = this._organize[src.name] || {};
                    const text = `${src.name} ${o.who || ''} ${o.what || ''} ${o.ids || ''} ${o.category || ''} ${o.subCategory || ''}`.toLowerCase();
                    return text.includes(low);
                });
            }
        }

        this._sourcesCache = {
            files: this._files,
            q,
            filedSig,
            organize: this._organize,
            result,
        };
        return result;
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

    async _ensureHandleReadWrite(handle) {
        if (!handle || typeof handle.queryPermission !== 'function') return false;
        try {
            let perm = await handle.queryPermission({mode: 'readwrite'});
            if (perm === 'granted') return true;
            if (perm === 'prompt' && this._rememberFolders) {
                try {
                    perm = await handle.requestPermission({mode: 'readwrite'});
                } catch {}
            }
            return perm === 'granted';
        } catch {
            return false;
        }
    }

    async _toggleRememberFolders(enabled) {
        this._rememberFolders = Boolean(enabled);
        try {
            localStorage.setItem('doc-organizer-remember-folders', this._rememberFolders ? 'true' : 'false');
        } catch {}
        if (!this._rememberFolders) {
            try {
                await setConfig('scan-folder-handle', null);
                await setConfig('dest-folder-handle', null);
            } catch {}
        } else {
            try {
                if (this._folderHandle) {
                    await setConfig('scan-folder-handle', this._folderHandle);
                    await FolderStore.setHandle(this._folderHandle, 'doc-organizer-scan-folder');
                }
                if (this._destFolderHandle) {
                    await setConfig('dest-folder-handle', this._destFolderHandle);
                    await FolderStore.setHandle(this._destFolderHandle, 'doc-organizer-master-folder');
                    await FolderStore.setHandle(this._destFolderHandle, 'hoard-docs-root');
                }
            } catch {}
        }
    }

    get _bothFoldersReady() {
        return Boolean(
            this._folderHandle && !this._scanNeedsPermission
            && this._destFolderHandle && !this._destNeedsPermission
        );
    }

    async _initializeWorkspaceIfReady() {
        if (this._isDemoMode) return true;
        if (!this._bothFoldersReady) {
            if (!this._folderHandle && !this._destFolderHandle) {
                this._status = 'Select Scan and Archive (Master) folders to start';
            } else if (!this._destFolderHandle) {
                this._status = 'Select Archive (Master) folder to start';
            } else if (this._destNeedsPermission) {
                this._status = `Grant access to Archive folder (${this._destFolderHandle.name}) to start`;
            } else if (!this._folderHandle) {
                this._status = 'Select Scan folder to start';
            } else if (this._scanNeedsPermission) {
                this._status = `Grant access to Scan folder (${this._folderHandle.name}) to start`;
            }
            this.requestUpdate();
            return false;
        }
        // 1. Hydrate folder tree, series, parties, tags & saved docs from doc-organizer.json (1 fast file read)
        this._masterTreeHydrated = false;
        await this._loadDocOrganizerJson(this._destFolderHandle, { force: true });
        if (this._folderHandle && this._folderHandle !== this._destFolderHandle) {
            await this._loadDocOrganizerJson(this._folderHandle, { force: true });
        }
        // 2. Only scan level-1 categories if no cached folder tree existed yet (0 full 4-level walks on startup!)
        if (!this._masterTreeHydrated) {
            await this._scanMasterStructure(this._destFolderHandle, { shallow: true, skipJson: true });
        }
        if (this._seriesHistory?.length) {
            this._mergeKnownParties(this._seriesHistory.flatMap(s => [s?.who, s?.toWhom]));
        }
        this._conflicts = {};
        // 3. List Scan Inbox ONCE without re-scanning Master Archive
        await this._scanFolder(this._folderHandle, { skipMasterScan: true });
        const activeSrc = this._sources?.[this._activeSourceIdx];
        if (activeSrc?.name) this._scheduleConflictCheck(activeSrc.name);
        if (!this._hoardHandle || !this._hoardNeedsPermission) {
            this._settingsDrawerOpen = false;
        }
        this._scheduleBackgroundDoctor();
        this.requestUpdate();
        return true;
    }

    async _loadFolderHandle() {
        this._restoreBrainSelection();
        if (!this._rememberFolders) return;

        // Restore Master, Scan, and Hoard handles + permissions in parallel
        await Promise.all([
            (async () => {
                try {
                    const destHandle = await getConfig('dest-folder-handle')
                        || await FolderStore.getHandle('doc-organizer-master-folder')
                        || await FolderStore.getHandle('hoard-docs-root');
                    if (destHandle) {
                        this._destFolderHandle = destHandle;
                        const granted = await this._ensureHandleReadWrite(destHandle);
                        this._destNeedsPermission = !granted;
                    }
                } catch (err) {
                    console.warn('Failed to load saved master folder:', err);
                    this._destFolderHandle = null;
                }
            })(),
            (async () => {
                try {
                    const handle = await getConfig('scan-folder-handle') || await FolderStore.getHandle('doc-organizer-scan-folder');
                    if (handle) {
                        this._folderHandle = handle;
                        const granted = await this._ensureHandleReadWrite(handle);
                        this._scanNeedsPermission = !granted;
                    }
                } catch (err) {
                    console.warn('Failed to load saved scan folder:', err);
                    this._folderHandle = null;
                }
            })(),
            (async () => {
                try {
                    const hoardHandle = await FolderStore.getHandle();
                    if (hoardHandle) {
                        this._hoardHandle = hoardHandle;
                        const granted = await this._ensureHandleReadWrite(hoardHandle);
                        if (granted) {
                            this._hoardNeedsPermission = false;
                            // Load Hoard SQLite/entities in background so it never blocks first document render
                            this._loadHoardEntities().catch(err => console.warn('Background Hoard load failed:', err));
                        } else {
                            this._hoardNeedsPermission = true;
                        }
                    }
                } catch (err) {
                    console.warn('Failed to load shared Hoard store:', err);
                }
            })(),
        ]);

        // Only initialize workspace once BOTH Scan and Archive folders are present & granted
        await this._initializeWorkspaceIfReady();

        // If browser blocked requestPermission without a user gesture, auto-request on first tap/click
        if ((this._scanNeedsPermission || this._destNeedsPermission || this._hoardNeedsPermission) && typeof document !== 'undefined') {
            const onFirstGesture = () => {
                document.removeEventListener('pointerdown', onFirstGesture, true);
                if (this._rememberFolders && (this._scanNeedsPermission || this._destNeedsPermission || this._hoardNeedsPermission)) {
                    this._grantAllSavedFolders();
                }
            };
            document.addEventListener('pointerdown', onFirstGesture, true);
        }
    }

    async _grantAllSavedFolders() {
        if (this._destFolderHandle && this._destNeedsPermission) {
            try {
                if ((await this._destFolderHandle.requestPermission({mode: 'readwrite'})) === 'granted') {
                    this._destNeedsPermission = false;
                }
            } catch (e) { console.warn('Master permission request failed', e); }
        }
        if (this._folderHandle && this._scanNeedsPermission) {
            try {
                if ((await this._folderHandle.requestPermission({mode: 'readwrite'})) === 'granted') {
                    this._scanNeedsPermission = false;
                }
            } catch (e) { console.warn('Scan permission request failed', e); }
        }
        if (this._hoardHandle && this._hoardNeedsPermission) {
            try {
                if ((await this._hoardHandle.requestPermission({mode: 'readwrite'})) === 'granted') {
                    this._hoardNeedsPermission = false;
                    this._loadHoardEntities().catch(err => console.warn('Background Hoard load failed:', err));
                }
            } catch (e) { console.warn('Hoard permission request failed', e); }
        }
        await this._initializeWorkspaceIfReady();
    }

    /* ─────────── Shared Hoard Store (Trays #SCN, #TDO, Binders & Document #IDs) ─────────── */

    get _hoardUsedCodes() {
        return new Set(this._hoardEntities.map(e => e.code).filter(Boolean));
    }

    get _hoardBinders() {
        return this._hoardEntities.filter(e => e.kind === 'doc-folder');
    }

    get _hoardTodoCount() {
        return this._hoardEntities.filter(e => e.parentCode === 'TDO').length;
    }

    _findHoardByCode(code) {
        const norm = normalizeHoardCode(code);
        if (!norm) return null;
        return this._hoardEntities.find(e => normalizeHoardCode(e.code) === norm) || null;
    }

    async _openHoardFolder({forcePicker = false} = {}) {
        try {
            if (this._hoardHandle && !forcePicker) {
                const perm = await this._hoardHandle.requestPermission({mode: 'readwrite'});
                if (perm === 'granted') {
                    this._hoardNeedsPermission = false;
                    await this._loadHoardEntities();
                    this._status = `📦 Connected to Hoard store: ${this._hoardHandle.name} (${this._hoardEntities.length} items, ${this._hoardTodoCount} in #TDO To-Sort Tray)`;
                    return;
                }
            }
            const handle = await window.showDirectoryPicker({mode: 'readwrite'});
            this._hoardHandle = handle;
            this._hoardNeedsPermission = false;
            await FolderStore.setHandle(handle);
            await this._loadHoardEntities();
            this._status = `📦 Connected Hoard store: ${handle.name} (${this._hoardEntities.length} items)`;
        } catch (e) {
            if (e.name !== 'AbortError') this._status = `Hoard folder error: ${e.message}`;
        }
    }

    async _loadHoardEntities() {
        if (!this._hoardHandle) return;
        const entities = [];
        try {
            this._hoardDb = await HoardDb.open(this._hoardHandle);
            const dbEntities = this._hoardDb.getAllEntities();
            for (const item of dbEntities) {
                if (item.code) item.code = normalizeHoardCode(item.code);
                entities.push(item);
            }
        } catch (dbErr) {
            console.warn('Hoard SQLite open failed, falling back to JSON scan:', dbErr);
            try {
                for await (const [name, handle] of this._hoardHandle.entries()) {
                    if (handle.kind !== 'file' || !name.endsWith('.json') || name.startsWith('_')) continue;
                    try {
                        const data = JSON.parse(await (await handle.getFile()).text());
                        data.filename = name;
                        if (data.code) data.code = normalizeHoardCode(data.code);
                        entities.push(data);
                    } catch {}
                }
            } catch (err) {
                console.warn('Error scanning Hoard store:', err);
            }
        }
        this._hoardEntities = entities;
        const hoardTags = [];
        for (const ent of entities) {
            if (!Array.isArray(ent?.tags)) continue;
            for (const t of ent.tags) {
                const clean = normalizeTag(t);
                if (clean && !HOARD_INTERNAL_TAGS.has(clean.toLowerCase())) hoardTags.push(clean);
            }
        }
        this._mergeKnownTags(hoardTags);
    }

    _scheduleHoardFlush(delayMs = 2000) {
        if (!this._hoardHandle) return;
        this._hoardFlushDirty = true;
        clearTimeout(this._hoardFlushTimer);
        this._hoardFlushTimer = setTimeout(() => {
            this._flushHoardIfDirty();
        }, delayMs);
    }

    async _flushHoardIfDirty() {
        if (!this._hoardFlushDirty || !this._hoardHandle) return;
        clearTimeout(this._hoardFlushTimer);
        this._hoardFlushDirty = false;
        await this._writeHoardIndexManifest();
    }

    async _writeHoardIndexManifest() {
        if (!this._hoardHandle) return;
        try {
            if (this._hoardDb) {
                await this._hoardDb.flushToDisk();
                return;
            }
            const summary = this._hoardEntities.map(e => ({
                code: e.code,
                filename: e.filename,
                name: e.name,
                kind: e.kind,
                parentCode: e.parentCode || '',
                homeCode: e.homeCode || '',
                status: e.status || 'ready',
                lockable: Boolean(e.lockable),
                docFormat: e.docFormat || '',
                scanFile: e.scanFile || '',
                controlsCodes: e.controlsCodes || [],
                sets: e.sets || [],
                tags: e.tags || [],
                contentsText: e.contentsText || '',
            }));
            const handle = await this._hoardHandle.getFileHandle('_index.json', {create: true});
            const writable = await handle.createWritable();
            await writable.write(JSON.stringify({updatedAt: new Date().toISOString(), count: summary.length, items: summary}, null, 2));
            await writable.close();
        } catch (err) {
            console.warn('Could not update Hoard index / SQLite:', err);
        }
    }

    async _persistHoardEntity(entity, {skipIndex = false} = {}) {
        if (!this._hoardHandle) return false;
        const perm = await this._hoardHandle.queryPermission({mode: 'readwrite'});
        if (perm !== 'granted' && (await this._hoardHandle.requestPermission({mode: 'readwrite'})) !== 'granted') {
            this._status = 'Grant permission to Hoard folder first';
            return false;
        }
        entity.code = normalizeHoardCode(entity.code) || generateHoardCode(this._hoardUsedCodes);
        entity.filename = entity.filename || entity.code;

        if (this._hoardDb) {
            try {
                await this._hoardDb.upsertEntity(entity, { skipFlush: skipIndex });
                const idx = this._hoardEntities.findIndex(x => x.code === entity.code);
                if (idx >= 0) {
                    const next = [...this._hoardEntities];
                    next[idx] = entity;
                    this._hoardEntities = next;
                } else {
                    this._hoardEntities = [...this._hoardEntities, entity];
                }
                return true;
            } catch (err) {
                console.warn('Hoard SQLite upsert error:', err);
            }
        }

        const filename = entity.filename.endsWith('.json') ? entity.filename : `${entity.code.toLowerCase()}-${generateFilename(entity.name || 'doc', 'json')}`;
        const handle = await this._hoardHandle.getFileHandle(filename, {create: true});
        const writable = await handle.createWritable();
        await writable.write(JSON.stringify({...entity, filename: undefined}, null, 2));
        await writable.close();
        entity.filename = filename;

        const idx = this._hoardEntities.findIndex(x => x.code === entity.code);
        if (idx >= 0) {
            const next = [...this._hoardEntities];
            next[idx] = entity;
            this._hoardEntities = next;
        } else {
            this._hoardEntities = [...this._hoardEntities, entity];
        }
        if (!skipIndex) await this._writeHoardIndexManifest();
        return true;
    }

    /** Ensure #SCN (Scan Inbox Tray) and #TDO (Scanned — To-Sort Physical Tray) exist in Hoard */
    async _ensureHoardTrays() {
        if (!this._hoardHandle) return {};
        let scn = this._findHoardByCode('SCN');
        if (!scn) {
            scn = {
                code: 'SCN',
                name: '1. Scan Inbox Tray (To Be Scanned)',
                kind: 'doc-tray',
                category: 'standard',
                parentCode: '',
                homeCode: '',
                status: 'ready',
                rating: 5,
                avatar: '📥',
                sets: ['Documents & Archive'],
                tags: ['inbox', 'scan-tray', 'paper'],
                notes: 'Raw physical documents waiting to be scanned.',
                stats: {complexity: 10, volatility: 20, stability: 95, performance: 95, efficiency: 95},
            };
            await this._persistHoardEntity(scn, {skipIndex: true});
        }
        let tdo = this._findHoardByCode('TDO');
        if (!tdo) {
            tdo = {
                code: 'TDO',
                name: '2. Scanned — To-Sort Physical Tray',
                kind: 'doc-tray',
                category: 'flagship',
                parentCode: '',
                homeCode: '',
                status: 'in_use',
                rating: 5,
                avatar: '📤',
                sets: ['Documents & Archive'],
                tags: ['todo-tray', 'scanned-today', 'sort-next-week', 'paper'],
                notes: 'Physical papers scanned today, waiting in Todo tray until organized next week and sorted into their Home Binder.',
                stats: {complexity: 15, volatility: 30, stability: 95, performance: 95, efficiency: 95},
            };
            await this._persistHoardEntity(tdo, {skipIndex: true});
        }
        return {scn, tdo};
    }

    /** Find or create a Hoard `doc-folder` binder matching the document's category (e.g. `01_Finanzamt_Tax` -> `#TXF`) */
    async _resolveOrCreateHoardBinder(categoryName) {
        const cleanCat = (categoryName || '').trim();
        if (!cleanCat) {
            const firstBinder = this._hoardBinders[0];
            if (firstBinder) return firstBinder;
        } else {
            const low = cleanCat.toLowerCase();
            const prefix = (cleanCat.match(/^(\d{2})_/) || [])[1];
            for (const b of this._hoardBinders) {
                const bName = (b.name || '').toLowerCase();
                if (bName.includes(low) || (prefix && bName.includes(prefix)) || (b.tags || []).some(t => low.includes(t.toLowerCase()))) {
                    return b;
                }
            }
        }
        if (!this._hoardHandle) return null;
        const used = this._hoardUsedCodes;
        const code = (!used.has('TXF') && (!cleanCat || cleanCat.startsWith('01')))
            ? 'TXF'
            : generateHoardCode(used);
        const binder = {
            code,
            name: cleanCat ? `Binder — ${cleanCat.replace(/_/g, ' ')}` : 'Binder 01 — Documents & Archive',
            kind: 'doc-folder',
            category: 'flagship',
            parentCode: '',
            homeCode: '',
            status: 'ready',
            rating: 5,
            avatar: '🗂️',
            sets: ['Documents & Archive'],
            tags: ['binder', 'archive', ...(cleanCat ? [cleanCat.toLowerCase()] : [])],
            notes: `Physical binder/folder corresponding to Doc-Organizer category "${cleanCat || 'Root'}".`,
            hasPhysical: code === 'TXF',
            physicalBinderCode: code === 'TXF' ? 'TXF' : '',
            stats: {complexity: 15, volatility: 5, stability: 98, performance: 95, efficiency: 95},
        };
        await this._persistHoardEntity(binder, {skipIndex: true});
        return binder;
    }

    _buildHoardDocTitle(srcName, o) {
        const parts = [
            o?.date || '',
            o?.what || o?.title || '',
            o?.who || '',
        ].filter(Boolean);
        return parts.length ? parts.join(' — ') : srcName;
    }

    /**
     * Mint or sync a Hoard `doc` entity for a Doc-Organizer source:
     * - Assigns a 3-char Hoard `#CODE` into `o.ids` (so the filed PDF filename includes `[CODE]` and front-matter has `ids: "CODE"`).
     * - Supports `'both'` (Paper + Digital Scan), `'digital-only'` (Scan Only, e.g. whiteboard), `'physical-only'` (Paper Only).
     * - Places physical paper into `#TDO` (2. Scanned — To-Sort Physical Tray) during "Scan Today" workflow,
     *   or moves it into its permanent `doc-folder` Binder when marked sorted.
     */
    _allUsedDocCodes() {
        const hoardLen = this._hoardEntities?.length || 0;
        const docKnownLen = this._doctorKnownCodes?.size || 0;
        if (
            this._usedCodesCache
            && this._usedCodesCache.hoardRef === this._hoardEntities
            && this._usedCodesCache.hoardLen === hoardLen
            && this._usedCodesCache.docKnownLen === docKnownLen
            && this._usedCodesCache.organizeRef === this._organize
        ) {
            return this._usedCodesCache.set;
        }
        const used = new Set(this._hoardUsedCodes);
        for (const c of (this._doctorKnownCodes || [])) used.add(c);
        for (const org of Object.values(this._organize || {})) {
            const c = extractHoardCodeFromIds(org?.ids);
            if (c) used.add(c);
        }
        this._usedCodesCache = {
            hoardRef: this._hoardEntities,
            hoardLen,
            docKnownLen,
            organizeRef: this._organize,
            set: used,
        };
        return used;
    }

    _stampDoctorCacheEntry(relPath, { size, lastModified, code }) {
        if (!relPath || !code) return;
        this._doctorKnownCodes?.add(code);
        this._usedCodesCache?.set?.add(code);
        this._pendingDoctorStamps ??= new Map();
        this._pendingDoctorStamps.set(relPath, {
            size: size || 0,
            lastModified: lastModified || Date.now(),
            code,
            schemaVersion: DOC_MD_SCHEMA_VERSION,
            checkedAt: new Date().toISOString(),
        });
        clearTimeout(this._doctorStampTimer);
        this._doctorStampTimer = setTimeout(() => {
            this._flushDoctorStamps();
        }, 3000);
    }

    async _flushDoctorStamps() {
        if (!this._pendingDoctorStamps?.size || !this._destFolderHandle || this._destNeedsPermission) return;
        clearTimeout(this._doctorStampTimer);
        const batch = new Map(this._pendingDoctorStamps);
        this._pendingDoctorStamps.clear();
        try {
            const cache = await this._loadDoctorCache(this._destFolderHandle);
            for (const [relPath, entry] of batch) {
                cache.files[relPath] = entry;
            }
            await this._saveDoctorCache(this._destFolderHandle, cache);
        } catch (err) {
            console.warn('Could not flush doctor cache stamps:', err);
        }
    }

    async _mintOrSyncDocCode(srcName) {
        const isRework = srcName === '__archive_rework__';
        const o = isRework ? (this._archiveForm || {}) : (this._organize[srcName] || {});
        let code = extractHoardCodeFromIds(o.ids);
        if (!code) {
            code = generateHoardCode(this._allUsedDocCodes());
            this._doctorKnownCodes?.add(code);
            const nextIds = o.ids ? `${code} ${o.ids}`.trim() : code;
            this._updateOrganize(srcName, {ids: nextIds});
        }
        if (this._hoardHandle && !this._hoardNeedsPermission) {
            await this._syncDocToHoard(srcName, {stage: 'scanned-todo', format: 'both'});
        } else {
            this._status = `🏷️ Assigned unique code #${code} (connect Hoard in Settings to sync physical/virtual binder)`;
            this.requestUpdate();
        }
        return code;
    }

    async _syncDocToHoard(srcName, {stage = 'scanned-todo', format = '', targetBinderCode = '', finalScanFile = '', orgOverride = null} = {}) {
        if (!this._hoardHandle) {
            await this._openHoardFolder();
            if (!this._hoardHandle) return null;
        }
        const o = orgOverride || (srcName === '__archive_rework__' ? (this._archiveForm || {}) : (this._organize[srcName] || {}));
        await this._ensureHoardTrays();

        let code = extractHoardCodeFromIds(o.ids);
        let existing = code ? this._findHoardByCode(code) : null;
        if (!code) {
            code = generateHoardCode(this._allUsedDocCodes());
        }
        this._doctorKnownCodes?.add(code);
        const nextIds = o.ids
            ? (extractHoardCodeFromIds(o.ids) ? o.ids : `${code} ${o.ids}`.trim())
            : code;
        if (!orgOverride && nextIds !== o.ids) {
            this._updateOrganize(srcName, {ids: nextIds});
        }

        const binder = targetBinderCode
            ? (this._findHoardByCode(targetBinderCode) || await this._resolveOrCreateHoardBinder(o.category))
            : await this._resolveOrCreateHoardBinder(o.category);
        const homeCode = binder?.code || 'TXF';

        const docFormat = format || existing?.docFormat || o.hoardFormat || 'both';
        let parentCode = existing?.parentCode || 'TDO';
        let status = existing?.status || 'in_use';
        const tags = new Set(existing?.tags || []);
        if (o.category) tags.add(o.category.toLowerCase());
        for (const t of normalizeTagList(o.tags)) tags.add(t);

        if (docFormat === 'digital-only' || stage === 'digital-only') {
            parentCode = homeCode;
            status = 'ready';
            tags.delete('to-scan');
            tags.delete('pending-physical-sort');
            tags.add('scan-only');
        } else if (stage === 'scan-inbox') {
            parentCode = 'SCN';
            status = 'ready';
            tags.add('to-scan');
            tags.delete('pending-physical-sort');
        } else if (stage === 'sorted-binder') {
            parentCode = homeCode;
            status = 'ready';
            tags.delete('to-scan');
            tags.delete('pending-physical-sort');
            tags.add('filed');
        } else {
            // Default 'scanned-todo': scanned today, physical paper sits in #TDO waiting to be sorted next week
            parentCode = (existing?.parentCode && existing.parentCode !== 'SCN' && existing.parentCode !== 'TDO' && stage === 'keep-if-sorted')
                ? existing.parentCode
                : 'TDO';
            status = parentCode === 'TDO' ? 'in_use' : 'ready';
            tags.delete('to-scan');
            if (parentCode === 'TDO') tags.add('pending-physical-sort');
        }

        const scanFile = finalScanFile || existing?.scanFile || (o.filedPath ? `${o.filedPath}.pdf` : srcName);
        const docTitle = this._buildHoardDocTitle(srcName, {...o, ids: nextIds});

        const entity = {
            ...(existing || {
                rating: 5,
                avatar: '📄',
                controlsCodes: [],
                lockable: false,
                contentsText: '',
                history: [],
                photos: [],
                posts: [],
                metricLog: [],
                stats: {complexity: 20, volatility: 10, stability: 98, performance: 95, efficiency: 95},
            }),
            code,
            name: docTitle,
            kind: 'doc',
            category: 'standard',
            parentCode,
            homeCode,
            status,
            docFormat,
            scanFile,
            sets: Array.from(new Set([...(existing?.sets || []), 'Documents & Archive'])),
            tags: Array.from(tags),
            notes: [
                o.who ? `Who: ${o.who}` : '',
                o.what ? `What: ${o.what}` : '',
                o.amount ? `Amount: ${o.amount}` : '',
                o.additional || '',
            ].filter(Boolean).join(' · ') || existing?.notes || `Synced from Doc-Organizer (${srcName})`,
        };

        await this._persistHoardEntity(entity, { skipIndex: true });
        this._scheduleHoardFlush(2000);
        this._status = parentCode === 'TDO'
            ? `🏷️ Hoard #${entity.code}: Physical paper in #TDO To-Sort Tray → target binder #${homeCode}`
            : docFormat === 'digital-only'
                ? `💻 Hoard #${entity.code}: Digital Scan Only in #${homeCode}`
                : `🗂️ Hoard #${entity.code}: Physical paper sorted into binder #${parentCode}!`;
        this.requestUpdate();
        return entity;
    }

    /** Batch-assign Hoard #IDs to all unfiled scans and place their physical papers in #TDO (Scan Today, Organize Next Week!) */
    async _batchMintHoardIdsToTodoTray() {
        if (!this._hoardHandle) {
            await this._openHoardFolder();
            if (!this._hoardHandle) return;
        }
        const unfiled = this._sources.filter(s => !this._organize[s.name]?.filed);
        if (!unfiled.length) {
            this._status = 'All loaded scans are already filed!';
            return;
        }
        let count = 0;
        for (const src of unfiled) {
            await this._syncDocToHoard(src.name, {stage: 'scanned-todo'});
            count++;
        }
        this._status = `📤 Assigned Hoard #IDs to ${count} scan(s) and placed their physical papers in #TDO To-Sort Tray!`;
    }

    /** Recursively crawl the Master folder (`syncthing/Documents`), mint Hoard #IDs for all existing digital PDFs/images, and index their `.md` OCR text into Hoard */
    async _crawlMasterDocsIntoHoard() {
        if (!this._destFolderHandle) {
            await this._openDestFolder();
            if (!this._destFolderHandle) return;
        }
        if (!this._hoardHandle) {
            await this._openHoardFolder();
            if (!this._hoardHandle) return;
        }
        await FolderStore.setHandle(this._destFolderHandle, 'hoard-docs-root');
        this._processing = true;
        this._status = `📂 Indexing existing digital documents from ${this._destFolderHandle.name} into Hoard...`;

        const DOC_EXTS_SET = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'odt', 'docx', 'xlsx']);
        const SKIP_DIRS = new Set(['99_trash', 'trash', 'Duplicates', '.stfolder', '.stversions', '.obsidian', '.trash']);

        const byScanFile = new Map();
        for (const e of this._hoardEntities) {
            if (e.scanFile) byScanFile.set(e.scanFile, e);
        }

        let createdDocs = 0;
        let updatedDocs = 0;

        const walk = async (dirHandle, relParts = []) => {
            const entries = [];
            const mdHandles = new Map();
            for await (const [name, handle] of dirHandle.entries()) {
                if (name.startsWith('.')) continue;
                if (handle.kind === 'directory') {
                    if (SKIP_DIRS.has(name) || name.endsWith('_attachments')) continue;
                    entries.push({name, handle, isDir: true});
                } else if (handle.kind === 'file') {
                    const dot = name.lastIndexOf('.');
                    const extStr = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
                    const base = dot >= 0 ? name.slice(0, dot) : name;
                    if (extStr === 'md') mdHandles.set(base, handle);
                    else if (DOC_EXTS_SET.has(extStr)) entries.push({name, base, ext: extStr, handle, isDir: false});
                }
            }
            entries.sort((a, b) => a.name.localeCompare(b.name));

            for (const item of entries) {
                if (item.isDir) {
                    await walk(item.handle, [...relParts, item.name]);
                    continue;
                }
                const relPath = [...relParts, item.name].join('/');
                const topDir = relParts[0] || '00_Root';
                const subPath = relParts.slice(1).join(' / ');
                const binder = await this._resolveOrCreateHoardBinder(topDir);

                let mdProps = {};
                let ocrSnippet = '';
                const mdHandle = mdHandles.get(item.base);
                if (mdHandle) {
                    try {
                        const mdText = await (await mdHandle.getFile()).text();
                        mdProps = parseMdFrontMatter(mdText) || {};
                        const bodyMatch = mdText.match(/^---[\s\S]*?---\r?\n?([\s\S]*)$/);
                        const rawBody = bodyMatch ? bodyMatch[1] : mdText;
                        ocrSnippet = rawBody
                            .replace(/^#\s*OCR Result:.*$/gm, '')
                            .replace(/^##\s*Page\s+\d+\s*$/gm, '')
                            .replace(/^---\s*$/gm, '')
                            .replace(/\s+/g, ' ')
                            .trim()
                            .slice(0, 1200);
                    } catch {}
                }

                let codeFromFile = extractHoardCodeFromIds(mdProps.ids || '');
                if (!codeFromFile) {
                    const bMatches = [...item.base.matchAll(/\[([2-9A-HJ-NP-Z]{3})\]/gi)];
                    if (bMatches.length) codeFromFile = normalizeHoardCode(bMatches[bMatches.length - 1][1]);
                }

                const existing = byScanFile.get(relPath) || (codeFromFile ? this._findHoardByCode(codeFromFile) : null);
                const metaSummary = [
                    subPath ? `📂 ${subPath}` : '',
                    mdProps.who ? `🙋 ${mdProps.who}` : '',
                    mdProps.toWhom ? `📨 ${mdProps.toWhom}` : '',
                    mdProps.amount && mdProps.amount !== '0' ? `💶 ${mdProps.amount}` : '',
                    mdProps.date ? `📅 ${mdProps.date}` : '',
                ].filter(Boolean).join(' · ');

                if (existing) {
                    let dirty = false;
                    if (!existing.scanFile) { existing.scanFile = relPath; dirty = true; }
                    if (ocrSnippet && !existing.contentsText) { existing.contentsText = ocrSnippet; dirty = true; }
                    if (metaSummary && !existing.notes) { existing.notes = metaSummary; dirty = true; }
                    if (dirty) {
                        await this._persistHoardEntity(existing, {skipIndex: true});
                        updatedDocs++;
                    }
                    continue;
                }

                const used = this._hoardUsedCodes;
                const code = (codeFromFile && !used.has(codeFromFile)) ? codeFromFile : generateHoardCode(used);
                const entity = {
                    code,
                    name: item.base.replace(/_/g, ' '),
                    kind: 'doc',
                    category: 'standard',
                    parentCode: binder?.code || 'TXF',
                    homeCode: binder?.code || 'TXF',
                    status: 'ready',
                    rating: 4,
                    avatar: item.ext === 'pdf' ? '📄' : '🖼️',
                    docFormat: 'digital-only',
                    scanFile: relPath,
                    sets: ['Documents & Archive'],
                    tags: Array.from(new Set(['filed', item.ext, ...relParts.map(p => p.toLowerCase().replace(/\s+/g, '-'))])),
                    controlsCodes: [],
                    lockable: false,
                    contentsText: ocrSnippet,
                    notes: metaSummary || `Filed in ${relPath}`,
                    history: [],
                    photos: [],
                    posts: [],
                    metricLog: [],
                    stats: {complexity: 20, volatility: 10, stability: 98, performance: 95, efficiency: 95},
                };
                await this._persistHoardEntity(entity, {skipIndex: true});
                byScanFile.set(relPath, entity);
                createdDocs++;
                if ((createdDocs + updatedDocs) % 25 === 0) {
                    this._status = `⏳ Indexed ${createdDocs} new docs (${updatedDocs} updated) into Hoard...`;
                }
            }
        };

        try {
            await walk(this._destFolderHandle, []);
            await this._writeHoardIndexManifest();
            this._status = `✅ Indexed ${this._destFolderHandle.name} into Hoard: +${createdDocs} new docs given #IDs (${updatedDocs} updated)! Open Hoard to search/view.`;
        } catch (err) {
            this._status = `❌ Indexing error: ${err.message}`;
        } finally {
            this._processing = false;
        }
    }

    /* ─────────── Background Archive Doctor (Retroactive #IDs, Missing .md Repair, Schema Migrations & Hoard Sync) ─────────── */

    _parseFilenameFallbackProps(baseNameStr = '', dirParts = []) {
        const cleanBase = String(baseNameStr || '').trim();
        let date = '';
        let time = '';
        let rest = cleanBase;

        const dtMatch = cleanBase.match(/^(\d{4}-\d{2}-\d{2})(?:_(\d{2}-\d{2}))?_(.+)$/);
        if (dtMatch) {
            date = toIsoDate(dtMatch[1]) || dtMatch[1];
            time = dtMatch[2] || '';
            rest = dtMatch[3];
        } else {
            date = findDateInText(cleanBase) || '';
        }

        // Extract bracketed tokens like [A4K] or [123.45]
        let codeFromName = '';
        const bracketMatches = [...rest.matchAll(/\[([^\]]+)\]/g)];
        for (const m of bracketMatches) {
            const inner = m[1].trim();
            const maybeCode = extractHoardCodeFromIds(inner);
            if (maybeCode) codeFromName = maybeCode;
        }
        const stripped = rest.replace(/\[[^\]]+\]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '');
        const parts = stripped.split('_').filter(Boolean);

        const what = parts[0] || '';
        const who = parts[1] || '';
        const toWhom = parts.length >= 3 ? parts[2] : '';
        const title = slugifyTitle(stripped || cleanBase);

        return {
            category: dirParts[0] || '',
            subCategory: dirParts[1] || '',
            thirdLevel: dirParts[2] || '',
            fourthLevel: dirParts[3] || '',
            date,
            time,
            what,
            who,
            toWhom,
            title,
            ids: codeFromName || '',
            amount: '',
            expiryDate: '',
            dueDate: '',
            additional: '',
            importance: 'normal',
            tags: [],
            metadata: [],
            schemaVersion: '0',
        };
    }

    _migrateDocProps(rawProps, { baseNameStr = '', dirParts = [], usedCodes = new Set() } = {}) {
        const fallback = this._parseFilenameFallbackProps(baseNameStr, dirParts);
        const hadMd = Boolean(rawProps && rawProps.mdLoaded);
        const oldVer = Number(rawProps?.schemaVersion || 0) || 0;
        const reasons = [];

        const props = {
            ...fallback,
            ...(rawProps || {}),
        };
        // Always ensure folder hierarchy is populated if missing in frontmatter
        if (!props.category && dirParts[0]) props.category = dirParts[0];
        if (!props.subCategory && dirParts[1]) props.subCategory = dirParts[1];
        if (!props.thirdLevel && dirParts[2]) props.thirdLevel = dirParts[2];
        if (!props.fourthLevel && dirParts[3]) props.fourthLevel = dirParts[3];

        // Normalize dates
        for (const df of ['date', 'expiryDate', 'dueDate']) {
            if (props[df]) {
                const iso = toIsoDate(props[df]);
                if (iso && iso !== props[df]) {
                    props[df] = iso;
                    reasons.push('normalized_dates');
                }
            }
        }

        // Normalize importance & tags (schema v2 fields)
        if (!props.importance) {
            props.importance = 'normal';
        }
        props.tags = normalizeTagList(props.tags);

        // Ensure every document has a unique 3-char #code in `ids`
        let code = extractHoardCodeFromIds(props.ids || '') || extractHoardCodeFromIds(fallback.ids || '');
        if (!code) {
            code = generateHoardCode(usedCodes);
            props.ids = props.ids ? `${code} ${props.ids}`.trim() : code;
            reasons.push('minted_code');
        } else if (!extractHoardCodeFromIds(props.ids || '')) {
            props.ids = props.ids ? `${code} ${props.ids}`.trim() : code;
            reasons.push('synced_code_from_name');
        }
        usedCodes.add(code);

        if (!hadMd) {
            reasons.push('missing_md');
        } else if (oldVer < DOC_MD_SCHEMA_VERSION) {
            reasons.push(`migrated_v${DOC_MD_SCHEMA_VERSION}`);
        }

        props.schemaVersion = String(DOC_MD_SCHEMA_VERSION);
        return {
            props,
            code,
            changed: reasons.length > 0,
            hadMd,
            reasons,
        };
    }

    async _loadDoctorCache(root) {
        try {
            const fh = await root.getFileHandle('.doc-organizer-doctor.json');
            const text = await (await fh.getFile()).text();
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object' && parsed.files) {
                for (const entry of Object.values(parsed.files)) {
                    if (entry?.code) this._doctorKnownCodes.add(entry.code);
                }
                return parsed;
            }
        } catch {}
        return { schemaVersion: DOC_MD_SCHEMA_VERSION, files: {} };
    }

    async _saveDoctorCache(root, cache) {
        try {
            const fh = await root.getFileHandle('.doc-organizer-doctor.json', { create: true });
            const w = await fh.createWritable();
            await w.write(JSON.stringify({
                schemaVersion: DOC_MD_SCHEMA_VERSION,
                updatedAt: new Date().toISOString(),
                files: cache.files || {},
            }, null, 2));
            await w.close();
        } catch (err) {
            console.warn('Could not save .doc-organizer-doctor.json:', err);
        }
    }

    async _readPdfAttachedMd(arrayBuf, { withMeta = false } = {}) {
        try {
            const pdfjsLib = await this._getPdfJs();
            const pdf = await pdfjsLib.getDocument({
                data: arrayBuf.slice(0),
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                isEvalSupported: false,
                verbosity: 0,
            }).promise;
            let bestText = '';
            let bestName = '';
            let bestVer = -1;
            try {
                const attachments = await pdf.getAttachments();
                for (const [attName, att] of Object.entries(attachments || {})) {
                    const fn = att?.filename || attName || '';
                    if (!/\.md$/i.test(fn) || !att?.content) continue;
                    const txt = new TextDecoder().decode(att.content);
                    const parsed = parseMdFrontMatter(txt);
                    const ver = Number(parsed?.schemaVersion || 0) || 0;
                    if (ver >= bestVer) {
                        bestVer = ver;
                        bestText = txt;
                        bestName = fn;
                    }
                }
            } finally {
                try { await pdf.destroy(); } catch {}
            }
            return withMeta ? { text: bestText, filename: bestName } : bestText;
        } catch {
            return withMeta ? { text: '', filename: '' } : '';
        }
    }

    _scheduleBackgroundDoctor() {
        clearTimeout(this._doctorAutoTimer);
        if (!this._doctorAuto || this._isDemoMode || this._doctorRunning) return;
        if (!this._destFolderHandle || this._destNeedsPermission) return;
        // Gate auto-run by 24h cooldown so normal page loads never trigger a full archive walk
        try {
            const lastRun = Number(localStorage.getItem('doc-organizer-doctor-last-run') || 0);
            if (lastRun && (Date.now() - lastRun) < 24 * 60 * 60 * 1000) return;
        } catch {}
        this._doctorAutoTimer = setTimeout(() => {
            const kick = () => {
                if (!this._doctorRunning && !this._filingQueueCount && this._destFolderHandle && !this._destNeedsPermission) {
                    this._runArchiveDoctor({ force: false, silent: true });
                }
            };
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(kick, { timeout: 10000 });
            } else {
                kick();
            }
        }, 15000);
    }

    _stopArchiveDoctor() {
        clearTimeout(this._doctorAutoTimer);
        this._doctorAbort = true;
    }

    _pushDoctorLog(msg) {
        const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        this._doctorLog = [{ ts, msg }, ...(this._doctorLog || [])].slice(0, 40);
    }

    async _runArchiveDoctor({ force = false, silent = false } = {}) {
        const root = this._destFolderHandle;
        if (!root || this._destNeedsPermission) {
            if (!silent) this._status = 'Connect Master Archive folder first to run Archive Doctor';
            return;
        }
        if (this._doctorRunning) return;

        // Verify readwrite permission before background writes
        try {
            const perm = await root.queryPermission({ mode: 'readwrite' });
            if (perm !== 'granted') {
                if (!silent) {
                    const req = await root.requestPermission({ mode: 'readwrite' });
                    if (req !== 'granted') return;
                } else {
                    return;
                }
            }
        } catch {
            return;
        }

        this._doctorRunning = true;
        this._doctorAbort = false;
        const stats = { scanned: 0, total: 0, healthy: 0, repairedMd: 0, mintedCodes: 0, migrated: 0, hoardSynced: 0, errors: 0, currentFile: '' };
        this._doctorStats = { ...stats };
        if (!silent) this._pushDoctorLog(force ? 'Started full Archive Doctor check' : 'Started incremental Archive Doctor check');

        const DOC_EXTS_SET = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'odt', 'docx', 'xlsx']);
        const SKIP_DIRS = new Set(['99_trash', 'trash', 'Duplicates', '.stfolder', '.stversions', '.obsidian', '.trash']);

        const cache = await this._loadDoctorCache(root);
        const hoardConnected = Boolean(this._hoardHandle && !this._hoardNeedsPermission);
        const usedCodes = this._allUsedDocCodes();
        const hoardByCode = new Map();
        const hoardByScanFile = new Map();
        if (hoardConnected) {
            for (const e of (this._hoardEntities || [])) {
                if (e.code) hoardByCode.set(e.code, e);
                if (e.scanFile) hoardByScanFile.set(e.scanFile, e);
            }
        }

        // Phase 1: Collect file handles quickly (yielding per directory)
        const filesList = [];
        const walk = async (dirHandle, dirParts = []) => {
            if (this._doctorAbort) return;
            const subDirs = [];
            const mdSidecars = new Map();
            try {
                const iter = dirHandle.entries ? dirHandle.entries() : dirHandle;
                for await (const [name, handle] of iter) {
                    if (this._doctorAbort) return;
                    if (!name || name.startsWith('.')) continue;
                    if (handle.kind === 'directory') {
                        if (SKIP_DIRS.has(name) || name.endsWith('_attachments')) continue;
                        subDirs.push({ name, handle });
                    } else if (handle.kind === 'file') {
                        const dot = name.lastIndexOf('.');
                        const extStr = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
                        const base = dot >= 0 ? name.slice(0, dot) : name;
                        if (extStr === 'md') mdSidecars.set(base, handle);
                        else if (DOC_EXTS_SET.has(extStr)) {
                            filesList.push({
                                relPath: [...dirParts, name].join('/'),
                                dirParts,
                                dirHandle,
                                name,
                                base,
                                ext: extStr,
                                handle,
                                sidecarHandle: null,
                            });
                        }
                    }
                }
                for (const f of filesList) {
                    if (f.dirHandle === dirHandle && mdSidecars.has(f.base)) {
                        f.sidecarHandle = mdSidecars.get(f.base);
                    }
                }
            } catch {}
            await new Promise(r => setTimeout(r, 0));
            subDirs.sort((a, b) => a.name.localeCompare(b.name));
            for (const sub of subDirs) {
                if (this._doctorAbort) return;
                await walk(sub.handle, [...dirParts, sub.name]);
            }
        };

        try {
            await walk(root, []);
            stats.total = filesList.length;
            this._doctorStats = { ...stats };

            let hoardDirtyCount = 0;
            let cacheDirtyCount = 0;
            let lastStatsEmit = 0;
            const emitStats = (forceEmit = false) => {
                const now = performance.now();
                if (!forceEmit && !this._doctorOpen && (now - lastStatsEmit) < 1000) return;
                if (!forceEmit && (now - lastStatsEmit) < 350) return;
                lastStatsEmit = now;
                this._doctorStats = { ...stats };
            };

            for (const item of filesList) {
                if (this._doctorAbort) break;
                // Pause politely while user is actively filing documents so disk I/O never competes
                while (this._filingQueueCount > 0 && !this._doctorAbort) {
                    await new Promise(r => setTimeout(r, 250));
                }
                if (this._doctorAbort) break;
                stats.currentFile = item.relPath;

                try {
                    const file = await item.handle.getFile();
                    const cached = !force ? cache.files[item.relPath] : null;
                    const cacheMatchesFile = Boolean(
                        cached
                        && cached.size === file.size
                        && cached.lastModified === file.lastModified
                        && Number(cached.schemaVersion || 0) >= DOC_MD_SCHEMA_VERSION
                        && cached.code
                    );
                    const hoardAlreadySynced = !hoardConnected
                        || (cached?.code && hoardByCode.has(cached.code) && hoardByCode.get(cached.code).scanFile === item.relPath);

                    if (cacheMatchesFile && hoardAlreadySynced) {
                        usedCodes.add(cached.code);
                        this._doctorKnownCodes.add(cached.code);
                        stats.healthy++;
                        stats.scanned++;
                        if (stats.scanned % 25 === 0) {
                            emitStats();
                            await new Promise(r => setTimeout(r, 5));
                        }
                        continue;
                    }

                    // Inspect embedded .md (PDF) or legacy sidecar .md
                    let mdText = '';
                    let mdAttFilename = '';
                    let arrayBuf = null;
                    if (item.ext === 'pdf') {
                        arrayBuf = await file.arrayBuffer();
                        const attRes = await this._readPdfAttachedMd(arrayBuf, { withMeta: true });
                        mdText = attRes.text;
                        mdAttFilename = attRes.filename;
                    }
                    if (!mdText && item.sidecarHandle) {
                        try { mdText = await (await item.sidecarHandle.getFile()).text(); } catch {}
                    }

                    const rawProps = mdText ? parseMdFrontMatter(mdText) : null;
                    const bodyMatch = mdText ? mdText.match(/^---[\s\S]*?---\r?\n?([\s\S]*)$/) : null;
                    const existingOcrBody = bodyMatch ? bodyMatch[1].trim() : '';

                    // If Hoard already knows this file by scanFile, preserve its existing #code!
                    const existingHoardByPath = hoardByScanFile.get(item.relPath);
                    if (existingHoardByPath?.code && rawProps && !extractHoardCodeFromIds(rawProps.ids || '')) {
                        rawProps.ids = rawProps.ids ? `${existingHoardByPath.code} ${rawProps.ids}`.trim() : existingHoardByPath.code;
                    }
                    const effectiveRaw = rawProps || (existingHoardByPath?.code ? { ids: existingHoardByPath.code } : null);

                    const { props, code, changed, hadMd, reasons } = this._migrateDocProps(effectiveRaw, {
                        baseNameStr: item.base,
                        dirParts: item.dirParts,
                        usedCodes,
                    });
                    this._doctorKnownCodes.add(code);

                    let finalSize = file.size;
                    let finalMtime = file.lastModified;

                    // Repair / migrate PDF by attaching upgraded .md frontmatter inside the PDF
                    if (item.ext === 'pdf' && changed && arrayBuf) {
                        const { PDFDocument } = await loadPdfLib();
                        const pdfDoc = await PDFDocument.load(arrayBuf, { ignoreEncryption: true });
                        const mdStr = this._buildDocumentMd({ name: item.name, pages: [] }, props, { existingOcrBody });
                        await pdfDoc.attach(new TextEncoder().encode(mdStr), mdAttFilename || `${item.base}.md`, {
                            mimeType: 'text/markdown',
                            description: 'Document metadata and OCR text (Archive Doctor)',
                            creationDate: new Date(),
                            modificationDate: new Date(),
                        });
                        const outBytes = await pdfDoc.save();
                        const writable = await item.handle.createWritable();
                        await writable.write(new Blob([outBytes], { type: 'application/pdf' }));
                        await writable.close();
                        const refreshed = await item.handle.getFile();
                        finalSize = refreshed.size;
                        finalMtime = refreshed.lastModified;

                        if (!hadMd) stats.repairedMd++;
                        if (reasons.includes('minted_code')) stats.mintedCodes++;
                        if (reasons.some(r => r.startsWith('migrated_v'))) stats.migrated++;
                        this._pushDoctorLog(`🔧 ${item.relPath} → #${code} (${reasons.join(', ')})`);
                    } else if (!changed) {
                        stats.healthy++;
                    } else if (reasons.includes('minted_code')) {
                        stats.mintedCodes++;
                        this._pushDoctorLog(`🏷️ ${item.relPath} → #${code}`);
                    }

                    // Sync / repair Hoard entity if Hoard is connected
                    if (hoardConnected) {
                        const existingEnt = hoardByCode.get(code) || existingHoardByPath;
                        const topDir = item.dirParts[0] || '00_Root';
                        const binder = await this._resolveOrCreateHoardBinder(topDir);
                        const mergedTags = Array.from(new Set([
                            ...(existingEnt?.tags || []),
                            'filed',
                            item.ext,
                            ...normalizeTagList(props.tags),
                        ]));
                        const needsHoardWrite = !existingEnt
                            || existingEnt.scanFile !== item.relPath
                            || JSON.stringify(existingEnt.tags || []) !== JSON.stringify(mergedTags);

                        if (needsHoardWrite) {
                            const entity = {
                                ...(existingEnt || {
                                    rating: 4,
                                    avatar: item.ext === 'pdf' ? '📄' : '🖼️',
                                    controlsCodes: [],
                                    lockable: false,
                                    contentsText: existingOcrBody.slice(0, 1200),
                                    history: [],
                                    photos: [],
                                    posts: [],
                                    metricLog: [],
                                    stats: { complexity: 20, volatility: 10, stability: 98, performance: 95, efficiency: 95 },
                                }),
                                code,
                                name: existingEnt?.name || item.base.replace(/_/g, ' '),
                                kind: 'doc',
                                category: 'standard',
                                parentCode: existingEnt?.parentCode || binder?.code || 'TXF',
                                homeCode: existingEnt?.homeCode || binder?.code || 'TXF',
                                status: existingEnt?.status || 'ready',
                                docFormat: existingEnt?.docFormat || 'digital-only',
                                scanFile: item.relPath,
                                sets: Array.from(new Set([...(existingEnt?.sets || []), 'Documents & Archive'])),
                                tags: mergedTags,
                                notes: existingEnt?.notes || [
                                    props.who ? `Who: ${props.who}` : '',
                                    props.what ? `What: ${props.what}` : '',
                                    props.date ? `Date: ${props.date}` : '',
                                ].filter(Boolean).join(' · ') || `Filed in ${item.relPath}`,
                            };
                            await this._persistHoardEntity(entity, { skipIndex: true });
                            hoardByCode.set(code, entity);
                            hoardByScanFile.set(item.relPath, entity);
                            stats.hoardSynced++;
                            hoardDirtyCount++;
                            if (hoardDirtyCount % 15 === 0) {
                                await this._writeHoardIndexManifest();
                            }
                        }
                    }

                    cache.files[item.relPath] = {
                        size: finalSize,
                        lastModified: finalMtime,
                        code,
                        schemaVersion: DOC_MD_SCHEMA_VERSION,
                        checkedAt: new Date().toISOString(),
                    };
                    cacheDirtyCount++;
                    if (cacheDirtyCount % 20 === 0) {
                        await this._saveDoctorCache(root, cache);
                    }
                } catch (fileErr) {
                    stats.errors++;
                    this._pushDoctorLog(`⚠️ ${item.relPath}: ${fileErr?.message || fileErr}`);
                }

                stats.scanned++;
                emitStats();
                // Yield gently to keep UI 60fps
                await new Promise(r => setTimeout(r, 15));
            }

            if (hoardConnected && hoardDirtyCount > 0) {
                await this._writeHoardIndexManifest();
            }
            if (cacheDirtyCount > 0) {
                await this._saveDoctorCache(root, cache);
            }
            if (!this._doctorAbort) {
                try { localStorage.setItem('doc-organizer-doctor-last-run', String(Date.now())); } catch {}
            }
            const summary = `🩺 Doctor: ${stats.scanned}/${stats.total} checked · ${stats.repairedMd} .md repaired · ${stats.mintedCodes} #IDs minted · ${stats.migrated} migrated · ${stats.hoardSynced} Hoard synced`;
            this._pushDoctorLog(this._doctorAbort ? `⏸ Stopped (${summary})` : `✅ Done (${summary})`);
            if (!silent || stats.repairedMd || stats.mintedCodes || stats.migrated || stats.hoardSynced) {
                this._status = summary;
            }
        } catch (err) {
            this._pushDoctorLog(`❌ Doctor error: ${err?.message || err}`);
        } finally {
            this._doctorRunning = false;
            stats.currentFile = '';
            this._doctorStats = { ...stats };
            this.requestUpdate();
        }
    }

    async _scanMasterStructure(destHandle, { shallow = false, skipJson = false } = {}) {
        if (!destHandle) return;
        // 1. Enumerate top-level folders in the master dir (1 directory read).
        const topDirs = [];
        try {
            const iter = destHandle.entries ? destHandle.entries() : destHandle;
            for await (const [name, handle] of iter) {
                if (handle.kind === 'directory' && !isExcludedCategory(name)) topDirs.push(name);
            }
        } catch (e) {
            console.warn('Error reading top dirs in master structure:', e);
        }

        // 2. Merge predefined categories with what's actually on disk.
        //    Actual folder names win when they share a digit prefix with a predefined entry.
        const {categories, rootSubs, actualMap} = mergeCategories(CATEGORY_FOLDERS, topDirs);
        this._categories = categories;

        // 3. In shallow mode (initial startup when no cached tree exists), avoid 100s of deep folder walks.
        //    Deeper levels load lazily via _refreshLevel1/2/3 when the user selects a category.
        if (shallow) {
            const subs = { ...(this._subCategories || {}), '': rootSubs.slice().reverse() };
            for (const cat of categories) {
                const defSubs = DEFAULT_SUBCATEGORIES[cat] || (actualMap?.has(cat) ? DEFAULT_SUBCATEGORIES[actualMap.get(cat)] : []) || [];
                if (!subs[cat]?.length && defSubs.length) subs[cat] = [...defSubs].sort();
            }
            this._subCategories = subs;
            this._masterTreeHydrated = true;
            this.requestUpdate();
            this._refreshActiveFolderLevels();
            if (!skipJson) await this._loadDocOrganizerJson(destHandle);
            this._scheduleSaveDocOrganizerJson();
            return;
        }

        // 4. Full parallel scan (used by explicit "↻ Rescan Categories"):
        const subs = {'': rootSubs.slice().reverse()};
        const subSubs = {};
        const fourthSubs = {};

        await Promise.all(categories.map(async (cat) => {
            let catDir = null;
            let actualName = cat;
            try {
                catDir = await destHandle.getDirectoryHandle(cat);
            } catch {
                const matched = topDirs.find(d => matchCategory(d, [cat]) || matchCategory(cat, [d]));
                if (matched) {
                    try {
                        catDir = await destHandle.getDirectoryHandle(matched);
                        actualName = matched;
                    } catch {}
                }
            }

            const subDirs = [];
            if (catDir) {
                try {
                    const subEntries = [];
                    const catIter = catDir.entries ? catDir.entries() : catDir;
                    for await (const [name, handle] of catIter) {
                        if (handle.kind === 'directory') {
                            subDirs.push(name);
                            subEntries.push({ name, handle });
                        }
                    }
                    await Promise.all(subEntries.map(async ({ name, handle: subCatDir }) => {
                        const ssDirs = [];
                        const thirdEntries = [];
                        try {
                            const subCatIter = subCatDir.entries ? subCatDir.entries() : subCatDir;
                            for await (const [ssName, ssHandle] of subCatIter) {
                                if (ssHandle.kind === 'directory') {
                                    ssDirs.push(ssName);
                                    thirdEntries.push({ ssName, ssHandle });
                                }
                            }
                            await Promise.all(thirdEntries.map(async ({ ssName, ssHandle: thirdDir }) => {
                                const fourthDirs = [];
                                try {
                                    const thirdIter = thirdDir.entries ? thirdDir.entries() : thirdDir;
                                    for await (const [fName, fHandle] of thirdIter) {
                                        if (fHandle.kind === 'directory') fourthDirs.push(fName);
                                    }
                                } catch {}
                                const sortedFourths = fourthDirs.sort().reverse();
                                fourthSubs[`${cat}/${name}/${ssName}`] = sortedFourths;
                                if (actualName !== cat) fourthSubs[`${actualName}/${name}/${ssName}`] = sortedFourths;
                                if (actualMap?.has(cat)) fourthSubs[`${actualMap.get(cat)}/${name}/${ssName}`] = sortedFourths;
                            }));
                        } catch {}
                        const sortedThirds = ssDirs.sort().reverse();
                        subSubs[`${cat}/${name}`] = sortedThirds;
                        if (actualName !== cat) subSubs[`${actualName}/${name}`] = sortedThirds;
                        if (actualMap?.has(cat)) subSubs[`${actualMap.get(cat)}/${name}`] = sortedThirds;
                    }));
                } catch {}
            }

            const defSubs = DEFAULT_SUBCATEGORIES[cat] || (actualMap?.has(cat) ? DEFAULT_SUBCATEGORIES[actualMap.get(cat)] : []) || [];
            const allSubDirs = Array.from(new Set([...subDirs, ...defSubs])).sort();
            subs[cat] = allSubDirs;
            if (actualName !== cat) subs[actualName] = allSubDirs;
            if (actualMap?.has(cat)) subs[actualMap.get(cat)] = allSubDirs;
        }));

        await Promise.all(rootSubs.map(async (rootSub) => {
            try {
                const subCatDir = await destHandle.getDirectoryHandle(rootSub);
                const ssDirs = [];
                const thirdEntries = [];
                const subCatIter = subCatDir.entries ? subCatDir.entries() : subCatDir;
                for await (const [ssName, ssHandle] of subCatIter) {
                    if (ssHandle.kind === 'directory') {
                        ssDirs.push(ssName);
                        thirdEntries.push({ ssName, ssHandle });
                    }
                }
                await Promise.all(thirdEntries.map(async ({ ssName, ssHandle: thirdDir }) => {
                    const fourthDirs = [];
                    try {
                        const thirdIter = thirdDir.entries ? thirdDir.entries() : thirdDir;
                        for await (const [fName, fHandle] of thirdIter) {
                            if (fHandle.kind === 'directory') fourthDirs.push(fName);
                        }
                    } catch {}
                    fourthSubs[`/${rootSub}/${ssName}`] = fourthDirs.sort().reverse();
                }));
                subSubs[`/${rootSub}`] = ssDirs.sort().reverse();
            } catch {}
        }));

        this._subCategories = subs;
        this._subSubCategories = subSubs;
        this._fourthSubCategories = fourthSubs;
        this._masterTreeHydrated = true;
        this.requestUpdate();
        this._refreshActiveFolderLevels();

        if (!skipJson) await this._loadDocOrganizerJson(destHandle);
        this._scheduleSaveDocOrganizerJson();
    }

    _subCategoriesFor(category) {
        if (!category) return this._subCategories[''] || [];
        if (this._subCategories[category] && this._subCategories[category].length) {
            return this._subCategories[category];
        }
        const matched = matchCategory(category, Object.keys(this._subCategories));
        if (matched && this._subCategories[matched] && this._subCategories[matched].length) {
            return this._subCategories[matched];
        }
        const defKey = matchCategory(category, Object.keys(DEFAULT_SUBCATEGORIES));
        if (defKey && DEFAULT_SUBCATEGORIES[defKey] && DEFAULT_SUBCATEGORIES[defKey].length) {
            return DEFAULT_SUBCATEGORIES[defKey];
        }
        return this._subCategories[category] || [];
    }

    async _resolveDirHandle(rootHandle, segment, {isCategory = false} = {}) {
        if (!rootHandle || !segment) return null;
        try {
            return await rootHandle.getDirectoryHandle(segment);
        } catch {}
        try {
            const dirs = [];
            const iter = rootHandle.entries ? rootHandle.entries() : rootHandle;
            for await (const [name, handle] of iter) {
                if (handle.kind === 'directory') {
                    if (name.toLowerCase() === segment.toLowerCase()) return handle;
                    dirs.push({name, handle});
                }
            }
            if (isCategory) {
                const matched = matchCategory(segment, dirs.map(d => d.name));
                if (matched) return dirs.find(d => d.name === matched)?.handle || null;
            } else {
                const matched = matchFolder(segment, dirs.map(d => d.name));
                if (matched) return dirs.find(d => d.name === matched)?.handle || null;
            }
        } catch {}
        return null;
    }

    async _listSubDirs(dirHandle) {
        if (!dirHandle) return [];
        const dirs = [];
        try {
            const iter = dirHandle.entries ? dirHandle.entries() : dirHandle;
            for await (const [name, handle] of iter) {
                if (handle.kind === 'directory') dirs.push(name);
            }
        } catch {}
        return dirs;
    }

    async _getReadableMasterHandle() {
        const dest = this._destFolderHandle || this._folderHandle;
        if (!dest) return null;
        try {
            const perm = await dest.queryPermission({mode: 'read'});
            if (perm === 'granted') return dest;
        } catch {
            // Virtual/demo handles may not implement queryPermission
            return dest;
        }
        return null;
    }

    /** Force-refresh 1st-level children (subcategories) from disk when Category is selected. */
    async _refreshLevel1(category) {
        if (!category) return;
        const dest = await this._getReadableMasterHandle();
        if (!dest) return;
        const catDir = await this._resolveDirHandle(dest, category, {isCategory: true});
        const diskSubs = catDir ? await this._listSubDirs(catDir) : [];
        const defKey = matchCategory(category, Object.keys(DEFAULT_SUBCATEGORIES));
        const defSubs = DEFAULT_SUBCATEGORIES[category] || (defKey ? DEFAULT_SUBCATEGORIES[defKey] : []) || [];
        const merged = Array.from(new Set([...diskSubs, ...defSubs])).sort();
        const nextSubs = {...this._subCategories, [category]: merged};
        if (catDir && catDir.name !== category) nextSubs[catDir.name] = merged;
        this._subCategories = nextSubs;
        this.requestUpdate();
    }

    /** Force-refresh 2nd-level children (3rd-level folders) from disk when Subcategory is selected. */
    async _refreshLevel2(category, subCategory) {
        if (!subCategory) return;
        const dest = await this._getReadableMasterHandle();
        if (!dest) return;
        let subDir = null;
        let catDir = null;
        if (category) {
            catDir = await this._resolveDirHandle(dest, category, {isCategory: true});
            subDir = catDir ? await this._resolveDirHandle(catDir, subCategory) : null;
        } else {
            subDir = await this._resolveDirHandle(dest, subCategory);
        }
        const diskThirds = subDir ? (await this._listSubDirs(subDir)).sort().reverse() : [];
        const k = `${category || ''}/${subCategory}`;
        const nextThirds = {...this._subSubCategories, [k]: [...diskThirds]};
        if (catDir && catDir.name !== category) nextThirds[`${catDir.name}/${subCategory}`] = [...diskThirds];
        if (subDir && subDir.name !== subCategory) nextThirds[`${category || ''}/${subDir.name}`] = [...diskThirds];
        this._subSubCategories = nextThirds;
        this.requestUpdate();
    }

    /** Force-refresh 3rd-level children (4th-level folders) from disk when 3rd folder is selected. */
    async _refreshLevel3(category, subCategory, thirdLevel) {
        if (!subCategory || !thirdLevel) return;
        const dest = await this._getReadableMasterHandle();
        if (!dest) return;
        let thirdDir = null;
        let catDir = null;
        let subDir = null;
        if (category) {
            catDir = await this._resolveDirHandle(dest, category, {isCategory: true});
            subDir = catDir ? await this._resolveDirHandle(catDir, subCategory) : null;
        } else {
            subDir = await this._resolveDirHandle(dest, subCategory);
        }
        if (subDir) thirdDir = await this._resolveDirHandle(subDir, thirdLevel);
        const diskFourths = thirdDir ? (await this._listSubDirs(thirdDir)).sort().reverse() : [];
        const k = `${category || ''}/${subCategory}/${thirdLevel}`;
        const nextFourths = {...this._fourthSubCategories, [k]: [...diskFourths]};
        if (catDir && catDir.name !== category) nextFourths[`${catDir.name}/${subCategory}/${thirdLevel}`] = [...diskFourths];
        this._fourthSubCategories = nextFourths;
        this.requestUpdate();
    }

    _addKnownParty(_type, name) {
        if (!name || typeof name !== 'string') return;
        const clean = name.trim();
        if (!clean) return;
        if (!this._knownParties.includes(clean)) {
            this._knownParties = [...this._knownParties, clean].sort((a, b) => a.localeCompare(b));
            this._scheduleSaveDocOrganizerJson();
        }
    }

    _mergeKnownParties(items) {
        if (!items?.length) return;
        const next = new Set(this._knownParties || []);
        let changed = false;
        for (const raw of items) {
            const clean = String(raw || '').trim();
            if (clean && !next.has(clean)) {
                next.add(clean);
                changed = true;
            }
        }
        if (changed) {
            this._knownParties = Array.from(next).sort((a, b) => a.localeCompare(b));
        }
    }

    _addKnownTag(rawTag) {
        const clean = normalizeTag(rawTag);
        if (!clean) return;
        const low = clean.toLowerCase();
        if (!(this._knownTags || []).some(t => t.toLowerCase() === low)) {
            this._knownTags = [...(this._knownTags || []), clean].sort((a, b) => a.localeCompare(b));
            this._scheduleSaveDocOrganizerJson();
        }
    }

    _mergeKnownTags(items) {
        if (!items?.length) return;
        const next = [...(this._knownTags || [])];
        const seen = new Set(next.map(t => t.toLowerCase()));
        let changed = false;
        for (const raw of items) {
            const clean = normalizeTag(raw);
            if (!clean) continue;
            const low = clean.toLowerCase();
            if (!seen.has(low)) {
                seen.add(low);
                next.push(clean);
                changed = true;
            }
        }
        if (changed) {
            this._knownTags = next.sort((a, b) => a.localeCompare(b));
        }
    }

    _deleteKnownTag(tag) {
        const low = normalizeTag(tag).toLowerCase();
        this._knownTags = (this._knownTags || []).filter(t => t.toLowerCase() !== low);
        this._scheduleSaveDocOrganizerJson();
    }

    async _loadDocOrganizerJson(dirHandle, { force = false } = {}) {
        if (!dirHandle) return;
        if (!force && this._loadedJsonHandles?.has(dirHandle)) return;
        try {
            const fileHandle = await dirHandle.getFileHandle('doc-organizer.json');
            const file = await fileHandle.getFile();
            const text = await file.text();
            const data = JSON.parse(text);
            this._loadedJsonHandles?.add(dirHandle);

            // Hydrate cached folder tree instantly (eliminates upfront 4-level archive disk walks!)
            if (data.folderTree && Array.isArray(data.folderTree.categories) && data.folderTree.categories.length) {
                this._categories = data.folderTree.categories;
                if (data.folderTree.subCategories && typeof data.folderTree.subCategories === 'object') {
                    this._subCategories = data.folderTree.subCategories;
                }
                if (data.folderTree.subSubCategories && typeof data.folderTree.subSubCategories === 'object') {
                    this._subSubCategories = data.folderTree.subSubCategories;
                }
                if (data.folderTree.fourthSubCategories && typeof data.folderTree.fourthSubCategories === 'object') {
                    this._fourthSubCategories = data.folderTree.fourthSubCategories;
                }
                this._masterTreeHydrated = true;
            }

            const collectedParties = [];
            const collectedTags = [];
            if (Array.isArray(data.tags)) {
                collectedTags.push(...data.tags);
            }
            if (Array.isArray(data.knownParties)) {
                collectedParties.push(...data.knownParties);
            }
            if (Array.isArray(data.parties)) {
                collectedParties.push(...data.parties);
            } else if (data.parties && typeof data.parties === 'object') {
                if (Array.isArray(data.parties.all)) collectedParties.push(...data.parties.all);
                if (Array.isArray(data.parties.who)) collectedParties.push(...data.parties.who);
                if (Array.isArray(data.parties.toWhom)) collectedParties.push(...data.parties.toWhom);
            }
            if (Array.isArray(data.series) && data.series.length) {
                try {
                    this._seriesHistory = await mergeSeriesBatch(data.series);
                } catch {}
                for (const s of data.series) {
                    if (s?.who) collectedParties.push(s.who);
                    if (s?.toWhom) collectedParties.push(s.toWhom);
                    if (Array.isArray(s?.tags)) collectedTags.push(...s.tags);
                }
            }
            if (data.documents && typeof data.documents === 'object') {
                for (const d of Object.values(data.documents)) {
                    if (d?.who) collectedParties.push(d.who);
                    if (d?.toWhom) collectedParties.push(d.toWhom);
                    if (Array.isArray(d?.tags)) collectedTags.push(...d.tags);
                }
            }
            this._mergeKnownParties(collectedParties);
            this._mergeKnownTags(collectedTags);
            if (data.settings) {
                if (data.settings.brainModelId && !this._brainModelId) {
                    this._brainModelId = data.settings.brainModelId;
                }
                if (data.settings.thumbSize) {
                    this._thumbSize = data.settings.thumbSize;
                }
            }
            if (data.documents && typeof data.documents === 'object') {
                this._loadedSavedDocs = { ...data.documents };
                const mergedOrganize = { ...this._organize };
                for (const [docKey, savedFields] of Object.entries(data.documents)) {
                    if (!savedFields || typeof savedFields !== 'object') continue;
                    const existing = mergedOrganize[docKey] || {};
                    if (existing._userEdited) {
                        mergedOrganize[docKey] = {
                            ...savedFields,
                            ...Object.fromEntries(Object.entries(existing).filter(([, v]) => v !== undefined && v !== '')),
                        };
                    } else {
                        mergedOrganize[docKey] = {
                            ...existing,
                            ...savedFields,
                        };
                    }
                }
                this._organize = mergedOrganize;
                this._refreshActiveFolderLevels();
            }
            this.requestUpdate();
        } catch (e) {
            // File does not exist yet or no read permission
        }
    }

    _scheduleSaveDocOrganizerJson(delayMs = 800) {
        this._jsonSaveDirty = true;
        clearTimeout(this._saveJsonTimer);
        this._saveJsonTimer = setTimeout(() => {
            this._saveDocOrganizerJson();
        }, delayMs);
    }

    async _saveDocOrganizerJson() {
        const target = this._destFolderHandle || this._folderHandle;
        if (!target || typeof target.getFileHandle !== 'function') return;
        // Coalesce overlapping writes so we never run two createWritable() streams at once
        if (this._jsonSaveInFlight) {
            this._jsonSaveDirty = true;
            return;
        }
        this._jsonSaveInFlight = true;
        this._jsonSaveDirty = false;
        try {
            const serializableDocs = { ...(this._loadedSavedDocs || {}) };
            for (const [docKey, org] of Object.entries(this._organize || {})) {
                if (!org || typeof org !== 'object') continue;
                serializableDocs[docKey] = {
                    category: org.category || '',
                    subCategory: org.subCategory || '',
                    thirdLevel: org.thirdLevel || '',
                    fourthLevel: org.fourthLevel || '',
                    date: org.date || '',
                    time: org.time || '',
                    what: org.what || '',
                    who: org.who || '',
                    toWhom: org.toWhom || '',
                    amount: org.amount || '',
                    ids: org.ids || '',
                    expiryDate: org.expiryDate || '',
                    dueDate: org.dueDate || '',
                    additional: org.additional || '',
                    importance: org.importance || 'normal',
                    tags: normalizeTagList(org.tags),
                    metadata: Array.isArray(org.metadata) ? org.metadata : [],
                    status: org.status || 'needs-work',
                    filed: Boolean(org.filed),
                };
            }
            const history = Array.isArray(this._seriesHistory) ? this._seriesHistory : await loadHistory().catch(() => []);
            const data = {
                version: 1,
                updatedAt: new Date().toISOString(),
                folderTree: {
                    categories: this._categories || [],
                    subCategories: this._subCategories || {},
                    subSubCategories: this._subSubCategories || {},
                    fourthSubCategories: this._fourthSubCategories || {},
                },
                parties: Array.from(new Set((this._knownParties || []).map(p => String(p || '').trim()).filter(Boolean)))
                    .sort((a, b) => a.localeCompare(b)),
                tags: normalizeTagList(this._knownTags || []).sort((a, b) => a.localeCompare(b)),
                series: Array.isArray(history) ? history : [],
                documents: serializableDocs,
                settings: {
                    brainModelId: this._brainModelId || '',
                    thumbSize: this._thumbSize,
                    viewMode: this._viewMode
                }
            };
            const fileHandle = await target.getFileHandle('doc-organizer.json', { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(JSON.stringify(data));
            await writable.close();
        } catch (e) {
            console.warn('Could not save doc-organizer.json:', e);
        } finally {
            this._jsonSaveInFlight = false;
            if (this._jsonSaveDirty) {
                this._scheduleSaveDocOrganizerJson(500);
            }
        }
    }

    _registerFolderInTree(category, subCategory = '', thirdLevel = '', fourthLevel = '') {
        if (!category) return;
        let changed = false;
        if (!this._categories.includes(category)) {
            this._categories = [...this._categories, category];
            changed = true;
        }
        if (subCategory) {
            const currentSubs = this._subCategoriesFor(category);
            if (!currentSubs.includes(subCategory)) {
                this._subCategories = {
                    ...this._subCategories,
                    [category]: [...currentSubs, subCategory]
                };
                changed = true;
            }
        }
        if (subCategory && thirdLevel) {
            const k = `${category}/${subCategory}`;
            const currentThirds = this._subSubCategories[k] || [];
            if (!currentThirds.includes(thirdLevel)) {
                this._subSubCategories = {
                    ...this._subSubCategories,
                    [k]: [...currentThirds, thirdLevel]
                };
                changed = true;
            }
        }
        if (subCategory && thirdLevel && fourthLevel) {
            const k = `${category}/${subCategory}/${thirdLevel}`;
            const currentFourths = this._fourthSubCategories[k] || [];
            if (!currentFourths.includes(fourthLevel)) {
                this._fourthSubCategories = {
                    ...this._fourthSubCategories,
                    [k]: [...currentFourths, fourthLevel]
                };
                changed = true;
            }
        }
        if (changed) this.requestUpdate();
    }

    /** Re-scan the master folder to refresh categories/subcategories without reopening the picker. */
    async _refreshMasterStructure() {
        const dest = this._destFolderHandle || this._folderHandle;
        if (!dest) { this._status = 'No master or scan folder set'; return; }
        try {
            const perm = await dest.queryPermission({mode: 'read'});
            if (perm !== 'granted' && (await dest.requestPermission({mode: 'read'})) !== 'granted') {
                this._status = 'Read permission denied on folder';
                return;
            }
            await this._scanMasterStructure(dest);
            this._status = `Refreshed master structure (${this._categories.length} categor${this._categories.length === 1 ? 'y' : 'ies'})`;
            this.requestUpdate();
        } catch (e) {
            this._status = `Refresh failed: ${e.message}`;
        }
    }

    /* ─────────── FSA folder picker ─────────── */

    async _openFolder({forcePicker = false} = {}) {
        try {
            if (this._folderHandle && !forcePicker) {
                if (this._scanNeedsPermission) {
                    const perm = await this._folderHandle.requestPermission({mode: 'readwrite'});
                    if (perm !== 'granted') {
                        this._status = 'Scan folder permission not granted';
                        this.requestUpdate();
                        return;
                    }
                    this._scanNeedsPermission = false;
                }
                await this._initializeWorkspaceIfReady();
                return;
            }

            if (!window.showDirectoryPicker) {
                this._status = 'Folder picker not supported in this browser — opening file chooser fallback';
                this._triggerFileInput();
                return;
            }

            const dirHandle = await window.showDirectoryPicker({mode: 'readwrite'});
            this._folderHandle = dirHandle;
            this._scanNeedsPermission = false;
            if (this._rememberFolders) {
                try {
                    await setConfig('scan-folder-handle', dirHandle);
                    await FolderStore.setHandle(dirHandle, 'doc-organizer-scan-folder');
                } catch (e) {
                    console.warn('Could not save scan folder handle:', e);
                }
            }
            await this._initializeWorkspaceIfReady();
        } catch (e) {
            if (e.name !== 'AbortError') {
                this._status = `Error: ${e.message}`;
                console.warn('Open scan folder error:', e);
            }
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
            } else if (ext === 'odt') {
                try {
                    const { parseOdt } = await import('./odt-renderer.js');
                    const parsed = await parseOdt(file);
                    if (parsed.thumbBlob) {
                        return { thumbUrl: URL.createObjectURL(parsed.thumbBlob), blob: parsed.thumbBlob, text: parsed.text, odtHtml: parsed.html };
                    }
                    ctx.fillStyle = '#0e7490'; // OpenDocument Teal
                    ctx.fillRect(0, 0, 200, 30);
                    ctx.fillStyle = '#fff';
                    ctx.font = 'bold 12px sans-serif';
                    ctx.fillText('ODT DOCUMENT', 10, 20);
                    contentText = (parsed.text || '').slice(0, 300);
                    if (contentText) {
                        ctx.fillStyle = '#333';
                        ctx.font = '8px monospace';
                        const lines = contentText.split('\n');
                        let y = 45;
                        for (const line of lines) {
                            if (y > 240) break;
                            const wrapped = line.match(/.{1,35}/g) || [];
                            for (const w of wrapped) {
                                ctx.fillText(w, 10, y);
                                y += 10;
                                if (y > 240) break;
                            }
                        }
                    }
                    const blob = await canvas.convertToBlob({type: 'image/png'});
                    return { thumbUrl: URL.createObjectURL(blob), blob, text: parsed.text, odtHtml: parsed.html };
                } catch (odtErr) {
                    console.warn('ODT parse failed:', odtErr);
                    ctx.fillStyle = '#0e7490';
                    ctx.fillRect(0, 0, 200, 30);
                    ctx.fillStyle = '#fff';
                    ctx.font = 'bold 12px sans-serif';
                    ctx.fillText('ODT DOCUMENT', 10, 20);
                    contentText = 'OpenDocument Text file';
                }
            } else if (ext === 'txt' || ext === 'md') {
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

    async _openDestFolder({forcePicker = false} = {}) {
        try {
            if (this._destFolderHandle && !forcePicker) {
                if (this._destNeedsPermission) {
                    const perm = await this._destFolderHandle.requestPermission({mode: 'readwrite'});
                    if (perm !== 'granted') {
                        this._status = 'Master folder permission not granted';
                        this.requestUpdate();
                        return;
                    }
                    this._destNeedsPermission = false;
                }
                this._thumbCacheDirHandle = null;
                await this._initializeWorkspaceIfReady();
                return;
            }

            if (!window.showDirectoryPicker) {
                this._status = 'Folder picker not supported in this browser — opening file chooser fallback';
                this._triggerFileInput();
                return;
            }

            const dirHandle = await window.showDirectoryPicker({mode: 'readwrite'});
            this._destFolderHandle = dirHandle;
            this._destNeedsPermission = false;
            this._thumbCacheDirHandle = null;
            this._archiveDirHandles = new Map();
            this._archiveScannedDirs = new Set();
            if (this._rememberFolders) {
                try {
                    await setConfig('dest-folder-handle', dirHandle);
                    await FolderStore.setHandle(dirHandle, 'doc-organizer-master-folder');
                    await FolderStore.setHandle(dirHandle, 'hoard-docs-root');
                } catch (e) {
                    console.warn('Could not save master folder handle:', e);
                }
            }
            await this._initializeWorkspaceIfReady();
        } catch (e) {
            if (e.name !== 'AbortError') {
                this._status = `Error: ${e.message}`;
                console.warn('Open master folder error:', e);
            }
        }
    }

    _handleWorkerMessage(data, workerIndex) {
        if (workerIndex >= 0) {
            this._workerStates[workerIndex] = false; // Mark idle
            this._processTaskQueue();
        }

        const timer = this._taskTimers?.get(data.id);
        if (timer) {
            clearTimeout(timer);
            this._taskTimers.delete(data.id);
        }

        const task = this._pendingTasks.get(data.id);
        if (!task) return;
        this._pendingTasks.delete(data.id);
        
        if (!this._workerMessageBatch) {
            this._workerMessageBatch = [];
            setTimeout(() => this._flushWorkerMessages(), 30);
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
                const errMsg = data.error || 'Preview render failed';
                this._reportError(`Preview failed (${task.source})`, errMsg);
                nextFiles = nextFiles.map(f => (
                    f.source === task.source && (data.pageNum == null || f.pageNum === data.pageNum)
                ) ? { ...f, loading: false, thumbError: errMsg } : f);
                continue;
            }

            const { blob, totalPages, text, items, pageNum } = data;
            const thumbUrl = blob ? URL.createObjectURL(blob) : null;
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
                if (blob && isPdf(task.source) && task.meta) {
                    const cacheKey = this._thumbCacheKey({ name: task.source, size: task.meta.size, lastModified: task.meta.lastModified }, task.source, 1);
                    this._writeCachedThumb(cacheKey, blob, thumbUrl);
                }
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
                        const isSplitMode = this._viewMode === 'split';
                        return {
                            ...f,
                            thumbUrl: thumbUrl || f.thumbUrl,
                            totalPages,
                            loading: isSplitMode ? false : totalPages > 1,
                            thumbError: null,
                            ocrData,
                            meta: task.meta,
                        };
                    }
                    return f;
                });
                // In Split Mode, register lightweight placeholders for p2..pN without eagerly rendering all canvases
                if (this._viewMode === 'split' && totalPages > 1 && isPdf(task.source)) {
                    for (let p = 2; p <= totalPages; p++) {
                        if (!nextFiles.some(x => x.source === task.source && x.pageNum === p)) {
                            nextFiles.push({
                                name: `${task.source} — p${p}`,
                                handle: task.handle,
                                thumbUrl: null,
                                size: 0,
                                type: 'pdf',
                                source: task.source,
                                pageNum: p,
                                totalPages,
                                file: null,
                                rotation: 0,
                                meta: task.meta,
                                loading: false,
                                ocrData: null,
                            });
                        }
                    }
                }
            } else {
                if (blob && isPdf(task.source) && task.meta) {
                    const cacheKey = this._thumbCacheKey({ name: task.source, size: task.meta.size, lastModified: task.meta.lastModified }, task.source, pageNum);
                    this._writeCachedThumb(cacheKey, blob, thumbUrl);
                }
                const existingIdx = nextFiles.findIndex(f => f.source === task.source && f.pageNum === pageNum);
                const newPage = {
                    name: `${task.source} — p${pageNum}`, handle: task.handle, thumbUrl, size: blob?.size || 0,
                    type: 'image', source: task.source, pageNum, totalPages,
                    file: blob ? new File([blob], `${task.source}_p${pageNum}.jpg`, { type: 'image/jpeg' }) : null,
                    rotation: 0, meta: task.meta, loading: false,
                    ocrData: (text && text.length > 10) ? { text, items, words: [], fields: extractFields(text) } : null
                };
                if (existingIdx >= 0) nextFiles[existingIdx] = newPage;
                else nextFiles.push(newPage);
                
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
        if (this._viewMode !== 'split' && this._files.some(f => f.type === 'pdf' && f.pageNum === 1 && f.totalPages > 1 && !f.queueStarted)) {
            this._startRemainingPagesQueue();
        }
    }

    async _getPdfJs() {
        if (!this._pdfjsPromise) {
            const installPolyfills = () => {
                if (typeof Uint8Array !== 'undefined' && typeof Uint8Array.prototype.toHex !== 'function') {
                    Uint8Array.prototype.toHex = function () {
                        let s = '';
                        for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0');
                        return s;
                    };
                }
                if (typeof Map !== 'undefined' && typeof Map.prototype.getOrInsert !== 'function') {
                    Map.prototype.getOrInsert = function (key, defaultValue) {
                        if (this.has(key)) return this.get(key);
                        this.set(key, defaultValue);
                        return defaultValue;
                    };
                }
                if (typeof Map !== 'undefined' && typeof Map.prototype.getOrInsertComputed !== 'function') {
                    Map.prototype.getOrInsertComputed = function (key, cb) {
                        if (this.has(key)) return this.get(key);
                        const val = cb(key);
                        this.set(key, val);
                        return val;
                    };
                }
                if (typeof WeakMap !== 'undefined' && typeof WeakMap.prototype.getOrInsertComputed !== 'function') {
                    WeakMap.prototype.getOrInsertComputed = function (key, cb) {
                        if (this.has(key)) return this.get(key);
                        const val = cb(key);
                        this.set(key, val);
                        return val;
                    };
                }
            };
            installPolyfills();
            this._pdfjsPromise = import('/node_modules/pdfjs-dist/build/pdf.mjs').then(lib => {
                const workerUrl = new URL('/node_modules/pdfjs-dist/build/pdf.worker.mjs', location.origin).href;
                const needsWorkerShim = !Uint8Array.prototype.toHex.toString().includes('[native code]')
                    || !Map.prototype.getOrInsertComputed.toString().includes('[native code]');
                if (needsWorkerShim) {
                    const shim = `(${installPolyfills.toString()})();\nimport ${JSON.stringify(workerUrl)};`;
                    lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([shim], {type: 'text/javascript'}));
                } else {
                    lib.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
                }
                return lib;
            });
        }
        return this._pdfjsPromise;
    }

    _getScopeGen(scope = 'detail') {
        this._queueGen ??= {};
        return this._queueGen[scope] || 0;
    }

    _cancelScopeTasks(scope = 'detail') {
        this._queueGen ??= {};
        this._queueGen[scope] = (this._queueGen[scope] || 0) + 1;

        // 1. Drop queued PDF tasks in this scope
        if (this._pdfTaskQueue?.length) {
            const kept = [];
            for (const t of this._pdfTaskQueue) {
                if ((t.scope || 'detail') === scope) {
                    const timer = this._taskTimers?.get(t.id);
                    if (timer) { clearTimeout(timer); this._taskTimers.delete(t.id); }
                    this._pendingTasks.delete(t.id);
                } else {
                    kept.push(t);
                }
            }
            this._pdfTaskQueue = kept;
        }

        // 2. Cancel in-flight PDF tasks in this scope
        if (this._pdfInFlight?.size) {
            for (const [taskId, entry] of [...this._pdfInFlight.entries()]) {
                if ((entry.scope || 'detail') === scope) {
                    const timer = this._taskTimers?.get(taskId);
                    if (timer) { clearTimeout(timer); this._taskTimers.delete(taskId); }
                    this._pendingTasks.delete(taskId);
                    this._pdfInFlight.delete(taskId);
                    try { entry.cancel?.(); } catch {}
                }
            }
        }

        // 3. Drop queued image tasks in this scope
        if (this._taskQueue?.length) {
            const kept = [];
            for (const t of this._taskQueue) {
                if ((t.scope || 'detail') === scope) {
                    const timer = this._taskTimers?.get(t.id);
                    if (timer) { clearTimeout(timer); this._taskTimers.delete(t.id); }
                    this._pendingTasks.delete(t.id);
                } else {
                    kept.push(t);
                }
            }
            this._taskQueue = kept;
        }

        // 4. Clear pending metadata & timers for any remaining tasks in this scope
        for (const [taskId, meta] of [...this._pendingTasks.entries()]) {
            if ((meta.scope || 'detail') === scope) {
                const timer = this._taskTimers?.get(taskId);
                if (timer) { clearTimeout(timer); this._taskTimers.delete(taskId); }
                this._pendingTasks.delete(taskId);
            }
        }

        // 5. Reset loading flag on cancelled detail docs so revisiting them re-enqueues cleanly
        if (scope === 'detail' && this._files?.length) {
            let changed = false;
            const nextFiles = this._files.map(f => {
                if (f.loading && !f.thumbUrl) {
                    changed = true;
                    return { ...f, loading: false, queueStarted: false };
                }
                if (f.queueStarted && f.totalPages > 1) {
                    const loadedCount = this._files.filter(x => x.source === f.source).length;
                    if (loadedCount < f.totalPages) {
                        changed = true;
                        return { ...f, loading: false, queueStarted: false };
                    }
                }
                return f;
            });
            if (changed) this._files = nextFiles;
        }
    }

    async _getPdfWorkerPool() {
        if (!this._pdfWorkerPool) {
            const pdfjsLib = await this._getPdfJs();
            this._pdfWorkerPool = [];
            for (let i = 0; i < this._pdfWorkerPoolSize; i++) {
                try {
                    this._pdfWorkerPool.push(new pdfjsLib.PDFWorker({ name: `doc-org-pdf-${i}` }));
                } catch {
                    this._pdfWorkerPool.push(null);
                }
            }
        }
        return this._pdfWorkerPool;
    }

    async _runPdfTask(taskData, workerSlot) {
        const { id, name, file, pageNum = 1, scale = 1.25, scope = 'detail', gen = 0, onDone, quality = 0.85, extractText = true, cacheKey = '', skipCanvas = false } = taskData;
        const isCancelled = () => gen !== this._getScopeGen(scope);
        let activeRenderTask = null;
        let transientPdf = null;
        const cancelFn = () => {
            try { activeRenderTask?.cancel(); } catch {}
        };
        this._pdfInFlight.set(id, { scope, gen, cancel: cancelFn });
        this._startTaskTimeout(taskData, -1, { isPdfSlot: true });

        try {
            if (isCancelled()) return;

            // Check cache first (memory -> disk) for fast return
            const effectiveCacheKey = cacheKey || (file ? this._thumbCacheKey(file, name, pageNum) : '');
            if (onDone && effectiveCacheKey) {
                const hit = await this._readCachedThumb(effectiveCacheKey);
                if (hit) {
                    if (!isCancelled()) onDone(hit, null);
                    return;
                }
            }
            if (isCancelled()) return;

            const pdfjsLib = await this._getPdfJs();
            if (isCancelled()) return;
            const pool = await this._getPdfWorkerPool();
            if (isCancelled()) return;
            const pdfWorker = pool?.[workerSlot] || undefined;

            let pdf = null;
            if (onDone) {
                // Archive/one-shot thumbnail: open on this slot's worker and destroy immediately after page 1
                const arrayBuf = await file.arrayBuffer();
                if (isCancelled()) return;
                const loadingTask = pdfjsLib.getDocument({
                    data: arrayBuf,
                    ...(pdfWorker ? { worker: pdfWorker } : {}),
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    isEvalSupported: false,
                    verbosity: 0,
                });
                transientPdf = await loadingTask.promise;
                pdf = transientPdf;
            } else {
                // Detail/Grid document: cache PDFDocumentProxy per file so multi-page renders are instant
                this._pdfDocCache ??= new Map();
                const docKey = `${file.name}_${file.size}_${file.lastModified}`;
                let pdfPromise = this._pdfDocCache.get(docKey);
                if (!pdfPromise) {
                    const arrayBuf = await file.arrayBuffer();
                    if (isCancelled()) return;
                    pdfPromise = pdfjsLib.getDocument({
                        data: arrayBuf,
                        ...(pdfWorker ? { worker: pdfWorker } : {}),
                        cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                        cMapPacked: true,
                        standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                        isEvalSupported: false,
                        verbosity: 0,
                    }).promise;
                    this._pdfDocCache.set(docKey, pdfPromise);
                    if (this._pdfDocCache.size > 10) {
                        const firstKey = this._pdfDocCache.keys().next().value;
                        const oldPromise = this._pdfDocCache.get(firstKey);
                        this._pdfDocCache.delete(firstKey);
                        oldPromise?.then(d => d?.destroy?.()).catch(() => {});
                    }
                }
                pdf = await pdfPromise;
            }
            if (isCancelled()) return;

            const totalPages = pdf.numPages;

            let mdText = '';
            if (!onDone && pageNum === 1) {
                try {
                    const attachments = await pdf.getAttachments();
                    for (const att of Object.values(attachments || {})) {
                        if (!/\.md$/i.test(att.filename || '')) continue;
                        mdText = new TextDecoder().decode(att.content);
                        break;
                    }
                } catch {}
            }
            if (isCancelled()) return;

            const pdfPage = await pdf.getPage(pageNum);
            if (isCancelled()) { pdfPage.cleanup(); return; }

            const viewport = pdfPage.getViewport({ scale: Math.min(scale, 1.5) });
            let blob = null;
            if (!skipCanvas) {
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(viewport.width));
                canvas.height = Math.max(1, Math.floor(viewport.height));
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);

                activeRenderTask = pdfPage.render({ canvasContext: ctx, viewport });
                await activeRenderTask.promise;
                activeRenderTask = null;
                if (isCancelled()) { pdfPage.cleanup(); return; }

                blob = await new Promise((resolve, reject) => {
                    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Canvas toBlob returned null')), 'image/jpeg', quality);
                });
                canvas.width = 0;
                canvas.height = 0;
            }

            let text = '';
            let items = [];
            if (extractText && !onDone) {
                try {
                    const textContent = await pdfPage.getTextContent();
                    text = textContent.items.map(it => it.str).join(' ').trim();
                    items = textContent.items.map(it => {
                        const tx = pdfjsLib.Util.transform(viewport.transform, it.transform);
                        return {
                            str: it.str,
                            x: (tx[4] / viewport.width) * 100,
                            y: ((viewport.height - tx[5] - (it.height || 12)) / viewport.height) * 100,
                            w: (it.width / viewport.width) * 100,
                            h: (it.height / viewport.height) * 100
                        };
                    });
                } catch {}
            }
            pdfPage.cleanup();
            if (isCancelled()) return;

            if (onDone) {
                const thumbUrl = URL.createObjectURL(blob);
                if (effectiveCacheKey) {
                    this._writeCachedThumb(effectiveCacheKey, blob, thumbUrl);
                }
                onDone(thumbUrl, blob);
            } else {
                this._handleWorkerMessage({
                    id,
                    success: true,
                    blob,
                    totalPages,
                    text,
                    mdText,
                    items,
                    pageNum,
                }, -1);
            }
        } catch (err) {
            // Silently ignore expected cancellation errors
            if (isCancelled() || err?.name === 'RenderingCancelledException') return;
            if (onDone) {
                onDone(null, null, err);
            } else {
                this._handleWorkerMessage({
                    id,
                    pageNum,
                    name,
                    success: false,
                    error: err?.message || String(err),
                }, -1);
            }
        } finally {
            if (transientPdf) {
                try { await transientPdf.destroy(); } catch {}
            }
            const timer = this._taskTimers?.get(id);
            if (timer) {
                clearTimeout(timer);
                this._taskTimers.delete(id);
            }
            this._pdfInFlight.delete(id);
            this._pdfWorkerBusy[workerSlot] = false;
            this._processPdfTaskQueue();
        }
    }

    _processPdfTaskQueue() {
        for (let i = 0; i < this._pdfWorkerPoolSize; i++) {
            while (!this._pdfWorkerBusy[i] && this._pdfTaskQueue.length > 0) {
                const taskData = this._pdfTaskQueue.shift();
                if (taskData.gen !== this._getScopeGen(taskData.scope || 'detail')) {
                    this._pendingTasks.delete(taskData.id);
                    continue;
                }
                this._pdfWorkerBusy[i] = true;
                this._runPdfTask(taskData, i);
                break;
            }
        }
    }

    _startTaskTimeout(taskData, workerIndex = -1, { isPdfSlot = false } = {}) {
        const scope = taskData.scope || 'detail';
        const gen = taskData.gen ?? this._getScopeGen(scope);
        const timer = setTimeout(() => {
            this._taskTimers?.delete(taskData.id);
            // Ignore timeout if task was cancelled when user navigated away
            if (gen !== this._getScopeGen(scope)) return;
            if (workerIndex >= 0) {
                this._workerStates[workerIndex] = false;
                this._processTaskQueue();
            }
            if (isPdfSlot) {
                const inflight = this._pdfInFlight?.get(taskData.id);
                if (inflight) {
                    try { inflight.cancel?.(); } catch {}
                    this._pdfInFlight.delete(taskData.id);
                }
            }
            if (this._pendingTasks.has(taskData.id)) {
                this._pendingTasks.delete(taskData.id);
                const errMsg = 'Preview render timed out';
                this._reportError(`Preview timeout (${taskData.name})`, errMsg);
                this._files = this._files.map(f => {
                    if (f.source === taskData.name && (f.pageNum === taskData.pageNum || (!taskData.pageNum && f.pageNum === 1))) {
                        return { ...f, loading: false, thumbError: errMsg };
                    }
                    return f;
                });
                this.requestUpdate();
            }
        }, 25000);
        this._taskTimers?.set(taskData.id, timer);
    }

    _enqueueTask(taskData) {
        const scope = taskData.scope || 'detail';
        const priority = taskData.priority ?? (scope === 'detail' ? 0 : scope.startsWith('archive') ? 1 : 2);
        const gen = taskData.gen ?? this._getScopeGen(scope);
        const enriched = { ...taskData, scope, priority, gen };

        if (enriched.type === 'pdf') {
            const existingIdx = this._pdfTaskQueue.findIndex(t => t.id === enriched.id);
            if (existingIdx >= 0) {
                this._pdfTaskQueue[existingIdx] = enriched;
            } else {
                this._pdfTaskQueue.push(enriched);
            }
            this._pdfTaskQueue.sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2));
            this._processPdfTaskQueue();
            return;
        }
        const existingIdx = this._taskQueue.findIndex(t => t.id === enriched.id);
        if (existingIdx >= 0) {
            this._taskQueue[existingIdx] = enriched;
        } else {
            this._taskQueue.push(enriched);
        }
        this._taskQueue.sort((a, b) => (a.priority ?? 2) - (b.priority ?? 2));
        this._processTaskQueue();
    }

    _ensureImageWorker(i) {
        if (!this._workerPool[i]) {
            const worker = new Worker(new URL('./thumb-worker.js', import.meta.url), { type: 'module' });
            worker.onmessage = (e) => this._handleWorkerMessage(e.data, i);
            worker.onerror = (err) => {
                console.error(`Thumb worker ${i} error:`, err);
                this._reportError('Thumbnail worker error', err?.message || 'Worker crashed');
                this._workerStates[i] = false;
                this._processTaskQueue();
            };
            this._workerPool[i] = worker;
        }
        return this._workerPool[i];
    }

    _processTaskQueue() {
        for (let i = 0; i < this._workerPoolSize; i++) {
            while (!this._workerStates[i] && this._taskQueue.length > 0) {
                const taskData = this._taskQueue.shift();
                if (taskData.gen !== this._getScopeGen(taskData.scope || 'detail')) {
                    this._pendingTasks.delete(taskData.id);
                    continue;
                }
                this._workerStates[i] = true; // Mark busy
                this._startTaskTimeout(taskData, i);
                try {
                    const { onDone, ...workerPayload } = taskData;
                    const worker = this._ensureImageWorker(i);
                    worker.postMessage(workerPayload);
                } catch (e) {
                    console.error('postMessage to worker failed:', e);
                    const timer = this._taskTimers?.get(taskData.id);
                    if (timer) {
                        clearTimeout(timer);
                        this._taskTimers.delete(taskData.id);
                    }
                    this._workerStates[i] = false;
                }
                break;
            }
        }
    }

    async _ensureEntryLoaded(idx, { scope = 'detail' } = {}) {
        if (!this._allEntries || !this._allEntries[idx]) return;
        const entry = this._allEntries[idx];
        const groupKey = baseName(entry.name);

        const existingFirst = this._files.find(f => baseName(f.source || f.name) === groupKey && (f.pageNum || 1) === 1);
        if (existingFirst) {
            // If a previous render was cancelled before finishing, re-enqueue it now!
            const isImg = isImage(entry.name);
            const isPdfFile = isPdf(entry.name);
            const isDocFile = isDoc(entry.name);
            if (!existingFirst.thumbUrl && !existingFirst.loading && !isImg) {
                let file = existingFirst.file || entry.file;
                if (!file && entry.handle) {
                    try { file = await entry.handle.getFile(); entry.file = file; } catch {}
                }
                if (file) {
                    const taskId = `${entry.name}_p1`;
                    const gen = this._getScopeGen(scope);
                    this._files = this._files.map(f => (f.source === entry.name && (f.pageNum || 1) === 1) ? { ...f, file, loading: true, thumbError: null } : f);
                    this._pendingTasks.set(taskId, { source: entry.name, handle: entry.handle, meta: existingFirst.meta, scope, gen });
                    if (!isDocFile) {
                        this._enqueueTask({
                            id: taskId,
                            name: entry.name,
                            file,
                            type: isPdfFile ? 'pdf' : 'image',
                            pageNum: 1,
                            scope,
                            priority: scope === 'detail' ? 0 : 2,
                            gen,
                        });
                    }
                }
            } else if (existingFirst.type === 'pdf' && existingFirst.totalPages > 1) {
                const loadedPages = this._files.filter(f => f.source === existingFirst.source).length;
                if (loadedPages < existingFirst.totalPages) {
                    this._startRemainingPagesQueue();
                }
            }
            return;
        }

        let file = entry.file;
        if (!file && entry.handle) {
            try {
                file = await entry.handle.getFile();
                entry.file = file;
            } catch (e) {
                console.warn(`Could not get file for ${entry.name}:`, e);
            }
        }

        const isImg = isImage(entry.name);
        const isPdfFile = isPdf(entry.name);
        const isDocFile = isDoc(entry.name);

        let blobUrl = '';
        if (file) {
            try {
                const blob = (isPdfFile || isPdf(entry.name))
                    ? new Blob([file], {type: 'application/pdf'})
                    : file;
                blobUrl = URL.createObjectURL(blob);
            } catch (e) {
                console.warn('Could not create blobUrl', e);
            }
        }

        let cachedThumbUrl = null;
        if (file && isPdfFile) {
            cachedThumbUrl = await this._readCachedThumb(this._thumbCacheKey(file, entry.name, 1));
        }

        const docItem = {
            name: entry.name,
            handle: entry.handle,
            file: file,
            blobUrl: blobUrl,
            thumbUrl: isImg ? blobUrl : cachedThumbUrl,
            source: entry.name,
            pageNum: 1,
            totalPages: 1,
            loading: !isImg && !cachedThumbUrl,
            type: isImg ? 'image' : (isPdfFile ? 'pdf' : (isDocFile ? 'doc' : 'other')),
            rotation: 0,
            meta: { size: file?.size || 0, lastModified: file?.lastModified || Date.now() }
        };

        this._files = [...this._files, docItem];
        this._autoStage(groupKey, [docItem]);

        if (file) {
            const taskId = `${entry.name}_p1`;
            const gen = this._getScopeGen(scope);
            this._pendingTasks.set(taskId, { source: entry.name, handle: entry.handle, meta: docItem.meta, scope, gen });
            if (isDocFile) {
                this._generateDocThumbnail(file, ext(entry.name)).then(async (res) => {
                    const isObj = res && typeof res === 'object';
                    const blob = isObj ? res.blob : await (await fetch(res)).blob();
                    if (isObj && res.odtHtml) {
                        this._files = this._files.map(f => f.source === entry.name ? { ...f, odtHtml: res.odtHtml } : f);
                    }
                    this._handleWorkerMessage({
                        id: taskId,
                        success: true,
                        blob,
                        totalPages: 1,
                        text: isObj ? (res.text || '') : '',
                        pageNum: 1
                    }, -1);
                }).catch(err => {
                    console.warn('Doc thumbnail error:', err);
                    this._files = this._files.map(f => f.source === entry.name ? {...f, loading: false} : f);
                });
            } else {
                // On desktop iframe Split Mode or when a cached thumb already exists, skip expensive canvas render
                // and only extract totalPages + embedded .md + OCR text layer!
                const skipCanvas = Boolean(isPdfFile && (cachedThumbUrl || (scope === 'detail' && this._usePdfIframe)));
                this._enqueueTask({
                    id: taskId,
                    name: entry.name,
                    file,
                    type: isPdfFile ? 'pdf' : 'image',
                    pageNum: 1,
                    scope,
                    priority: scope === 'detail' ? 0 : 2,
                    gen,
                    skipCanvas,
                });
            }
        }
        this.requestUpdate();

        // Quietly prefetch Document N+1 in Split Mode so clicking "File it" or Next is instant
        if (scope === 'detail' && this._viewMode === 'split' && this._allEntries && idx + 1 < this._allEntries.length) {
            this._schedulePrefetchNext(idx + 1);
        }
    }

    _schedulePrefetchNext(nextIdx) {
        clearTimeout(this._prefetchTimer);
        this._prefetchTimer = setTimeout(async () => {
            if (this._viewMode !== 'split' || !this._allEntries?.[nextIdx]) return;
            const entry = this._allEntries[nextIdx];
            if (!entry || entry.file || !entry.handle) return;
            try {
                entry.file = await entry.handle.getFile();
            } catch {}
        }, 250);
    }

    _revokeFileUrls(items) {
        if (!items?.length) return;
        for (const f of items) {
            if (f?.blobUrl && f.blobUrl.startsWith('blob:')) {
                try { URL.revokeObjectURL(f.blobUrl); } catch {}
            }
            if (f?.thumbUrl && f.thumbUrl.startsWith('blob:') && f.thumbUrl !== f.blobUrl) {
                // Only revoke if not held in memory thumb LRU cache
                let inCache = false;
                if (this._memThumbCache) {
                    for (const v of this._memThumbCache.values()) {
                        if (v === f.thumbUrl) { inCache = true; break; }
                    }
                }
                if (!inCache) {
                    try { URL.revokeObjectURL(f.thumbUrl); } catch {}
                }
            }
        }
    }

    _refreshActiveFolderLevels() {
        const src = this._sources?.[this._activeSourceIdx];
        const o = src ? this._organize?.[src.name] : null;
        if (!o) return;
        if (o.category) this._refreshLevel1(o.category);
        if (o.subCategory) this._refreshLevel2(o.category, o.subCategory);
        if (o.thirdLevel) this._refreshLevel3(o.category, o.subCategory, o.thirdLevel);
    }

    async _goToNextDocument() {
        const total = (this._allEntries && this._allEntries.length > 0)
            ? this._allEntries.length
            : this._sources.length;
        if (total <= 0) return;
        const nextIdx = Math.min(total - 1, this._activeSourceIdx + 1);
        if (nextIdx === this._activeSourceIdx) return;
        this._cancelScopeTasks('detail');
        this._activeSourceIdx = nextIdx;
        this._activePageInSource = 0;
        await this._ensureEntryLoaded(nextIdx, { scope: 'detail' });
        this._refreshActiveFolderLevels();
        this._status = `Document ${nextIdx + 1} of ${total}`;
    }

    async _goToPrevDocument() {
        const total = (this._allEntries && this._allEntries.length > 0)
            ? this._allEntries.length
            : this._sources.length;
        if (total <= 0) return;
        const prevIdx = Math.max(0, this._activeSourceIdx - 1);
        if (prevIdx === this._activeSourceIdx) return;
        this._cancelScopeTasks('detail');
        this._activeSourceIdx = prevIdx;
        this._activePageInSource = 0;
        await this._ensureEntryLoaded(prevIdx, { scope: 'detail' });
        this._refreshActiveFolderLevels();
        this._status = `Document ${prevIdx + 1} of ${total}`;
    }

    async _ensureSplitPageCanvas(src, pageIdx = 0) {
        const pg = src?.pages?.[pageIdx];
        if (!pg) return;
        const f = this._files[pg.index];
        if (!f || f.thumbUrl || f.loading) return;
        const sourceName = f.source || src.name;
        if (!isPdf(sourceName)) return;
        const firstPage = this._files.find(x => x.source === sourceName && (x.pageNum || 1) === 1);
        let file = firstPage?.file || f.file;
        if (!file && (firstPage?.handle || f.handle)) {
            try { file = await (firstPage?.handle || f.handle).getFile(); } catch {}
        }
        if (!file) return;
        const pageNum = f.pageNum || (pageIdx + 1);
        const taskId = `${sourceName}_p${pageNum}`;
        if (this._pendingTasks.has(taskId)) return;
        const scope = 'detail';
        const gen = this._getScopeGen(scope);
        this._pendingTasks.set(taskId, { source: sourceName, handle: firstPage?.handle || f.handle, meta: f.meta || firstPage?.meta, scope, gen });
        this._enqueueTask({
            id: taskId,
            name: sourceName,
            file,
            type: 'pdf',
            pageNum,
            scope,
            priority: 0,
            gen,
            skipCanvas: false,
        });
    }

    _selectSplitPage(src, nextPageIdx) {
        this._activePageInSource = nextPageIdx;
        if (!this._usePdfIframe) {
            this._ensureSplitPageCanvas(src, nextPageIdx);
        }
    }

    _toggleViewMode() {
        if (this._viewMode === 'grid') {
            this._cancelScopeTasks('grid');
            this._viewMode = 'split';
            this._ensureEntryLoaded(this._activeSourceIdx || 0, { scope: 'detail' });
        } else {
            this._cancelScopeTasks('detail');
            this._viewMode = 'grid';
            if (this._loadedEntriesCount < 10) {
                this._loadMoreEntries(10);
            }
        }
    }

    async _scanFolder(dirHandle = this._folderHandle, { skipMasterScan = false } = {}) {
        if (!dirHandle || (!this._isDemoMode && !this._bothFoldersReady)) {
            this._processing = false;
            return;
        }
        this._cancelScopeTasks('detail');
        this._cancelScopeTasks('grid');
        this._revokeFileUrls(this._files);
        this._processing = true;
        this._status = 'Listing files...';
        this._files = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._editorFile = null;
        this._editorIndex = -1;
        this._editorDialogOpen = false;
        this._activeSourceIdx = 0;
        this._activePageInSource = 0;
        this._organize = {};
        this._pendingTasks.clear();

        const entries = [];
        const iter = dirHandle.entries ? dirHandle.entries() : dirHandle;
        for await (const [name, handle] of iter) {
            if (handle.kind === 'file' && isSupported(name)) {
                entries.push({name, handle});
            }
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));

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

        // Only scan master tree if not already hydrated or explicitly skipped
        if (!skipMasterScan && !this._masterTreeHydrated && this._destFolderHandle) {
            try {
                await this._scanMasterStructure(this._destFolderHandle, { shallow: true });
            } catch (e) {
                console.warn('Could not refresh tree when loading documents:', e);
            }
        }

        if (this._viewMode === 'split') {
            this._activeSourceIdx = 0;
            this._activePageInSource = 0;
            if (documents.length > 0) {
                await this._ensureEntryLoaded(0, { scope: 'detail' });
                this._status = `Document 1 of ${documents.length}`;
            } else {
                this._status = 'Folder is empty';
            }
        } else {
            this._status = `Loaded ${Math.min(10, documents.length)} of ${documents.length} document(s)`;
            await this._loadMoreEntries(10);
            this._startRemainingPagesQueue();
        }
        this._loadDuplicatesJson();
    }

    async _loadMoreEntries(limit = 10) {
        if (!this._allEntries || this._loadedEntriesCount >= this._allEntries.length) return;
        
        this._processing = true;
        const scope = 'grid';
        const gen = this._getScopeGen(scope);
        const batchSize = typeof limit === 'number' ? limit : 10;
        const start = this._loadedEntriesCount;
        const end = Math.min(start + batchSize, this._allEntries.length);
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
                meta: { size: 0, lastModified: Date.now() }
            };
            newFiles.push(placeholder);
            this._autoStage(groupKey, [placeholder]);
        }
        this._files = [...this._files, ...newFiles];
        
        for (const entry of chunk) {
            const {name, handle} = entry;
            const file = handle ? await handle.getFile() : entry.file;
            let cachedThumbUrl = null;
            if (file && isPdf(name)) {
                cachedThumbUrl = await this._readCachedThumb(this._thumbCacheKey(file, name, 1));
            }
            this._files = this._files.map(f => f.source === name && f.pageNum === 1 ? { ...f, file, ...(cachedThumbUrl ? { thumbUrl: cachedThumbUrl, loading: false } : {}) } : f);
            const taskId = `${name}_p1`;
            this._pendingTasks.set(taskId, { source: name, handle, meta: { size: file.size, lastModified: file.lastModified }, scope, gen });
            
            if (isDoc(name)) {
                const res = await this._generateDocThumbnail(file, ext(name));
                const isObj = res && typeof res === 'object';
                const blob = isObj ? res.blob : (res ? await (await fetch(res)).blob() : null);
                if (isObj && res.odtHtml) {
                    this._files = this._files.map(f => f.source === name ? { ...f, odtHtml: res.odtHtml } : f);
                }
                this._handleWorkerMessage({
                    id: taskId,
                    success: true,
                    blob,
                    totalPages: 1,
                    text: isObj ? (res.text || '') : '',
                    pageNum: 1
                }, -1);
            } else {
                this._enqueueTask({
                    id: taskId,
                    name,
                    file,
                    type: isPdf(name) ? 'pdf' : 'image',
                    pageNum: 1,
                    scope,
                    priority: 2,
                    gen,
                });
            }
        }
        this._processing = false;
    }

    async _startRemainingPagesQueue() {
        const isSplit = this._viewMode === 'split';
        const scope = isSplit ? 'detail' : 'grid';
        const gen = this._getScopeGen(scope);
        const activeEntry = isSplit && this._allEntries?.[this._activeSourceIdx]
            ? this._allEntries[this._activeSourceIdx].name
            : null;

        const pdfsWithMorePages = this._files.filter(f =>
            f.type === 'pdf' && f.pageNum === 1 && f.totalPages > 1 && !f.queueStarted
            && (!isSplit || !activeEntry || f.source === activeEntry)
        );
        for (const f of pdfsWithMorePages) {
            if (gen !== this._getScopeGen(scope)) return;
            f.queueStarted = true;
            const entry = this._allEntries.find(e => e.name === f.source);
            if (!entry) continue;
            const file = entry.file || (entry.handle ? await entry.handle.getFile() : null);
            if (!file || gen !== this._getScopeGen(scope)) continue;

            for (let p = 2; p <= f.totalPages; p++) {
                if (this._files.some(x => x.source === f.source && x.pageNum === p)) continue;
                const taskId = `${f.source}_p${p}`;
                this._pendingTasks.set(taskId, { source: f.source, handle: entry.handle, meta: f.meta, scope, gen });
                this._enqueueTask({
                    id: taskId,
                    name: f.source,
                    file,
                    type: 'pdf',
                    pageNum: p,
                    scope,
                    priority: isSplit ? 1 : 2,
                    gen,
                });
            }
        }
    }

    _autoStage(groupKey, currentPages = null) {
        // If already staged (e.g. another extension in this group was processed), merge saved fields from doc-organizer.json
        const cur = this._organize[groupKey];
        const savedDoc = this._loadedSavedDocs?.[groupKey];
        const existing = savedDoc
            ? (cur?._userEdited ? { ...savedDoc, ...cur } : { ...(cur || {}), ...savedDoc })
            : cur;

        // If we have saved fields from doc-organizer.json and no user edits yet, apply them directly without overwriting
        if (savedDoc && !cur?._userEdited) {
            this._updateOrganize(groupKey, existing, { skipJsonSave: true });
            return;
        }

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
            }, { skipJsonSave: true });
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
        }, { skipJsonSave: true });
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

        if (f && (f.type === 'pdf' || isPdf(f.source || f.name))) {
            loadPdfAdjust().then(() => this.requestUpdate()).catch(() => {});
        }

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
            } else if (e === 'odt') {
                if (f.odtHtml) {
                    this._docPreviewContent = unsafeHTML(f.odtHtml);
                } else {
                    const { parseOdt } = await import('./odt-renderer.js');
                    const file = f.file || (await f.handle?.getFile());
                    const parsed = await parseOdt(file);
                    f.odtHtml = parsed.html;
                    this._docPreviewContent = unsafeHTML(parsed.html);
                }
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
            this._reportError('Document preview failed', err);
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
        } else if (type === 'odt' || ext(f.name) === 'odt') {
            return html`<div class="doc-preview-container" style="overflow:auto;padding:16px;background:#1e293b;">${this._docPreviewContent}</div>`;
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
        this._zoom = Math.max(0.05, Math.min(16, this._zoom * factor));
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

    async _onPdfAdjustSave(e) {
        const {blob, thumbBlob, file, pageNum, rotation} = e.detail || {};
        const f = this._editorFile;
        if (!f || !blob) return;
        const sourceName = f.source || f.name;
        const nextBlobUrl = URL.createObjectURL(blob);
        let nextThumbUrl = f.thumbUrl;
        if (thumbBlob) {
            nextThumbUrl = URL.createObjectURL(thumbBlob);
        } else if (isPdf(sourceName)) {
            try {
                const pdfjsLib = await this._getPdfJs();
                const pdf = await pdfjsLib.getDocument({
                    data: await blob.arrayBuffer(),
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    isEvalSupported: false,
                    verbosity: 0,
                }).promise;
                const page = await pdf.getPage(pageNum || 1);
                const vp = page.getViewport({scale: 0.45});
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(vp.width));
                canvas.height = Math.max(1, Math.floor(vp.height));
                await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
                const tb = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.78));
                page.cleanup();
                try { await pdf.destroy(); } catch {}
                if (tb) nextThumbUrl = URL.createObjectURL(tb);
            } catch {}
        }

        const updatedFile = file || new File([blob], sourceName, {type: blob.type || 'application/pdf', lastModified: Date.now()});
        this._files = this._files.map(item => {
            if ((item.source || item.name) !== sourceName) return item;
            return {
                ...item,
                file: updatedFile,
                blobUrl: nextBlobUrl,
                thumbUrl: item.pageNum === (pageNum || 1) ? nextThumbUrl : item.thumbUrl,
                rotation: rotation || 0,
                modified: true,
            };
        });
        this._editorFile = this._files[this._editorIndex] || null;
        this._status = `✅ Adjusted ${sourceName}`;
        this._closeEditor();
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
            const { PDFDocument } = await loadPdfLib();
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

    /** Run OCR on a single page entry (PDF page or image), respecting pageNum and rotation. */
    async _ocrPage(f, {pdfCache = null, force = false} = {}) {
        const { recognize: ocrRecognize, renderPdfPage } = await loadOcrEngine();
        const fileForOcr = f.file || (f.handle ? await f.handle.getFile() : null);
        if (!fileForOcr) return null;

        const isPdfPage = f.type === 'pdf' || (!f.type?.startsWith('image') && isPdf(f.source || f.name));
        if (isPdfPage) {
            const pdfjsLib = await this._getPdfJs();
            const cacheKey = `${fileForOcr.name}_${fileForOcr.size}_${fileForOcr.lastModified}`;
            let pdf = pdfCache?.get(cacheKey);
            if (!pdf) {
                pdf = await pdfjsLib.getDocument({
                    data: await fileForOcr.arrayBuffer(),
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    isEvalSupported: false,
                    verbosity: 0,
                }).promise;
                pdfCache?.set(cacheKey, pdf);
            }
            const pageNum = f.pageNum || 1;
            const pdfPage = await pdf.getPage(pageNum);
            const extraRot = ((f.rotation || 0) % 360 + 360) % 360;
            let result;
            try {
                if (!force && !extraRot) {
                    result = await renderPdfPage(pdfPage, pageNum - 1, 2);
                    if (result.url) URL.revokeObjectURL(result.url);
                } else {
                    const scale = 2;
                    const viewport = pdfPage.getViewport({
                        scale,
                        rotation: ((pdfPage.rotate || 0) + extraRot) % 360,
                    });
                    const canvas = new OffscreenCanvas(viewport.width, viewport.height);
                    const ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    await pdfPage.render({canvasContext: ctx, viewport}).promise;
                    const blob = await canvas.convertToBlob({type: 'image/png'});
                    result = await ocrRecognize(blob, pageNum - 1);
                }
            } finally {
                pdfPage.cleanup();
            }
            return {text: result.text, words: result.words, fields: extractFields(result.text)};
        }

        const pageIndex = (f.pageNum || 1) - 1;
        const rot = ((f.rotation || 0) % 360 + 360) % 360;
        let sourceForOcr = fileForOcr;
        if (rot) {
            let bitmap;
            try {
                bitmap = await createImageBitmap(fileForOcr);
            } catch (err) {
                if (!f.thumbUrl) throw err;
                bitmap = await createImageBitmap(await (await fetch(f.thumbUrl)).blob());
            }
            const swap = rot === 90 || rot === 270;
            const canvas = new OffscreenCanvas(swap ? bitmap.height : bitmap.width, swap ? bitmap.width : bitmap.height);
            const ctx = canvas.getContext('2d');
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate((rot * Math.PI) / 180);
            ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
            bitmap.close();
            sourceForOcr = await canvas.convertToBlob({type: 'image/png'});
        }
        const result = await ocrRecognize(sourceForOcr, pageIndex);
        return {text: result.text, words: result.words, fields: extractFields(result.text)};
    }

    async _runOcr() {
        const f = this._editorFile;
        if (!f) return;
        this._processing = true;
        this._ocrResult = null;
        const { onOcrStatus } = await loadOcrEngine();
        onOcrStatus(s => { this._status = s; });

        try {
            const ocrData = await this._ocrPage(f, {force: true});
            if (ocrData) {
                this._ocrResult = ocrData;
                const arr = [...this._files];
                arr[this._editorIndex] = {...arr[this._editorIndex], ocrData};
                this._files = arr;
                this._status = `OCR complete — ${ocrData.words.length} words`;
            }
        } catch (e) {
            this._status = `OCR error: ${e.message}`;
        }
        this._processing = false;
    }

    /** Run OCR on all pages of a source */
    async _runOcrAll(sourcePages, {force = false} = {}) {
        if (!sourcePages?.length) return;
        this._processing = true;
        const { onOcrStatus } = await loadOcrEngine();
        onOcrStatus(s => { this._status = s; });
        const arr = [...this._files];
        const pdfCache = new Map();
        for (let i = 0; i < sourcePages.length; i++) {
            const pg = sourcePages[i];
            const f = arr[pg.index];
            if (!f) continue;
            if (!force && f.ocrData?.text) continue; // skip already OCR'd unless forced
            this._status = `OCR ${i + 1}/${sourcePages.length}: ${f.name}...`;
            try {
                const ocrData = await this._ocrPage(f, {pdfCache, force});
                if (!ocrData) continue;
                arr[pg.index] = {...f, ocrData};
            } catch (e) {
                this._reportError(`OCR error (${f.name})`, e);
            }
        }
        pdfCache.clear();
        this._files = arr;
        // Update editor if open
        if (this._editorFile && sourcePages.some(p => p.index === this._editorIndex)) {
            this._editorFile = arr[this._editorIndex];
            this._ocrResult = arr[this._editorIndex].ocrData || null;
        }
        this._processing = false;
        this._status = `OCR complete for ${sourcePages.length} pages`;
        this.requestUpdate();
    }

    /* ─────────── save to original file ─────────── */

    /** Save modifications (rotation, crop, OCR text layer) back to the original file.
     *  For images: writes the modified image. For multi-page PDFs: rebuilds the PDF.
     *  Uses the FSA file handle for write access. */
    /* ─────────── brain-assisted organize ─────────── */

    _collectSourceText(src, maxChars = 6000) {
        if (!src?.pages?.length) return '';
        if (!this._sourceTextCache || this._sourceTextCache.filesRef !== this._files) {
            this._sourceTextCache = { filesRef: this._files, map: new Map() };
        }
        const key = `${src.name}|${maxChars}`;
        if (this._sourceTextCache.map.has(key)) {
            return this._sourceTextCache.map.get(key);
        }
        let text = '';
        for (const p of src.pages) {
            const t = this._files[p.index]?.ocrData?.text;
            if (t) { text += t + '\n'; if (text.length >= maxChars) break; }
        }
        const result = text.slice(0, maxChars).trim();
        this._sourceTextCache.map.set(key, result);
        return result;
    }

    _getArchiveTreeText() {
        const lines = [];
        const cats = (this._categories || []).filter(c => !isExcludedCategory(c));
        for (const cat of cats) {
            lines.push(`- ${cat}`);
            const subs = this._subCategories?.[cat] || [];
            for (const sub of subs) {
                if (!sub) continue;
                lines.push(`  - ${sub}`);
                const ssubs = this._subSubCategories?.[`${cat}/${sub}`] || [];
                for (const ss of ssubs) {
                    if (!ss) continue;
                    lines.push(`    - ${ss}`);
                    const fourths = this._fourthSubCategories?.[`${cat}/${sub}/${ss}`] || [];
                    for (const f of fourths) {
                        if (!f) continue;
                        lines.push(`      - ${f}`);
                    }
                }
            }
        }
        return lines.length ? lines.join('\n') : '- General';
    }

    /** Clean up OCR text to reduce garbage and payload size */
    _cleanOcrText(text) {
        if (!text) return '';
        return text
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ') // Strip control characters only (keep Unicode, umlauts, accented chars, currency)
            .split('\n')
            .map(line => line.trim().replace(/\s+/g, ' ')) // Normalize inner spaces
            .filter(line => {
                // Filter out lines that are too short or mostly garbage
                if (line.length < 2) return false;
                // Filter out lines that are just numbers/punctuation clusters
                if (/^[\W_]+$/.test(line)) return false;
                return true;
            })
            .join('\n')
            .replace(/\n{3,}/g, '\n\n') // Remove excessive newlines
            .slice(0, 6000); // Caps payload at 6k chars
    }

    _parseBrainJson(raw) {
        if (!raw || typeof raw !== 'string') return null;
        // Strip <think>...</think> reasoning blocks produced by reasoning models (DeepSeek-R1, Qwen, etc.)
        const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

        const tryParse = (candidate) => {
            if (!candidate) return null;
            try {
                const obj = JSON.parse(candidate);
                if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
            } catch {}
            // Retry after stripping trailing commas before } or ]
            try {
                const noTrailing = candidate.replace(/,\s*([}\]])/g, '$1');
                const obj = JSON.parse(noTrailing);
                if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
            } catch {}
            return null;
        };

        // 1. Prefer explicit fenced ```json ... ``` blocks
        const fenceRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
        for (const m of stripped.matchAll(fenceRegex)) {
            const parsed = tryParse(m[1].trim());
            if (parsed) return parsed;
        }

        // 2. Scan balanced { ... } objects in the response (prefer the last valid JSON object)
        const candidates = [];
        let depth = 0;
        let start = -1;
        let inString = false;
        let escaped = false;
        for (let i = 0; i < stripped.length; i++) {
            const ch = stripped[i];
            if (escaped) { escaped = false; continue; }
            if (ch === '\\' && inString) { escaped = true; continue; }
            if (ch === '"') { inString = !inString; continue; }
            if (inString) continue;
            if (ch === '{') {
                if (depth === 0) start = i;
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0 && start !== -1) {
                    candidates.push(stripped.slice(start, i + 1));
                    start = -1;
                }
            }
        }
        for (let i = candidates.length - 1; i >= 0; i--) {
            const parsed = tryParse(candidates[i]);
            if (parsed) return parsed;
        }
        return null;
    }

    _normalizeBrainParsed(parsed, src) {
        const str = (v) => {
            if (v === null || v === undefined) return '';
            if (Array.isArray(v)) return v.map(x => String(x ?? '').trim()).filter(Boolean).join(', ');
            return String(v).trim();
        };
        const cleanFolder = (s) => (s ? s.replace(/[<>:"|?*\\/]/g, '').trim() : '');

        let cat = str(parsed.category);
        let sub = str(parsed.subcategory ?? parsed.subCategory);
        let third = str(parsed.thirdLevel ?? parsed.third_level);
        let fourth = str(parsed.fourthLevel ?? parsed.fourth_level);

        if (cat.includes('/') || cat.includes('\\')) {
            const parts = cat.split(/[/\\]+/).map(p => p.trim()).filter(Boolean);
            cat = parts[0] || '';
            if (parts[1] && !sub) sub = parts[1];
            if (parts[2] && !third) third = parts[2];
        }
        if (sub.includes('/') || sub.includes('\\')) {
            const parts = sub.split(/[/\\]+/).map(p => p.trim()).filter(Boolean);
            if (parts[0] && cat && parts[0].toLowerCase() === cat.toLowerCase()) parts.shift();
            sub = parts[0] || '';
            if (parts[1] && !third) third = parts[1];
        }

        const matchedCat = cat ? matchCategory(cat, this._categories) : null;
        const category = cleanFolder(matchedCat || cat || '') || '';

        if (sub) {
            const pfx = category ? categoryPrefix(category) : null;
            if (pfx && sub.startsWith(pfx)) sub = sub.slice(pfx.length).trim();
            if (pfx && sub === pfx) sub = '';
            const existingSubs = category ? this._subCategoriesFor(category) : [];
            const matchedSub = matchFolder(sub, existingSubs);
            if (matchedSub) sub = matchedSub;
        }
        if (third) {
            if (third.includes('/') || third.includes('\\')) third = third.split(/[/\\]+/).pop().trim();
            const existingThirds = this._thirdLevelsFor({category, subCategory: sub});
            const matchedThird = matchFolder(third, existingThirds);
            if (matchedThird) third = matchedThird;
        }
        if (fourth) {
            if (fourth.includes('/') || fourth.includes('\\')) fourth = fourth.split(/[/\\]+/).pop().trim();
            const existingFourths = this._fourthLevelsFor({category, subCategory: sub, thirdLevel: third});
            const matchedFourth = matchFolder(fourth, existingFourths);
            if (matchedFourth) fourth = matchedFourth;
        }

        sub = cleanFolder(sub);
        third = cleanFolder(third);
        fourth = cleanFolder(fourth);

        const what = str(parsed.what);
        const who = str(parsed.who);
        const toWhom = str(parsed.to_whom ?? parsed.toWhom);
        const amount = str(parsed.amount);
        const ids = str(parsed.ids ?? parsed.id);
        const expiryRaw = str(parsed.expiry_date ?? parsed.expiryDate);
        const dueRaw = str(parsed.due_date ?? parsed.dueDate);
        const additional = str(parsed.additional);

        const expiryDate = toIsoDate(expiryRaw) || expiryRaw;
        const dueDate = toIsoDate(dueRaw) || dueRaw;
        let date = toIsoDate(str(parsed.date)) || toIsoDate(expiryRaw) || '';
        if (!date && src) {
            const dates = [...this._collectedDatesFromSource(src)];
            date = toIsoDate(dates[0]) || '';
        }

        const out = {};
        const setIf = (k, v) => { if (v) out[k] = v; };
        setIf('category', category);
        setIf('subCategory', sub);
        setIf('thirdLevel', third);
        setIf('fourthLevel', fourth);
        setIf('date', date);
        setIf('what', what);
        setIf('who', who);
        setIf('toWhom', toWhom);
        setIf('amount', amount);
        setIf('ids', ids);
        setIf('expiryDate', expiryDate);
        setIf('dueDate', dueDate);
        setIf('additional', additional);
        return out;
    }

    _setBrainSuggestions(srcName, suggestions) {
        if (!suggestions || Object.keys(suggestions).length === 0) return;
        this._brainSuggestions = {
            ...this._brainSuggestions,
            [srcName]: {...suggestions},
        };
    }

    _approveBrainField(srcName, field) {
        const current = this._brainSuggestions?.[srcName];
        if (!current || current[field] === undefined) return;
        const val = current[field];
        const patch = {[field]: val};
        // Keep dependent folder levels cleared only when user explicitly approves a higher level that differs
        if (field === 'who' && val) this._addKnownParty('who', val);
        if (field === 'toWhom' && val) this._addKnownParty('toWhom', val);
        this._updateOrganize(srcName, patch);
        const rest = {...current};
        delete rest[field];
        const nextMap = {...this._brainSuggestions};
        if (Object.keys(rest).length) nextMap[srcName] = rest;
        else delete nextMap[srcName];
        this._brainSuggestions = nextMap;
    }

    _rejectBrainField(srcName, field) {
        const current = this._brainSuggestions?.[srcName];
        if (!current || current[field] === undefined) return;
        const rest = {...current};
        delete rest[field];
        const nextMap = {...this._brainSuggestions};
        if (Object.keys(rest).length) nextMap[srcName] = rest;
        else delete nextMap[srcName];
        this._brainSuggestions = nextMap;
    }

    _approveAllBrainFields(srcName) {
        const current = this._brainSuggestions?.[srcName];
        if (!current) return;
        const patch = {...current};
        if (patch.who) this._addKnownParty('who', patch.who);
        if (patch.toWhom) this._addKnownParty('toWhom', patch.toWhom);
        this._updateOrganize(srcName, patch);
        const nextMap = {...this._brainSuggestions};
        delete nextMap[srcName];
        this._brainSuggestions = nextMap;
    }

    _rejectAllBrainFields(srcName) {
        const nextMap = {...this._brainSuggestions};
        delete nextMap[srcName];
        this._brainSuggestions = nextMap;
    }

    async _stageOne(src) {
        if (!this._brainModelId) { this._status = 'Pick a brain model first'; return; }

        this._brainBusy = true;
        this._status = `Preparing ${src.name}...`;

        try {
            let title = '';

            if (this._brainVisual) {
                const blob = await this._getPageBlob(src.pages[0]);
                this._status = `Analyzing image for ${src.name}...`;
                const visualPrompt = this._prompts.visual_prompt;

                const raw = await brain(blob, this._brainModelId, {
                    max_new_tokens: 512,
                    prompt: visualPrompt,
                    temperature: 0.0,
                    top_p: 1.0
                });

                const parsed = this._parseBrainJson(raw);
                const isJson = Boolean(parsed);
                if (parsed) {
                    const suggestions = this._normalizeBrainParsed(parsed, src);
                    this._setBrainSuggestions(src.name, suggestions);
                    title = suggestions.what || '';
                }

                this._brainLog = [{prompt: visualPrompt, reply: raw, isJson}, ...this._brainLog].slice(0, 10);
                if (!title) title = (raw || '').split('\n')[0].trim().slice(0, 50);
            } else {
                const needsOcr = src.pages.some(p => !this._files[p.index]?.ocrData?.text);
                if (needsOcr) await this._runOcrAll(src.pages);

                const rawText = this._collectSourceText(src);
                const text = this._cleanOcrText(rawText);

                if (!text) {
                    this._updateOrganize(src.name, {title: slugifyTitle(src.name), date: '', category: this._categories[0]});
                    this._status = `${src.name}: no text found`;
                    return;
                }

                this._status = `Extracting & classifying ${src.name}...`;
                const archiveTree = this._getArchiveTreeText();
                const promptTemplate = this._prompts.single_prompt || `Analyze document OCR text and match against archive tree.\nTree:\n{{tree}}\nOCR:\n{{text}}`;
                const promptText = promptTemplate
                    .replace("{{tree}}", archiveTree)
                    .replace("{{text}}", text);

                const response = await brain(promptText, this._brainModelId, {
                    max_new_tokens: 512,
                    temperature: 0.1,
                    top_p: 1.0
                });

                const parsed = this._parseBrainJson(response);
                const isJson = Boolean(parsed);
                if (parsed) {
                    const suggestions = this._normalizeBrainParsed(parsed, src);
                    this._setBrainSuggestions(src.name, suggestions);
                    title = suggestions.what || '';
                } else {
                    const firstLine = (response || '').split('\n')[0].trim().slice(0, 50);
                    if (firstLine) title = slugifyTitle(firstLine);
                    const dates = [...this._collectedDatesFromSource(src)];
                    const fallbackDate = toIsoDate(dates[0]) || '';
                    this._setBrainSuggestions(src.name, {
                        ...(fallbackDate ? {date: fallbackDate} : {}),
                        ...(this._categories[0] ? {category: this._categories[0]} : {}),
                    });
                }

                this._brainLog = [
                    {prompt: promptText, reply: response, isJson},
                    ...this._brainLog
                ].slice(0, 10);
            }

            const count = Object.keys(this._brainSuggestions?.[src.name] || {}).length;
            this._status = count
                ? `Brain ready: ${count} field suggestion(s) for ${src.name}`
                : `Brain finished: ${title || src.name}`;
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

    _updateOrganize(srcName, patch, opts = {}) {
        const isArchive = srcName === '__archive_rework__';
        const prev = isArchive ? (this._archiveForm || {metadata: [], time: ''}) : (this._organize[srcName] || {metadata: [], time: ''});
        const cleanPatch = {};
        for (const [k, v] of Object.entries(patch)) {
            let value = (typeof v === 'string') ? v.replace(/^['"]+|['"]+$/g, '') : v;
            // Wherever a date comes from — filename, OCR, brain, markdown, series,
            // the user — it ends up as YYYY-MM-DD if we can read it at all.
            if (MD_DATE_KEYS.has(k) && typeof value === 'string' && value) value = toIsoDate(value) || value;
            cleanPatch[k] = value;
        }

        // Automatic category number resolution if category was patched
        if (cleanPatch.category !== undefined && typeof cleanPatch.category === 'string') {
            const rawCat = cleanPatch.category.trim();
            if (rawCat) {
                const matched = matchCategory(rawCat, this._categories);
                cleanPatch.category = matched || rawCat.replace(/[<>:"|?*\\/]/g, '');
            } else {
                cleanPatch.category = '';
            }
        }

        const next = {...prev, ...cleanPatch};
        if (!opts.skipJsonSave) next._userEdited = true;
        // Time validation: HH-mm
        if (cleanPatch.time !== undefined) {
            next.time = cleanPatch.time.replace(/[^0-9-]/g, '').slice(0, 5);
        }
        // A date we can't verify is worse than no date — it becomes the filename.
        next.status = (isIsoDate(next.date) && next.category && next.what && next.who) ? 'ready' : 'needs-work';
        if (isArchive) {
            this._archiveForm = next;
            return;
        }
        this._organize = {...this._organize, [srcName]: next};

        // Keep folder tree updated only when a folder field actually changed
        if (
            next.category
            && (cleanPatch.category !== undefined
                || cleanPatch.subCategory !== undefined
                || cleanPatch.thirdLevel !== undefined
                || cleanPatch.fourthLevel !== undefined)
        ) {
            this._registerFolderInTree(next.category, next.subCategory, next.thirdLevel, next.fourthLevel);
        }

        // Force-refresh child folder options from disk whenever a parent folder level is set/changed
        if (cleanPatch.category !== undefined && next.category) {
            this._refreshLevel1(next.category);
        }
        if (cleanPatch.subCategory !== undefined && next.subCategory) {
            this._refreshLevel2(next.category, next.subCategory);
        }
        if (cleanPatch.thirdLevel !== undefined && next.thirdLevel) {
            this._refreshLevel3(next.category, next.subCategory, next.thirdLevel);
        }

        this._scheduleConflictCheck(srcName);
        if (!opts.skipJsonSave) {
            this._scheduleSaveDocOrganizerJson();
        }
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
        return [o?.category, o?.subCategory, o?.thirdLevel, o?.fourthLevel]
            .flatMap(p => (p ? String(p).split(/[/\\]+/) : []))
            .map(p => p.trim().replace(/[<>:"|?*]/g, ''))
            .filter(Boolean)
            .join('/');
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
        const parts = [o.category, o.subCategory, o.thirdLevel, o.fourthLevel]
            .flatMap(p => (p ? String(p).split(/[/\\]+/) : []))
            .map(p => p.trim().replace(/[<>:"|?*]/g, ''))
            .filter(Boolean);
        let dir = destRoot;
        try {
            for (const part of parts) {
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
    _onDateFieldInput(srcName, field, raw) {
        this._updateOrganize(srcName, {[field]: raw});
    }

    _onDateFieldCommit(srcName, field, raw) {
        const kw = parseKwInput(raw);
        const originalKey = `${field}Original`;
        if (kw) {
            const prev = this._organize[srcName] || {};
            const kwTag = `KW ${kw.week}`;
            const curAdd = (prev.additional || '').trim();
            const hasKw = new RegExp(`\\bKW\\s*${kw.week}\\b`, 'i').test(curAdd);
            const nextAdd = hasKw ? curAdd : (curAdd ? `${curAdd}, ${kwTag}` : kwTag);
            const patch = {
                [field]: field === 'expiryDate' ? kw.end : kw.start,
                [originalKey]: raw,
                additional: nextAdd,
            };
            if (field === 'date') {
                patch.expiryDate = kw.end;
            }
            this._updateOrganize(srcName, patch);
            return;
        }
        const normalized = normalizeDateInput(raw);
        const prev = this._organize[srcName] || {};
        const patch = { [field]: normalized };
        if (normalized !== raw) {
            patch[originalKey] = raw;
        } else if (prev[field] !== normalized) {
            patch[originalKey] = null;
        }
        this._updateOrganize(srcName, patch);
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
                    <input type="text"
                           class="date-input ${state}"
                           autocomplete="off"
                           autocorrect="off"
                           autocapitalize="off"
                           spellcheck="false"
                           .value=${live(value)}
                           title=${hint}
                           placeholder="${field === 'date' ? 'YYYY-MM-DD or KW 42' : 'YYYY-MM-DD'}"
                           @input=${e => this._onDateFieldInput(srcName, field, e.target.value)}
                           @change=${e => this._onDateFieldCommit(srcName, field, e.target.value)}
                           @blur=${e => this._onDateFieldCommit(srcName, field, e.target.value)}>
                    ${original != null ? html`
                        <tc-button variant="icon" class="revert-btn" title="Revert to: ${original}"
                                   @click=${() => this._revertField(srcName, field)}>↶</tc-button>` : nothing}
                    ${this._renderPull(srcName, field, series)}
                </div>
                ${this._renderBrainSuggestion(srcName, field)}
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

    _buildPdfMeta(o, origModTimes = []) {
        if (!o) return null;
        const kw = [];
        if (o.date) kw.push(`date: ${o.date}`);
        if (o.what) kw.push(`what: ${o.what}`);
        if (o.who) kw.push(`who: ${o.who}`);
        if (o.toWhom) kw.push(`toWhom: ${o.toWhom}`);
        if (o.amount) kw.push(`amount: ${o.amount}`);
        if (o.ids) kw.push(`ids: ${o.ids}`);
        if (o.expiryDate) kw.push(`expiryDate: ${o.expiryDate}`);
        if (o.dueDate) kw.push(`dueDate: ${o.dueDate}`);
        if (o.additional) kw.push(`additional: ${o.additional}`);
        const titleStr = [o.what, o.who, o.toWhom].filter(Boolean).join(' - ');
        const subjectStr = [o.category, o.subCategory, o.thirdLevel, o.fourthLevel].filter(Boolean).join('/');
        return {
            title: titleStr || undefined,
            author: (o.who || o.toWhom || '').trim() || undefined,
            subject: subjectStr || undefined,
            keywords: kw.length ? kw : undefined,
            creator: 'Doc Organizer (tibi.rocks)',
            producer: 'Doc Organizer / pdf-lib',
            creationDate: origModTimes.length ? new Date(Math.min(...origModTimes)) : undefined,
            modDate: new Date(),
        };
    }

    _applyPdfMeta(pdfDoc, pdfMeta) {
        if (!pdfDoc || !pdfMeta) return;
        if (pdfMeta.title) pdfDoc.setTitle(pdfMeta.title);
        if (pdfMeta.author) pdfDoc.setAuthor(pdfMeta.author);
        if (pdfMeta.subject) pdfDoc.setSubject(pdfMeta.subject);
        if (pdfMeta.keywords?.length) pdfDoc.setKeywords(pdfMeta.keywords);
        if (pdfMeta.creator) pdfDoc.setCreator(pdfMeta.creator);
        if (pdfMeta.producer) pdfDoc.setProducer(pdfMeta.producer);
        if (pdfMeta.creationDate) pdfDoc.setCreationDate(pdfMeta.creationDate);
        if (pdfMeta.modDate) pdfDoc.setModificationDate(pdfMeta.modDate);
    }

    /** Write all files in a source group to disk. */
    async _writeOne(src) {
        let o = this._organize[src.name];
        if (!o) throw new Error('Not staged');
        if (!isIsoDate(o.date) || !o.category || !o.what || !o.who) throw new Error('Mandatory fields missing');

        // Always ensure every filed document has a unique 3-char #ID in `o.ids` (even before Hoard is connected)
        if (this._hoardAutoMint !== false && !extractHoardCodeFromIds(o.ids)) {
            const code = generateHoardCode(this._allUsedDocCodes());
            this._doctorKnownCodes?.add(code);
            const nextIds = o.ids ? `${code} ${o.ids}`.trim() : code;
            this._updateOrganize(src.name, {ids: nextIds});
            o = this._organize[src.name];
        }
        
        const scanRoot = this._folderHandle;
        const destRoot = this._destFolderHandle || scanRoot;

        // Group pages by their original source file
        const filesInGroup = new Map();
        for (const pg of src.pages) {
            const originalName = pg.source || pg.name;
            if (!filesInGroup.has(originalName)) filesInGroup.set(originalName, []);
            filesInGroup.get(originalName).push(pg);
        }

        const baseNewName = this._buildFileBaseName(o);

        const pathParts = [o.category, o.subCategory, o.thirdLevel, o.fourthLevel]
            .flatMap(p => (p ? String(p).split(/[/\\]+/) : []))
            .map(p => p.trim().replace(/[<>:"|?*]/g, ''))
            .filter(Boolean);

        if (!scanRoot) {
            // Demo Mode or browser without Folder Picker: build and download files directly!
            for (const [origName, pages] of filesInGroup) {
                const extMatch = origName.match(/\.[^.]+$/);
                const extension = extMatch ? extMatch[0].toLowerCase() : '.pdf';
                const finalName = `${baseNewName}${extension}`;
                this._status = `Generating ${finalName}...`;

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

                if (transformedBlob) {
                    triggerDownload(transformedBlob, finalName);
                }
            }

            this._updateOrganize(src.name, {
                status: 'filed',
                filed: true,
                filedPath: `${pathParts.join('/')}/${baseNewName}`,
                filedAt: new Date().toISOString()
            });
            this._status = `✓ Downloaded filed document (${baseNewName})`;
            this.requestUpdate();
            return;
        }

        const perm = await destRoot.queryPermission({mode: 'readwrite'});
        if (perm !== 'granted' && (await destRoot.requestPermission({mode: 'readwrite'})) !== 'granted') {
            throw new Error('Write permission denied on destination');
        }

        let finalDir = destRoot;
        for (const part of pathParts) {
            finalDir = await finalDir.getDirectoryHandle(part, {create: true});
        }
        
        let finalDestPath = pathParts.length ? `${pathParts.join('/')}/` : '';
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
                const origModTimes = pages
                    .map(pg => this._files[pg.index]?.meta?.lastModified)
                    .filter(Boolean);
                const pdfMeta = this._buildPdfMeta(o, origModTimes);
                const transformedBlob = await this._rebuildBlobWithTransformations({
                    name: origName,
                    pages: pages
                }, pdfMeta, o);

                if (!transformedBlob || transformedBlob.size === 0) {
                    throw new Error(`Generated file for ${origName} is empty (0 bytes). Aborting.`);
                }

                // If it was already filed, remove previous location
                if (o.filed && o.filedPath) {
                    try {
                        const parts = o.filedPath.split('/').filter(Boolean);
                        const oldFileName = parts.pop().replace(/\.[^.]+$/, '') + extension;
                        let oldDir = destRoot;
                        for (const part of parts) {
                            oldDir = await oldDir.getDirectoryHandle(part);
                        }
                        await oldDir.removeEntry(oldFileName);
                    } catch (e) { /* ignore if old file missing */ }
                }

                // Checked after the refile-cleanup above, so refiling to the same
                // name is fine while landing on someone else's file is not.
                const taken = await finalDir.getFileHandle(finalName).then(() => true, () => false);
                if (taken && (o.filed || finalDir !== scanRoot || finalName !== origName)) {
                    this._setConflict(src.name, `${finalDestPath}${extension}`);
                    throw new Error(`${finalName} already exists in ${finalDestPath || 'the destination'}`);
                }

                let newHandle;
                try {
                    newHandle = await finalDir.getFileHandle(finalName, {create: true});
                    const writable = await newHandle.createWritable();
                    await writable.write(transformedBlob);
                    await writable.close();
                } catch (writeErr) {
                    try { await finalDir.removeEntry(finalName); } catch {}
                    throw writeErr;
                }

                // Remove original from scan inbox after writing to destination
                const movingOutOfScan = destRoot !== scanRoot;
                if (movingOutOfScan || (!o.filed && (finalDir !== scanRoot || finalName !== origName))) {
                    const scanPerm = await scanRoot.queryPermission({mode: 'readwrite'});
                    if (scanPerm !== 'granted') {
                        await scanRoot.requestPermission({mode: 'readwrite'});
                    }
                    await scanRoot.removeEntry(origName);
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

        if (destRoot !== scanRoot) {
            // Moved out of Scan Inbox into Archive: remove from inbox lists immediately
            const removedGroup = baseName(src.name);
            const removedNames = new Set([...filesInGroup.keys()]);
            this._files = this._files.filter(f => !removedNames.has(f.source || f.name) && baseName(f.source || f.name) !== removedGroup);
            if (this._allEntries) {
                this._allEntries = this._allEntries.filter(e => baseName(e.name) !== removedGroup);
            }
            this._selectedPages = [];
            this._activePageInSource = 0;
            const remainingTotal = (this._allEntries && this._allEntries.length > 0)
                ? this._allEntries.length
                : this._sources.length;
            this._activeSourceIdx = remainingTotal > 0 ? Math.min(this._activeSourceIdx, remainingTotal - 1) : 0;

            const {[src.name]: _removedOrg, ...restOrganize} = this._organize;
            this._organize = restOrganize;
            this._setConflict(src.name, null);
            this._conflicts = {...this._conflicts, [src.name]: null};
        } else {
            // In-place refile within the same root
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
            if (this._allEntries && fileUpdates[0]) {
                const firstUpdate = fileUpdates[0];
                this._allEntries = this._allEntries.map(e =>
                    baseName(e.name) === baseName(src.name)
                        ? { ...e, name: firstUpdate.finalName, handle: firstUpdate.newHandle, file: null }
                        : e
                );
            }

            const {[src.name]: currentData, ...restOrganize} = this._organize;
            this._organize = {
                ...restOrganize,
                [baseNewName]: {
                    ...currentData,
                    filed: true,
                    filedPath: finalDestPath,
                }
            };

            this._setConflict(src.name, null);
            this._conflicts = {...this._conflicts, [src.name]: null};
            this._scheduleConflictCheck(baseNewName);
        }

        // Sync filed document metadata, category binder, tags, and scan file path into the shared Hoard store (non-blocking)
        if (this._hoardHandle && !this._hoardNeedsPermission) {
            const firstExt = (fileUpdates[0]?.finalName?.match(/\.[^.]+$/) || ['.pdf'])[0];
            this._syncDocToHoard(baseNewName, {
                stage: 'keep-if-sorted',
                finalScanFile: `${finalDestPath}${firstExt}`,
                orgOverride: o,
            }).catch(err => {
                console.warn('Hoard sync after filing failed:', err);
            });
        }
    }

    /**
     * The markdown that gets attached to the PDF: YAML front matter with every
     * field, then the OCR text page by page. `parseMdFrontMatter` reads it back
     * when the document is scanned again.
     */
    _buildDocumentMd(src, o, { existingOcrBody = '' } = {}) {
        const lines = ['---', 'reviewed: true'];
        const withSchema = { ...o, schemaVersion: String(DOC_MD_SCHEMA_VERSION) };
        for (const [mdKey, field] of MD_FIELDS) lines.push(`${mdKey}: ${mdQuote(withSchema[field])}`);
        const docTags = normalizeTagList(o.tags);
        if (docTags.length) {
            lines.push(`tags: [${docTags.map(mdQuote).join(', ')}]`);
        }
        for (const m of (o.metadata || [])) {
            const field = (m.field || '').trim();
            if (field) lines.push(`${MD_CUSTOM_PREFIX}${field.replace(/\s+/g, '_')}: ${mdQuote(m.value)}`);
        }
        lines.push(`original_file: ${mdQuote(src.name)}`, '---', '');

        const pageChunks = [];
        for (const pg of (src.pages || [])) {
            const text = pg.ocrText ?? this._files[pg.index]?.ocrData?.text;
            if (text) pageChunks.push(`## Page ${pg.pageNum}\n\n${text}\n\n---`);
        }
        if (pageChunks.length) {
            lines.push(`# OCR Result: ${src.name}`, '', ...pageChunks, '');
        } else if (existingOcrBody && existingOcrBody.trim()) {
            lines.push(existingOcrBody.trim(), '');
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

    _getPdfBuildWorker() {
        if (typeof Worker === 'undefined') return null;
        if (!this._pdfBuildWorker) {
            try {
                const w = new Worker(new URL('./pdf-build-worker.js', import.meta.url), { type: 'module' });
                w.onmessage = (e) => {
                    const { id, success, pdfBuffer, error } = e.data || {};
                    const pending = this._pdfBuildPending.get(id);
                    if (!pending) return;
                    this._pdfBuildPending.delete(id);
                    if (success && pdfBuffer) {
                        pending.resolve(new Blob([pdfBuffer], { type: 'application/pdf' }));
                    } else {
                        pending.reject(new Error(error || 'PDF build worker failed'));
                    }
                };
                w.onerror = (err) => {
                    console.warn('pdf-build-worker error, falling back to main thread:', err);
                    for (const [, p] of this._pdfBuildPending) {
                        p.reject(new Error(err?.message || 'PDF build worker crashed'));
                    }
                    this._pdfBuildPending.clear();
                    try { w.terminate(); } catch {}
                    this._pdfBuildWorker = null;
                };
                this._pdfBuildWorker = w;
            } catch (e) {
                console.warn('Could not spawn pdf-build-worker:', e);
                return null;
            }
        }
        return this._pdfBuildWorker;
    }

    async _buildPdfInWorker({ arrayBuf, rotations, pdfMeta, mdText, mdFilename, thumbBytes, useObjectStreams = false }) {
        const worker = this._getPdfBuildWorker();
        if (!worker) return null;
        const id = ++this._pdfBuildSeq;
        return new Promise((resolve, reject) => {
            this._pdfBuildPending.set(id, { resolve, reject });
            const transfer = [arrayBuf];
            if (thumbBytes instanceof ArrayBuffer) transfer.push(thumbBytes);
            try {
                worker.postMessage({
                    id,
                    arrayBuf,
                    rotations,
                    pdfMeta: pdfMeta ? {
                        ...pdfMeta,
                        creationDate: pdfMeta.creationDate instanceof Date ? pdfMeta.creationDate.toISOString() : pdfMeta.creationDate,
                        modDate: pdfMeta.modDate instanceof Date ? pdfMeta.modDate.toISOString() : pdfMeta.modDate,
                    } : null,
                    mdText,
                    mdFilename,
                    thumbBytes,
                    useObjectStreams,
                }, transfer);
            } catch (err) {
                this._pdfBuildPending.delete(id);
                reject(err);
            }
        });
    }

    /** Rebuilds an image or PDF with rotations, OCR text layer, and optional PDF info-dict metadata. */
    async _rebuildBlobWithTransformations(src, pdfMeta = null, o = null, { pageSnapshots = null } = {}) {
        if (isDoc(src.name)) {
            // Docs are moved as-is (no rotation or text layer injection supported yet)
            const firstPage = src.pages[0];
            const f = pageSnapshots?.[0] || this._files[firstPage.index];
            const file = f?.file || (await firstPage.handle?.getFile());
            return file;
        }
        const isPdfSource = src.name.toLowerCase().endsWith('.pdf');
        
        if (isPdfSource) {
            // Existing PDF: load original full-fidelity PDF and attach metadata / rotations in Web Worker
            const firstPage = src.pages[0];
            const f = pageSnapshots?.[0] || this._files[firstPage.index];
            const file = f?.file || (await firstPage.handle?.getFile());
            if (!file) throw new Error(`Cannot read source file for ${src.name}`);

            const rotations = src.pages.map((pg, i) => {
                const pageItem = pageSnapshots?.[i] || this._files[pg.index];
                return { pageNum: pg.pageNum || 1, rotation: pageItem?.rotation || 0 };
            }).filter(r => r.rotation);

            const mdText = o ? this._buildDocumentMd(src, o) : '';
            const mdFilename = o ? `${baseName(src.name)}.md` : '';

            // Optional PDF /Thumb bytes only if thumbnail is already rendered in memory
            let thumbBytes = null;
            const thumbUrl = f?.thumbUrl;
            if (thumbUrl) {
                try {
                    const res = await fetch(thumbUrl);
                    thumbBytes = await res.arrayBuffer();
                } catch {}
            }

            // Offload heavy PDFDocument.load + attach + save off the main thread
            const workerBuf = await file.arrayBuffer();
            try {
                const workerBlob = await this._buildPdfInWorker({
                    arrayBuf: workerBuf,
                    rotations,
                    pdfMeta,
                    mdText,
                    mdFilename,
                    thumbBytes,
                    useObjectStreams: false,
                });
                if (workerBlob && workerBlob.size > 0) return workerBlob;
            } catch (workerErr) {
                console.warn('PDF worker build failed, falling back to main thread:', workerErr);
            }

            // Safe main-thread fallback
            const { PDFDocument, degrees } = await loadPdfLib();
            const arrayBuf = await file.arrayBuffer();
            const pdfDoc = await PDFDocument.load(arrayBuf, { ignoreEncryption: true });

            const pageCount = pdfDoc.getPageCount();
            for (const r of rotations) {
                if (r.rotation && r.pageNum <= pageCount) {
                    const pdfPage = pdfDoc.getPage(r.pageNum - 1);
                    const currentRot = pdfPage.getRotation().angle;
                    pdfPage.setRotation(degrees((currentRot + r.rotation) % 360));
                }
            }

            this._applyPdfMeta(pdfDoc, pdfMeta);

            if (o && mdText) {
                try {
                    await pdfDoc.attach(new TextEncoder().encode(mdText), mdFilename, {
                        mimeType: 'text/markdown',
                        description: 'Document metadata and OCR text',
                        creationDate: new Date(),
                        modificationDate: new Date()
                    });
                } catch (e) {
                    console.warn('Failed to attach markdown:', e);
                }
            }

            await this._embedPdfThumb(pdfDoc, src);
            const pdfBytes = await pdfDoc.save({useObjectStreams: false});
            return new Blob([pdfBytes], {type: 'application/pdf'});
        }

        if (src.pages.length === 1 && !isPdfSource) {
            // Single image
            const f = this._files[src.pages[0].index];
            const file = f?.file || (await src.pages[0].handle?.getFile());
            if (!file) throw new Error(`Cannot read image file for ${src.name}`);

            const rot = f?.rotation || 0;
            if (!rot && !f?.modified) {
                return file;
            }

            let bitmap = await this._getBitmapForPage(f);
            if (!bitmap && file) {
                try { bitmap = await createImageBitmap(file); } catch {}
            }
            if (!bitmap) return file;

            let w = bitmap.width, h = bitmap.height;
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
            const blob = await canvas.convertToBlob({type: file.type || 'image/png', quality: 1.0});
            bitmap.close?.();
            return blob;
        } else {
            // Multiple images being merged into a PDF
            const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
            const pdfDoc = await PDFDocument.create();
            const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

            for (const pg of src.pages) {
                const f = this._files[pg.index];
                const file = f?.file || (await pg.handle?.getFile());
                let bitmap = await this._getBitmapForPage(f);
                if (!bitmap && file) {
                    try { bitmap = await createImageBitmap(file); } catch {}
                }
                if (!bitmap) continue;

                let w = bitmap.width, h = bitmap.height;
                const rot = f?.rotation || 0;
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
                const ocr = f?.ocrData;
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
                bitmap.close?.();
            }
            this._applyPdfMeta(pdfDoc, pdfMeta);
            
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
            await this._embedPdfThumb(pdfDoc, src);
            const pdfBytes = await pdfDoc.save({useObjectStreams: false});
            return new Blob([pdfBytes], {type: 'application/pdf'});
        }
    }

    /** Per-card "File it" — instant optimistic advance + background worker/FSA write queue. */
    async _fileAway(src) {
        let o = this._organize[src.name];
        if (!o) return;
        if (!isIsoDate(o.date) || !o.category || !o.what || !o.who) {
            this._reportError(`File failed (${src.name})`, new Error('Mandatory fields missing'));
            return;
        }

        this._lastUsedCategory = o.category || '';
        this._lastUsedSubCategory = o.subCategory || '';
        this._lastUsedThirdLevel = o.thirdLevel || '';
        this._lastUsedFourthLevel = o.fourthLevel || '';

        const scanRoot = this._folderHandle;
        const destRoot = this._destFolderHandle || scanRoot;
        const canBackgroundQueue = Boolean(scanRoot && destRoot && destRoot !== scanRoot);

        // Fast-path: Scan Inbox -> separate Master Archive (optimistic UI advance + serialized background write)
        if (canBackgroundQueue) {
            try {
                // 1. Mint unique #ID synchronously before snapshotting
                if (this._hoardAutoMint !== false && !extractHoardCodeFromIds(o.ids)) {
                    const code = generateHoardCode(this._allUsedDocCodes());
                    this._doctorKnownCodes?.add(code);
                    const nextIds = o.ids ? `${code} ${o.ids}`.trim() : code;
                    this._updateOrganize(src.name, { ids: nextIds }, { skipJsonSave: true });
                    o = this._organize[src.name];
                }

                // 2. Snapshot organize data, pages, and file items before mutating UI state
                const oSnapshot = { ...o, metadata: (o.metadata || []).map(m => ({ ...m })), tags: [...(o.tags || [])] };
                const shouldSaveSeries = Boolean(this._autoSaveSeries?.[src.name]);
                const baseNewName = this._buildFileBaseName(oSnapshot);
                const pathParts = [oSnapshot.category, oSnapshot.subCategory, oSnapshot.thirdLevel, oSnapshot.fourthLevel]
                    .flatMap(p => (p ? String(p).split(/[/\\]+/) : []))
                    .map(p => p.trim().replace(/[<>:"|?*]/g, ''))
                    .filter(Boolean);
                const finalDestPath = (pathParts.length ? `${pathParts.join('/')}/` : '') + baseNewName;

                // Group pages by original file & snapshot page state (file, rotation, ocrText, thumbUrl, meta)
                const filesInGroup = new Map();
                for (const pg of src.pages) {
                    const originalName = pg.source || pg.name;
                    if (!filesInGroup.has(originalName)) filesInGroup.set(originalName, []);
                    const fItem = this._files[pg.index];
                    filesInGroup.get(originalName).push({
                        ...pg,
                        file: fItem?.file || pg.file || null,
                        handle: fItem?.handle || pg.handle || null,
                        rotation: fItem?.rotation || pg.rotation || 0,
                        modified: Boolean(fItem?.modified || pg.modified),
                        thumbUrl: fItem?.thumbUrl || pg.thumbUrl || null,
                        meta: fItem?.meta || pg.meta || null,
                        ocrText: fItem?.ocrData?.text ?? pg.ocrData?.text ?? null,
                        ocrData: fItem?.ocrData || pg.ocrData || null,
                    });
                }

                // 3. Fast destination conflict check (~5ms) before removing from UI
                let probeDir = destRoot;
                let dirExists = true;
                for (const part of pathParts) {
                    try { probeDir = await probeDir.getDirectoryHandle(part); }
                    catch { dirExists = false; break; }
                }
                if (dirExists) {
                    for (const origName of filesInGroup.keys()) {
                        const extMatch = origName.match(/\.[^.]+$/);
                        const extension = extMatch ? extMatch[0].toLowerCase() : '';
                        const finalName = `${baseNewName}${extension}`;
                        const taken = await probeDir.getFileHandle(finalName).then(() => true, () => false);
                        if (taken) {
                            this._setConflict(src.name, `${finalDestPath}${extension}`);
                            this._reportError(`File conflict (${src.name})`, `${finalName} already exists in ${finalDestPath || 'the destination'}`);
                            return;
                        }
                    }
                }

                // 4. Optimistically remove from inbox lists & advance immediately!
                const removedGroup = baseName(src.name);
                const removedNames = new Set([...filesInGroup.keys()]);
                const removedEntries = (this._allEntries || []).filter(e => baseName(e.name) === removedGroup);
                const removedFiles = this._files.filter(f => removedNames.has(f.source || f.name) || baseName(f.source || f.name) === removedGroup);

                this._files = this._files.filter(f => !removedNames.has(f.source || f.name) && baseName(f.source || f.name) !== removedGroup);
                if (this._allEntries) {
                    this._allEntries = this._allEntries.filter(e => baseName(e.name) !== removedGroup);
                }
                this._selectedPages = [];
                this._activePageInSource = 0;
                const remainingTotal = (this._allEntries && this._allEntries.length > 0)
                    ? this._allEntries.length
                    : this._sources.length;
                this._activeSourceIdx = remainingTotal > 0 ? Math.min(this._activeSourceIdx, remainingTotal - 1) : 0;

                const { [src.name]: _removedOrg, ...restOrganize } = this._organize;
                this._organize = restOrganize;
                this._setConflict(src.name, null);
                this._conflicts = { ...this._conflicts, [src.name]: null };

                // Record series/draft immediately in memory
                if (shouldSaveSeries) {
                    recordSeries(oSnapshot, src.name).then(hist => {
                        this._seriesHistory = hist;
                        const k = seriesKey(oSnapshot);
                        this._draftSeries = (this._draftSeries || []).filter(d => d.key !== k);
                        this._suggestCache?.clear();
                        this._scheduleSaveDocOrganizerJson();
                    }).catch(e => console.warn('Could not record series history', e));
                } else {
                    this._recordDraftSeries(oSnapshot, src.name);
                    this._scheduleSaveDocOrganizerJson();
                }

                // Enqueue background PDF build + FSA write + delete original
                this._enqueueBackgroundFiling({
                    srcName: src.name,
                    oSnapshot,
                    filesInGroup,
                    baseNewName,
                    pathParts,
                    finalDestPath,
                    destRoot,
                    scanRoot,
                    removedEntries,
                    removedFiles,
                });

                // Immediately load Document N+1 (which is likely already prefetched!)
                if (this._viewMode === 'split') {
                    if (remainingTotal > 0) {
                        const idx = this._activeSourceIdx;
                        await this._ensureEntryLoaded(idx);
                        this._refreshActiveFolderLevels();
                        this._status = `Filing ${src.name} in background — Document ${idx + 1} of ${remainingTotal}`;
                    } else {
                        this._status = `Filing ${src.name} in background — Scan Inbox is now empty`;
                    }
                } else {
                    this._status = `Filing ${src.name} in background...`;
                }
                this.requestUpdate();
                return;
            } catch (err) {
                this._reportError(`File failed (${src.name})`, err);
                return;
            }
        }

        // Standard path (Demo Mode, file-input fallback, or in-place refile within same root)
        this._processing = true;
        try {
            await this._writeOne(src);
            this._processing = false;
            const shouldSaveSeries = Boolean(this._autoSaveSeries?.[src.name]);
            if (shouldSaveSeries) {
                recordSeries(o, src.name).then(hist => {
                    this._seriesHistory = hist;
                    const k = seriesKey(o);
                    this._draftSeries = (this._draftSeries || []).filter(d => d.key !== k);
                    this._suggestCache?.clear();
                    this._scheduleSaveDocOrganizerJson();
                }).catch(e => console.warn('Could not record series history', e));
            } else {
                this._recordDraftSeries(o, src.name);
                this._scheduleSaveDocOrganizerJson();
            }
            this._status = `Filed ${src.name}`;
            if (this._viewMode === 'split') {
                await this._goToNextDocument();
            }
        } catch (err) {
            this._reportError(`File failed (${src.name})`, err);
        } finally {
            this._processing = false;
            this.requestUpdate();
        }
    }

    _enqueueBackgroundFiling(job) {
        this._filingQueue.push(job);
        this._filingQueueCount = this._filingQueue.length + (this._filingActive ? 1 : 0);
        this._drainFilingQueue();
    }

    async _drainFilingQueue() {
        if (this._filingActive) return;
        this._filingActive = true;
        while (this._filingQueue.length > 0) {
            const job = this._filingQueue.shift();
            this._filingQueueCount = this._filingQueue.length + 1;
            try {
                await this._executeBackgroundFilingJob(job);
                // Safe to revoke blob URLs once written
                this._revokeFileUrls(job.removedFiles);
            } catch (err) {
                this._reportError(`Background file failed (${job.srcName})`, err);
                // Restore entry back into inbox so no document is ever silently lost
                if (job.removedEntries?.length) {
                    this._allEntries = [...job.removedEntries, ...(this._allEntries || [])];
                }
                if (job.removedFiles?.length) {
                    this._files = [...job.removedFiles, ...this._files];
                }
                if (job.oSnapshot) {
                    this._organize = { ...this._organize, [job.srcName]: job.oSnapshot };
                }
                this.requestUpdate();
            }
        }
        this._filingActive = false;
        this._filingQueueCount = 0;
        // Flush any coalesced Hoard SQLite & Doctor cache updates once the filing batch finishes
        this._flushHoardIfDirty().catch(() => {});
        this._flushDoctorStamps().catch(() => {});
        this.requestUpdate();
    }

    async _executeBackgroundFilingJob(job) {
        const { srcName, oSnapshot, filesInGroup, baseNewName, pathParts, finalDestPath, destRoot, scanRoot } = job;
        const perm = await destRoot.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && (await destRoot.requestPermission({ mode: 'readwrite' })) !== 'granted') {
            throw new Error('Write permission denied on destination');
        }

        let finalDir = destRoot;
        for (const part of pathParts) {
            finalDir = await finalDir.getDirectoryHandle(part, { create: true });
        }

        let firstFinalName = '';
        for (const [origName, pages] of filesInGroup) {
            const extMatch = origName.match(/\.[^.]+$/);
            const extension = extMatch ? extMatch[0].toLowerCase() : '';
            const finalName = `${baseNewName}${extension}`;
            if (!firstFinalName) firstFinalName = finalName;

            const origModTimes = pages.map(pg => pg.meta?.lastModified).filter(Boolean);
            const pdfMeta = this._buildPdfMeta(oSnapshot, origModTimes);
            const transformedBlob = await this._rebuildBlobWithTransformations(
                { name: origName, pages },
                pdfMeta,
                oSnapshot,
                { pageSnapshots: pages }
            );
            if (!transformedBlob || transformedBlob.size === 0) {
                throw new Error(`Generated file for ${origName} is empty (0 bytes). Aborting.`);
            }

            // Re-check conflict right before writing
            const taken = await finalDir.getFileHandle(finalName).then(() => true, () => false);
            if (taken) {
                this._setConflict(srcName, `${finalDestPath}${extension}`);
                throw new Error(`${finalName} already exists in ${finalDestPath || 'the destination'}`);
            }

            try {
                const newHandle = await finalDir.getFileHandle(finalName, { create: true });
                const writable = await newHandle.createWritable();
                await writable.write(transformedBlob);
                await writable.close();
                const code = extractHoardCodeFromIds(oSnapshot.ids);
                if (code) {
                    const writtenFile = await newHandle.getFile().catch(() => null);
                    this._stampDoctorCacheEntry(`${finalDestPath}${extension}`, {
                        size: writtenFile?.size || transformedBlob.size,
                        lastModified: writtenFile?.lastModified || Date.now(),
                        code,
                    });
                }
            } catch (writeErr) {
                try { await finalDir.removeEntry(finalName); } catch {}
                throw writeErr;
            }

            // Remove original from scan inbox after writing to destination
            const scanPerm = await scanRoot.queryPermission({ mode: 'readwrite' });
            if (scanPerm !== 'granted') {
                await scanRoot.requestPermission({ mode: 'readwrite' });
            }
            await scanRoot.removeEntry(origName);
        }

        await this._removeSidecar(srcName);

        // Non-blocking Hoard sync
        if (this._hoardHandle && !this._hoardNeedsPermission) {
            const firstExt = (firstFinalName.match(/\.[^.]+$/) || ['.pdf'])[0];
            this._syncDocToHoard(baseNewName, {
                stage: 'keep-if-sorted',
                finalScanFile: `${finalDestPath}${firstExt}`,
                orgOverride: oSnapshot,
            }).catch(err => console.warn('Hoard sync after filing failed:', err));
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

            const { PDFDocument, StandardFonts, rgb } = await loadPdfLib();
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
        if (!src) return;
        const destRoot = this._destFolderHandle || this._folderHandle;
        const groupKey = baseName(src.name);
        const o = this._organize[groupKey];
        const fileNames = new Set();
        src.pages.forEach(p => fileNames.add(p.source || p.name));

        // 1. Optimistically remove from UI and advance to next document immediately
        this._files = this._files.filter(f => baseName(f.source || f.name) !== groupKey);
        if (this._allEntries) {
            this._allEntries = this._allEntries.filter(e => baseName(e.name) !== groupKey);
        }
        const {[groupKey]: _, ...rest} = this._organize;
        this._organize = rest;
        if (this._brainSuggestions?.[src.name]) {
            const {[src.name]: _b, ...restB} = this._brainSuggestions;
            this._brainSuggestions = restB;
        }
        if (this._allEntries && this._allEntries.length > 0) {
            this._activeSourceIdx = Math.min(this._activeSourceIdx, this._allEntries.length - 1);
            await this._ensureEntryLoaded(this._activeSourceIdx);
            this._refreshActiveFolderLevels();
        }
        this._status = `Moving ${src.name} to trash...`;
        this.requestUpdate();

        if (!destRoot) {
            this._status = `Removed ${src.name}`;
            return;
        }

        // 2. Perform disk move in background (instant O(1) .move() when supported, else copy+remove)
        try {
            const trashDir = await destRoot.getDirectoryHandle('trash', {create: true});

            for (const fileName of fileNames) {
                let sourceHandle = null;
                let sourceParentDir = this._folderHandle;
                let targetName = fileName;

                if (o?.filed && o.filedPath) {
                    const parts = o.filedPath.split('/').filter(Boolean);
                    let dir = destRoot;
                    for (let i = 0; i < parts.length - 1; i++) {
                        dir = await dir.getDirectoryHandle(parts[i]);
                    }
                    sourceParentDir = dir;
                    const extMatch = fileName.match(/\.[^.]+$/);
                    targetName = parts[parts.length - 1].replace(/\.[^.]+$/, '') + (extMatch ? extMatch[0] : '');
                    sourceHandle = await sourceParentDir.getFileHandle(targetName);
                } else if (sourceParentDir) {
                    sourceHandle = await sourceParentDir.getFileHandle(fileName);
                }

                if (!sourceHandle) continue;

                let moved = false;
                if (typeof sourceHandle.move === 'function') {
                    try {
                        await sourceHandle.move(trashDir, targetName);
                        moved = true;
                    } catch {
                        // Cross-root move not supported by browser; fall back to copy + remove
                    }
                }
                if (!moved) {
                    const newHandle = await trashDir.getFileHandle(targetName, {create: true});
                    const writable = await newHandle.createWritable();
                    await writable.write(await sourceHandle.getFile());
                    await writable.close();
                    await sourceParentDir.removeEntry(targetName);
                }
            }

            await this._removeSidecar(groupKey);   // don't leave its metadata behind
            this._status = `Moved to trash: ${src.name}`;
        } catch (err) {
            this._reportError(`Trash error (${src.name})`, err);
        }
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
        const grouped = new Map();
        for (const f of files) {
            const gk = baseName(f.source || f.name);
            if (!grouped.has(gk)) grouped.set(gk, []);
            grouped.get(gk).push(f);
        }
        for (const [gk, pages] of grouped.entries()) {
            this._autoStage(gk, pages);
        }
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

    /* ── mobile zoom & demo handlers ── */

    _computeDocImgStyle(rotDeg = 0) {
        const rot = rotDeg ? `rotate(${rotDeg}deg)` : '';
        if (this._splitZoomMode === 'fit') {
            return `width:100%; height:100%; object-fit:contain; border:none; ${rot ? `transform:${rot};` : ''}`;
        }
        if (this._splitZoomMode === 'width') {
            return `width:100%; height:auto; min-width:100%; max-width:none; display:block; border:none; ${rot ? `transform:${rot}; transform-origin:top center;` : ''}`;
        }
        const pct = Math.round((this._splitZoomScale || 1.0) * 100);
        return `width:${pct}%; height:auto; min-width:${pct}%; max-width:none; display:block; margin:auto; border:none; ${rot ? `transform:${rot}; transform-origin:top center;` : ''}`;
    }

    _centerZoomedImage() {
        this.updateComplete.then(() => {
            const container = this.shadowRoot?.querySelector('.split-iframe-container');
            if (!container) return;
            const maxScroll = container.scrollWidth - container.clientWidth;
            if (maxScroll > 0) {
                container.scrollLeft = maxScroll / 2;
            }
        });
    }

    _setSplitZoomMode(mode) {
        this._splitZoomMode = mode;
        this._splitZoomScale = 1.0;
        this._centerZoomedImage();
    }

    _onZoomSelectChange(e) {
        const val = e.target.value;
        if (val === 'width') {
            this._setSplitZoomMode('width');
        } else if (val === 'fit') {
            this._setSplitZoomMode('fit');
        } else {
            this._splitZoomScale = parseFloat(val) || 1.0;
            this._splitZoomMode = 'custom';
            this._centerZoomedImage();
        }
    }

    _zoomSplit(delta) {
        const currentScale = this._splitZoomMode === 'custom' ? (this._splitZoomScale || 1.0) : 1.0;
        const step = currentScale >= 4.0 ? Math.sign(delta) * 1.0
            : currentScale >= 2.0 ? Math.sign(delta) * 0.5
            : delta;
        const newScale = Math.max(0.5, Math.min(12.0, currentScale + step));
        this._splitZoomScale = parseFloat(newScale.toFixed(2));
        this._splitZoomMode = 'custom';
        this._centerZoomedImage();
    }

    _resetSplitZoom() {
        this._splitZoomMode = 'width';
        this._splitZoomScale = 1.0;
        this.updateComplete.then(() => {
            const container = this.shadowRoot?.querySelector('.split-iframe-container');
            if (container) {
                container.scrollLeft = 0;
                container.scrollTop = 0;
            }
        });
    }

    _toggleSplitZoom = () => {
        if (this._isMobileContext) {
            // On mobile, toggle between Width (fit width) and 2x (200%)
            if (this._splitZoomMode === 'width') {
                this._splitZoomMode = 'custom';
                this._splitZoomScale = 2.0;
            } else {
                this._splitZoomMode = 'width';
                this._splitZoomScale = 1.0;
            }
            this._centerZoomedImage();
            return;
        }
        if (this._splitZoomMode === 'fit') {
            this._splitZoomMode = 'width';
            this._splitZoomScale = 1.0;
        } else {
            this._splitZoomMode = 'fit';
            this._splitZoomScale = 1.0;
        }
        this._centerZoomedImage();
    };

    _onDocPointerDown = (e) => {
        if (e.pointerType === 'mouse' && e.button === 0) {
            const container = e.currentTarget;
            if (container.scrollWidth > container.clientWidth || container.scrollHeight > container.clientHeight) {
                this._docDrag = {
                    startX: e.clientX,
                    startY: e.clientY,
                    scrollLeft: container.scrollLeft,
                    scrollTop: container.scrollTop,
                    pointerId: e.pointerId
                };
                try { container.setPointerCapture(e.pointerId); } catch (_) {}
                container.classList.add('dragging');
            }
        }
    };

    _onDocPointerMove = (e) => {
        if (!this._docDrag || this._docDrag.pointerId !== e.pointerId) return;
        const dx = e.clientX - this._docDrag.startX;
        const dy = e.clientY - this._docDrag.startY;
        const container = e.currentTarget;
        container.scrollLeft = this._docDrag.scrollLeft - dx;
        container.scrollTop = this._docDrag.scrollTop - dy;
    };

    _onDocPointerUp = (e) => {
        if (this._docDrag && this._docDrag.pointerId === e.pointerId) {
            const container = e.currentTarget;
            try {
                if (container.hasPointerCapture(e.pointerId)) {
                    container.releasePointerCapture(e.pointerId);
                }
            } catch (_) {}
            container.classList.remove('dragging');
            this._docDrag = null;
        }
    };

    _toggleSplitExpanded = () => {
        this._splitExpanded = !this._splitExpanded;
    };

    _onDocTouchStart = (e) => {
        if (!e.touches) return;
        if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const container = this.shadowRoot?.querySelector('.split-iframe-container');
            const rect = container?.getBoundingClientRect();
            const midX = ((e.touches[0].clientX + e.touches[1].clientX) / 2) - (rect?.left || 0);
            const midY = ((e.touches[0].clientY + e.touches[1].clientY) / 2) - (rect?.top || 0);
            const startScale = this._splitZoomMode === 'custom' ? (this._splitZoomScale || 1.0) : 1.0;
            this._hadPinch = true;
            this._lastDocTouchTime = 0;
            this._pinchState = {
                startDist: Math.max(10, Math.hypot(dx, dy)),
                startScale,
                midX,
                midY,
                startScrollLeft: container?.scrollLeft || 0,
                startScrollTop: container?.scrollTop || 0,
            };
        } else if (e.touches.length === 1) {
            this._touchStartPt = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            this._touchMoved = false;
        }
    };

    _onDocTouchMove = (e) => {
        if (!e.touches) return;
        if (e.touches.length === 2 && this._pinchState) {
            e.preventDefault();
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            const ratio = dist / this._pinchState.startDist;
            const newScale = Math.max(0.5, Math.min(12.0, this._pinchState.startScale * ratio));
            const rounded = parseFloat(newScale.toFixed(2));
            if (rounded !== this._splitZoomScale || this._splitZoomMode !== 'custom') {
                const scaleFactor = rounded / this._pinchState.startScale;
                const { midX, midY, startScrollLeft, startScrollTop } = this._pinchState;
                this._splitZoomScale = rounded;
                this._splitZoomMode = 'custom';
                this.updateComplete.then(() => {
                    const container = this.shadowRoot?.querySelector('.split-iframe-container');
                    if (container) {
                        container.scrollLeft = Math.max(0, (startScrollLeft + midX) * scaleFactor - midX);
                        container.scrollTop = Math.max(0, (startScrollTop + midY) * scaleFactor - midY);
                    }
                });
            }
        } else if (e.touches.length === 1 && this._touchStartPt) {
            const dx = Math.abs(e.touches[0].clientX - this._touchStartPt.x);
            const dy = Math.abs(e.touches[0].clientY - this._touchStartPt.y);
            if (dx > 8 || dy > 8) this._touchMoved = true;
        }
    };

    _onDocTouchEnd = (e) => {
        const remaining = e.touches ? e.touches.length : 0;
        if (this._hadPinch) {
            // Never reset zoom or treat lifting 2 pinch fingers as a double-tap!
            if (remaining === 0) {
                this._pinchState = null;
                this._hadPinch = false;
                this._lastDocTouchTime = 0;
            }
            return;
        }
        if (remaining === 0) {
            if (!this._touchMoved) {
                const now = Date.now();
                if (now - (this._lastDocTouchTime || 0) < 300) {
                    e.preventDefault();
                    this._toggleSplitZoom();
                    this._lastDocTouchTime = 0;
                    return;
                }
                this._lastDocTouchTime = now;
            } else {
                this._lastDocTouchTime = 0;
            }
            this._touchStartPt = null;
            this._touchMoved = false;
        }
    };

    _isSettingsOpen() {
        if (this._settingsDrawerOpen !== undefined) return this._settingsDrawerOpen;
        const scanOk = Boolean(this._folderHandle && !this._scanNeedsPermission);
        const destOk = Boolean(this._destFolderHandle && !this._destNeedsPermission);
        return !(scanOk && destOk);
    }

    _openSettingsSection(section) {
        if (this._isSettingsOpen()) {
            if (!this._activeSettingsSection || this._activeSettingsSection === section) {
                this._toggleSettings(false);
                return;
            }
        }
        this._toggleSettings(true, section);
    }

    _toggleSettings(forceOpen = null, targetSection = null) {
        const isOpen = this._isSettingsOpen();
        const nextState = forceOpen !== null ? forceOpen : !isOpen;
        this._settingsDrawerOpen = nextState;
        if (!nextState) {
            this._activeSettingsSection = null;
        } else if (targetSection) {
            this._activeSettingsSection = targetSection;
            setTimeout(() => {
                const el = this.renderRoot?.querySelector(`#settings-${targetSection}`);
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    el.style.outline = '2px solid var(--accent)';
                    setTimeout(() => { el.style.outline = ''; }, 1500);
                }
            }, 50);
        } else {
            this._activeSettingsSection = null;
        }
        this.requestUpdate();
    }

    _triggerFileInput() {
        const input = this.renderRoot?.querySelector('#doc-file-input') || this.shadowRoot?.querySelector('#doc-file-input');
        if (input) {
            input.value = '';
            input.click();
        }
    }

    async _handleFileInputChange(e) {
        const files = Array.from(e.target?.files || []);
        if (!files.length) return;
        await this._loadFilesList(files);
    }

    async _loadFilesList(files) {
        this._processing = true;
        this._status = `Loading ${files.length} document(s)...`;
        this._files = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._editorFile = null;
        this._editorIndex = -1;
        this._editorDialogOpen = false;
        this._activeSourceIdx = 0;
        this._activePageInSource = 0;
        this._organize = {};
        this._pendingTasks.clear();

        const entries = files.filter(f => isSupported(f.name)).map(f => ({
            name: f.name,
            handle: null,
            file: f
        }));
        entries.sort((a, b) => a.name.localeCompare(b.name));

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

        if (this._viewMode === 'split') {
            this._activeSourceIdx = 0;
            this._activePageInSource = 0;
            if (documents.length > 0) {
                await this._ensureEntryLoaded(0);
                this._status = `Document 1 of ${documents.length}`;
            } else {
                this._status = 'No documents loaded';
            }
        } else {
            this._status = `Loaded ${Math.min(10, documents.length)} of ${documents.length} document(s)`;
            await this._loadMoreEntries(10);
            this._startRemainingPagesQueue();
        }
        this._loadDuplicatesJson();
    }

    _generateDemoDocCanvas(type) {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 1130;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, 800, 1130);

        if (type === 'telekom') {
            ctx.fillStyle = '#E20074';
            ctx.fillRect(0, 0, 800, 70);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 28px system-ui, sans-serif';
            ctx.fillText('Telekom', 40, 46);
            ctx.font = '14px system-ui, sans-serif';
            ctx.fillText('Erleben, was verbindet.', 580, 46);

            ctx.fillStyle = '#666666';
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('Telekom Deutschland GmbH · Landgrabenweg 151 · 53227 Bonn', 40, 110);

            ctx.fillStyle = '#111111';
            ctx.font = '16px system-ui, sans-serif';
            ctx.fillText('Herrn', 40, 160);
            ctx.fillText('Max Mustermann', 40, 185);
            ctx.fillText('Musterstraße 42', 40, 210);
            ctx.fillText('10115 Berlin', 40, 235);

            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(500, 140, 260, 130);
            ctx.strokeStyle = '#e2e8f0';
            ctx.strokeRect(500, 140, 260, 130);
            ctx.fillStyle = '#475569';
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillText('Rechnungsdatum:', 515, 168);
            ctx.fillText('Rechnungsnummer:', 515, 195);
            ctx.fillText('Kundennummer:', 515, 222);
            ctx.fillText('Fälligkeit:', 515, 249);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 12px system-ui, sans-serif';
            ctx.fillText('15.10.2024', 645, 168);
            ctx.fillText('RE-2024-984210', 645, 195);
            ctx.fillText('489 123 9901', 645, 222);
            ctx.fillText('28.10.2024', 645, 249);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 22px system-ui, sans-serif';
            ctx.fillText('Rechnung Festnetz & Internet (Oktober 2024)', 40, 320);

            ctx.fillStyle = '#f1f5f9';
            ctx.fillRect(40, 350, 720, 32);
            ctx.fillStyle = '#334155';
            ctx.font = 'bold 13px system-ui, sans-serif';
            ctx.fillText('Position / Leistungsbeschreibung', 50, 371);
            ctx.fillText('Zeitraum', 450, 371);
            ctx.fillText('Betrag', 690, 371);

            ctx.font = '14px system-ui, sans-serif';
            ctx.fillStyle = '#1e293b';
            ctx.fillText('MagentaZuhause L (Internet & Telefonie 100 MBit/s)', 50, 420);
            ctx.fillText('01.10.24 - 31.10.24', 450, 420);
            ctx.fillText('41,99 €', 690, 420);

            ctx.fillText('Mietgerät: Speedport Smart 4 WLAN-Router', 50, 460);
            ctx.fillText('01.10.24 - 31.10.24', 450, 460);
            ctx.fillText('8,00 €', 698, 460);

            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(40, 500); ctx.lineTo(760, 500);
            ctx.stroke();

            ctx.font = '14px system-ui, sans-serif';
            ctx.fillText('Nettobetrag:', 520, 530);
            ctx.fillText('42,01 €', 690, 530);
            ctx.fillText('Umsatzsteuer 19%:', 520, 560);
            ctx.fillText('7,98 €', 698, 560);

            ctx.fillStyle = '#E20074';
            ctx.fillRect(500, 580, 260, 42);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 16px system-ui, sans-serif';
            ctx.fillText('Gesamtbetrag: 49,99 EUR', 520, 607);

            ctx.fillStyle = '#334155';
            ctx.font = '13px system-ui, sans-serif';
            ctx.fillText('Der Gesamtbetrag von 49,99 EUR wird am 28.10.2024 per SEPA-Lastschrift abgebucht.', 40, 680);
            ctx.fillText('IBAN: DE89 3704 0044 0532 0130 00 · Vielen Dank für Ihr Vertrauen.', 40, 705);

            ctx.strokeStyle = '#e2e8f0';
            ctx.beginPath(); ctx.moveTo(40, 1040); ctx.lineTo(760, 1040); ctx.stroke();
            ctx.fillStyle = '#94a3b8';
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('Telekom Deutschland GmbH · Sitz der Gesellschaft Bonn · Registergericht Bonn HRB 12345 · USt-IdNr. DE 123456789', 40, 1070);

            return {
                canvas,
                title: '2024-10-15_Telekom_Rechnung.png',
                organize: {
                    category: '06_Invoices_Receipts',
                    subCategory: 'Telekom',
                    thirdLevel: '',
                    fourthLevel: '',
                    date: '2024-10-15',
                    what: 'Rechnung',
                    who: 'Telekom',
                    toWhom: 'Max Mustermann',
                    amount: '49.99 EUR',
                    ids: 'RE-2024-984210',
                    dueDate: '2024-10-28',
                    expiryDate: '',
                    additional: 'Internet & Festnetz',
                    status: 'ready'
                },
                text: 'Telekom Deutschland GmbH Landgrabenweg 151 53227 Bonn Max Mustermann Musterstraße 42 10115 Berlin Rechnung Festnetz & Internet Rechnungsdatum 15.10.2024 2024-10-15 Rechnungsnummer RE-2024-984210 Kundennummer 489 123 9901 Fälligkeit 28.10.2024 MagentaZuhause L 100 MBit/s Speedport Smart 4 Gesamtbetrag 49,99 EUR SEPA-Lastschrift DE89370400440532013000'
            };
        } else if (type === 'finanzamt') {
            ctx.fillStyle = '#1e3a5f';
            ctx.fillRect(0, 0, 800, 60);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 22px system-ui, sans-serif';
            ctx.fillText('Finanzamt Berlin für Körperschaften', 40, 38);
            ctx.font = '13px system-ui, sans-serif';
            ctx.fillText('Land Berlin · Senatsverwaltung für Finanzen', 480, 38);

            ctx.fillStyle = '#64748b';
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('Finanzamt Berlin · Postfach 11 08 24 · 10838 Berlin', 40, 105);

            ctx.fillStyle = '#0f172a';
            ctx.font = '16px system-ui, sans-serif';
            ctx.fillText('Herrn Max Mustermann', 40, 160);
            ctx.fillText('Musterstraße 42', 40, 185);
            ctx.fillText('10115 Berlin', 40, 210);

            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(500, 140, 260, 120);
            ctx.strokeStyle = '#cbd5e1';
            ctx.strokeRect(500, 140, 260, 120);
            ctx.fillStyle = '#475569';
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillText('Datum:', 515, 168);
            ctx.fillText('Steuernummer:', 515, 195);
            ctx.fillText('Identifikationsnr.:', 515, 222);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 12px system-ui, sans-serif';
            ctx.fillText('20.03.2024', 645, 168);
            ctx.fillText('27/815/08150', 645, 195);
            ctx.fillText('83 910 241 852', 645, 222);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 22px system-ui, sans-serif';
            ctx.fillText('BESCHEID FÜR 2023 ÜBER EINKOMMENSTEUER', 40, 310);

            ctx.fillStyle = '#ecfdf5';
            ctx.fillRect(40, 340, 720, 80);
            ctx.strokeStyle = '#10b981';
            ctx.strokeRect(40, 340, 720, 80);
            ctx.fillStyle = '#065f46';
            ctx.font = 'bold 18px system-ui, sans-serif';
            ctx.fillText('Erstattungsguthaben: 1.250,00 EUR', 60, 385);

            ctx.fillStyle = '#334155';
            ctx.font = '14px system-ui, sans-serif';
            ctx.fillText('Berechnung der Einkommensteuer 2023:', 40, 460);
            ctx.fillText('Gesamtbetrag der Einkünfte (aus nichtselbständiger Arbeit):', 50, 500);
            ctx.fillText('52.400 €', 690, 500);
            ctx.fillText('Abzüglich Sonderausgaben und Vorsorgeaufwendungen:', 50, 535);
            ctx.fillText('-4.200 €', 690, 535);
            ctx.fillText('Zu versteuerndes Einkommen:', 50, 570);
            ctx.fillText('48.200 €', 690, 570);

            ctx.strokeStyle = '#cbd5e1';
            ctx.beginPath(); ctx.moveTo(40, 600); ctx.lineTo(760, 600); ctx.stroke();

            ctx.fillText('Festzusetzende Einkommensteuer:', 50, 630);
            ctx.fillText('9.850 €', 690, 630);
            ctx.fillText('Bereits durch Steuerabzug entrichtete Lohnsteuer:', 50, 665);
            ctx.fillText('-11.100 €', 680, 665);

            ctx.fillStyle = '#065f46';
            ctx.font = 'bold 16px system-ui, sans-serif';
            ctx.fillText('Verbleibende Überzahlung (wird erstattet):', 50, 710);
            ctx.fillText('1.250,00 EUR', 650, 710);

            ctx.fillStyle = '#475569';
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillText('Das Guthaben wird auf das bei uns hinterlegte Bankkonto überwiesen.', 40, 770);
            ctx.fillText('Rechtsbehelfsbelehrung: Gegen diesen Bescheid kann innerhalb eines Monats Einspruch erhoben werden.', 40, 800);

            return {
                canvas,
                title: '2024-03-20_Finanzamt_Steuerbescheid.png',
                organize: {
                    category: '01_Finanzamt_Tax',
                    subCategory: 'Einkommensteuer',
                    thirdLevel: '',
                    fourthLevel: '',
                    date: '2024-03-20',
                    what: 'Steuerbescheid',
                    who: 'Finanzamt Berlin',
                    toWhom: 'Max Mustermann',
                    amount: '1250.00 EUR',
                    ids: '27/815/08150',
                    dueDate: '',
                    expiryDate: '',
                    additional: 'Einkommensteuer 2023',
                    status: 'ready'
                },
                text: 'Finanzamt Berlin für Körperschaften Senatsverwaltung für Finanzen Postfach 11 08 24 10838 Berlin Max Mustermann Musterstraße 42 10115 Berlin Bescheid für 2023 über Einkommensteuer Datum 20.03.2024 Steuernummer 27/815/08150 Identifikationsnummer 83 910 241 852 Erstattungsguthaben 1.250,00 EUR 1250.00 EUR Zu versteuerndes Einkommen 48.200 € Lohnsteuer Einspruch'
            };
        } else {
            ctx.fillStyle = '#005b82';
            ctx.fillRect(0, 0, 800, 60);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 24px system-ui, sans-serif';
            ctx.fillText('Techniker Krankenkasse (TK)', 40, 40);

            ctx.fillStyle = '#64748b';
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('Techniker Krankenkasse · 20905 Hamburg · www.tk.de', 40, 105);

            ctx.fillStyle = '#0f172a';
            ctx.font = '16px system-ui, sans-serif';
            ctx.fillText('Herrn Max Mustermann', 40, 160);
            ctx.fillText('Musterstraße 42', 40, 185);
            ctx.fillText('10115 Berlin', 40, 210);

            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(500, 140, 260, 110);
            ctx.strokeStyle = '#cbd5e1';
            ctx.strokeRect(500, 140, 260, 110);
            ctx.fillStyle = '#475569';
            ctx.font = '12px system-ui, sans-serif';
            ctx.fillText('Ausstellungsdatum:', 515, 168);
            ctx.fillText('Versichertennummer:', 515, 195);
            ctx.fillText('Gültig bis:', 515, 222);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 12px system-ui, sans-serif';
            ctx.fillText('01.07.2024', 645, 168);
            ctx.fillText('X123456789', 645, 195);
            ctx.fillText('30.06.2025', 645, 222);

            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 22px system-ui, sans-serif';
            ctx.fillText('Mitgliedsbescheinigung', 40, 310);
            ctx.font = '15px system-ui, sans-serif';
            ctx.fillStyle = '#475569';
            ctx.fillText('zur Vorlage beim Arbeitgeber oder Behörde', 40, 335);

            ctx.fillStyle = '#1e293b';
            ctx.font = '15px system-ui, sans-serif';
            ctx.fillText('Hiermit bestätigen wir, dass', 40, 400);
            ctx.font = 'bold 15px system-ui, sans-serif';
            ctx.fillText('Herr Max Mustermann, geboren am 14.05.1988', 40, 430);
            ctx.font = '15px system-ui, sans-serif';
            ctx.fillText('seit dem 01.01.2020 bei der Techniker Krankenkasse gesetzlich versichert ist.', 40, 460);

            ctx.fillText('Die Mitgliedschaft besteht fort. Diese Bescheinigung ist gültig bis zum 30.06.2025.', 40, 510);
            ctx.fillText('Freundliche Grüße,', 40, 600);
            ctx.fillText('Ihre Techniker Krankenkasse', 40, 630);

            return {
                canvas,
                title: '2024-07-01_TK_Mitgliedsbescheinigung.png',
                organize: {
                    category: '05_Health',
                    subCategory: 'Krankenkasse',
                    thirdLevel: '',
                    fourthLevel: '',
                    date: '2024-07-01',
                    what: 'Mitgliedsbescheinigung',
                    who: 'Techniker Krankenkasse',
                    toWhom: 'Max Mustermann',
                    amount: '',
                    ids: 'X123456789',
                    dueDate: '',
                    expiryDate: '2025-06-30',
                    additional: 'Arbeitgeberbescheinigung',
                    status: 'ready'
                },
                text: 'Techniker Krankenkasse TK 20905 Hamburg www.tk.de Herrn Max Mustermann Musterstraße 42 10115 Berlin Ausstellungsdatum 01.07.2024 Versichertennummer X123456789 Gültig bis 30.06.2025 2025-06-30 Mitgliedsbescheinigung zur Vorlage beim Arbeitgeber gesetzlich versichert'
            };
        }
    }

    async _exitDemoMode() {
        if (!this._isDemoMode) return;
        for (const f of this._files) {
            if (f.blobUrl) URL.revokeObjectURL(f.blobUrl);
        }
        this._isDemoMode = false;
        this._files = [];
        this._allEntries = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._organize = {};
        this._activeSourceIdx = 0;
        this._activePageInSource = 0;
        this._loadedEntriesCount = 0;
        this._viewMode = 'split';
        if (!(await this._initializeWorkspaceIfReady())) {
            this._status = 'Exited Demo Mode';
            this.requestUpdate();
        }
    }

    async _loadDemoMode() {
        this._processing = true;
        this._status = 'Loading Demo documents...';
        this._files = [];
        this._selectedPages = [];
        this._usedPages = new Set();
        this._organize = {};
        this._isDemoMode = true;
        this._settingsDrawerOpen = false;
        this._viewMode = 'split';
        this._activeSourceIdx = 0;
        this._activePageInSource = 0;

        const demoTypes = ['telekom', 'finanzamt', 'tk'];
        const files = [];

        for (const type of demoTypes) {
            const docInfo = this._generateDemoDocCanvas(type);
            const blob = await new Promise(res => docInfo.canvas.toBlob(res, 'image/png'));
            const fileObj = new File([blob], docInfo.title, {type: 'image/png', lastModified: Date.now()});
            const blobUrl = URL.createObjectURL(blob);
            const fileItem = {
                name: docInfo.title,
                handle: null,
                file: fileObj,
                thumbUrl: blobUrl,
                blobUrl: blobUrl,
                source: docInfo.title,
                pageNum: 1,
                totalPages: 1,
                loading: false,
                type: 'image',
                rotation: 0,
                meta: { size: blob.size, lastModified: Date.now() },
                ocrData: {
                    text: docInfo.text,
                    words: docInfo.text.split(/\s+/).map(w => ({ text: w, bbox: [0, 0, 100, 20] })),
                    fields: []
                }
            };
            files.push(fileItem);
            const groupKey = baseName(docInfo.title);
            this._organize[groupKey] = {
                ...docInfo.organize,
                title: slugifyTitle(groupKey),
                metadata: [{field: '', value: ''}]
            };
            // Register category in tree
            if (docInfo.organize.category) {
                this._registerFolderInTree(docInfo.organize.category, docInfo.organize.subCategory);
            }
        }

        this._files = files;
        this._allEntries = files.map(f => ({ name: f.name, handle: null, file: f.file }));
        this._loadedEntriesCount = files.length;
        this._processing = false;
        this._status = '✨ Demo Mode: 3 sample documents loaded. Try zoom, fields and filing!';
        this.requestUpdate();
    }

    /* ─────────── Duplicates Review (Duplicates/duplicates.json) ─────────── */

    _pendingDuplicates() {
        return (this._duplicatesData?.entries || []).filter(e => e.status === 'pending');
    }

    async _resolveRelFile(rootHandle, relPath, createDirs = false) {
        if (!rootHandle || !relPath) return null;
        const parts = relPath.split('/').filter(Boolean);
        let dir = rootHandle;
        for (let i = 0; i < parts.length - 1; i++) {
            dir = await dir.getDirectoryHandle(parts[i], {create: createDirs});
        }
        const fileName = parts[parts.length - 1];
        const handle = await dir.getFileHandle(fileName);
        return {dir, fileName, handle};
    }

    async _moveHandleToDir(sourceHandle, sourceParentDir, targetDir, targetName) {
        if (typeof sourceHandle.move === 'function') {
            try {
                await sourceHandle.move(targetDir, targetName);
                return;
            } catch {
                // Cross-root move not supported; fall back to copy + remove
            }
        }
        const newHandle = await targetDir.getFileHandle(targetName, {create: true});
        const writable = await newHandle.createWritable();
        await writable.write(await sourceHandle.getFile());
        await writable.close();
        await sourceParentDir.removeEntry(sourceHandle.name);
    }

    async _loadDuplicatesJson() {
        if (!this._folderHandle) {
            this._duplicatesData = null;
            return;
        }
        try {
            const dupDir = await this._folderHandle.getDirectoryHandle('Duplicates');
            const fh = await dupDir.getFileHandle('duplicates.json');
            const text = await (await fh.getFile()).text();
            this._duplicatesData = JSON.parse(text);
            this._duplicatesIdx = 0;
            if (this._viewMode === 'duplicates') {
                this._loadActiveDuplicatePreview();
            }
        } catch {
            this._duplicatesData = null;
        }
    }

    async _saveDuplicatesJson() {
        if (!this._folderHandle || !this._duplicatesData) return;
        const dupDir = await this._folderHandle.getDirectoryHandle('Duplicates', {create: true});
        const fh = await dupDir.getFileHandle('duplicates.json', {create: true});
        const writable = await fh.createWritable();
        await writable.write(JSON.stringify(this._duplicatesData, null, 2));
        await writable.close();
    }

    async _toggleDuplicatesView() {
        if (this._viewMode === 'duplicates') {
            this._viewMode = this._prevViewMode || 'split';
            return;
        }
        this._prevViewMode = this._viewMode === 'grid' ? 'grid' : 'split';
        this._viewMode = 'duplicates';
        await this._loadDuplicatesJson();
        await this._loadActiveDuplicatePreview();
    }

    async _renderFilePreviewData(file) {
        const lower = file.name.toLowerCase();
        const sizeKb = `${(file.size / 1024).toFixed(1)} KB`;
        if (lower.endsWith('.pdf')) {
            const pdfjsLib = await this._getPdfJs();
            const buf = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({
                data: buf,
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
            }).promise;
            const page = await pdf.getPage(1);
            const vp = page.getViewport({scale: 1.4});
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.floor(vp.width));
            canvas.height = Math.max(1, Math.floor(vp.height));
            await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
            return {url: canvas.toDataURL('image/jpeg', 0.85), meta: `${pdf.numPages} page(s) · ${sizeKb}`, text: null};
        }
        if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(lower)) {
            const url = URL.createObjectURL(file);
            return {url, meta: sizeKb, text: null};
        }
        const text = await file.text();
        return {url: null, meta: sizeKb, text: text.slice(0, 4000)};
    }

    async _loadActiveDuplicatePreview() {
        const pending = this._pendingDuplicates();
        if (!pending.length) {
            this._dupPreview = null;
            return;
        }
        const idx = Math.max(0, Math.min(this._duplicatesIdx || 0, pending.length - 1));
        this._duplicatesIdx = idx;
        const entry = pending[idx];
        this._dupPreview = {id: entry.id, loading: true};

        let left = {url: null, meta: '', text: null, error: null};
        let right = {url: null, meta: '', text: null, error: null};

        try {
            const resolved = await this._resolveRelFile(this._folderHandle, entry.duplicateRelPath);
            const file = await resolved.handle.getFile();
            left = await this._renderFilePreviewData(file);
        } catch (err) {
            left.error = `Could not open duplicate: ${err.message || err}`;
        }

        try {
            const root = entry.matchScope === 'archive' ? this._destFolderHandle : this._folderHandle;
            if (!root) {
                right.error = entry.matchScope === 'archive'
                    ? 'Master Archive folder is not connected (open Settings to select/grant it).'
                    : 'Scan folder is not connected.';
            } else {
                const resolved = await this._resolveRelFile(root, entry.matchedRelPath);
                const file = await resolved.handle.getFile();
                right = await this._renderFilePreviewData(file);
            }
        } catch (err) {
            right.error = `Could not open matched file: ${err.message || err}`;
        }

        if (this._dupPreview?.id === entry.id) {
            this._dupPreview = {id: entry.id, loading: false, left, right};
        }
    }

    async _ensureReadWrite(handle) {
        if (!handle || typeof handle.queryPermission !== 'function') return true;
        let perm = await handle.queryPermission({mode: 'readwrite'});
        if (perm !== 'granted') {
            perm = await handle.requestPermission({mode: 'readwrite'});
        }
        return perm === 'granted';
    }

    async _trashDuplicateEntry(entry) {
        if (!this._folderHandle || this._dupBusy) return;
        this._dupBusy = true;
        this._dupStatus = 'Moving to trash...';
        try {
            if (!(await this._ensureReadWrite(this._folderHandle))) {
                this._dupStatus = 'Write permission denied for Scan folder.';
                return;
            }
            const trashDir = await this._folderHandle.getDirectoryHandle('trash', {create: true});
            const resolved = await this._resolveRelFile(this._folderHandle, entry.duplicateRelPath);
            await this._moveHandleToDir(resolved.handle, resolved.dir, trashDir, resolved.fileName);

            if (entry.sidecarMoved) {
                try {
                    const sc = await this._resolveRelFile(this._folderHandle, entry.sidecarMoved);
                    await this._moveHandleToDir(sc.handle, sc.dir, trashDir, sc.fileName);
                } catch {}
            }

            entry.status = 'trashed';
            this._duplicatesData = {...this._duplicatesData, entries: [...this._duplicatesData.entries]};
            await this._saveDuplicatesJson();
            this._dupStatus = `Trashed: ${resolved.fileName}`;
            this._status = this._dupStatus;
            await this._loadActiveDuplicatePreview();
        } catch (err) {
            this._dupStatus = `Trash error: ${err?.message || err}`;
            this._reportError('Trash duplicate error', err);
        } finally {
            this._dupBusy = false;
        }
    }

    async _restoreDuplicateEntry(entry) {
        if (!this._folderHandle || this._dupBusy) return;
        this._dupBusy = true;
        this._dupStatus = 'Restoring...';
        try {
            if (!(await this._ensureReadWrite(this._folderHandle))) {
                this._dupStatus = 'Write permission denied for Scan folder.';
                return;
            }
            const src = await this._resolveRelFile(this._folderHandle, entry.duplicateRelPath);
            const parts = entry.originalRelPath.split('/').filter(Boolean);
            let targetDir = this._folderHandle;
            for (let i = 0; i < parts.length - 1; i++) {
                targetDir = await targetDir.getDirectoryHandle(parts[i], {create: true});
            }
            const targetName = parts[parts.length - 1];
            await this._moveHandleToDir(src.handle, src.dir, targetDir, targetName);

            if (entry.sidecarMoved && entry.originalSidecarRelPath) {
                try {
                    const sc = await this._resolveRelFile(this._folderHandle, entry.sidecarMoved);
                    const scParts = entry.originalSidecarRelPath.split('/').filter(Boolean);
                    let scDir = this._folderHandle;
                    for (let i = 0; i < scParts.length - 1; i++) {
                        scDir = await scDir.getDirectoryHandle(scParts[i], {create: true});
                    }
                    await this._moveHandleToDir(sc.handle, sc.dir, scDir, scParts[scParts.length - 1]);
                } catch {}
            }

            entry.status = 'restored';
            this._duplicatesData = {...this._duplicatesData, entries: [...this._duplicatesData.entries]};
            await this._saveDuplicatesJson();
            this._dupStatus = `Restored: ${entry.originalRelPath}`;
            this._status = this._dupStatus;
            await this._loadActiveDuplicatePreview();
        } catch (err) {
            this._dupStatus = `Restore error: ${err?.message || err}`;
            this._reportError('Restore duplicate error', err);
        } finally {
            this._dupBusy = false;
        }
    }

    async _swapDuplicateEntry(entry) {
        const destRoot = entry.matchScope === 'archive' ? this._destFolderHandle : this._folderHandle;
        if (!this._folderHandle || !destRoot || this._dupBusy) {
            this._dupStatus = 'Connect both Scan and Master Archive folders first.';
            return;
        }
        this._dupBusy = true;
        this._dupStatus = 'Swapping (copying .md to duplicate)...';
        try {
            if (!(await this._ensureReadWrite(this._folderHandle)) || !(await this._ensureReadWrite(destRoot))) {
                this._dupStatus = 'Write permission denied for folder.';
                return;
            }

            const dup = await this._resolveRelFile(this._folderHandle, entry.duplicateRelPath);
            const matched = await this._resolveRelFile(destRoot, entry.matchedRelPath);
            const dupFile = await dup.handle.getFile();
            const matchedFile = await matched.handle.getFile();

            let outBytes;
            let copiedMdCount = 0;
            if (dup.fileName.toLowerCase().endsWith('.pdf') && matched.fileName.toLowerCase().endsWith('.pdf')) {
                this._dupStatus = 'Swap 1/4: Reading .md from archive PDF...';
                const pdfjsLib = await this._getPdfJs();
                const matchedBuf = await matchedFile.arrayBuffer();
                const matchedPdf = await pdfjsLib.getDocument({
                    data: matchedBuf,
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                }).promise;

                const mdAttachments = [];
                try {
                    const atts = await matchedPdf.getAttachments();
                    for (const att of Object.values(atts || {})) {
                        if (/\.md$/i.test(att.filename || '') && att.content) {
                            mdAttachments.push({name: att.filename, content: att.content});
                        }
                    }
                } catch {}
                try { await matchedPdf.destroy(); } catch {}

                // Fallback: check legacy .md sidecar next to matched archive PDF
                if (!mdAttachments.length) {
                    const sidecarRel = entry.matchedRelPath.replace(/\.pdf$/i, '.md');
                    try {
                        const sc = await this._resolveRelFile(destRoot, sidecarRel);
                        const scBytes = new Uint8Array(await (await sc.handle.getFile()).arrayBuffer());
                        mdAttachments.push({name: `${baseName(matched.fileName)}.md`, content: scBytes});
                    } catch {}
                }

                this._dupStatus = `Swap 2/4: Attaching ${mdAttachments.length} .md file(s)...`;
                const { PDFDocument } = await loadPdfLib();
                const dupBuf = await dupFile.arrayBuffer();
                const pdfDoc = await PDFDocument.load(dupBuf, {ignoreEncryption: true, updateMetadata: false});
                for (const att of mdAttachments) {
                    await pdfDoc.attach(att.content, att.name, {
                        mimeType: 'text/markdown',
                        description: 'Document metadata and OCR text',
                        creationDate: new Date(),
                        modificationDate: new Date(),
                    });
                    copiedMdCount++;
                }
                this._dupStatus = 'Swap 3/4: Saving PDF...';
                outBytes = await pdfDoc.save({useObjectStreams: false});
            } else {
                outBytes = new Uint8Array(await dupFile.arrayBuffer());
            }

            // Overwrite matched archive file with duplicate (+ copied .md), then remove duplicate from Duplicates/
            this._dupStatus = 'Swap 4/4: Writing to archive...';
            const writable = await matched.handle.createWritable();
            await writable.write(outBytes);
            await writable.close();

            await dup.dir.removeEntry(dup.fileName);
            if (entry.sidecarMoved) {
                try {
                    const sc = await this._resolveRelFile(this._folderHandle, entry.sidecarMoved);
                    await sc.dir.removeEntry(sc.fileName);
                } catch {}
            }

            entry.status = 'swapped';
            this._duplicatesData = {...this._duplicatesData, entries: [...this._duplicatesData.entries]};
            await this._saveDuplicatesJson();
            this._dupStatus = `Swapped into ${entry.matchedRelPath} (${copiedMdCount} .md copied)`;
            this._status = this._dupStatus;
            await this._loadActiveDuplicatePreview();
        } catch (err) {
            this._dupStatus = `Swap error: ${err?.message || err}`;
            this._reportError('Swap duplicate error', err);
        } finally {
            this._dupBusy = false;
        }
    }

    _stepDuplicate(delta) {
        const pending = this._pendingDuplicates();
        if (!pending.length) return;
        this._duplicatesIdx = (this._duplicatesIdx + delta + pending.length) % pending.length;
        this._loadActiveDuplicatePreview();
    }

    _renderDuplicatesView() {
        const pending = this._pendingDuplicates();
        const total = this._duplicatesData?.entries?.length || 0;
        const entry = pending.length ? pending[Math.max(0, Math.min(this._duplicatesIdx || 0, pending.length - 1))] : null;
        const preview = this._dupPreview;

        return html`
            <div class="dup-review-shell">
                <div class="dup-review-bar">
                    <button class="top-pill" @click=${() => this._toggleDuplicatesView()} title="Back to main view">← Back</button>
                    <span style="font-weight:700;">🔍 Duplicate Review</span>
                    <button class="top-pill" @click=${() => this._loadDuplicatesJson()} title="Reload Duplicates/duplicates.json">↻ Reload</button>
                    ${entry ? html`
                        <span class="dup-badge ${entry.matchType}">
                            ${entry.matchScope} · ${entry.matchType}${entry.hammingDistance != null ? ` (dist=${entry.hammingDistance})` : ''}
                        </span>
                        <span style="font-size:0.85em; color:#94a3b8;">
                            Pending ${(this._duplicatesIdx || 0) + 1} of ${pending.length} (${total} total)
                        </span>
                        ${this._dupStatus ? html`<span style="font-size:0.82em; color:#fde68a;">${this._dupStatus}</span>` : nothing}
                        <div style="margin-left:auto; display:flex; gap:6px; flex-wrap:wrap;">
                            <button class="top-pill" ?disabled=${this._dupBusy} @click=${() => this._stepDuplicate(-1)}>◀ Prev</button>
                            <button class="top-pill" ?disabled=${this._dupBusy} @click=${() => this._stepDuplicate(1)}>Next ▶</button>
                            <button class="top-pill" ?disabled=${this._dupBusy} style="background:#1d4ed8; color:#fff; border-color:#2563eb;"
                                    @click=${() => this._restoreDuplicateEntry(entry)}>↩️ Restore</button>
                            <button class="top-pill" ?disabled=${this._dupBusy} style="background:#0f766e; color:#fff; border-color:#14b8a6;"
                                    @click=${() => this._swapDuplicateEntry(entry)}
                                    title="Copy .md from matched PDF into duplicate PDF, replace matched file, and remove duplicate">⇄ Swap</button>
                            <button class="top-pill" ?disabled=${this._dupBusy} style="background:#b91c1c; color:#fff; border-color:#dc2626;"
                                    @click=${() => this._trashDuplicateEntry(entry)}>🗑 Trash Duplicate</button>
                        </div>
                    ` : html`
                        <span style="color:#94a3b8; font-size:0.85em;">
                            ${this._duplicatesData ? 'No pending duplicates left to review.' : 'No Duplicates/duplicates.json found in Scan Inbox. Run dedupe.py first.'}
                        </span>
                    `}
                </div>

                ${entry ? html`
                    <div class="dup-side-by-side">
                        <div class="dup-pane">
                            <div class="dup-pane-header">
                                <div class="dup-pane-title">📄 Duplicate (in Duplicates/) ${preview?.left?.meta ? `· ${preview.left.meta}` : ''}</div>
                                <div class="dup-pane-path">Current: ${entry.duplicateRelPath}</div>
                                <div class="dup-pane-path">Original: ${entry.originalRelPath}</div>
                            </div>
                            <div class="dup-pane-body">
                                ${preview?.loading ? html`<div>⏳ Rendering...</div>`
                                    : preview?.left?.error ? html`<div style="color:#fca5a5;">${preview.left.error}</div>`
                                    : preview?.left?.url ? html`<img src="${preview.left.url}" alt="Duplicate preview">`
                                    : preview?.left?.text != null ? html`<pre style="white-space:pre-wrap; font-size:0.8em; width:100%;">${preview.left.text}</pre>`
                                    : html`<div>No preview</div>`}
                            </div>
                        </div>
                        <div class="dup-pane">
                            <div class="dup-pane-header">
                                <div class="dup-pane-title">📁 Matched (${entry.matchScope === 'archive' ? 'Archive' : 'Scans'}) ${preview?.right?.meta ? `· ${preview.right.meta}` : ''}</div>
                                <div class="dup-pane-path">${entry.matchedRelPath}</div>
                            </div>
                            <div class="dup-pane-body">
                                ${preview?.loading ? html`<div>⏳ Rendering...</div>`
                                    : preview?.right?.error ? html`<div style="color:#fca5a5;">${preview.right.error}</div>`
                                    : preview?.right?.url ? html`<img src="${preview.right.url}" alt="Matched preview">`
                                    : preview?.right?.text != null ? html`<pre style="white-space:pre-wrap; font-size:0.8em; width:100%;">${preview.right.text}</pre>`
                                    : html`<div>No preview</div>`}
                            </div>
                        </div>
                    </div>
                ` : nothing}
            </div>
        `;
    }

    /* ─────────── Archive: Series & Rework Explorer ─────────── */

    async _toggleArchiveView() {
        if (this._viewMode === 'archive') {
            this._cancelScopeTasks('archive-pane-0');
            this._cancelScopeTasks('archive-pane-1');
            this._cancelScopeTasks('archive-warm');
            this._archiveThumbWarming = false;
            this._viewMode = this._prevViewMode || 'split';
            if (this._viewMode === 'split') {
                this._ensureEntryLoaded(this._activeSourceIdx || 0, { scope: 'detail' });
            }
            return;
        }
        if (!this._isDemoMode && !this._bothFoldersReady) {
            this._status = 'Connect both Scan and Archive folders first';
            this._settingsDrawerOpen = true;
            this.requestUpdate();
            return;
        }
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) {
            this._openSettingsSection('master');
            this._status = 'Select a Master Documents folder first';
            return;
        }
        if (this._destFolderHandle && this._destNeedsPermission) {
            await this._grantAllSavedFolders();
        }
        this._cancelScopeTasks('detail');
        this._cancelScopeTasks('grid');
        this._prevViewMode = this._viewMode === 'grid' ? 'grid' : 'split';
        this._settingsDrawerOpen = false;
        this._viewMode = 'archive';

        // Only scan the currently selected directory (plus root for top-level folders if needed)
        const pane0 = (this._archivePaneFolder || ['', ''])[0] || '';
        if (!this._archiveScannedDirs?.has('')) {
            await this._scanArchiveDirectory('', { force: false });
        }
        if (pane0 && !this._archiveScannedDirs?.has(pane0)) {
            await this._scanArchiveDirectory(pane0, { force: false });
        }
        this._ensureArchiveThumbs(this._archiveDocsInPane(0), 0);
        if (this._archiveSplit) {
            const pane1 = (this._archivePaneFolder || ['', ''])[1] || '';
            if (pane1 && !this._archiveScannedDirs?.has(pane1)) {
                await this._scanArchiveDirectory(pane1, { force: false });
            }
            this._ensureArchiveThumbs(this._archiveDocsInPane(1), 1);
        }
    }

    async _resolveArchiveDirHandle(dirPath = '') {
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return null;
        this._archiveDirHandles ??= new Map();
        if (!dirPath) {
            this._archiveDirHandles.set('', root);
            return root;
        }
        if (this._archiveDirHandles.has(dirPath)) {
            return this._archiveDirHandles.get(dirPath);
        }
        const parts = dirPath.split('/').filter(Boolean);
        let cur = root;
        let acc = '';
        for (const p of parts) {
            acc = acc ? `${acc}/${p}` : p;
            if (this._archiveDirHandles.has(acc)) {
                cur = this._archiveDirHandles.get(acc);
            } else {
                cur = await cur.getDirectoryHandle(p);
                this._archiveDirHandles.set(acc, cur);
            }
        }
        return cur;
    }

    async _scanArchiveDirectory(dirPath = '', { force = false } = {}) {
        if (!this._isDemoMode && !this._bothFoldersReady) {
            this._status = 'Connect both Scan and Archive folders first';
            this._settingsDrawerOpen = true;
            this.requestUpdate();
            return;
        }
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return;
        this._archiveScannedDirs ??= new Set();
        this._archiveDirHandles ??= new Map();
        if (!force && this._archiveScannedDirs.has(dirPath)) return;

        const scanId = (this._archiveScanSeq = (this._archiveScanSeq || 0) + 1);
        this._archiveBusy = true;
        this._status = `Scanning ${dirPath || root.name}...`;
        const DOC_EXTS_SET = new Set(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'odt', 'docx', 'xlsx']);
        const SKIP_DIRS = new Set(['99_trash', 'trash', 'Duplicates', '.stfolder', '.stversions', '.obsidian', '.trash']);

        try {
            const dirHandle = await this._resolveArchiveDirHandle(dirPath);
            if (!dirHandle || this._archiveScanSeq !== scanId) return;

            const dirParts = dirPath ? dirPath.split('/').filter(Boolean) : [];
            const foundDocs = [];
            const foundSubDirs = [];

            const iter = dirHandle.entries ? dirHandle.entries() : dirHandle;
            for await (const [name, handle] of iter) {
                if (this._archiveScanSeq !== scanId) return;
                if (!name || name.startsWith('.')) continue;
                if (handle.kind === 'directory') {
                    if (SKIP_DIRS.has(name) || name.endsWith('_attachments')) continue;
                    const subPath = dirPath ? `${dirPath}/${name}` : name;
                    foundSubDirs.push(subPath);
                    this._archiveDirHandles.set(subPath, handle);
                } else if (handle.kind === 'file') {
                    const dot = name.lastIndexOf('.');
                    const extStr = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
                    const base = dot >= 0 ? name.slice(0, dot) : name;
                    if (DOC_EXTS_SET.has(extStr)) {
                        foundDocs.push({
                            relPath: dirPath ? `${dirPath}/${name}` : name,
                            dirPath,
                            dirParts,
                            dirHandle,
                            name,
                            base,
                            ext: extStr,
                            handle,
                        });
                    }
                }
            }

            if (this._archiveScanSeq !== scanId) return;
            foundDocs.sort((a, b) => a.relPath.localeCompare(b.relPath));

            // Replace only the direct docs of dirPath (keep already-scanned folders intact)
            const otherDocs = (this._archiveDocs || []).filter(d => (d.dirPath || '') !== dirPath);
            this._archiveDocs = [...otherDocs, ...foundDocs].sort((a, b) => a.relPath.localeCompare(b.relPath));

            // Merge discovered immediate subdirectories (if forced, drop stale direct children of dirPath)
            const prefix = dirPath ? `${dirPath}/` : '';
            const dirSet = new Set(
                (this._archiveDirs || []).filter(d => {
                    if (!force) return true;
                    if (dirPath && !d.startsWith(prefix)) return true;
                    const rest = dirPath ? d.slice(prefix.length) : d;
                    // Keep deeper descendants unless their direct parent disappeared
                    if (rest.includes('/')) {
                        const directChild = dirPath ? `${dirPath}/${rest.split('/')[0]}` : rest.split('/')[0];
                        return foundSubDirs.includes(directChild);
                    }
                    return foundSubDirs.includes(d);
                })
            );
            for (const sub of foundSubDirs) dirSet.add(sub);
            this._archiveDirs = [...dirSet].sort((a, b) => a.localeCompare(b));
            this._archiveScannedDirs.add(dirPath);

            this._status = `${dirPath || '/'}: ${foundDocs.length} doc(s), ${foundSubDirs.length} subfolder(s)`;
        } catch (err) {
            this._reportError(`Archive scan failed (${dirPath || '/'})`, err);
        } finally {
            if (this._archiveScanSeq === scanId) {
                this._archiveBusy = false;
                this.requestUpdate();
            }
        }
    }

    async _scanArchiveDocs() {
        // Rescan ONLY the currently selected directory (and pane 1 if split) instead of walking from root
        const pane0 = (this._archivePaneFolder || ['', ''])[0] || '';
        this._cancelScopeTasks('archive-pane-0');
        await this._scanArchiveDirectory(pane0, { force: true });
        this._ensureArchiveThumbs(this._archiveDocsInPane(0), 0);

        if (this._archiveSplit) {
            const pane1 = (this._archivePaneFolder || ['', ''])[1] || '';
            this._cancelScopeTasks('archive-pane-1');
            if (pane1 !== pane0) {
                await this._scanArchiveDirectory(pane1, { force: true });
            }
            this._ensureArchiveThumbs(this._archiveDocsInPane(1), 1);
        }
    }


    _buildArchiveTree() {
        const directCounts = new Map();
        for (const doc of (this._archiveDocs || [])) {
            const dp = doc.dirPath || '';
            directCounts.set(dp, (directCounts.get(dp) || 0) + 1);
        }
        const nodes = new Map();
        const root = {name: 'Archive Root', path: '', children: [], directCount: directCounts.get('') || 0, totalCount: 0};
        nodes.set('', root);

        const allDirs = new Set(this._archiveDirs || []);
        for (const doc of (this._archiveDocs || [])) {
            if (doc.dirPath) allDirs.add(doc.dirPath);
        }
        for (const dirPath of [...allDirs].sort()) {
            const parts = dirPath.split('/').filter(Boolean);
            let curPath = '';
            for (const part of parts) {
                const parentPath = curPath;
                curPath = curPath ? `${curPath}/${part}` : part;
                if (!nodes.has(curPath)) {
                    const node = {
                        name: part,
                        path: curPath,
                        children: [],
                        directCount: directCounts.get(curPath) || 0,
                        totalCount: 0,
                    };
                    nodes.set(curPath, node);
                    nodes.get(parentPath)?.children.push(node);
                }
            }
        }
        const calcTotal = (node) => {
            let sum = node.directCount;
            for (const c of node.children) sum += calcTotal(c);
            node.totalCount = sum;
            return sum;
        };
        calcTotal(root);
        return root;
    }

    async _toggleArchiveDir(dirPath) {
        const next = new Set(this._archiveExpandedDirs);
        const expanding = !next.has(dirPath);
        if (expanding) next.add(dirPath);
        else next.delete(dirPath);
        this._archiveExpandedDirs = next;
        if (expanding && !this._archiveScannedDirs?.has(dirPath)) {
            await this._scanArchiveDirectory(dirPath, { force: false });
        }
    }

    async _selectArchivePaneFolder(paneIdx, dirPath) {
        const scope = `archive-pane-${paneIdx}`;
        this._cancelScopeTasks(scope);
        const next = [...(this._archivePaneFolder || ['', ''])];
        next[paneIdx] = dirPath;
        this._archivePaneFolder = next;
        if (!this._archiveScannedDirs?.has(dirPath)) {
            await this._scanArchiveDirectory(dirPath, { force: false });
        }
        // Only enqueue thumbs if user is still on this folder & in archive view
        if (this._viewMode === 'archive' && (this._archivePaneFolder || ['', ''])[paneIdx] === dirPath) {
            this._ensureArchiveThumbs(this._archiveDocsInPane(paneIdx), paneIdx);
        }
    }

    _archiveDocsInPane(paneIdx) {
        const q = (this._archiveFilter || '').trim().toLowerCase();
        const folderPath = (this._archivePaneFolder || ['', ''])[paneIdx] || '';
        const docs = this._archiveDocs || [];
        if (q) {
            return docs.filter(d => d.relPath.toLowerCase().includes(q) && (!folderPath || d.dirPath === folderPath || d.dirPath.startsWith(folderPath + '/')));
        }
        return docs.filter(d => (d.dirPath || '') === folderPath);
    }

    _thumbCacheKey(file, relOrName = '', pageNum = 1) {
        const keyStr = String(relOrName || file?.name || '');
        let h = 2166136261;
        for (let i = 0; i < keyStr.length; i++) {
            h ^= keyStr.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        const hex = (h >>> 0).toString(16).padStart(8, '0');
        const suffix = pageNum > 1 ? `_p${pageNum}` : '';
        return `${hex}_${file?.size || 0}_${file?.lastModified || 0}${suffix}.jpg`;
    }

    _putMemThumbCache(cacheKey, url) {
        if (!cacheKey || !url) return;
        this._memThumbCache ??= new Map();
        if (this._memThumbCache.has(cacheKey)) {
            this._memThumbCache.delete(cacheKey);
        }
        this._memThumbCache.set(cacheKey, url);
        if (this._memThumbCache.size > 500) {
            const oldestKey = this._memThumbCache.keys().next().value;
            const oldestUrl = this._memThumbCache.get(oldestKey);
            this._memThumbCache.delete(oldestKey);
            if (oldestUrl && oldestUrl.startsWith('blob:')) {
                try { URL.revokeObjectURL(oldestUrl); } catch {}
            }
        }
    }

    async _getThumbCacheDir({create = false} = {}) {
        if (!this._destFolderHandle || this._destNeedsPermission) return null;
        if (this._thumbCacheDirHandle) return this._thumbCacheDirHandle;
        try {
            const dir = await this._destFolderHandle.getDirectoryHandle('.doc-organizer-thumbs', {create});
            this._thumbCacheDirHandle = dir;
            return dir;
        } catch {
            return null;
        }
    }

    async _getThumbCacheStorage() {
        if (typeof caches === 'undefined') return null;
        if (!this._thumbCacheStoragePromise) {
            this._thumbCacheStoragePromise = caches.open('doc-organizer-thumbs-v1').catch(() => null);
        }
        return this._thumbCacheStoragePromise;
    }

    async _readCachedThumb(cacheKey) {
        if (!cacheKey) return null;
        const memHit = this._memThumbCache?.get(cacheKey);
        if (memHit) return memHit;
        // Local browser Cache API: zero FSA .crswap / Syncthing disk churn!
        try {
            const cache = await this._getThumbCacheStorage();
            if (!cache) return null;
            const resp = await cache.match(new Request(`https://doc-organizer.local/thumb/${encodeURIComponent(cacheKey)}`));
            if (!resp) return null;
            const blob = await resp.blob();
            if (!blob || !blob.size) return null;
            const url = URL.createObjectURL(blob);
            this._putMemThumbCache(cacheKey, url);
            return url;
        } catch {
            return null;
        }
    }

    async _writeCachedThumb(cacheKey, blob, blobUrl = null) {
        if (!cacheKey || !blob) return;
        if (blobUrl) this._putMemThumbCache(cacheKey, blobUrl);
        if (!this._thumbWriteInFlight) this._thumbWriteInFlight = new Set();
        if (this._thumbWriteInFlight.has(cacheKey)) return;
        this._thumbWriteInFlight.add(cacheKey);
        try {
            const cache = await this._getThumbCacheStorage();
            if (!cache) return;
            await cache.put(
                new Request(`https://doc-organizer.local/thumb/${encodeURIComponent(cacheKey)}`),
                new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })
            );
        } catch {
            // Non-fatal: cache write failure should never interrupt rendering
        } finally {
            this._thumbWriteInFlight.delete(cacheKey);
        }
    }

    _queueArchiveThumbPatch(relPath, url) {
        if (!relPath || !url) return;
        if (!this._archiveThumbBatch) {
            this._archiveThumbBatch = {};
            setTimeout(() => {
                const patch = this._archiveThumbBatch;
                this._archiveThumbBatch = null;
                if (patch && Object.keys(patch).length) {
                    this._archiveThumbUrls = { ...this._archiveThumbUrls, ...patch };
                }
            }, 30);
        }
        this._archiveThumbBatch[relPath] = url;
    }

    async _embedPdfThumb(pdfDoc, src) {
        try {
            if (!pdfDoc || pdfDoc.getPageCount() < 1) return;
            const firstIdx = src?.pages?.[0]?.index;
            const firstPageItem = firstIdx != null ? this._files[firstIdx] : null;
            const thumbUrl = firstPageItem?.thumbUrl;
            if (!thumbUrl) return;
            const res = await fetch(thumbUrl);
            const bytes = new Uint8Array(await res.arrayBuffer());
            if (bytes.length < 8) return;
            let embedded = null;
            if (bytes[0] === 0xff && bytes[1] === 0xd8) {
                embedded = await pdfDoc.embedJpg(bytes);
            } else if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
                embedded = await pdfDoc.embedPng(bytes);
            }
            if (embedded) {
                const { PDFName } = await loadPdfLib();
                pdfDoc.getPage(0).node.set(PDFName.of('Thumb'), embedded.ref);
            }
        } catch {
            // Non-fatal: PDF /Thumb is optional metadata
        }
    }

    async _renderPdfThumbBlob(file) {
        const pdfjsLib = await this._getPdfJs();
        const pdf = await pdfjsLib.getDocument({
            data: await file.arrayBuffer(),
            cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
            cMapPacked: true,
            standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
            isEvalSupported: false,
            verbosity: 0,
        }).promise;
        const page = await pdf.getPage(1);
        const vp = page.getViewport({scale: 0.45});
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
        page.cleanup();
        try { await pdf.destroy(); } catch {}
        return blob;
    }

    async _ensureArchiveThumbs(docs, paneIdx = 0) {
        if (!docs?.length) return;
        const scope = `archive-pane-${paneIdx}`;
        this._cancelScopeTasks(scope);
        const gen = this._getScopeGen(scope);

        for (const item of docs) {
            if (this._viewMode !== 'archive' || gen !== this._getScopeGen(scope)) return;
            if (this._archiveThumbUrls[item.relPath]) continue;
            try {
                const file = await item.handle.getFile();
                if (this._viewMode !== 'archive' || gen !== this._getScopeGen(scope)) return;

                if (item.ext === 'pdf') {
                    const cacheKey = this._thumbCacheKey(file, item.relPath, 1);
                    const cachedUrl = await this._readCachedThumb(cacheKey);
                    if (this._viewMode !== 'archive' || gen !== this._getScopeGen(scope)) return;
                    if (cachedUrl) {
                        this._queueArchiveThumbPatch(item.relPath, cachedUrl);
                    } else {
                        this._enqueueTask({
                            id: `archive_${paneIdx}_${item.relPath}`,
                            name: item.relPath,
                            file,
                            type: 'pdf',
                            pageNum: 1,
                            scale: 0.45,
                            quality: 0.78,
                            extractText: false,
                            cacheKey,
                            scope,
                            priority: 1,
                            gen,
                            onDone: (url) => {
                                if (url && this._viewMode === 'archive' && gen === this._getScopeGen(scope)) {
                                    this._queueArchiveThumbPatch(item.relPath, url);
                                }
                            },
                        });
                    }
                } else if (/^(png|jpe?g|webp|gif|bmp)$/i.test(item.ext)) {
                    const cacheKey = this._thumbCacheKey(file, item.relPath, 1);
                    const memHit = this._memThumbCache?.get(cacheKey);
                    const url = memHit || URL.createObjectURL(file);
                    if (!memHit) this._putMemThumbCache(cacheKey, url);
                    this._queueArchiveThumbPatch(item.relPath, url);
                }
            } catch {}
        }
    }

    async _warmAllArchiveThumbnails() {
        if (this._archiveThumbWarming) {
            this._archiveThumbWarming = false;
            this._cancelScopeTasks('archive-warm');
            this._status = 'Thumbnail caching stopped';
            this.requestUpdate();
            return;
        }
        // Cache PDFs in the currently visible pane(s) via the concurrent worker queue
        const paneDocs = [
            ...this._archiveDocsInPane(0),
            ...(this._archiveSplit ? this._archiveDocsInPane(1) : []),
        ];
        const seen = new Set();
        const pdfDocs = paneDocs.filter(d => {
            if (d.ext !== 'pdf' || seen.has(d.relPath)) return false;
            seen.add(d.relPath);
            return true;
        });
        if (!pdfDocs.length) {
            this._status = 'No PDFs in current folder to cache';
            return;
        }
        const scope = 'archive-warm';
        this._cancelScopeTasks(scope);
        const gen = this._getScopeGen(scope);
        this._archiveThumbWarming = true;
        this.requestUpdate();
        let done = 0;
        let newlyRendered = 0;

        try {
            const promises = pdfDocs.map(item => new Promise(async (resolve) => {
                if (!this._archiveThumbWarming || this._viewMode !== 'archive' || gen !== this._getScopeGen(scope)) {
                    resolve();
                    return;
                }
                try {
                    const file = await item.handle.getFile();
                    const cacheKey = this._thumbCacheKey(file, item.relPath, 1);
                    const existing = await this._readCachedThumb(cacheKey);
                    if (existing) {
                        if (!this._archiveThumbUrls[item.relPath]) {
                            this._queueArchiveThumbPatch(item.relPath, existing);
                        }
                        done++;
                        this._status = `Caching folder thumbnails: ${done} / ${pdfDocs.length} (${newlyRendered} new)`;
                        resolve();
                        return;
                    }
                    this._enqueueTask({
                        id: `warm_${item.relPath}`,
                        name: item.relPath,
                        file,
                        type: 'pdf',
                        pageNum: 1,
                        scale: 0.45,
                        quality: 0.78,
                        extractText: false,
                        cacheKey,
                        scope,
                        priority: 2,
                        gen,
                        onDone: (url) => {
                            if (url) {
                                newlyRendered++;
                                if (!this._archiveThumbUrls[item.relPath]) {
                                    this._queueArchiveThumbPatch(item.relPath, url);
                                }
                            }
                            done++;
                            if (done % 3 === 0 || done === pdfDocs.length) {
                                this._status = `Caching folder thumbnails: ${done} / ${pdfDocs.length} (${newlyRendered} new)`;
                                this.requestUpdate();
                            }
                            resolve();
                        },
                    });
                } catch {
                    done++;
                    resolve();
                }
            }));
            await Promise.all(promises);
            if (this._archiveThumbWarming && gen === this._getScopeGen(scope)) {
                this._status = `Cached ${pdfDocs.length} PDF thumbnail(s) (${newlyRendered} newly rendered)`;
            }
        } finally {
            this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }

    _toggleArchiveSelect(relPath) {
        const next = new Set(this._archiveSelected);
        if (next.has(relPath)) next.delete(relPath);
        else next.add(relPath);
        this._archiveSelected = next;
    }

    _selectAllArchivePane(paneIdx) {
        const docs = this._archiveDocsInPane(paneIdx);
        const next = new Set(this._archiveSelected);
        for (const d of docs) next.add(d.relPath);
        this._archiveSelected = next;
    }

    _deselectAllArchivePane(paneIdx) {
        const docs = this._archiveDocsInPane(paneIdx);
        const next = new Set(this._archiveSelected);
        for (const d of docs) next.delete(d.relPath);
        this._archiveSelected = next;
    }

    _clearArchiveSelection() {
        this._archiveSelected = new Set();
    }

    async _readArchiveItemMeta(item, {renderPageNum = 0} = {}) {
        const file = await item.handle.getFile();
        let mdProps = {};
        let text = '';
        let url = '';
        let totalPages = 1;
        let pageNum = renderPageNum || 1;

        if (item.ext === 'pdf') {
            const pdfjsLib = await this._getPdfJs();
            const pdf = await pdfjsLib.getDocument({
                data: await file.arrayBuffer(),
                cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                cMapPacked: true,
                standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                isEvalSupported: false,
                verbosity: 0,
            }).promise;
            totalPages = pdf.numPages;

            try {
                const attachments = await pdf.getAttachments();
                if (attachments) {
                    for (const [attName, att] of Object.entries(attachments)) {
                        if (attName.toLowerCase().endsWith('.md') && att?.content) {
                            const mdText = new TextDecoder().decode(att.content);
                            mdProps = parseMdFrontMatter(mdText) || {};
                            const bodyMatch = mdText.match(/^---[\s\S]*?---\r?\n?([\s\S]*)$/);
                            if (bodyMatch) text = bodyMatch[1].trim();
                            break;
                        }
                    }
                }
            } catch {}

            if (renderPageNum > 0) {
                pageNum = Math.max(1, Math.min(renderPageNum, totalPages));
                const page = await pdf.getPage(pageNum);
                const vp = page.getViewport({scale: 1.5});
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(vp.width));
                canvas.height = Math.max(1, Math.floor(vp.height));
                await page.render({canvasContext: canvas.getContext('2d'), viewport: vp}).promise;
                url = canvas.toDataURL('image/jpeg', 0.88);
                if (!text) {
                    try {
                        const tc = await page.getTextContent();
                        text = tc.items.map(it => it.str).join(' ').trim();
                    } catch {}
                }
                page.cleanup();
            }
        } else if (renderPageNum > 0 && /^(png|jpe?g|webp|gif|bmp)$/i.test(item.ext)) {
            url = URL.createObjectURL(file);
        }

        if (!Object.keys(mdProps).length && item.dirHandle) {
            try {
                const mdFh = await item.dirHandle.getFileHandle(`${item.base}.md`);
                const mdText = await (await mdFh.getFile()).text();
                mdProps = parseMdFrontMatter(mdText) || {};
                if (!text) {
                    const bodyMatch = mdText.match(/^---[\s\S]*?---\r?\n?([\s\S]*)$/);
                    if (bodyMatch) text = bodyMatch[1].trim();
                }
            } catch {}
        }

        const form = {
            category: mdProps.category || item.dirParts[0] || '',
            subCategory: mdProps.subCategory || item.dirParts[1] || '',
            thirdLevel: mdProps.thirdLevel || item.dirParts[2] || '',
            fourthLevel: mdProps.fourthLevel || item.dirParts[3] || '',
            date: normalizeDateInput(mdProps.date || findDateInText(item.name) || ''),
            title: mdProps.title || slugifyTitle(item.base),
            what: mdProps.what || '',
            who: mdProps.who || '',
            toWhom: mdProps.toWhom || '',
            amount: mdProps.amount || '',
            ids: mdProps.ids || '',
            expiryDate: normalizeDateInput(mdProps.expiryDate || ''),
            dueDate: normalizeDateInput(mdProps.dueDate || ''),
            time: mdProps.time || '',
            importance: mdProps.importance || '',
            additional: mdProps.additional || '',
            tags: normalizeTagList(mdProps.tags),
            metadata: mdProps.metadata?.length ? mdProps.metadata.map(m => ({...m})) : [{field: '', value: ''}],
        };

        return {file, form, text, url, pageNum, totalPages};
    }

    async _openArchiveModal(item) {
        this._archiveModalDoc = item;
        await this._loadArchiveDocItem(item, {pageNum: 1});
    }

    _closeArchiveModal() {
        if (this._archivePreview?.url && this._archivePreview.url.startsWith('blob:')) {
            URL.revokeObjectURL(this._archivePreview.url);
        }
        this._archiveModalDoc = null;
        this._archivePreview = null;
        this._archiveForm = null;
    }

    async _loadArchiveDocItem(item, {pageNum = 1} = {}) {
        if (!item) return;
        if (this._archivePreview?.url && this._archivePreview.url.startsWith('blob:')) {
            URL.revokeObjectURL(this._archivePreview.url);
        }
        this._archivePreview = {loading: true, url: '', pageNum, totalPages: 1, text: '', previewTab: 'doc', error: ''};

        try {
            const {form, text, url, pageNum: pNum, totalPages} = await this._readArchiveItemMeta(item, {renderPageNum: pageNum});
            const match = suggestSeries(this._seriesHistory, {name: item.name, text, organize: form});
            this._archiveSeriesKey = match?.entry?.key || this._seriesHistory[0]?.key || '';
            this._archiveForm = form;
            this._archivePreview = {loading: false, url, pageNum: pNum, totalPages, text, previewTab: 'doc', error: ''};
        } catch (err) {
            this._archivePreview = {loading: false, url: '', pageNum: 1, totalPages: 1, text: '', previewTab: 'doc', error: err.message};
        }
        this.requestUpdate();
    }

    _updateArchiveForm(patch) {
        const cur = this._archiveForm || {};
        const next = {...cur, ...patch};
        for (const df of ['date', 'expiryDate', 'dueDate']) {
            if (df in patch && next[df]) {
                next[df] = normalizeDateInput(next[df]);
            }
        }
        this._archiveForm = next;
    }

    async _archiveRunOcr() {
        const item = this._archiveModalDoc;
        if (!item) return;
        this._archiveBusy = true;
        const { onOcrStatus, recognize: ocrRecognize } = await loadOcrEngine();
        onOcrStatus(s => { this._status = s; });
        try {
            const file = await item.handle.getFile();
            let text = '';
            if (item.ext === 'pdf') {
                const pdfjsLib = await this._getPdfJs();
                const pdf = await pdfjsLib.getDocument({
                    data: await file.arrayBuffer(),
                    cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
                    cMapPacked: true,
                    standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
                    isEvalSupported: false,
                    verbosity: 0,
                }).promise;
                const chunks = [];
                for (let p = 1; p <= pdf.numPages; p++) {
                    this._status = `OCR page ${p}/${pdf.numPages}: ${item.name}...`;
                    const page = await pdf.getPage(p);
                    const vp = page.getViewport({scale: 2});
                    const canvas = new OffscreenCanvas(vp.width, vp.height);
                    const ctx = canvas.getContext('2d');
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    await page.render({canvasContext: ctx, viewport: vp}).promise;
                    const blob = await canvas.convertToBlob({type: 'image/png'});
                    const res = await ocrRecognize(blob, p - 1);
                    if (res.text) chunks.push(res.text);
                    page.cleanup();
                }
                text = chunks.join('\n\n');
            } else {
                const res = await ocrRecognize(file, 0);
                text = res.text || '';
            }
            this._archivePreview = {...(this._archivePreview || {}), text, previewTab: 'ocr'};
            this._status = `OCR complete (${text.length} chars)`;
        } catch (err) {
            this._reportError(`Archive OCR error (${item.name})`, err);
        } finally {
            this._archiveBusy = false;
        this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }


    async _archiveCreateSeries() {
        const item = this._archiveModalDoc;
        const form = this._archiveForm;
        if (!item || !form) return;
        const key = seriesKey(form);
        if (key.replace(/\|/g, '') === '') {
            this._status = 'Fill in a folder, who, or what first to create a series';
            return;
        }
        this._seriesHistory = await recordSeries(form, item.name);
        this._suggestCache?.clear();
        this._archiveSeriesKey = key;
        await this._saveDocOrganizerJson();
        this._status = `✅ Created series: ${seriesLabel(form)}`;
        this.requestUpdate();
    }

    async _archiveAddToSeries() {
        const item = this._archiveModalDoc;
        const form = this._archiveForm;
        if (!item || !form) return;
        const entry = this._seriesHistory.find(e => e.key === this._archiveSeriesKey);
        if (!entry) {
            this._status = 'Select an existing series first';
            return;
        }
        const patch = seriesPatch(entry, form);
        const merged = {...form, ...patch};
        this._archiveForm = merged;
        this._seriesHistory = await recordSeries(merged, item.name);
        this._suggestCache?.clear();
        await this._saveDocOrganizerJson();
        this._status = `📎 Added doc to series "${seriesLabel(entry)}" — click Save Rework to update file`;
        this.requestUpdate();
    }

    async _saveReworkForItem(item, form, ocrText = '', {keepOriginalName = false} = {}) {
        if (!this._isDemoMode && !this._bothFoldersReady) {
            this._status = 'Connect both Scan and Archive folders first';
            this._settingsDrawerOpen = true;
            this.requestUpdate();
            return;
        }
        const root = this._destFolderHandle || this._folderHandle;
        if (!item || !form || !root) throw new Error('Archive root not connected');

        const perm = await root.queryPermission({mode: 'readwrite'});
        if (perm !== 'granted' && (await root.requestPermission({mode: 'readwrite'})) !== 'granted') {
            throw new Error('Write permission denied on archive folder');
        }

        const pathParts = [form.category, form.subCategory, form.thirdLevel, form.fourthLevel]
            .flatMap(p => (p ? String(p).split(/[/\\]+/) : []))
            .map(p => p.trim().replace(/[<>:"|?*]/g, ''))
            .filter(Boolean);

        let finalDir = root;
        for (const part of pathParts) {
            finalDir = await finalDir.getDirectoryHandle(part, {create: true});
        }

        const baseNewName = keepOriginalName ? item.base : (this._buildFileBaseName(form) || item.base);
        const newFileName = `${baseNewName}.${item.ext}`;
        const file = await item.handle.getFile();
        let outBlob = file;

        if (item.ext === 'pdf') {
            const { PDFDocument } = await loadPdfLib();
            const pdfDoc = await PDFDocument.load(await file.arrayBuffer(), {ignoreEncryption: true});
            this._applyPdfMeta(pdfDoc, this._buildPdfMeta(form, file.lastModified ? [file.lastModified] : []));

            const mdStr = this._buildDocumentMd(
                {name: newFileName, pages: [{pageNum: 1, ocrText: ocrText || ''}]},
                form
            );
            await pdfDoc.attach(new TextEncoder().encode(mdStr), `${baseNewName}.md`, {
                mimeType: 'text/markdown',
                description: 'Document metadata and OCR text',
                creationDate: new Date(),
                modificationDate: new Date(),
            });
            const pdfBytes = await pdfDoc.save({useObjectStreams: false});
            outBlob = new Blob([pdfBytes], {type: 'application/pdf'});
        }

        const newHandle = await finalDir.getFileHandle(newFileName, {create: true});
        const writable = await newHandle.createWritable();
        await writable.write(outBlob);
        await writable.close();

        const newRelPath = [...pathParts, newFileName].join('/');
        if (newRelPath !== item.relPath) {
            try { await item.dirHandle.removeEntry(item.name); } catch {}
            try { await item.dirHandle.removeEntry(`${item.base}.md`); } catch {}
        }

        const updated = {
            ...item,
            relPath: newRelPath,
            dirPath: pathParts.join('/'),
            dirParts: pathParts,
            dirHandle: finalDir,
            name: newFileName,
            base: baseNewName,
            handle: newHandle,
        };

        // Move cached thumbnail to the new relPath
        if (newRelPath !== item.relPath && this._archiveThumbUrls[item.relPath]) {
            const nextThumbs = {...this._archiveThumbUrls, [newRelPath]: this._archiveThumbUrls[item.relPath]};
            delete nextThumbs[item.relPath];
            this._archiveThumbUrls = nextThumbs;
        }
        this._archiveDocs = this._archiveDocs.map(d => (d.relPath === item.relPath ? updated : d));
        return updated;
    }

    async _archiveSaveRework() {
        const item = this._archiveModalDoc;
        const form = this._archiveForm;
        if (!item || !form) return;

        if (!isIsoDate(form.date) || !form.category || !form.what || !form.who) {
            this._status = 'Fill in Date (YYYY-MM-DD), Category, What, and Who before saving rework';
            return;
        }

        this._archiveBusy = true;
        try {
            const updated = await this._saveReworkForItem(item, form, this._archivePreview?.text || '');
            this._archiveModalDoc = updated;
            this._status = `✅ Saved rework: ${updated.relPath}`;
        } catch (err) {
            this._reportError(`Rework save failed (${item.name})`, err);
        } finally {
            this._archiveBusy = false;
        this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }


    async _archiveBatchAssignSeries() {
        const selectedPaths = [...this._archiveSelected];
        if (!selectedPaths.length) return;
        const series = this._seriesHistory.find(e => e.key === this._archiveBatchSeriesKey);
        if (!series) {
            this._status = 'Select a series from the bottom bar first';
            return;
        }

        this._archiveBusy = true;
        let okCount = 0;
        try {
            for (let i = 0; i < selectedPaths.length; i++) {
                const relPath = selectedPaths[i];
                const item = this._archiveDocs.find(d => d.relPath === relPath);
                if (!item) continue;
                this._status = `Assigning ${i + 1}/${selectedPaths.length}: ${item.name}...`;
                const {form: origForm, text} = await this._readArchiveItemMeta(item, {renderPageNum: 0});
                // Keep original doc's date, apply everything else from the series
                const patch = seriesPatch(series, origForm);
                const merged = {...origForm, ...patch, date: origForm.date};
                await this._saveReworkForItem(item, merged, text);
                okCount++;
            }
            this._archiveSelected = new Set();
            this._status = `✅ Assigned ${okCount} doc(s) to series "${seriesLabel(series)}"`;
        } catch (err) {
            this._reportError('Batch series assign failed', err);
        } finally {
            this._archiveBusy = false;
        this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }

    async _archiveMoveSelectedToFolder(targetDirPath) {
        const selectedPaths = [...this._archiveSelected];
        if (!selectedPaths.length) return;
        const parts = (targetDirPath || '').split('/').filter(Boolean);

        this._archiveBusy = true;
        let movedCount = 0;
        try {
            for (let i = 0; i < selectedPaths.length; i++) {
                const relPath = selectedPaths[i];
                const item = this._archiveDocs.find(d => d.relPath === relPath);
                if (!item || item.dirPath === targetDirPath) continue;
                this._status = `Moving ${i + 1}/${selectedPaths.length}: ${item.name}...`;
                const {form: origForm, text} = await this._readArchiveItemMeta(item, {renderPageNum: 0});
                const updatedForm = {
                    ...origForm,
                    category: parts[0] || '',
                    subCategory: parts[1] || '',
                    thirdLevel: parts[2] || '',
                    fourthLevel: parts[3] || '',
                };
                await this._saveReworkForItem(item, updatedForm, text, {keepOriginalName: true});
                movedCount++;
            }
            this._archiveSelected = new Set();
            this._status = `✅ Moved ${movedCount} doc(s) to ${targetDirPath || '/'}`;
        } catch (err) {
            this._reportError('Move failed', err);
        } finally {
            this._archiveBusy = false;
            this.requestUpdate();
        }
    }

    async _archiveCopySelectedToFolder(targetDirPath) {
        const selectedPaths = [...this._archiveSelected];
        if (!selectedPaths.length) return;
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return;
        const parts = (targetDirPath || '').split('/').filter(Boolean);

        this._archiveBusy = true;
        let copiedCount = 0;
        try {
            const perm = await root.queryPermission({mode: 'readwrite'});
            if (perm !== 'granted' && (await root.requestPermission({mode: 'readwrite'})) !== 'granted') {
                throw new Error('Write permission denied on archive folder');
            }
            let destDir = root;
            for (const part of parts) {
                destDir = await destDir.getDirectoryHandle(part, {create: true});
            }

            const nextDocs = [...this._archiveDocs];
            for (let i = 0; i < selectedPaths.length; i++) {
                const relPath = selectedPaths[i];
                const item = this._archiveDocs.find(d => d.relPath === relPath);
                if (!item) continue;
                this._status = `Copying ${i + 1}/${selectedPaths.length}: ${item.name}...`;
                const file = await item.handle.getFile();

                let destName = item.name;
                let destBase = item.base;
                let suffix = 1;
                while (await destDir.getFileHandle(destName).then(() => true, () => false)) {
                    destBase = `${item.base}_copy${suffix > 1 ? suffix : ''}`;
                    destName = `${destBase}.${item.ext}`;
                    suffix++;
                }

                const newHandle = await destDir.getFileHandle(destName, {create: true});
                const writable = await newHandle.createWritable();
                await writable.write(file);
                await writable.close();

                const newRelPath = [...parts, destName].join('/');
                nextDocs.push({
                    relPath: newRelPath,
                    dirPath: parts.join('/'),
                    dirParts: parts,
                    dirHandle: destDir,
                    name: destName,
                    base: destBase,
                    ext: item.ext,
                    handle: newHandle,
                });
                if (this._archiveThumbUrls[item.relPath]) {
                    this._archiveThumbUrls = {...this._archiveThumbUrls, [newRelPath]: this._archiveThumbUrls[item.relPath]};
                }
                copiedCount++;
            }
            nextDocs.sort((a, b) => a.relPath.localeCompare(b.relPath));
            this._archiveDocs = nextDocs;
            this._archiveSelected = new Set();
            this._status = `✅ Copied ${copiedCount} doc(s) to ${targetDirPath || '/'}`;
        } catch (err) {
            this._reportError('Copy failed', err);
        } finally {
            this._archiveBusy = false;
            this.requestUpdate();
        }
    }

    async _archiveRenameSelectedFile() {
        const selectedPaths = [...this._archiveSelected];
        if (selectedPaths.length !== 1) return;
        const item = this._archiveDocs.find(d => d.relPath === selectedPaths[0]);
        if (!item) return;

        const rawNext = window.prompt(`Rename file "${item.name}":`, item.name);
        if (rawNext === null) return;
        let nextName = rawNext.trim().replace(/[<>:"/\\|?*]/g, '');
        if (!nextName) return;
        if (!nextName.includes('.') && item.ext) nextName = `${nextName}.${item.ext}`;
        if (nextName === item.name) return;

        this._archiveBusy = true;
        try {
            const exists = await item.dirHandle.getFileHandle(nextName).then(() => true, () => false);
            if (exists) {
                this._status = `File "${nextName}" already exists in ${item.dirPath || '/'}`;
                return;
            }
            const file = await item.handle.getFile();
            const newHandle = await item.dirHandle.getFileHandle(nextName, {create: true});
            const writable = await newHandle.createWritable();
            await writable.write(file);
            await writable.close();
            try { await item.dirHandle.removeEntry(item.name); } catch {}

            const dot = nextName.lastIndexOf('.');
            const newBase = dot >= 0 ? nextName.slice(0, dot) : nextName;
            const newExt = dot >= 0 ? nextName.slice(dot + 1).toLowerCase() : item.ext;
            const newRelPath = item.dirPath ? `${item.dirPath}/${nextName}` : nextName;

            const updated = {
                ...item,
                relPath: newRelPath,
                name: nextName,
                base: newBase,
                ext: newExt,
                handle: newHandle,
            };
            this._archiveDocs = this._archiveDocs
                .map(d => d.relPath === item.relPath ? updated : d)
                .sort((a, b) => a.relPath.localeCompare(b.relPath));
            if (this._archiveThumbUrls[item.relPath]) {
                const nextThumbs = {...this._archiveThumbUrls, [newRelPath]: this._archiveThumbUrls[item.relPath]};
                delete nextThumbs[item.relPath];
                this._archiveThumbUrls = nextThumbs;
            }
            this._archiveSelected = new Set();
            this._status = `✅ Renamed to ${nextName}`;
        } catch (err) {
            this._reportError('File rename failed', err);
        } finally {
            this._archiveBusy = false;
            this.requestUpdate();
        }
    }

    async _archiveDeleteSelected() {
        const selectedPaths = [...this._archiveSelected];
        if (!selectedPaths.length) return;
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return;
        const confirmed = window.confirm(
            `Delete ${selectedPaths.length} selected file(s)?\n(Files will be moved to 99_trash, or permanently removed if already in 99_trash.)`
        );
        if (!confirmed) return;

        this._archiveBusy = true;
        let deletedCount = 0;
        try {
            const perm = await root.queryPermission({mode: 'readwrite'});
            if (perm !== 'granted' && (await root.requestPermission({mode: 'readwrite'})) !== 'granted') {
                throw new Error('Write permission denied on archive folder');
            }
            const trashDir = await root.getDirectoryHandle('99_trash', {create: true});
            const removedPaths = new Set();

            for (let i = 0; i < selectedPaths.length; i++) {
                const relPath = selectedPaths[i];
                const item = this._archiveDocs.find(d => d.relPath === relPath);
                if (!item) continue;
                this._status = `Deleting ${i + 1}/${selectedPaths.length}: ${item.name}...`;
                const inTrash = item.dirPath === '99_trash' || item.dirPath.startsWith('99_trash/');
                if (!inTrash) {
                    const file = await item.handle.getFile();
                    let trashName = item.name;
                    let suffix = 1;
                    while (await trashDir.getFileHandle(trashName).then(() => true, () => false)) {
                        trashName = `${item.base}_${suffix}.${item.ext}`;
                        suffix++;
                    }
                    const th = await trashDir.getFileHandle(trashName, {create: true});
                    const w = await th.createWritable();
                    await w.write(file);
                    await w.close();
                }
                await item.dirHandle.removeEntry(item.name);
                try { await item.dirHandle.removeEntry(`${item.base}.md`); } catch {}
                removedPaths.add(relPath);
                deletedCount++;
            }

            this._archiveDocs = this._archiveDocs.filter(d => !removedPaths.has(d.relPath));
            this._archiveSelected = new Set();
            this._status = `🗑️ Deleted ${deletedCount} file(s)`;
        } catch (err) {
            this._reportError('Delete failed', err);
        } finally {
            this._archiveBusy = false;
            this.requestUpdate();
        }
    }

    async _archivePromptMoveOrCopy(mode = 'move') {
        const curDir = (this._archivePaneFolder || ['', ''])[0] || '';
        const target = window.prompt(
            `${mode === 'copy' ? 'Copy' : 'Move'} ${this._archiveSelected.size} selected file(s) to folder path (e.g. 01_Finance/2026 or leave empty for /):`,
            curDir
        );
        if (target === null) return;
        const clean = target.trim().replace(/^\/+|\/+$/g, '');
        if (mode === 'copy') await this._archiveCopySelectedToFolder(clean);
        else await this._archiveMoveSelectedToFolder(clean);
    }

    async _archiveRenameFolder(oldDirPath) {
        if (!oldDirPath) return;
        if (!this._isDemoMode && !this._bothFoldersReady) {
            this._status = 'Connect both Scan and Archive folders first';
            this._settingsDrawerOpen = true;
            this.requestUpdate();
            return;
        }
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return;
        const oldParts = oldDirPath.split('/').filter(Boolean);
        const oldName = oldParts[oldParts.length - 1];
        const rawNext = window.prompt(`Rename folder "${oldName}":`, oldName);
        if (rawNext === null) return;
        const newName = rawNext.trim().replace(/[<>:"/\\|?*]/g, '');
        if (!newName || newName === oldName) return;

        const newParts = [...oldParts.slice(0, -1), newName];
        const newDirPath = newParts.join('/');
        if (this._archiveDirs.includes(newDirPath)) {
            this._status = `Folder "${newDirPath}" already exists`;
            return;
        }

        this._archiveBusy = true;
        try {
            const perm = await root.queryPermission({mode: 'readwrite'});
            if (perm !== 'granted' && (await root.requestPermission({mode: 'readwrite'})) !== 'granted') {
                throw new Error('Write permission denied on archive folder');
            }

            let parentHandle = root;
            for (const p of oldParts.slice(0, -1)) {
                parentHandle = await parentHandle.getDirectoryHandle(p);
            }
            const oldDirHandle = await parentHandle.getDirectoryHandle(oldName);

            // Move all archive docs inside oldDirPath (including nested subfolders) and update their attached .md folder fields
            const affectedDocs = this._archiveDocs.filter(d => d.dirPath === oldDirPath || d.dirPath.startsWith(oldDirPath + '/'));
            for (const item of affectedDocs) {
                const suffixParts = item.dirParts.slice(oldParts.length);
                const nextParts = [...newParts, ...suffixParts];
                const {form: origForm, text} = await this._readArchiveItemMeta(item, {renderPageNum: 0});
                const updatedForm = {
                    ...origForm,
                    category: nextParts[0] || '',
                    subCategory: nextParts[1] || '',
                    thirdLevel: nextParts[2] || '',
                    fourthLevel: nextParts[3] || '',
                };
                await this._saveReworkForItem(item, updatedForm, text, {keepOriginalName: true});
            }

            // Move any remaining non-doc files/subfolders inside oldDirHandle
            const copyRemaining = async (srcDir, dstDir) => {
                const iter = srcDir.entries ? srcDir.entries() : srcDir;
                for await (const [name, handle] of iter) {
                    if (handle.kind === 'directory') {
                        const subDst = await dstDir.getDirectoryHandle(name, {create: true});
                        await copyRemaining(handle, subDst);
                    } else if (handle.kind === 'file') {
                        const exists = await dstDir.getFileHandle(name).then(() => true, () => false);
                        if (!exists) {
                            const f = await handle.getFile();
                            const nf = await dstDir.getFileHandle(name, {create: true});
                            const w = await nf.createWritable();
                            await w.write(f);
                            await w.close();
                        }
                    }
                }
            };
            const newDirHandle = await parentHandle.getDirectoryHandle(newName, {create: true});
            await copyRemaining(oldDirHandle, newDirHandle);
            try { await parentHandle.removeEntry(oldName, {recursive: true}); } catch {}

            // Update tree dirs, pane folders, and expanded state
            const replacePrefix = (p) => (p === oldDirPath ? newDirPath : p.startsWith(oldDirPath + '/') ? newDirPath + p.slice(oldDirPath.length) : p);
            this._archiveDirs = this._archiveDirs.map(replacePrefix).sort((a, b) => a.localeCompare(b));
            this._archivePaneFolder = (this._archivePaneFolder || ['', '']).map(replacePrefix);
            this._archiveExpandedDirs = new Set([...this._archiveExpandedDirs].map(replacePrefix));
            this._archiveSelected = new Set([...this._archiveSelected].map(rel => {
                const oldPrefix = oldDirPath + '/';
                return rel.startsWith(oldPrefix) ? newDirPath + '/' + rel.slice(oldPrefix.length) : rel;
            }));
            if (this._destFolderHandle) {
                this._scanMasterStructure(this._destFolderHandle).catch(() => {});
            }
            this._status = `✅ Renamed folder to "${newName}" (${affectedDocs.length} doc metadata updated)`;
        } catch (err) {
            this._reportError('Folder rename failed', err);
        } finally {
            this._archiveBusy = false;
        this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }

    _findArchiveTreeNode(node, targetPath) {
        if (!node) return null;
        if (node.path === targetPath) return node;
        for (const c of node.children || []) {
            const found = this._findArchiveTreeNode(c, targetPath);
            if (found) return found;
        }
        return null;
    }

    async _archiveCreateFolder(paneIdx, parentDirPath) {
        if (!this._isDemoMode && !this._bothFoldersReady) {
            this._status = 'Connect both Scan and Archive folders first';
            this._settingsDrawerOpen = true;
            this.requestUpdate();
            return;
        }
        const root = this._destFolderHandle || this._folderHandle;
        if (!root) return;
        const rawName = window.prompt(`New folder name in ${parentDirPath || '/'}:`);
        if (rawName === null) return;
        const newName = rawName.trim().replace(/[<>:"/\\|?*]/g, '');
        if (!newName) return;

        const newDirPath = parentDirPath ? `${parentDirPath}/${newName}` : newName;
        if (this._archiveDirs.includes(newDirPath)) {
            this._status = `Folder "${newDirPath}" already exists`;
            return;
        }

        this._archiveBusy = true;
        try {
            const perm = await root.queryPermission({mode: 'readwrite'});
            if (perm !== 'granted' && (await root.requestPermission({mode: 'readwrite'})) !== 'granted') {
                throw new Error('Write permission denied on archive folder');
            }
            let dir = root;
            for (const part of parentDirPath.split('/').filter(Boolean)) {
                dir = await dir.getDirectoryHandle(part, {create: true});
            }
            await dir.getDirectoryHandle(newName, {create: true});

            this._archiveDirs = [...this._archiveDirs, newDirPath].sort((a, b) => a.localeCompare(b));
            if (parentDirPath) {
                this._archiveExpandedDirs = new Set([...this._archiveExpandedDirs, parentDirPath]);
            }
            if (this._destFolderHandle) {
                this._scanMasterStructure(this._destFolderHandle).catch(() => {});
            }
            this._status = `✅ Created folder: ${newDirPath}`;
        } catch (err) {
            this._reportError('Create folder failed', err);
        } finally {
            this._archiveBusy = false;
        this._archiveThumbWarming = false;
            this.requestUpdate();
        }
    }

    _renderArchiveTreeNodes(node, paneIdx, depth = 0) {
        const activeDir = (this._archivePaneFolder || ['', ''])[paneIdx] || '';
        const expanded = this._archiveExpandedDirs?.has(node.path);
        const scanned = this._archiveScannedDirs?.has(node.path);
        const hasChildren = node.children.length > 0;
        const canExpand = hasChildren || !scanned;
        return html`
            <div class="archive-tree-row ${activeDir === node.path ? 'active' : ''}"
                 style="padding-left: ${6 + depth * 14}px;"
                 @click=${() => this._selectArchivePaneFolder(paneIdx, node.path)}>
                <span class="archive-tree-toggle"
                      @click=${e => { if (canExpand) { e.stopPropagation(); this._toggleArchiveDir(node.path); } }}>
                    ${canExpand ? (expanded ? '▾' : '▸') : '·'}
                </span>
                <span style="overflow:hidden; text-overflow:ellipsis;">📁 ${node.name}</span>
                ${scanned ? html`<span class="archive-tree-count">${node.totalCount}</span>` : nothing}
            </div>
            ${hasChildren && expanded ? node.children.map(c => this._renderArchiveTreeNodes(c, paneIdx, depth + 1)) : nothing}
        `;
    }

    _renderArchivePane(paneIdx, treeRoot) {
        const docs = this._archiveDocsInPane(paneIdx);
        const activeDir = (this._archivePaneFolder || ['', ''])[paneIdx] || '';
        const currentNode = this._findArchiveTreeNode(treeRoot, activeDir);
        const subDirs = (this._archiveFilter || '').trim() ? [] : (currentNode?.children || []);
        const parentDir = activeDir.includes('/') ? activeDir.slice(0, activeDir.lastIndexOf('/')) : '';
        const hasEntries = Boolean(activeDir || subDirs.length || docs.length);
        return html`
            <div class="archive-pane">
                <div class="archive-tree-pane">
                    <div class="archive-tree-row ${activeDir === '' ? 'active' : ''}"
                         @click=${() => this._selectArchivePaneFolder(paneIdx, '')}>
                        <span class="archive-tree-toggle">·</span>
                        <span>📂 All / Root</span>
                        <span class="archive-tree-count">${treeRoot.directCount}</span>
                    </div>
                    ${treeRoot.children.map(c => this._renderArchiveTreeNodes(c, paneIdx, 0))}
                </div>
                <div class="archive-thumbs-pane">
                    <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; gap:6px; flex-wrap:wrap;">
                        <span style="font-size:0.8em; color:#94a3b8; font-family:monospace; overflow:hidden; text-overflow:ellipsis;">
                            ${activeDir || '/'} (${docs.length})
                        </span>
                        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                            <button class="top-pill" style="padding:2px 8px; font-size:0.75em;"
                                    ?disabled=${this._archiveBusy}
                                    @click=${() => this._archiveCreateFolder(paneIdx, activeDir)}
                                    title="Create a new subfolder here">
                                📁+ Folder
                            </button>
                            ${activeDir ? html`
                                <button class="top-pill" style="padding:2px 8px; font-size:0.75em;"
                                        ?disabled=${this._archiveBusy}
                                        @click=${() => this._archiveRenameFolder(activeDir)}
                                        title="Rename folder and update attached .md metadata">
                                    ✏️ Rename
                                </button>
                            ` : nothing}
                            ${(() => {
                                const movableCount = [...this._archiveSelected].filter(rel => {
                                    const d = this._archiveDocs.find(x => x.relPath === rel);
                                    return d && d.dirPath !== activeDir;
                                }).length;
                                return movableCount > 0 ? html`
                                    <button class="top-pill primary" style="padding:2px 8px; font-size:0.75em;"
                                            ?disabled=${this._archiveBusy}
                                            @click=${() => this._archiveMoveSelectedToFolder(activeDir)}
                                            title="Move selected files into ${activeDir || '/'}">
                                        📥 Move Here (${movableCount})
                                    </button>
                                ` : nothing;
                            })()}
                            ${(() => {
                                if (!docs.length) return nothing;
                                const paneSelectedCount = docs.filter(d => this._archiveSelected.has(d.relPath)).length;
                                return html`
                                    ${paneSelectedCount < docs.length ? html`
                                        <button class="top-pill" style="padding:2px 8px; font-size:0.75em;"
                                                @click=${() => this._selectAllArchivePane(paneIdx)}
                                                title="Select all files in this folder">
                                            ☑ Select All (${docs.length})
                                        </button>
                                    ` : nothing}
                                    ${paneSelectedCount > 0 ? html`
                                        <button class="top-pill" style="padding:2px 8px; font-size:0.75em;"
                                                @click=${() => this._deselectAllArchivePane(paneIdx)}
                                                title="Deselect all files in this folder">
                                            ☐ Deselect All (${paneSelectedCount})
                                        </button>
                                    ` : nothing}
                                `;
                            })()}
                        </div>
                    </div>
                    ${hasEntries ? html`
                        <div class="archive-thumbs-grid" style="--archive-thumb-size: ${this._archiveThumbSize || 150}px;">
                            ${activeDir ? html`
                                <div class="archive-thumb-card"
                                     @click=${() => this._selectArchivePaneFolder(paneIdx, parentDir)}
                                     title="Up to ${parentDir || '/'}">
                                    <div class="archive-thumb-img-wrap">
                                        <span style="font-size:2.2em;">⬆️</span>
                                    </div>
                                    <div class="archive-thumb-meta">
                                        <div style="font-weight:700;">..</div>
                                        <div style="color:#94a3b8; font-size:0.85em;">Parent folder</div>
                                    </div>
                                </div>
                            ` : nothing}
                            ${subDirs.map(sub => html`
                                <div class="archive-thumb-card"
                                     @click=${() => {
                                         if (activeDir) this._archiveExpandedDirs = new Set([...this._archiveExpandedDirs, activeDir]);
                                         this._selectArchivePaneFolder(paneIdx, sub.path);
                                     }}
                                     title=${sub.path}>
                                    <div class="archive-thumb-img-wrap">
                                        <span style="font-size:2.4em;">📁</span>
                                    </div>
                                    <div class="archive-thumb-meta">
                                        <div style="font-weight:700; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${sub.name}</div>
                                        <div style="color:#94a3b8; font-size:0.85em;">${this._archiveScannedDirs?.has(sub.path) ? `${sub.totalCount} doc(s)` : 'Folder'}</div>
                                    </div>
                                </div>
                            `)}
                            ${docs.map(doc => {
                                const checked = this._archiveSelected.has(doc.relPath);
                                const thumbUrl = this._archiveThumbUrls[doc.relPath];
                                const dateHint = findDateInText(doc.name);
                                return html`
                                    <div class="archive-thumb-card ${checked ? 'selected' : ''}"
                                         @click=${() => this._openArchiveModal(doc)}
                                         title=${doc.relPath}>
                                        <input type="checkbox" class="archive-thumb-check"
                                               .checked=${checked}
                                               @click=${e => e.stopPropagation()}
                                               @change=${() => this._toggleArchiveSelect(doc.relPath)}>
                                        <div class="archive-thumb-img-wrap">
                                            ${thumbUrl
                                                ? html`<img src="${thumbUrl}" alt="${doc.name}" loading="lazy">`
                                                : html`<span style="font-size:1.8em; color:#64748b;">${doc.ext === 'pdf' ? '📄' : '🖼️'}</span>`}
                                        </div>
                                        <div class="archive-thumb-meta">
                                            <div style="font-weight:600; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${doc.name}</div>
                                            ${dateHint ? html`<div style="color:#5eead4; font-size:0.9em; margin-top:2px;">${dateHint}</div>` : nothing}
                                        </div>
                                    </div>
                                `;
                            })}
                        </div>
                    ` : html`
                        <div style="padding:24px; text-align:center; color:#64748b; font-size:0.85em;">
                            ${this._archiveBusy ? '⏳ Scanning...' : 'No documents in this folder.'}
                        </div>
                    `}
                </div>
            </div>
        `;
    }

    _renderArchiveModal() {
        const item = this._archiveModalDoc;
        if (!item) return nothing;
        const preview = this._archivePreview;
        const form = this._archiveForm;
        const formReady = Boolean(form && isIsoDate(form.date) && form.category && form.what && form.who);
        const virtualSrc = {
            name: '__archive_rework__',
            displayName: item.name,
            pages: [{index: 0, source: item.name, name: item.name, pageNum: preview?.pageNum || 1}],
        };

        return html`
            <div class="archive-modal-backdrop" @click=${() => this._closeArchiveModal()}>
                <div class="archive-modal" @click=${e => e.stopPropagation()}>
                    <div class="dup-review-bar">
                        <span style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:75%;" title=${item.relPath}>
                            ✏️ Rework: ${item.relPath}
                        </span>
                        <button class="top-pill" style="margin-left:auto;" @click=${() => this._closeArchiveModal()}>✕ Close</button>
                    </div>
                    <div class="archive-modal-body" style="padding:8px;">
                        ${form ? html`
                            <div class="split-layout" style="flex:1 1 0%; min-height:0;">
                                <div class="split-left">
                                    <div class="split-tabs-bar">
                                        <button class="split-tab-btn ${preview?.previewTab !== 'ocr' ? 'active' : ''}"
                                                @click=${() => { this._archivePreview = {...preview, previewTab: 'doc'}; }}>
                                            📄 Document
                                        </button>
                                        <button class="split-tab-btn ${preview?.previewTab === 'ocr' ? 'active' : ''}"
                                                @click=${() => { this._archivePreview = {...preview, previewTab: 'ocr'}; }}>
                                            📝 OCR Text ${preview?.text ? `(${preview.text.length})` : ''}
                                        </button>
                                        <button class="split-tab-action" ?disabled=${this._archiveBusy}
                                                @click=${() => this._archiveRunOcr()}>
                                            🔍 Run OCR
                                        </button>
                                        ${preview?.totalPages > 1 ? html`
                                            <div style="margin-left:auto; display:flex; align-items:center; gap:4px;">
                                                <button class="split-tab-btn" ?disabled=${preview.pageNum <= 1}
                                                        @click=${() => this._loadArchiveDocItem(item, {pageNum: preview.pageNum - 1})}>◀</button>
                                                <span style="font-size:0.78em; color:#94a3b8;">p${preview.pageNum}/${preview.totalPages}</span>
                                                <button class="split-tab-btn" ?disabled=${preview.pageNum >= preview.totalPages}
                                                        @click=${() => this._loadArchiveDocItem(item, {pageNum: preview.pageNum + 1})}>▶</button>
                                            </div>
                                        ` : nothing}
                                    </div>
                                    ${preview?.previewTab === 'ocr' ? html`
                                        <div class="split-ocr-container">
                                            ${preview?.text
                                                ? html`<div class="ocr-text-content">${preview.text}</div>`
                                                : html`
                                                    <div class="ocr-empty-state">
                                                        <p style="font-size:1em; margin-bottom:12px; color:#94a3b8">No OCR text extracted yet.</p>
                                                        <tc-button variant="primary" ?disabled=${this._archiveBusy} @click=${() => this._archiveRunOcr()}>
                                                            🔍 Run OCR Now
                                                        </tc-button>
                                                    </div>
                                                `}
                                        </div>
                                    ` : html`
                                        <div class="split-zoom-wrap" style="overflow:auto; display:flex; justify-content:center; align-items:flex-start; padding:8px;">
                                            ${preview?.loading ? html`<div>⏳ Loading...</div>`
                                                : preview?.error ? html`<div style="color:#fca5a5;">${preview.error}</div>`
                                                : preview?.url ? html`<img src="${preview.url}" alt="${item.name}" style="max-width:100%; height:auto;">`
                                                : html`<div>No visual preview for .${item.ext}</div>`}
                                        </div>
                                    `}
                                </div>

                                <div class="split-right">
                                    ${this._renderOrganizePanel(virtualSrc, form, formReady, {
                                        actionsSlot: html`
                                            <div class="actions-left">
                                                <tc-button variant="secondary" ?disabled=${this._archiveBusy}
                                                           @click=${() => this._loadArchiveDocItem(item, {pageNum: preview?.pageNum || 1})}>
                                                    ↻ Reset
                                                </tc-button>
                                            </div>
                                            <div class="actions-right">
                                                <tc-button variant="secondary" ?disabled=${this._archiveBusy}
                                                           @click=${() => this._archiveCreateSeries()}
                                                           title="Save this doc's properties as a new series">
                                                    ➕ Create Series
                                                </tc-button>
                                                <tc-button variant="${formReady ? 'primary' : 'secondary'}"
                                                           ?disabled=${this._archiveBusy || !formReady}
                                                           @click=${() => this._archiveSaveRework()}>
                                                    ${this._archiveBusy ? '⏳ Saving...' : '💾 Save Rework'}
                                                </tc-button>
                                            </div>
                                        `,
                                    })}
                                </div>
                            </div>
                        ` : html`<div style="padding:32px; text-align:center;">⏳ Loading...</div>`}
                    </div>
                </div>
            </div>
        `;
    }

    _renderArchiveView() {
        const treeRoot = this._buildArchiveTree();
        const selCount = this._archiveSelected?.size || 0;
        return html`
            <div class="dup-review-shell">
                <div class="dup-review-bar">
                    <button class="top-pill" @click=${() => this._toggleArchiveView()} title="Back to main view">← Back</button>
                    <span style="font-weight:700;">📚 Series &amp; Rework</span>
                    <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._scanArchiveDocs()} title="Rescan archive folder">↻ Rescan</button>
                    <button class="top-pill ${this._archiveThumbWarming ? 'primary' : ''}" ?disabled=${this._archiveBusy} @click=${() => this._warmAllArchiveThumbnails()} title="Pre-render and cache all PDF thumbnails into .doc-organizer-thumbs">
                        ${this._archiveThumbWarming ? '⏹ Stop Caching' : '⚡ Cache Thumbs'}
                    </button>
                    <input type="text" placeholder="Filter in folder..."
                           .value=${this._archiveFilter || ''}
                           @input=${e => { this._archiveFilter = e.target.value; }}
                           style="background:#1e293b; color:#e2e8f0; border:1px solid #334155; border-radius:6px; padding:4px 8px; font-size:0.85em; min-width:140px;">
                    <label class="archive-thumb-slider" title="Thumbnail size">
                        <span>🔍</span>
                        <input type="range" min="110" max="420" .value=${String(this._archiveThumbSize || 150)}
                               @input=${e => { this._archiveThumbSize = +e.target.value; }}>
                    </label>
                    ${selCount > 0 ? html`
                        <button class="top-pill" @click=${() => this._clearArchiveSelection()} title="Clear all selected files across folders">
                            ✕ Clear (${selCount})
                        </button>
                        ${selCount === 1 ? html`
                            <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archiveRenameSelectedFile()} title="Rename selected file">
                                ✏️ Rename File
                            </button>
                        ` : nothing}
                        <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archiveDeleteSelected()} title="Move selected files to 99_trash (or delete if already in trash)">
                            🗑️ Delete (${selCount})
                        </button>
                    ` : nothing}
                    ${this._archiveSplit ? html`
                        <button class="top-pill" ?disabled=${this._archiveBusy || !selCount}
                                @click=${() => this._archiveMoveSelectedToFolder((this._archivePaneFolder || ['', ''])[1] || '')}
                                title="Move selected docs to right/bottom pane folder">
                            ➡ Move (${selCount})
                        </button>
                        <button class="top-pill" ?disabled=${this._archiveBusy || !selCount}
                                @click=${() => this._archiveMoveSelectedToFolder((this._archivePaneFolder || ['', ''])[0] || '')}
                                title="Move selected docs to left/top pane folder">
                            ⬅ Move (${selCount})
                        </button>
                        <button class="top-pill" ?disabled=${this._archiveBusy || !selCount}
                                @click=${() => this._archiveCopySelectedToFolder((this._archivePaneFolder || ['', ''])[1] || '')}
                                title="Copy selected docs to right/bottom pane folder">
                            ➡ Copy (${selCount})
                        </button>
                        <button class="top-pill" ?disabled=${this._archiveBusy || !selCount}
                                @click=${() => this._archiveCopySelectedToFolder((this._archivePaneFolder || ['', ''])[0] || '')}
                                title="Copy selected docs to left/top pane folder">
                            ⬅ Copy (${selCount})
                        </button>
                    ` : nothing}
                    <button class="top-pill ${this._archiveSplit ? 'primary' : ''}"
                            style="margin-left:auto;"
                            @click=${async () => {
                                this._archiveSplit = !this._archiveSplit;
                                if (this._archiveSplit) {
                                    const pane1 = (this._archivePaneFolder || ['', ''])[1] || '';
                                    if (!this._archiveScannedDirs?.has(pane1)) {
                                        await this._scanArchiveDirectory(pane1, { force: false });
                                    }
                                    this._ensureArchiveThumbs(this._archiveDocsInPane(1), 1);
                                } else {
                                    this._cancelScopeTasks('archive-pane-1');
                                }
                            }}
                            title="Toggle split screen explorer">
                        ◫ Split Screen
                    </button>
                </div>

                <div class="archive-split-panes ${this._archiveSplit ? 'is-split' : ''}">
                    ${this._renderArchivePane(0, treeRoot)}
                    ${this._archiveSplit ? this._renderArchivePane(1, treeRoot) : nothing}
                </div>

                ${selCount > 0 ? html`
                    <div class="archive-bottom-bar">
                        <span style="font-weight:700; color:#5eead4;">☑ ${selCount} selected</span>
                        <button class="top-pill" @click=${() => this._clearArchiveSelection()}>Clear</button>
                        <select .value=${this._archiveBatchSeriesKey || ''}
                                @change=${e => { this._archiveBatchSeriesKey = e.target.value; }}
                                style="flex:1; min-width:200px; background:#1e293b; color:#e2e8f0; border:1px solid #334155; border-radius:6px; padding:6px 8px; font-size:0.85em;">
                            <option value="">-- Pick Series to Assign (${this._seriesHistory.length}) --</option>
                            ${this._seriesHistory.map(s => html`
                                <option value=${s.key} ?selected=${s.key === this._archiveBatchSeriesKey}>${seriesLabel(s)}</option>
                            `)}
                        </select>
                        <tc-button variant="primary" ?disabled=${this._archiveBusy || !this._archiveBatchSeriesKey}
                                   @click=${() => this._archiveBatchAssignSeries()}>
                            📎 Assign to Series
                        </tc-button>
                        ${selCount === 1 ? html`
                            <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archiveRenameSelectedFile()}>✏️ Rename</button>
                        ` : nothing}
                        <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archiveDeleteSelected()}>🗑️ Delete</button>
                        ${this._archiveSplit ? html`
                            <button class="top-pill" ?disabled=${this._archiveBusy}
                                    @click=${() => this._archiveMoveSelectedToFolder((this._archivePaneFolder || ['', ''])[1] || '')}
                                    title="Move selected docs to right/bottom pane folder">
                                ➡ Move to ${(this._archivePaneFolder || ['', ''])[1] || '/'}
                            </button>
                            <button class="top-pill" ?disabled=${this._archiveBusy}
                                    @click=${() => this._archiveMoveSelectedToFolder((this._archivePaneFolder || ['', ''])[0] || '')}
                                    title="Move selected docs to left/top pane folder">
                                ⬅ Move to ${(this._archivePaneFolder || ['', ''])[0] || '/'}
                            </button>
                            <button class="top-pill" ?disabled=${this._archiveBusy}
                                    @click=${() => this._archiveCopySelectedToFolder((this._archivePaneFolder || ['', ''])[1] || '')}
                                    title="Copy selected docs to right/bottom pane folder">
                                ➡ Copy
                            </button>
                            <button class="top-pill" ?disabled=${this._archiveBusy}
                                    @click=${() => this._archiveCopySelectedToFolder((this._archivePaneFolder || ['', ''])[0] || '')}
                                    title="Copy selected docs to left/top pane folder">
                                ⬅ Copy
                            </button>
                        ` : html`
                            <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archivePromptMoveOrCopy('move')}>📁 Move to…</button>
                            <button class="top-pill" ?disabled=${this._archiveBusy} @click=${() => this._archivePromptMoveOrCopy('copy')}>📋 Copy to…</button>
                        `}
                    </div>
                ` : nothing}

                ${this._renderArchiveModal()}
            </div>
        `;
    }

    /* ─────────── render ─────────── */

    render() {
        const hasFiles = this._files.length > 0 || (this._allEntries && this._allEntries.length > 0) || Boolean(this._isDemoMode);
        const selCount = this._selectedPages.length;
        const sources = this._sources;
        const anyNeedsPerm = (this._folderHandle && this._scanNeedsPermission)
            || (this._destFolderHandle && this._destNeedsPermission)
            || (this._hoardHandle && this._hoardNeedsPermission);

        const scanOk = Boolean(this._folderHandle && !this._scanNeedsPermission);
        const destOk = Boolean(this._destFolderHandle && !this._destNeedsPermission);
        const brainOk = Boolean(this._brainModelId);
        const hoardOk = Boolean(this._hoardHandle && !this._hoardNeedsPermission);
        const allAllowed = scanOk && destOk && hoardOk;

        const scanDot = scanOk ? 'green' : (this._scanNeedsPermission ? 'warn' : 'red');
        const destDot = destOk ? 'green' : (this._destNeedsPermission ? 'warn' : 'red');
        const brainDot = brainOk ? 'green' : 'red';
        const hoardDot = hoardOk ? 'green' : (this._hoardNeedsPermission ? 'warn' : 'off');

        // Automatically collapse only when Scan, Master, and Hoard are all allowed, or if files/demo are loaded.
        const isDrawerOpen = this._settingsDrawerOpen !== undefined
            ? this._settingsDrawerOpen
            : (!allAllowed && !hasFiles && this._viewMode !== 'archive' && this._viewMode !== 'duplicates');

        return html`
            <!-- Compact Top Toolbar -->
            <div class="toolbar">
                <input type="file" multiple id="doc-file-input" style="display:none"
                       @change=${this._handleFileInputChange}
                       accept="application/pdf,image/*,.docx,.odt,.xlsx,.xls,.txt,.md">

                <!-- Folder & Brain status indicators with emoji and green/red dots on the bar -->
                <button class="top-pill status-pill ${this._scanNeedsPermission ? 'warn' : ''} ${isDrawerOpen && this._activeSettingsSection === 'scans' ? 'active' : ''}"
                        @click=${() => this._openSettingsSection('scans')}
                        title="Scan Inbox: ${this._folderHandle ? this._folderHandle.name : 'Not set'} (${scanOk ? 'Connected' : (this._scanNeedsPermission ? 'Permission needed' : 'Not configured')})">
                    📂 Scans <span class="status-dot ${scanDot}"></span>
                </button>

                <button class="top-pill status-pill ${this._destNeedsPermission ? 'warn' : ''} ${isDrawerOpen && this._activeSettingsSection === 'master' ? 'active' : ''}"
                        @click=${() => this._openSettingsSection('master')}
                        title="Master Documents: ${this._destFolderHandle ? this._destFolderHandle.name : 'Not set'} (${destOk ? 'Connected' : (this._destNeedsPermission ? 'Permission needed' : 'Not configured')})">
                    📁 Master <span class="status-dot ${destDot}"></span>
                </button>

                <button class="top-pill status-pill ${this._hoardNeedsPermission ? 'warn' : ''} ${isDrawerOpen && this._activeSettingsSection === 'hoard' ? 'active' : ''}"
                        @click=${() => this._openSettingsSection('hoard')}
                        title="Hoard Store: ${this._hoardHandle ? this._hoardHandle.name : 'Not connected'} (${hoardOk ? 'Connected' : (this._hoardNeedsPermission ? 'Permission needed' : 'Click to connect')})">
                    📦 Hoard <span class="status-dot ${hoardDot}"></span>
                </button>

                ${this._destFolderHandle ? html`
                    <button class="top-pill ${this._doctorOpen || this._doctorRunning ? 'active' : ''}"
                            @click=${() => this._doctorOpen = !this._doctorOpen}
                            title="Archive Doctor: retroactive #IDs, missing .md repair, schema migrations &amp; Hoard sync">
                        🩺 ${this._doctorRunning ? `${this._doctorStats.scanned}/${this._doctorStats.total || '…'}` : 'Doctor'}
                    </button>
                ` : nothing}

                <button class="top-pill status-pill ${isDrawerOpen && this._activeSettingsSection === 'brain' ? 'active' : ''}"
                        @click=${() => this._openSettingsSection('brain')}
                        title="Brain Model: ${this._brainModelId || 'None chosen'} (${brainOk ? 'Active' : 'Pick model in settings'})">
                    🧠 Brain <span class="status-dot ${brainDot}"></span>
                </button>
                ${this._brainLog.length ? html`
                    <button class="top-pill ${this._brainLogOpen ? 'active' : ''}"
                            @click=${() => this._brainLogOpen = !this._brainLogOpen}
                            title="Toggle Brain Activity Log (${this._brainLog.length})">
                        🪵 Log (${this._brainLog.length})
                    </button>
                ` : nothing}

                <button class="top-pill ${isDrawerOpen ? 'primary' : ''}"
                        @click=${() => this._toggleSettings()}
                        title="Toggle Folder Setup, AI Settings &amp; Batch Tools">
                    ⚙️ Settings ${isDrawerOpen ? '▴' : '▾'}
                </button>

                <button class="top-pill" @click=${() => this._triggerFileInput()} title="Choose PDFs or images directly">📄 Files</button>
                <button class="top-pill ${this._isDemoMode ? 'primary' : ''}"
                        @click=${() => this._isDemoMode ? this._exitDemoMode() : this._loadDemoMode()}
                        title="${this._isDemoMode ? 'Exit Demo Mode and return to main view' : 'Explore with sample documents'}">
                    ${this._isDemoMode ? '← Exit Demo' : '✨ Demo'}
                </button>
                <button class="top-pill ${this._viewMode === 'archive' ? 'primary' : ''}"
                        @click=${() => this._toggleArchiveView()}
                        title="Browse Master Archive to create/assign Series or rework document properties">
                    📚 Series &amp; Rework
                </button>

                ${this._filingQueueCount > 0 ? html`
                    <span class="top-pill active" title="Writing filed documents in background — safe to keep working">
                        ⏳ Filing ${this._filingQueueCount}…
                    </span>
                ` : nothing}

                ${this._folderHandle ? html`
                    <button class="top-pill ${this._viewMode === 'duplicates' ? 'primary' : ''}"
                            style="margin-left:auto"
                            @click=${() => this._toggleDuplicatesView()}
                            title="Review Duplicates/duplicates.json side-by-side">
                        🔍 Dupes${this._duplicatesData ? ` (${this._pendingDuplicates().length})` : ''}
                    </button>
                ` : nothing}

                <button class="top-pill" style="${this._folderHandle ? '' : 'margin-left:auto'}"
                        @click=${() => this._toggleViewMode()}>
                    ${this._viewMode === 'grid' ? '🗂 Split' : '🖼 Grid'}
                </button>
            </div>

            ${anyNeedsPerm ? html`
                <div class="grant-banner">
                    <span>🔑 <b>Saved folders remembered:</b>
                        ${[
                            this._folderHandle && this._scanNeedsPermission ? `Scans (${this._folderHandle.name})` : '',
                            this._destFolderHandle && this._destNeedsPermission ? `Master (${this._destFolderHandle.name})` : '',
                            this._hoardHandle && this._hoardNeedsPermission ? `Hoard (${this._hoardHandle.name})` : '',
                        ].filter(Boolean).join(' · ')}
                    </span>
                    <button class="top-pill primary" @click=${this._grantAllSavedFolders}>🔑 Grant Saved Folders</button>
                </div>
            ` : nothing}

            ${this._doctorOpen ? html`
                <div class="settings-panel" style="padding:10px 12px; gap:8px;">
                    <div class="settings-panel-header" style="margin-bottom:4px;">
                        <span class="settings-panel-title">🩺 Archive Doctor (Schema v${DOC_MD_SCHEMA_VERSION})</span>
                        <div style="display:flex; align-items:center; gap:6px; margin-left:auto; flex-wrap:wrap;">
                            <label style="display:inline-flex; align-items:center; gap:5px; font-size:0.8em; color:#cbd5e1; cursor:pointer;">
                                <input type="checkbox"
                                       .checked=${this._doctorAuto}
                                       @change=${e => {
                                           this._doctorAuto = e.target.checked;
                                           localStorage.setItem('doc-organizer-doctor-auto', String(e.target.checked));
                                       }}>
                                Auto-run in background
                            </label>
                            ${this._doctorRunning ? html`
                                <button class="top-pill warn" @click=${() => this._stopArchiveDoctor()}>⏸ Stop</button>
                            ` : html`
                                <button class="top-pill primary" @click=${() => this._runArchiveDoctor({ force: false, silent: false })}>▶ Run Check</button>
                                <button class="top-pill" @click=${() => this._runArchiveDoctor({ force: true, silent: false })} title="Ignore cache and inspect every file in Archive">↻ Force Full</button>
                            `}
                            <button class="top-pill" @click=${() => this._doctorOpen = false}>✕ Close</button>
                        </div>
                    </div>
                    <div style="display:flex; gap:10px; flex-wrap:wrap; font-size:0.82em; color:#cbd5e1;">
                        <span>📊 Checked: <b>${this._doctorStats.scanned}/${this._doctorStats.total}</b></span>
                        <span>✅ Healthy: <b>${this._doctorStats.healthy}</b></span>
                        <span>🔧 .md Repaired: <b>${this._doctorStats.repairedMd}</b></span>
                        <span>🏷️ #IDs Minted: <b>${this._doctorStats.mintedCodes}</b></span>
                        <span>⬆️ Migrated: <b>${this._doctorStats.migrated}</b></span>
                        <span>📦 Hoard Synced: <b>${this._doctorStats.hoardSynced}</b></span>
                        ${this._doctorStats.errors ? html`<span style="color:#fca5a5;">⚠️ Errors: <b>${this._doctorStats.errors}</b></span>` : nothing}
                    </div>
                    ${this._doctorStats.currentFile ? html`
                        <div style="font-size:0.76em; color:#94a3b8; font-family:monospace; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                            ⏳ ${this._doctorStats.currentFile}
                        </div>
                    ` : nothing}
                    ${this._doctorLog?.length ? html`
                        <div style="max-height:140px; overflow:auto; background:#0b1220; border:1px solid #1e293b; border-radius:6px; padding:6px 8px; font-family:monospace; font-size:0.75em; color:#cbd5e1;">
                            ${this._doctorLog.map(row => html`<div style="padding:1px 0;"><span style="color:#64748b;">[${row.ts}]</span> ${row.msg}</div>`)}
                        </div>
                    ` : html`
                        <div style="font-size:0.78em; color:#94a3b8;">
                            Checks Archive PDFs &amp; files in the background: mints missing unique #IDs, rebuilds missing embedded .md from filenames/folders, runs schema migrations (v${DOC_MD_SCHEMA_VERSION}), and syncs moved/new docs into Hoard.
                        </div>
                    `}
                </div>
            ` : nothing}

            <!-- Settings & Batch Tools Panel (single top bar toggles it; collapses automatically if both scan and documents are allowed) -->
            ${isDrawerOpen ? html`
                <div class="settings-panel">
                    <div class="settings-panel-header">
                        <span class="settings-panel-title">⚙️ Settings &amp; Folder Setup</span>
                        <div style="display:flex; align-items:center; gap:8px; margin-left:auto;">
                            <a href="/privacy.html" target="_blank" style="color:var(--text-muted); font-size:0.8em; text-decoration:none;">Privacy</a>
                            <span style="color:var(--border);">·</span>
                            <a href="/impressum.html" target="_blank" style="color:var(--text-muted); font-size:0.8em; text-decoration:none;">Impressum</a>
                            <button class="top-pill" @click=${() => this._toggleSettings(false)} title="Close settings panel">✕ Close</button>
                        </div>
                    </div>
                    <!-- Categorized Folder Setup Section -->
                    <div class="settings-group" id="settings-folders">
                        <div class="settings-group-header">
                            <span class="settings-group-title">📁 Storage &amp; Folder Setup</span>
                            <span class="settings-group-desc">Configure incoming scans, destination master archive, and document tracking</span>
                            <label style="margin-left:auto; display:inline-flex; align-items:center; gap:6px; font-size:0.8em; color:#cbd5e1; cursor:pointer;">
                                <input type="checkbox"
                                       .checked=${this._rememberFolders}
                                       @change=${e => this._toggleRememberFolders(e.target.checked)}>
                                Remember folders (auto-request read/write on load)
                            </label>
                        </div>

                        <div class="folder-setup-grid">
                            <!-- Category 1: Scans Folder -->
                            <div class="folder-card ${scanOk ? 'connected' : (this._scanNeedsPermission ? 'needs-perm' : 'missing')}" id="settings-scans">
                                <div class="folder-card-top">
                                    <span class="folder-card-label">📂 Scan Inbox Folder</span>
                                    <span class="folder-card-badge ${scanOk ? 'connected' : (this._scanNeedsPermission ? 'needs-perm' : 'missing')}">
                                        <span class="status-dot ${scanDot}"></span>
                                        ${scanOk ? 'Connected' : (this._scanNeedsPermission ? 'Permission Needed' : 'Not Selected')}
                                    </span>
                                </div>
                                <div class="folder-card-desc">Source folder containing raw document scans, invoices, and unfiled PDFs to organize.</div>
                                <div class="folder-card-path" title="${this._folderHandle ? this._folderHandle.name : 'No scan folder chosen'}">
                                    ${this._folderHandle ? `📁 ${this._folderHandle.name}` : '(No folder selected)'}
                                </div>
                                <div class="folder-card-actions">
                                    ${this._folderHandle && this._scanNeedsPermission ? html`
                                        <tc-button variant="primary" @click=${() => this._openFolder({forcePicker: false})}>🔑 Grant Access</tc-button>
                                    ` : nothing}
                                    <tc-button variant="${!this._folderHandle ? 'primary' : 'secondary'}"
                                               @click=${() => this._openFolder({forcePicker: true})}
                                               title="Choose a different Scan folder">
                                        📂 ${this._folderHandle ? 'Change Folder' : 'Select Folder'}
                                    </tc-button>
                                    ${this._folderHandle ? html`
                                        <tc-button variant="secondary"
                                                   @click=${() => this._openFolder({forcePicker: false})}
                                                   ?disabled=${this._processing}
                                                   title="Reload documents from scan folder">
                                            ↻ Rescan
                                        </tc-button>
                                    ` : nothing}
                                    <tc-button variant="secondary"
                                               @click=${() => this._triggerFileInput()}
                                               title="Pick individual files without folder picker">
                                        📄 Choose Files
                                    </tc-button>
                                </div>
                            </div>

                            <!-- Category 2: Master Archive Folder -->
                            <div class="folder-card ${destOk ? 'connected' : (this._destNeedsPermission ? 'needs-perm' : 'missing')}" id="settings-master">
                                <div class="folder-card-top">
                                    <span class="folder-card-label">📁 Master Documents Archive</span>
                                    <span class="folder-card-badge ${destOk ? 'connected' : (this._destNeedsPermission ? 'needs-perm' : 'missing')}">
                                        <span class="status-dot ${destDot}"></span>
                                        ${destOk ? 'Connected' : (this._destNeedsPermission ? 'Permission Needed' : 'Using Scan Root')}
                                    </span>
                                </div>
                                <div class="folder-card-desc">Target archive tree (e.g. syncthing/Documents) where documents are categorized and filed.</div>
                                <div class="folder-card-path" title="${this._destFolderHandle ? this._destFolderHandle.name : 'Same as scan folder'}">
                                    ${this._destFolderHandle ? `📁 ${this._destFolderHandle.name}` : (this._folderHandle ? `(Defaults to Scan folder: ${this._folderHandle.name})` : '(No folder selected)')}
                                </div>
                                <div class="folder-card-actions">
                                    ${this._destFolderHandle && this._destNeedsPermission ? html`
                                        <tc-button variant="primary" @click=${() => this._openDestFolder({forcePicker: false})}>🔑 Grant Access</tc-button>
                                    ` : nothing}
                                    <tc-button variant="${!this._destFolderHandle ? 'primary' : 'secondary'}"
                                               @click=${() => this._openDestFolder({forcePicker: true})}
                                               title="Choose Master documents folder">
                                        📁 ${this._destFolderHandle ? 'Change Master' : 'Select Master'}
                                    </tc-button>
                                    ${this._destFolderHandle ? html`
                                        <tc-button variant="secondary"
                                                   @click=${this._refreshMasterStructure}
                                                   ?disabled=${this._processing}
                                                   title="Re-scan categories and subfolders from master">
                                            ↻ Rescan Categories
                                        </tc-button>
                                    ` : nothing}
                                </div>
                            </div>

                            <!-- Category 3: Shared Hoard Store -->
                            <div class="folder-card ${hoardOk ? 'connected' : (this._hoardNeedsPermission ? 'needs-perm' : 'missing')}" id="settings-hoard">
                                <div class="folder-card-top">
                                    <span class="folder-card-label">📦 Shared Hoard Store</span>
                                    <span class="folder-card-badge ${hoardOk ? 'connected' : (this._hoardNeedsPermission ? 'needs-perm' : 'missing')}">
                                        <span class="status-dot ${hoardDot}"></span>
                                        ${hoardOk ? `Connected (📤${this._hoardTodoCount})` : (this._hoardNeedsPermission ? 'Permission Needed' : 'Not Connected')}
                                    </span>
                                </div>
                                <div class="folder-card-desc">Shared physical &amp; virtual document binder and #ID tracker store (Hoard).</div>
                                <div class="folder-card-path" title="${this._hoardHandle ? this._hoardHandle.name : 'Optional'}">
                                    ${this._hoardHandle ? `📦 ${this._hoardHandle.name}` : '(Optional — for physical #IDs & binder tracking)'}
                                </div>
                                <div class="folder-card-actions">
                                    ${this._hoardHandle && this._hoardNeedsPermission ? html`
                                        <tc-button variant="primary" @click=${() => this._openHoardFolder({forcePicker: false})}>🔑 Grant Access</tc-button>
                                    ` : nothing}
                                    <tc-button variant="secondary"
                                               @click=${() => this._openHoardFolder({forcePicker: true})}
                                               title="Choose Hoard store folder">
                                        📦 ${this._hoardHandle ? 'Change Hoard' : 'Connect Hoard'}
                                    </tc-button>
                                    ${this._hoardHandle ? html`
                                        <a href="/vibecheck/" target="_blank" class="top-pill" style="text-decoration:none; margin-left:auto; font-size:0.8em;" title="Open Hoard">
                                            ↗ Open Hoard
                                        </a>
                                    ` : nothing}
                                </div>
                                <label style="display:flex; align-items:center; gap:6px; font-size:0.85em; color:var(--text); cursor:pointer; margin-top:6px;">
                                    <input type="checkbox"
                                           .checked=${this._hoardAutoMint !== false}
                                           @change=${e => this._hoardAutoMint = e.target.checked}>
                                    <span>Automatically mint &amp; assign Hoard #ID when filing</span>
                                </label>
                            </div>
                        </div>
                    </div>

                    <!-- Category 2: AI & Brain Model -->
                    <div class="settings-group" id="settings-brain">
                        <div class="settings-group-header">
                            <span class="settings-group-title">🧠 AI &amp; Brain Model</span>
                            <span class="settings-group-desc">On-device WebLLM/Chrome AI model for automated document categorization and metadata extraction</span>
                        </div>
                        <div class="brain-row" style="margin:0; padding:0; border:none; display:flex; align-items:center; gap:8px; flex-wrap:wrap">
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
                    </div>

                    <!-- Category 3: Batch Tools & View Settings -->
                    <div class="settings-group" id="settings-tools">
                        <div class="settings-group-header">
                            <span class="settings-group-title">⚙️ Batch Tools &amp; View Settings</span>
                        </div>
                        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center">
                            ${this._destFolderHandle && this._hoardHandle ? html`
                                <tc-button variant="secondary" @click=${this._crawlMasterDocsIntoHoard}
                                        ?disabled=${this._processing}
                                        title="Recursively crawl Master folder (syncthing/Documents), assign #IDs to all existing digital PDFs/images, and index their .md OCR text into Hoard">
                                    🗂️ Index Master Docs → Hoard
                                </tc-button>
                            ` : nothing}
                            ${hasFiles && this._hoardHandle ? html`
                                <tc-button variant="secondary" @click=${this._batchMintHoardIdsToTodoTray}
                                        ?disabled=${this._processing}
                                        title="Scan Today, Organize Next Week: Mint Hoard #IDs for all unfiled scans and place their physical papers in #TDO To-Sort Tray">
                                    📤 Send Unfiled Scans → #TDO Tray
                                </tc-button>
                            ` : nothing}
                            ${hasFiles ? html`
                                <div class="toolbar-group">
                                    <label>Card Size</label>
                                    <input type="range" min="260" max="960" .value=${String(this._thumbSize)}
                                           @input=${e => this._thumbSize = +e.target.value}>
                                </div>
                                <div class="toolbar-group">
                                    <tc-button variant="secondary" @click=${this._selectAll}>Select All</tc-button>
                                    <tc-button variant="secondary" @click=${this._selectNone}>None</tc-button>
                                    <span class="page-count">${selCount}/${this._files.length} sel</span>
                                </div>
                            ` : nothing}
                        </div>
                    </div>
                    <div style="display:flex; justify-content:center; padding-top:4px;">
                        <button class="top-pill" @click=${() => this._toggleSettings(false)} title="Close settings panel">▲ Close Settings</button>
                    </div>
                </div>
            ` : nothing}

            ${this._processing ? html`<progress value="${this._progress}" max="100"></progress>` : nothing}
            ${this._isMobileContext ? html`
                <div class="mobile-top-bar">
                    <a href="/privacy.html" target="_blank" title="Privacy Policy">Privacy</a>
                    <span class="mobile-top-sep">·</span>
                    <a href="/impressum.html" target="_blank" title="Impressum">Impressum</a>
                </div>
            ` : html`
                <div class="status">${this._status}</div>
            `}

            ${!this._isDemoMode && !this._bothFoldersReady ? html`
                <div class="empty-state">
                    <div style="font-size: 2.2em; margin-bottom: 8px">📂</div>
                    <p style="font-size: 1.15em; font-weight: 600; margin-bottom: 6px">Document Organizer</p>
                    <p style="font-size: 0.88em; color: var(--text-muted); max-width: 480px; margin: 0 auto 14px;">
                        Both a <b>Scan Inbox</b> folder and an <b>Archive (Master)</b> folder with read/write access are required before initializing.
                    </p>
                    <div style="display:flex; flex-direction:column; gap:8px; max-width:440px; margin:0 auto 16px; text-align:left; background:var(--surface-2, rgba(255,255,255,0.04)); padding:12px 14px; border-radius:8px; border:1px solid var(--border, #333);">
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                            <span style="font-size:0.9em;">
                                ${this._folderHandle
                                    ? (this._scanNeedsPermission ? html`🔑 Scan Inbox: <b>${this._folderHandle.name}</b> <span style="color:#f59e0b">(Permission needed)</span>` : html`✅ Scan Inbox: <b>${this._folderHandle.name}</b>`)
                                    : html`❌ Scan Inbox: <span style="color:var(--text-muted)">Not selected</span>`}
                            </span>
                            ${typeof window !== 'undefined' && window.showDirectoryPicker ? html`
                                <tc-button variant="${!this._folderHandle ? 'primary' : 'secondary'}" @click=${() => this._openFolder({forcePicker: Boolean(this._folderHandle && !this._scanNeedsPermission)})}>
                                    ${this._folderHandle ? (this._scanNeedsPermission ? '🔑 Grant' : 'Change') : '📂 Select'}
                                </tc-button>
                            ` : nothing}
                        </div>
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                            <span style="font-size:0.9em;">
                                ${this._destFolderHandle
                                    ? (this._destNeedsPermission ? html`🔑 Archive (Master): <b>${this._destFolderHandle.name}</b> <span style="color:#f59e0b">(Permission needed)</span>` : html`✅ Archive (Master): <b>${this._destFolderHandle.name}</b>`)
                                    : html`❌ Archive (Master): <span style="color:var(--text-muted)">Not selected</span>`}
                            </span>
                            ${typeof window !== 'undefined' && window.showDirectoryPicker ? html`
                                <tc-button variant="${!this._destFolderHandle ? 'primary' : 'secondary'}" @click=${() => this._openDestFolder({forcePicker: Boolean(this._destFolderHandle && !this._destNeedsPermission)})}>
                                    ${this._destFolderHandle ? (this._destNeedsPermission ? '🔑 Grant' : 'Change') : '🗄️ Select'}
                                </tc-button>
                            ` : nothing}
                        </div>
                    </div>
                    <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-bottom: 14px;">
                        ${(this._folderHandle && this._scanNeedsPermission) || (this._destFolderHandle && this._destNeedsPermission) ? html`
                            <tc-button variant="primary" @click=${this._grantAllSavedFolders}>🔑 Grant Access to Saved Folders</tc-button>
                        ` : nothing}
                        ${typeof window === 'undefined' || !window.showDirectoryPicker ? html`
                            <tc-button variant="primary" @click=${() => this._triggerFileInput()}>📄 Choose Files</tc-button>
                        ` : nothing}
                        <tc-button variant="secondary" @click=${() => this._loadDemoMode()} title="Explore with sample invoices and tax documents">
                            ✨ Try Demo Mode
                        </tc-button>
                    </div>
                    <p style="font-size:0.8em; color: var(--text-dim);">Files never leave your device. Fully offline &amp; private.</p>
                </div>
            ` : !hasFiles && this._viewMode !== 'archive' && this._viewMode !== 'duplicates' ? html`
                <div class="empty-state">
                    <div style="font-size: 2.2em; margin-bottom: 8px">📂</div>
                    <p style="font-size: 1.05em; font-weight: 600; margin-bottom: 6px">Scan Inbox is empty</p>
                    <p style="font-size: 0.88em; color: var(--text-muted); margin-bottom: 14px;">
                        Add documents to <b>${this._folderHandle?.name || 'Scan Inbox'}</b> or browse your Archive.
                    </p>
                    <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 10px;">
                        <tc-button variant="primary" @click=${() => this._toggleArchiveView()}>🗄️ Browse Archive</tc-button>
                        <tc-button variant="secondary" @click=${() => this._scanFolder(this._folderHandle)}>↻ Rescan Inbox</tc-button>
                    </div>
                </div>
            ` : nothing}

            ${!this._isDemoMode && !this._bothFoldersReady ? nothing
                : this._viewMode === 'duplicates' ? this._renderDuplicatesView()
                : this._viewMode === 'archive' ? this._renderArchiveView()
                : hasFiles && (sources.length > 0 || (this._allEntries && this._allEntries.length > 0)) ? (this._viewMode === 'split' ? (() => {
                const totalDocCount = (this._allEntries && this._allEntries.length > 0) ? this._allEntries.length : sources.length;
                const activeDocIdx = Math.max(0, Math.min(this._activeSourceIdx === -1 ? 0 : this._activeSourceIdx, totalDocCount - 1));
                const activeEntry = this._allEntries?.[activeDocIdx];
                const activeKey = activeEntry ? baseName(activeEntry.name) : (sources[activeDocIdx]?.name || sources[0]?.name);
                let src = sources.find(s => s.name === activeKey) || sources[0];
                if (!src && totalDocCount > 0) {
                    this._ensureEntryLoaded(activeDocIdx);
                    return html`<div style="padding:40px; text-align:center; color:var(--text-muted)">⏳ Loading document ${activeDocIdx + 1} of ${totalDocCount}...</div>`;
                }
                if (!src || !src.pages || !src.pages.length) return nothing;
                const srcIdx = activeDocIdx;
                const pageIdx = Math.max(0, Math.min(this._activePageInSource || 0, src.pages.length - 1));
                const activePage = src.pages[pageIdx] || src.pages[0];
                const firstPageItem = this._files[src.pages[0].index];
                const fileItem = this._files[activePage.index] || firstPageItem;
                
                if (firstPageItem && !firstPageItem.blobUrl) {
                    if (firstPageItem.file) {
                        try {
                            const blob = (firstPageItem.type === 'pdf' || isPdf(firstPageItem.source || firstPageItem.name))
                                ? new Blob([firstPageItem.file], {type: 'application/pdf'})
                                : firstPageItem.file;
                            firstPageItem.blobUrl = URL.createObjectURL(blob);
                        } catch (e) {
                            console.error('Failed to create blob URL', e);
                        }
                    } else if (firstPageItem.handle && !firstPageItem._loadingBlob) {
                        firstPageItem._loadingBlob = true;
                        firstPageItem.handle.getFile().then(file => {
                            firstPageItem.file = file;
                            firstPageItem._loadingBlob = false;
                            const blob = (firstPageItem.type === 'pdf' || isPdf(firstPageItem.source || firstPageItem.name))
                                ? new Blob([file], {type: 'application/pdf'})
                                : file;
                            firstPageItem.blobUrl = URL.createObjectURL(blob);
                            this.requestUpdate();
                        }).catch(() => { firstPageItem._loadingBlob = false; });
                    }
                }
                
                const isPdfFile = firstPageItem?.type === 'pdf' || isPdf(src.pages[0]?.source || src.name);
                const pagePreviewImgUrl = activePage?.thumbUrl || fileItem?.thumbUrl || (!isPdfFile ? firstPageItem?.blobUrl : '');
                const rawBlobUrl = firstPageItem?.blobUrl || '';
                const rotDeg = activePage?.rotation || fileItem?.rotation || 0;
                const showIframe = isPdfFile && this._usePdfIframe && rawBlobUrl;
                const ocrText = this._collectSourceText(src, 20000);
                
                return html`
                    <div class="split-layout">
                        <div class="split-left">
                            <div class="split-tabs-bar">
                                <button class="split-tab-btn ${this._previewTab === 'doc' ? 'active' : ''}"
                                        @click=${() => this._previewTab = 'doc'}>
                                    📄 Document
                                </button>
                                <button class="split-tab-btn ${this._previewTab === 'ocr' ? 'active' : ''}"
                                        @click=${() => this._previewTab = 'ocr'}>
                                    📝 OCR Text ${ocrText ? `(${ocrText.length})` : ''}
                                </button>
                                ${this._previewTab === 'ocr' && ocrText ? html`
                                    <button class="split-tab-action" @click=${() => this._copyOcrText(ocrText)} title="Copy OCR text to clipboard">
                                        📋 Copy
                                    </button>
                                    <button class="split-tab-action" @click=${() => this._runOcrAll(src.pages, {force: true})} ?disabled=${this._processing} title="Re-run OCR on all pages">
                                        ↻ Rescan OCR
                                    </button>
                                ` : nothing}
                                ${this._previewTab === 'ocr' && !ocrText ? html`
                                    <button class="split-tab-action" @click=${() => this._runOcrAll(src.pages, {force: true})} ?disabled=${this._processing} title="Run OCR on document">
                                        🔍 Run OCR
                                    </button>
                                ` : nothing}
                                ${rawBlobUrl ? (this._isMobileContext ? html`
                                    <a href="${rawBlobUrl}" target="_blank" class="split-tab-link"
                                       style="margin-left:auto; text-decoration:none; color:#38bdf8; font-size:0.78em; font-weight:600; padding:3px 8px; border-radius:4px; border:1px solid #0284c7; background:rgba(2,132,199,0.12);"
                                       title="Open PDF directly as blob URL in new tab">
                                        ↗ Open PDF
                                    </a>
                                ` : html`
                                    <div style="margin-left:auto; display:flex; align-items:center; gap:6px;">
                                        ${isPdfFile ? html`
                                            <button class="split-tab-btn" style="font-size:0.75em; padding:2px 8px;"
                                                    @click=${() => {
                                                        const nextMode = this._usePdfIframe ? 'image' : 'iframe';
                                                        this._splitViewPdfMode = nextMode;
                                                        if (nextMode === 'image') this._ensureSplitPageCanvas(src, pageIdx);
                                                    }}
                                                    title="Toggle embedded PDF viewer / canvas image">
                                                ${this._usePdfIframe ? '🖼 Canvas' : '📑 PDF'}
                                            </button>
                                        ` : nothing}
                                        <a href="${rawBlobUrl}" target="_blank" class="split-tab-link"
                                           style="text-decoration:none; color:#94a3b8; font-size:0.75em; padding:2px 6px;"
                                           title="Open raw file in separate tab">↗ Open</a>
                                    </div>
                                `) : nothing}
                            </div>
                            ${this._previewTab === 'ocr' ? html`
                                <div class="split-ocr-container">
                                    ${ocrText ? html`
                                        <div class="ocr-text-content">${ocrText}</div>
                                    ` : html`
                                        <div class="ocr-empty-state">
                                            <p style="font-size:1.05em; margin-bottom:12px; color:#94a3b8">No OCR text extracted yet for this document.</p>
                                            <tc-button variant="primary" @click=${() => this._runOcrAll(src.pages, {force: true})} ?disabled=${this._processing}>
                                                🔍 Run OCR Now
                                            </tc-button>
                                        </div>
                                    `}
                                </div>
                            ` : html`
                                <div class="split-zoom-bar">
                                    <button class="zoom-btn" @click=${() => this._zoomSplit(-0.25)} title="Zoom out">−</button>
                                    <select class="zoom-select"
                                            .value=${this._splitZoomMode === 'width' ? 'width' : (this._splitZoomMode === 'fit' ? 'fit' : String(this._splitZoomScale || 1.0))}
                                            @change=${this._onZoomSelectChange}
                                            title="Zoom level">
                                        <option value="width" ?selected=${this._splitZoomMode === 'width'}>↔ Width</option>
                                        ${!this._isMobileContext ? html`<option value="fit" ?selected=${this._splitZoomMode === 'fit'}>📄 Page</option>` : nothing}
                                        <option value="1" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 1.0}>100% (1x)</option>
                                        <option value="1.5" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 1.5}>150% (1.5x)</option>
                                        <option value="2" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 2.0}>200% (2x)</option>
                                        <option value="3" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 3.0}>300% (3x)</option>
                                        <option value="5" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 5.0}>500% (5x)</option>
                                        <option value="8" ?selected=${this._splitZoomMode === 'custom' && this._splitZoomScale === 8.0}>800% (8x)</option>
                                        ${this._splitZoomMode === 'custom' && ![1.0, 1.5, 2.0, 3.0, 5.0, 8.0].includes(this._splitZoomScale) ? html`
                                            <option value="${this._splitZoomScale}" selected>${Math.round((this._splitZoomScale || 1.0) * 100)}%</option>
                                        ` : nothing}
                                    </select>
                                    <button class="zoom-btn" @click=${() => this._zoomSplit(0.25)} title="Zoom in">＋</button>
                                    <button class="zoom-btn" @click=${() => this._resetSplitZoom()} title="Reset zoom to fit width">↺</button>

                                    <button class="zoom-btn" style="margin-left:auto;"
                                            title="Adjust page crop, rotation or OCR"
                                            @click=${e => { e.stopPropagation(); this._activeSourceIdx = srcIdx; this._openEditor(src.pages[pageIdx || 0]?.index || src.pages[0].index); }}>
                                        ✂️ Adjust
                                    </button>
                                    <button class="zoom-btn" title="Rotate all pages clockwise 90°"
                                            @click=${e => { e.stopPropagation(); this._rotateAllPages(src.pages, 90); }}>
                                        ⤾ 90°
                                    </button>

                                    ${src.pages.length > 1 ? html`
                                        <div style="display:inline-flex; align-items:center; gap:2px; border-left:1px solid #cbd5e1; padding-left:6px;">
                                            <button class="zoom-btn" @click=${() => this._selectSplitPage(src, Math.max(0, pageIdx - 1))} ?disabled=${pageIdx <= 0} title="Previous page">◀</button>
                                            <span style="font-size:0.75em; font-weight:700; color:#334155; padding:0 3px;">p.${pageIdx + 1}/${src.pages.length}</span>
                                            <button class="zoom-btn" @click=${() => this._selectSplitPage(src, Math.min(src.pages.length - 1, pageIdx + 1))} ?disabled=${pageIdx >= src.pages.length - 1} title="Next page">▶</button>
                                        </div>
                                    ` : nothing}
                                </div>
                                <div class="split-iframe-container ${this._splitZoomMode}"
                                     @dblclick=${this._toggleSplitZoom}
                                     @pointerdown=${this._onDocPointerDown}
                                     @pointermove=${this._onDocPointerMove}
                                     @pointerup=${this._onDocPointerUp}
                                     @pointercancel=${this._onDocPointerUp}
                                     @touchstart=${this._onDocTouchStart}
                                     @touchmove=${this._onDocTouchMove}
                                     @touchend=${this._onDocTouchEnd}
                                     @touchcancel=${this._onDocTouchEnd}>
                                    ${fileItem?.odtHtml
                                        ? html`<div style="width:100%;height:100%;overflow:auto;padding:14px;box-sizing:border-box;">${unsafeHTML(fileItem.odtHtml)}</div>`
                                        : showIframe
                                        ? html`<iframe src="${rawBlobUrl}#page=${pageIdx + 1}" title="${src.name}"></iframe>`
                                        : (pagePreviewImgUrl
                                            ? html`<img class="split-doc-img ${this._splitZoomMode}"
                                                        src="${pagePreviewImgUrl}"
                                                        style="${this._computeDocImgStyle(rotDeg)}"
                                                        alt="${src.name}">`
                                            : (rawBlobUrl && !isPdfFile
                                                ? html`<img class="split-doc-img ${this._splitZoomMode}"
                                                            src="${rawBlobUrl}"
                                                            style="${this._computeDocImgStyle(rotDeg)}"
                                                            alt="${src.name}">`
                                                : (fileItem?.thumbError
                                                    ? html`<div style="color:#fca5a5; font-family:monospace; padding: 20px; text-align:center; display:flex; flex-direction:column; align-items:center; gap:8px;">
                                                            <span>⚠️ Preview failed: ${fileItem.thumbError}</span>
                                                            <button class="zoom-btn" @click=${() => {
                                                                const f = this._files[activePage.index];
                                                                if (!f?.file) return;
                                                                this._files = this._files.map((it, idx) => idx === activePage.index ? {...it, loading: true, thumbError: null} : it);
                                                                const taskId = `${f.source}_p${f.pageNum || 1}_retry_${Date.now()}`;
                                                                this._pendingTasks.set(taskId, { source: f.source, handle: f.handle, meta: f.meta });
                                                                this._enqueueTask({ id: taskId, name: f.source, file: f.file, type: isPdfFile ? 'pdf' : 'image', pageNum: f.pageNum || 1 });
                                                            }}>↻ Retry</button>
                                                        </div>`
                                                    : html`<div style="color:#cbd5e1; font-family:monospace; padding: 20px; text-align:center">⏳ Rendering preview for ${src.name}...</div>`)))}
                                </div>
                            `}
                        </div>
                        <div class="split-right">
                            ${this._renderSourceCard(src, srcIdx)}
                        </div>
                    </div>
                `;
            })() : html`
                <div class="source-grid" style="--card-w: ${this._thumbSize}px; margin-top: 8px;">
                    ${sources.map((src, srcIdx) => this._renderGridCard(src, srcIdx))}
                </div>
                ${this._allEntries && this._loadedEntriesCount < this._allEntries.length ? html`
                    <div style="text-align:center; margin: 20px 0;">
                        <tc-button variant="primary" @click=${() => this._loadMoreEntries(10)} ?disabled=${this._processing}>Load More (${this._allEntries.length - this._loadedEntriesCount} remaining)</tc-button>
                    </div>
                ` : nothing}
            `) : nothing}

            <!-- Brain Logs (Visual Agents) -->
            ${this._brainLogOpen && this._brainLog.length ? this._renderBrainLog() : nothing}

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

    _renderHoardDocumentBox(src, o) {
        const hoardCode = extractHoardCodeFromIds(o.ids);
        const hoardEnt = hoardCode ? this._findHoardByCode(hoardCode) : null;
        return html`
            <div class="hoard-box single-line" @click=${e => e.stopPropagation()}>
                <span style="flex:0 0 68px; width:68px; max-width:68px; font-weight:700; font-size:0.8em; color:#555; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">📦 Hoard</span>
                ${hoardCode ? html`
                    <span class="hoard-code-badge" title="Unique document #ID">#${hoardCode}</span>
                    <button type="button" class="hoard-pill"
                            style="cursor:pointer; padding:1px 6px;"
                            title="Copy #${hoardCode} (for Cuculoger / notes)"
                            @click=${() => this._copyFilenamePart(`#${hoardCode}`)}>
                        ${this._copiedToken === `#${hoardCode}` ? '✓' : '📋'}
                    </button>
                    ${this._hoardHandle && !this._hoardNeedsPermission ? html`
                        <button type="button" class="hoard-pill ${hoardEnt ? 'active' : ''}"
                                style="cursor:pointer;"
                                title=${hoardEnt ? `Synced in Hoard (${hoardEnt.parentCode || 'TDO'}) — click to refresh` : 'Sync this document into Hoard'}
                                @click=${() => this._syncDocToHoard(src.name, {stage: 'scanned-todo', format: 'both'})}>
                            ${hoardEnt ? `✓ #${hoardEnt.parentCode || 'Hoard'}` : '↻ Sync'}
                        </button>
                    ` : nothing}
                ` : html`
                    <button type="button" class="hoard-pill"
                            style="cursor:pointer;"
                            title="Assign a unique 3-char #ID saved to IDs field (and sync to Hoard if connected)"
                            @click=${() => this._mintOrSyncDocCode(src.name)}>
                        + Mint #ID
                    </button>
                `}
                <a href=${hoardCode ? `/vibecheck/#/e/${hoardCode}` : '/vibecheck/'}
                   target="_blank"
                   style="color:#0f766e; text-decoration:none; font-weight:700; margin-left:auto; font-size:0.82em"
                   title="Open in Hoard">↗ Hoard</a>
            </div>
        `;
    }

    async _copyFilenamePart(val) {
        if (!val) return;
        try {
            await navigator.clipboard.writeText(val);
        } catch {
            const ta = document.createElement('textarea');
            ta.value = val;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch {}
            document.body.removeChild(ta);
        }
        this._copiedToken = val;
        this._status = `Copied: ${val}`;
        clearTimeout(this._copiedTokenTimer);
        this._copiedTokenTimer = setTimeout(() => {
            if (this._copiedToken === val) this._copiedToken = null;
        }, 1500);
    }

    _renderOrganizePanel(src, o, _legacyIsReady, slots = {}) {
        if (!o) {
            o = {
                title: slugifyTitle(src.name),
                date: toIsoDate(src.name) || '',
                category: this._categories?.[0] || CATEGORY_FOLDERS[0],
                subCategory: '',
                thirdLevel: '',
                fourthLevel: '',
                status: 'needs-work',
                metadata: [{field: '', value: ''}],
            };
        }
        const isStillLoading = src.pages.some(p => this._files[p.index]?.loading);

        const entry = this._activeSeries(src, o);
        const series = entry ? {entry, diff: seriesDiff(entry, o)} : null;
        const conflict = this._conflicts[src.name];
        const destination = `${this._destPathFor(o)}/${this._buildFileBaseName(o)}`;

        const missing = [];
        if (!isIsoDate(o.date)) missing.push('Date');
        if (!o.category) missing.push('Category');
        if (!o.what) missing.push('What');
        if (!o.who) missing.push('Who');
        const isReady = missing.length === 0;

        let fileReason = 'Write into the destination folder';
        if (conflict) {
            fileReason = `Blocked: ${conflict} already exists`;
        } else if (this._processing) {
            fileReason = 'Blocked: Processing in progress...';
        } else if (!isReady) {
            fileReason = `Needs required fields: ${missing.join(', ')}`;
        } else if (isStillLoading) {
            fileReason = 'Document pages loading in background (ready to file)';
        }

        const totalSources = (this._allEntries && this._allEntries.length > 0) ? this._allEntries.length : this._sources.length;
        const currentDocIdx = Math.max(0, Math.min(this._activeSourceIdx === -1 ? 0 : this._activeSourceIdx, totalSources - 1));

        const pendingBrain = this._brainSuggestions?.[src.name];
        const pendingBrainCount = pendingBrain ? Object.keys(pendingBrain).length : 0;
        const origFilename = src.pages?.[0]?.source || src.name;
        let origParts = this._origPartsCache?.get(origFilename);
        if (!origParts) {
            origParts = Array.from(new Set(
                baseName(origFilename)
                    .split(/[\s_.\[\]()]+/)
                    .flatMap(tok => /^\d{4}-\d{2}-\d{2}$/.test(tok) ? [tok] : tok.split('-'))
                    .map(t => t.trim())
                    .filter(Boolean)
            ));
            this._origPartsCache?.set(origFilename, origParts);
        }

        return html`
            <div class="organize-panel ${isReady ? 'ready' : 'needs-work'}" @click=${e => e.stopPropagation()}>
                <div class="organize-scroll-body">
                    <div class="orig-filename-bar" title="Original filename (select text or tap any part to copy)">
                        <div class="orig-filename-top">
                            <span style="flex:0 0 auto;">📄</span>
                            <span class="orig-filename-text">${origFilename}</span>
                            <button type="button"
                                    class="orig-chip ${this._copiedToken === origFilename ? 'copied' : ''}"
                                    title="Copy full original filename"
                                    @click=${(e) => { e.stopPropagation(); this._copyFilenamePart(origFilename); }}>
                                ${this._copiedToken === origFilename ? '✓' : '📋'}
                            </button>
                        </div>
                        ${origParts.length > 1 ? html`
                            <div class="orig-filename-chips">
                                ${origParts.map(part => html`
                                    <button type="button"
                                            class="orig-chip ${this._copiedToken === part ? 'copied' : ''}"
                                            title="Tap to copy '${part}'"
                                            @click=${(e) => { e.stopPropagation(); this._copyFilenamePart(part); }}>
                                        ${this._copiedToken === part ? `✓ ${part}` : part}
                                    </button>
                                `)}
                            </div>
                        ` : nothing}
                    </div>
                    ${conflict ? html`
                        <div class="conflict-note" title="Filing would overwrite it">
                            🚫 <b>${conflict}</b> already exists — change the date, what or who first
                        </div>` : nothing}
                    ${pendingBrainCount > 0 ? html`
                        <div class="brain-suggest-banner">
                            <span>🧠 ${pendingBrainCount} suggestion${pendingBrainCount === 1 ? '' : 's'} ready</span>
                            <div class="brain-suggest-banner-actions">
                                <button type="button" class="brain-suggest-btn approve" @click=${() => this._approveAllBrainFields(src.name)}>✓ Approve All</button>
                                <button type="button" class="brain-suggest-btn reject" @click=${() => this._rejectAllBrainFields(src.name)}>✕ Dismiss</button>
                            </div>
                        </div>` : nothing}
                    ${this._renderSeriesRow(src, o)}
                    <div class="folder-rows">
                        <label class="folder-row">
                            ${fieldLabel('📁', 'Cat *', true)}
                            ${this._renderFolderCombo({
                                id: `panel-cat-${src.name}`,
                                label: 'Cat',
                                currentValue: o.category,
                                options: this._categories,
                                placeholder: 'Select or type (e.g. 1)',
                                onUpdate: (val) => {
                                    let finalVal = '';
                                    if (val && val.trim()) {
                                        const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                        const matched = matchCategory(clean, this._categories);
                                        finalVal = matched || clean;
                                        this._registerFolderInTree(finalVal);
                                    }
                                    this._updateOrganize(src.name, {category: finalVal, subCategory: '', thirdLevel: '', fourthLevel: ''});
                                }
                            })}
                            ${this._renderPull(src.name, 'category', series)}
                        </label>
                        ${this._renderBrainSuggestion(src.name, 'category')}
                        <label class="folder-row">
                            ${fieldLabel('📂', 'Sub', true)}
                            ${this._renderFolderCombo({
                                id: `panel-sub-${src.name}`,
                                label: 'Sub',
                                currentValue: o.subCategory,
                                options: this._subCategoriesFor(o.category),
                                placeholder: 'Select or type subcategory',
                                onUpdate: (val) => {
                                    let finalVal = '';
                                    const subs = this._subCategoriesFor(o.category);
                                    if (val && val.trim()) {
                                        const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                        const matched = matchFolder(clean, subs);
                                        finalVal = matched || clean;
                                        if (o.category) this._registerFolderInTree(o.category, finalVal);
                                    }
                                    this._updateOrganize(src.name, {subCategory: finalVal, thirdLevel: '', fourthLevel: ''});
                                }
                            })}
                            ${this._renderPull(src.name, 'subCategory', series)}
                        </label>
                        ${this._renderBrainSuggestion(src.name, 'subCategory')}
                        <label class="folder-row">
                            ${fieldLabel('🗂', '3rd', true)}
                            ${this._renderFolderCombo({
                                id: `panel-third-${src.name}`,
                                label: '3rd',
                                currentValue: o.thirdLevel,
                                options: this._thirdLevelsFor(o) || [],
                                placeholder: 'Select or type 3rd folder',
                                onUpdate: (val) => {
                                    let finalVal = '';
                                    const thirds = this._thirdLevelsFor(o) || [];
                                    if (val && val.trim()) {
                                        const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                        const matched = matchFolder(clean, thirds);
                                        finalVal = matched || clean;
                                        if (o.category && o.subCategory) this._registerFolderInTree(o.category, o.subCategory, finalVal);
                                    }
                                    this._updateOrganize(src.name, {thirdLevel: finalVal, fourthLevel: ''});
                                }
                            })}
                            ${this._renderPull(src.name, 'thirdLevel', series)}
                        </label>
                        ${this._renderBrainSuggestion(src.name, 'thirdLevel')}
                        ${o.thirdLevel || pendingBrain?.fourthLevel ? html`
                        <label class="folder-row">
                            ${fieldLabel('📁', '4th', true)}
                            ${this._renderFolderCombo({
                                id: `panel-fourth-${src.name}`,
                                label: '4th',
                                currentValue: o.fourthLevel,
                                options: this._fourthLevelsFor(o) || [],
                                placeholder: 'Select or type 4th folder',
                                onUpdate: (val) => {
                                    let finalVal = '';
                                    const fourths = this._fourthLevelsFor(o) || [];
                                    if (val && val.trim()) {
                                        const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                        const matched = matchFolder(clean, fourths);
                                        finalVal = matched || clean;
                                        if (o.category && o.subCategory && o.thirdLevel) this._registerFolderInTree(o.category, o.subCategory, o.thirdLevel, finalVal);
                                    }
                                    this._updateOrganize(src.name, {fourthLevel: finalVal});
                                }
                            })}
                            ${this._renderPull(src.name, 'fourthLevel', series)}
                        </label>
                        ${this._renderBrainSuggestion(src.name, 'fourthLevel')}` : nothing}
                    </div>
                    <div class="field-grid">
                        ${this._renderDateField(src.name, o, 'date', '📅', 'Date *', series)}
                        ${this._renderTextField(src.name, o, 'amount', '💶', 'Amt', series)}
                        ${this._renderDateField(src.name, o, 'expiryDate', '⌛', 'Exp', series)}
                        ${this._renderDateField(src.name, o, 'dueDate', '⏰', 'Due', series)}
                        ${this._renderTextField(src.name, o, 'what', '📝', 'What *', series)}
                        ${this._renderPartyField(src.name, o, 'who', '🙋', 'Who *', this._knownParties, series)}
                        ${this._renderPartyField(src.name, o, 'toWhom', '📨', 'To', this._knownParties, series)}
                        ${this._renderImportanceField(src.name, o, series)}
                        ${this._renderTextField(src.name, o, 'ids', '🔢', 'IDs', series)}
                        ${this._renderTextField(src.name, o, 'additional', '➕', 'Extra', series)}
                        ${this._renderTagsField(src.name, o, series)}
                    </div>
                    <div class="dest-preview" title="Where this document will be filed">📄 ${destination}</div>
                </div>

                <div class="actions">
                    ${slots.actionsSlot ? slots.actionsSlot : html`
                    <div class="actions-left">
                        <tc-button variant="danger"
                                   @click=${() => this._moveToTrash(src)}
                                   ?disabled=${this._processing}
                                   title="Move document to trash">
                            🗑️ Trash
                        </tc-button>
                        ${!this._isMobileContext ? html`
                            <div class="legal-links">
                                <a href="/privacy.html" target="_blank" title="Privacy Policy">Privacy</a>
                                <a href="/impressum.html" target="_blank" title="Impressum">Impressum</a>
                            </div>
                        ` : nothing}
                    </div>

                    <div class="actions-center">
                        ${this._viewMode === 'split' && totalSources > 1 ? html`
                            <div class="doc-nav-squeeze" title="Previous / Next Document">
                                <tc-button variant="icon" class="micro-btn"
                                           @click=${() => this._goToPrevDocument()}
                                           ?disabled=${currentDocIdx <= 0} title="Previous document">◀</tc-button>
                                <span class="doc-nav-count">${currentDocIdx + 1}/${totalSources}</span>
                                <tc-button variant="icon" class="micro-btn"
                                           @click=${() => this._goToNextDocument()}
                                           ?disabled=${currentDocIdx >= totalSources - 1} title="Next document">▶</tc-button>
                            </div>
                        ` : nothing}
                        ${!isReady ? html`
                            <span class="file-hint-missing" title="${fileReason}" style="font-size:0.72em; color:#f59e0b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:130px;">
                                ⚠ Needs: ${missing.join(', ')}
                            </span>
                        ` : nothing}
                    </div>

                    <div class="actions-right">
                        <tc-button variant="secondary"
                                   title=${!this._brainModelId ? 'Pick a Brain model in Settings to use Brain Autofill' : 'Auto-fill document fields via Brain'}
                                   @click=${e => { e.stopPropagation(); this._stageOne(src); }}
                                   ?disabled=${this._processing || this._brainBusy || !this._brainModelId}>
                            ${this._brainBusy ? '🧠 ...' : '🧠 Brain it'}
                        </tc-button>
                        <tc-button variant="${isReady ? 'primary' : 'secondary'}"
                                   title=${fileReason}
                                   @click=${() => this._fileAway(src)}
                                   ?disabled=${this._processing || !isReady || !!conflict}>
                            ${this._processing ? '⏳ Filing...' : (conflict ? '🚫 Conflict' : (!isReady ? 'File it' : (o.filed ? '✓ Refile' : '✓ File it')))}
                        </tc-button>
                    </div>
                    `}
                </div>
            </div>
        `;
    }

    /* ─────────── series history ─────────── */

    /** Best previously-filed series for this document, memoised per render key. */

    _recordDraftSeries(o, sourceName = '') {
        if (!o) return;
        const key = seriesKey(o);
        if (key.replace(/\|/g, '') === '') return;
        const draft = { ...o, key, sourceName, ts: Date.now(), _isDraft: true };
        const filtered = (this._draftSeries || []).filter(d => d.key !== key);
        this._draftSeries = [draft, ...filtered].slice(0, 5);
    }

    async _saveDraftSeriesByLabel(label) {
        const clean = String(label || '').replace(/^📝\s*Draft:\s*/i, '').trim();
        const draft = (this._draftSeries || []).find(d => seriesLabel(d).trim() === clean);
        if (!draft) return;
        this._seriesHistory = await recordSeries(draft, draft.sourceName || '');
        this._draftSeries = (this._draftSeries || []).filter(d => d.key !== draft.key);
        this._suggestCache?.clear();
        await this._saveDocOrganizerJson();
        this._status = `Saved series: ${seriesLabel(draft)}`;
        this.requestUpdate();
    }

    _applySeriesByLabel(srcName, label) {
        const isDraft = String(label || '').startsWith('📝 Draft:');
        const clean = String(label || '').replace(/^📝\s*Draft:\s*/i, '').trim();
        const entry = isDraft
            ? (this._draftSeries || []).find(e => seriesLabel(e).trim() === clean)
            : (this._seriesHistory.find(e => seriesLabel(e).trim() === clean) || (this._draftSeries || []).find(e => seriesLabel(e).trim() === clean));
        if (entry) {
            this._applySeries(srcName, entry.key, { entryObj: entry });
            this._seriesSearchTerm = '';
            this.requestUpdate();
        }
    }

    _hasAppliedSeries(srcName) {
        return Boolean(this._preSeriesState?.[srcName] && this._seriesChangedFields?.[srcName]?.size);
    }

    _revertSeries(srcName) {
        if (this._preSeriesState?.[srcName]) {
            this._updateOrganize(srcName, this._preSeriesState[srcName]);
            delete this._preSeriesState[srcName];
            if (this._seriesChangedFields) delete this._seriesChangedFields[srcName];
            this.requestUpdate();
        }
    }

    _revertSeriesField(srcName, field) {
        const pre = this._preSeriesState?.[srcName];
        if (!pre) return;
        const prevVal = pre[field] !== undefined ? pre[field] : '';
        this._updateOrganize(srcName, {[field]: prevVal});
        const changed = this._seriesChangedFields?.[srcName];
        if (changed) {
            changed.delete(field);
            if (changed.size === 0) {
                delete this._preSeriesState[srcName];
                delete this._seriesChangedFields[srcName];
            }
        }
        this._status = `Reverted ${field}`;
        this.requestUpdate();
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
        const entry = opts.entryObj || this._seriesHistory.find(e => e.key === key) || (this._draftSeries || []).find(e => e.key === key);
        if (!entry) { this._status = 'Pick a series to load'; return; }
        const current = this._organize[srcName] || {};
        const patch = seriesPatch(entry, current, opts);
        if (!Object.keys(patch).length) {
            this._status = `Already identical to ${seriesLabel(entry)}`;
            return;
        }
        if (!opts.only) {
            this._preSeriesState ??= {};
            this._seriesChangedFields ??= {};
            if (!this._preSeriesState[srcName]) {
                this._preSeriesState[srcName] = {...current};
            }
            const nextChanged = new Set(this._seriesChangedFields[srcName] || []);
            for (const k of Object.keys(patch)) {
                if ((this._preSeriesState[srcName][k] || '') !== (patch[k] || '')) {
                    nextChanged.add(k);
                }
            }
            this._seriesChangedFields[srcName] = nextChanged;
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
        await this._saveDocOrganizerJson();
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
        this.requestUpdate();
    }

    async _forgetSeriesByLabel(label) {
        if (!label) return;
        if (String(label).startsWith('📝 Draft:')) {
            const clean = String(label).replace(/^📝\s*Draft:\s*/i, '').trim();
            this._draftSeries = (this._draftSeries || []).filter(d => seriesLabel(d).trim() !== clean);
            this._status = 'Draft removed';
            this.requestUpdate();
            return;
        }
        const entry = this._seriesHistory.find(e => seriesLabel(e).trim() === String(label).trim());
        if (entry && entry.key) {
            await this._forgetSeries(entry.key);
        }
    }

    _deleteKnownParty(_field, name) {
        this._knownParties = (this._knownParties || []).filter(x => x !== name);
        this._scheduleSaveDocOrganizerJson();
        this.requestUpdate();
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

    _getFilteredSeries(term) {
        if (!term) return this._seriesHistory;
        const fuzzy = this._fuzzysort.go(term, this._seriesHistory, {
            key: e => seriesLabel(e),
            threshold: -10000,
        });
        if (fuzzy.length > 0) return fuzzy.map(r => r.obj);
        const low = term.toLowerCase();
        return this._seriesHistory.filter(e => seriesLabel(e).toLowerCase().includes(low));
    }

    _renderSeriesRow(src, o) {
        let allSeriesOptions;
        if (
            this._seriesOptionsCache
            && this._seriesOptionsCache.history === this._seriesHistory
            && this._seriesOptionsCache.drafts === this._draftSeries
        ) {
            allSeriesOptions = this._seriesOptionsCache.options;
        } else {
            const history = this._getFilteredSeries();
            const historyLabels = history.map(e => seriesLabel(e));
            const draftLabels = (this._draftSeries || []).map(d => `📝 Draft: ${seriesLabel(d)}`);
            allSeriesOptions = [...draftLabels, ...historyLabels];
            this._seriesOptionsCache = {
                history: this._seriesHistory,
                drafts: this._draftSeries,
                options: allSeriesOptions,
            };
        }
        const currentSeries = this._activeSeries(src, o);
        const currentSeriesLabel = currentSeries ? seriesLabel(currentSeries) : '';
        const shouldSave = Boolean(this._autoSaveSeries?.[src.name]);

        return html`
            <div class="series-row single-line" @click=${e => e.stopPropagation()}>
                <span class="series-title" title="Document series history" style="white-space:nowrap; font-size:0.8em; font-weight:700; flex:0 0 68px; width:68px; max-width:68px; overflow:hidden; text-overflow:ellipsis; color:#555;">🔁 Series</span>
                <div style="flex:1; min-width:0;">
                    ${this._renderFolderCombo({
                        id: `series-picker-${src.name}`,
                        label: 'Series',
                        currentValue: currentSeriesLabel,
                        options: allSeriesOptions,
                        placeholder: 'Pick or search past series...',
                        onUpdate: (val) => {
                            if (val && val.trim()) {
                                this._applySeriesByLabel(src.name, val.trim());
                            }
                        },
                        onDelete: (val) => {
                            this._forgetSeriesByLabel(val);
                        },
                        onSave: (val) => {
                            this._saveDraftSeriesByLabel(val);
                        },
                        canSave: (val) => String(val).startsWith('📝 Draft:')
                    })}
                </div>
                ${currentSeries ? html`
                    <button type="button" class="micro-btn"
                            style="padding:2px 6px; font-size:0.75em; color:var(--danger, #ef4444); border-color:#ef4444; background:transparent;"
                            title="Delete this series (${seriesLabel(currentSeries)}) from history"
                            @click=${() => this._forgetSeries(currentSeries.key)}>
                        🗑️
                    </button>
                ` : nothing}
                <label style="display:inline-flex; align-items:center; gap:4px; font-size:0.76em; color:var(--text-muted); cursor:pointer; user-select:none; white-space:nowrap;"
                       title="Remember this form pattern when filing">
                    <input type="checkbox"
                           .checked=${shouldSave}
                           @change=${e => {
                               this._autoSaveSeries = {...this._autoSaveSeries, [src.name]: e.target.checked};
                           }}>
                    <span>✓ Save</span>
                </label>
                ${this._hasAppliedSeries(src.name) ? html`
                    <button type="button" class="micro-btn" style="padding:2px 6px; font-size:0.75em;"
                            title="Revert prefill" @click=${() => this._revertSeries(src.name)}>↺ Revert</button>
                ` : nothing}
            </div>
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
        const cat = o?.category || '';
        const sub = o?.subCategory || '';
        const k = `${cat}/${sub}`;
        if (this._subSubCategories[k]?.length) return this._subSubCategories[k];
        if (cat) {
            const matchedCat = matchCategory(cat, this._categories);
            if (matchedCat && matchedCat !== cat) {
                const mk = `${matchedCat}/${sub}`;
                if (this._subSubCategories[mk]?.length) return this._subSubCategories[mk];
            }
        }
        return this._subSubCategories[k] || [];
    }

    _promptThirdLevel(srcName, o) {
        const next = window.prompt('3rd folder name (leave empty for none):', o?.thirdLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {thirdLevel: next.trim(), fourthLevel: ''});
        }
    }
    
    _fourthLevelsFor(o) {
        const cat = o?.category || '';
        const sub = o?.subCategory || '';
        const third = o?.thirdLevel || '';
        const k = `${cat}/${sub}/${third}`;
        if (this._fourthSubCategories[k]?.length) return this._fourthSubCategories[k];
        if (cat) {
            const matchedCat = matchCategory(cat, this._categories);
            if (matchedCat && matchedCat !== cat) {
                const mk = `${matchedCat}/${sub}/${third}`;
                if (this._fourthSubCategories[mk]?.length) return this._fourthSubCategories[mk];
            }
        }
        return this._fourthSubCategories[k] || [];
    }

    /**
     * Render a smart combobox component (<tc-combo>):
     * - Single 32px high element with integrated toggle button.
     * - Allows choosing existing folders or typing new ones.
     * - Displays [new] badge when value is a newly created folder.
     * - Auto-matches number prefix (e.g. "1" -> "01_Finanzamt_Tax") for Category level.
     */
    _renderFolderCombo({id, label, currentValue, options, onUpdate, onDelete = null, onSave = null, canSave = null, placeholder = ''}) {
        const isCat = label === 'Category' || label === 'Category folder' || label === 'Cat' || String(label).toLowerCase().startsWith('cat');
        return html`
            <tc-combo
                id="${id}"
                .value=${live(currentValue || '')}
                .options=${options || []}
                .placeholder="${placeholder}"
                .onDelete=${onDelete}
                .onSave=${onSave}
                .canSave=${canSave}
                ?isCategory=${isCat}
                @input=${(e) => {
                    const val = e.detail?.value !== undefined ? e.detail.value : (e.target?.value || '');
                    if (val) onUpdate(val);
                }}
                @change=${(e) => {
                    const val = e.detail?.value !== undefined ? e.detail.value : (e.target?.value || '');
                    onUpdate(val);
                }}>
            </tc-combo>
        `;
    }

    _promptFourthLevel(srcName, o) {
        const next = window.prompt('4th folder name (leave empty for none):', o?.fourthLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {fourthLevel: next.trim()});
        }
    }

    _renderBrainSuggestion(srcName, field) {
        const val = this._brainSuggestions?.[srcName]?.[field];
        if (val === undefined || val === '') return nothing;
        return html`
            <div class="brain-suggest-row" @click=${e => { e.preventDefault(); e.stopPropagation(); }}>
                <span class="brain-suggest-val" title="Brain suggestion: ${val}">🧠 ${val}</span>
                <button type="button" class="brain-suggest-btn approve"
                        title="Approve &amp; apply '${val}'"
                        @click=${(e) => { e.preventDefault(); e.stopPropagation(); this._approveBrainField(srcName, field); }}>✓</button>
                <button type="button" class="brain-suggest-btn reject"
                        title="Dismiss suggestion"
                        @click=${(e) => { e.preventDefault(); e.stopPropagation(); this._rejectBrainField(srcName, field); }}>✕</button>
            </div>`;
    }

    /** Per-field revert (↶) after applying a series to this document. */
    _renderPull(srcName, field, _series) {
        if (!this._seriesChangedFields?.[srcName]?.has(field)) return nothing;
        const pre = this._preSeriesState?.[srcName];
        if (!pre) return nothing;
        const prevVal = pre[field] || '(empty)';
        return html`
            <tc-button variant="icon" class="revert-btn"
                       title="Revert ${field} to: ${prevVal}"
                       @click=${() => this._revertSeriesField(srcName, field)}>↶</tc-button>`;
    }

    _renderTextField(srcName, o, field, emoji, label, series) {
        return html`
            <label class="field">
                ${fieldLabel(emoji, label)}
                <div class="field-row">
                    <input type="text"
                           autocomplete="off"
                           autocorrect="off"
                           autocapitalize="off"
                           spellcheck="false"
                           .value=${live(o[field] || '')}
                           @input=${e => this._updateOrganize(srcName, {[field]: e.target.value})}
                           @change=${e => this._updateOrganize(srcName, {[field]: e.target.value})}>
                    ${this._renderPull(srcName, field, series)}
                </div>
                ${this._renderBrainSuggestion(srcName, field)}
            </label>`;
    }

    _renderPartyField(srcName, o, field, emoji, label, options, series) {
        return html`
            <label class="field">
                ${fieldLabel(emoji, label)}
                <div class="field-row">
                    <tc-combo
                        id="party-${field}-${srcName}"
                        .value=${live(o[field] || '')}
                        .options=${options || []}
                        .onDelete=${(name) => this._deleteKnownParty(field, name)}
                        placeholder="Select or type ${label}"
                        @input=${(e) => {
                            const val = e.detail?.value !== undefined ? e.detail.value : (e.target?.value || '');
                            if (val) this._updateOrganize(srcName, {[field]: val});
                        }}
                        @change=${(e) => {
                            const val = e.detail?.value !== undefined ? e.detail.value : (e.target?.value || '');
                            this._updateOrganize(srcName, {[field]: val});
                            if (val && val.trim()) {
                                this._addKnownParty(field, val);
                            }
                        }}>
                    </tc-combo>
                    ${this._renderPull(srcName, field, series)}
                </div>
                ${this._renderBrainSuggestion(srcName, field)}
            </label>`;
    }

    _renderImportanceField(srcName, o, series) {
        const val = o.importance || 'normal';
        return html`
            <label class="field">
                ${fieldLabel('⭐', 'Imp')}
                <div class="field-row">
                    <select class="field-select"
                            style="height:32px; flex:1; min-width:0; background:var(--input-bg, #fff); color:var(--input-color, #222); border:1px solid var(--input-border, #ccc); border-radius:4px; padding:0 6px; font-size:0.86em; font-family:inherit;"
                            @change=${e => this._updateOrganize(srcName, {importance: e.target.value})}>
                        <option value="ultimate" .selected=${val === 'ultimate'}>⭐ Ultimate (Signed / Legal)</option>
                        <option value="high" .selected=${val === 'high'}>⚡ High (Contracts / Taxes)</option>
                        <option value="normal" .selected=${val === 'normal' || !val}>📄 Normal (Bills / Invoices)</option>
                        <option value="low" .selected=${val === 'low'}>📋 Low (Receipts / Info)</option>
                    </select>
                    ${this._renderPull(srcName, 'importance', series)}
                </div>
            </label>`;
    }

    _addDocTag(srcName, rawTag) {
        const clean = normalizeTag(rawTag);
        if (!clean) return;
        const curOrg = srcName === '__archive_rework__' ? (this._archiveForm || {}) : (this._organize[srcName] || {});
        const curTags = normalizeTagList(curOrg.tags);
        if (!curTags.some(t => t.toLowerCase() === clean.toLowerCase())) {
            this._updateOrganize(srcName, {tags: [...curTags, clean]});
        }
        this._addKnownTag(clean);
    }

    _removeDocTag(srcName, tagToRemove) {
        const low = normalizeTag(tagToRemove).toLowerCase();
        const curOrg = srcName === '__archive_rework__' ? (this._archiveForm || {}) : (this._organize[srcName] || {});
        const nextTags = normalizeTagList(curOrg.tags).filter(t => t.toLowerCase() !== low);
        this._updateOrganize(srcName, {tags: nextTags});
    }

    _renderTagsField(srcName, o, series) {
        const docTags = normalizeTagList(o.tags);
        const docTagSet = new Set(docTags.map(t => t.toLowerCase()));
        const available = (this._knownTags || []).filter(t => !docTagSet.has(t.toLowerCase()));
        return html`
            <div class="field tags-field">
                ${fieldLabel('🏷️', 'Tags')}
                <div class="tags-field-body">
                    <div class="field-row">
                        <tc-combo
                            id="tags-${srcName}"
                            .value=${live('')}
                            .options=${available}
                            .onDelete=${(t) => this._deleteKnownTag(t)}
                            placeholder="Add tag (fuzzy search or type new)..."
                            @change=${(e) => {
                                const val = e.detail?.value !== undefined ? e.detail.value : (e.target?.value || '');
                                if (val && val.trim()) {
                                    this._addDocTag(srcName, val);
                                }
                                if (e.target) e.target.value = '';
                            }}>
                        </tc-combo>
                        ${this._renderPull(srcName, 'tags', series)}
                    </div>
                    ${docTags.length ? html`
                        <div class="tag-chips">
                            ${docTags.map(tag => html`
                                <span class="tag-chip">
                                    #${tag}
                                    <button type="button" class="tag-chip-rm"
                                            title="Remove #${tag}"
                                            @click=${(e) => { e.preventDefault(); e.stopPropagation(); this._removeDocTag(srcName, tag); }}>&times;</button>
                                </span>
                            `)}
                        </div>
                    ` : nothing}
                </div>
            </div>`;
    }

    async _copyOcrText(text) {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            this._status = '📋 Copied OCR text to clipboard';
        } catch (e) {
            this._status = `Failed to copy: ${e.message}`;
        }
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
            <div class="brain-logs-backdrop"
                 @click=${(e) => { if (e.target === e.currentTarget) this._brainLogOpen = false; }}>
                <div class="brain-logs" @click=${(e) => e.stopPropagation()}>
                    <div class="brain-logs-header">
                        <h3>🧠 Brain Activity Log</h3>
                        <div class="brain-logs-actions">
                            <button class="top-pill" @click=${() => { this._brainLog = []; this._brainLogOpen = false; }} title="Clear logs">🗑 Clear</button>
                            <button class="top-pill primary" @click=${() => { this._brainLogOpen = false; }} title="Close log console">✕ Close</button>
                        </div>
                    </div>
                    ${this._brainLog.map((log, i) => html`
                        <div class="brain-log-item">
                            <div class="log-header">Extraction #${this._brainLog.length - i}</div>
                            <div class="log-grid">
                                <div class="log-column">
                                    <div class="log-label">Interface Prompt</div>
                                    <pre class="log-content prompt">${log.prompt}</pre>
                                </div>
                                <div class="log-column">
                                    <div class="log-label">Bot Reply ${log.isJson ? html`<span class="valid-tag">✓ VALID JSON</span>` : html`<span class="invalid-tag">⚠ RAW TEXT</span>`}</div>
                                    <pre class="log-content reply">${log.reply}</pre>
                                </div>
                            </div>
                        </div>
                    `)}
                </div>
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
        if (isPdf(f.source || f.name) || f.type === 'pdf') {
            return html`
                <div class="editor-dialog" @click=${e => { if (e.target === e.currentTarget) this._closeEditor(); }}>
                    <div class="editor-shell" @click=${e => e.stopPropagation()} style="padding:0; overflow:hidden;">
                        <tc-pdf-adjust
                            .file=${f.file}
                            .pageNum=${f.pageNum || 1}
                            .embedded=${true}
                            @pdf-adjust-save=${e => this._onPdfAdjustSave(e)}
                            @pdf-adjust-close=${() => this._closeEditor()}>
                        </tc-pdf-adjust>
                    </div>
                </div>
            `;
        }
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
                            ${(!isDoc(f.name) && f.thumbUrl) ? html`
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
                        <input type="text"
                            class="date-input ${!date ? 'empty' : isIsoDate(date) ? 'ok' : 'bad'}"
                            title="${!date ? 'No date' : isIsoDate(date) ? 'Valid YYYY-MM-DD' : 'Not a real date — normalizes on change'}"
                            .value=${live(date)}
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
                    ${this._renderFolderCombo({
                        id: `editor-cat-${groupKey}`,
                        label: 'Category',
                        currentValue: category,
                        options: this._categories,
                        placeholder: 'Select or type (e.g. 1)',
                        onUpdate: (val) => {
                            let finalVal = '';
                            if (val && val.trim()) {
                                const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                const matched = matchCategory(clean, this._categories);
                                finalVal = matched || clean;
                                this._registerFolderInTree(finalVal);
                            }
                            update({category: finalVal, subCategory: '', thirdLevel: '', fourthLevel: ''});
                        }
                    })}
                </label>
                <label class="row-field">
                    ${fieldLabel('📂', 'Subcategory')}
                    ${this._renderFolderCombo({
                        id: `editor-sub-${groupKey}`,
                        label: 'Subcategory',
                        currentValue: o?.subCategory || '',
                        options: this._subCategoriesFor(category),
                        placeholder: 'Select or type subcategory',
                        onUpdate: (val) => {
                            let finalVal = '';
                            const subs = this._subCategoriesFor(category);
                            if (val && val.trim()) {
                                const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                const matched = matchFolder(clean, subs);
                                finalVal = matched || clean;
                                if (category) this._registerFolderInTree(category, finalVal);
                            }
                            update({subCategory: finalVal, thirdLevel: '', fourthLevel: ''});
                        }
                    })}
                </label>
                <label class="row-field">
                    ${fieldLabel('🗂', '3rd Folder')}
                    ${this._renderFolderCombo({
                        id: `editor-third-${groupKey}`,
                        label: '3rd Folder',
                        currentValue: o?.thirdLevel || '',
                        options: this._thirdLevelsFor({category, subCategory: o?.subCategory}) || [],
                        placeholder: 'Select or type 3rd folder',
                        onUpdate: (val) => {
                            let finalVal = '';
                            const thirds = this._thirdLevelsFor({category, subCategory: o?.subCategory}) || [];
                            if (val && val.trim()) {
                                const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                const matched = matchFolder(clean, thirds);
                                finalVal = matched || clean;
                                if (category && o?.subCategory) this._registerFolderInTree(category, o?.subCategory, finalVal);
                            }
                            update({thirdLevel: finalVal, fourthLevel: ''});
                        }
                    })}
                </label>
                ${o?.thirdLevel ? html`
                <label class="row-field">
                    ${fieldLabel('📁', '4th Folder')}
                    ${this._renderFolderCombo({
                        id: `editor-fourth-${groupKey}`,
                        label: '4th Folder',
                        currentValue: o?.fourthLevel || '',
                        options: this._fourthLevelsFor({category, subCategory: o?.subCategory, thirdLevel: o?.thirdLevel}) || [],
                        placeholder: 'Select or type 4th folder',
                        onUpdate: (val) => {
                            let finalVal = '';
                            const fourths = this._fourthLevelsFor({category, subCategory: o?.subCategory, thirdLevel: o?.thirdLevel}) || [];
                            if (val && val.trim()) {
                                const clean = val.trim().replace(/[<>:"|?*\\/]/g, '');
                                const matched = matchFolder(clean, fourths);
                                finalVal = matched || clean;
                                if (category && o?.subCategory && o?.thirdLevel) this._registerFolderInTree(category, o?.subCategory, o?.thirdLevel, finalVal);
                            }
                            update({fourthLevel: finalVal});
                        }
                    })}
                </label>
                ` : nothing}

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
