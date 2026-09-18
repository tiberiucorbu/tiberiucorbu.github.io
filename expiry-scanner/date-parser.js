/**
 * Extract expiry dates from OCR text.
 * Supports multiple date formats and languages (EN, DE, FR).
 */

const MONTHS = {
    // English
    JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
    JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
    JANUARY: 0, FEBRUARY: 1, MARCH: 2, APRIL: 3, JUNE: 5,
    JULY: 6, AUGUST: 7, SEPTEMBER: 8, OCTOBER: 9, NOVEMBER: 10, DECEMBER: 11,
    // German
    MRZ: 2, MAI: 4, OKT: 9, DEZ: 11,
    JANUAR: 0, FEBRUAR: 1, MARZ: 2, MÄRZ: 2, JUNI: 5, JULI: 6,
    OKTOBER: 9, DEZEMBER: 11,
    // French
    JANV: 0, FEVR: 1, FEV: 1, FÉVR: 1, FÉV: 1, MARS: 2, AVR: 3, AVRI: 3,
    JUIL: 6, AOUT: 7, AOÛT: 7, SEPT: 8, NOVE: 10, DÉCE: 11, DÉC: 11,
};

const KEYWORDS_RE = /(?:EXP(?:IR[YE]S?)?|VALID\s*(?:UNTIL|THRU|TO)|USE\s*BY|BEST\s*BEFORE|BB|G[UÜ]LTIG\s*BIS|DATE\s*D'?EXPIRATION|SCADENZA|VERFALLSDATUM|ABLAUFDATUM|MHD|F[AÄ]LLIG(?:KEIT(?:STAG)?)?|DUE\s*DATE|MAHNUNG|ZAHLBAR\s*BIS|DEADLINE|TERMIN|END\s*DATE|LIMIT|RENEWAL|PERIOD\s*TO|DURATION|A\s*ECHEANCE|VENCIMIENTO|VALABLE|UNTIL|UP\s*TO)\b/gi;

const MONTH_NAMES = Object.keys(MONTHS).join('|');

function expandYear(yy) {
    return yy >= 0 && yy <= 50 ? 2000 + yy : 1900 + yy;
}

// Date pattern matchers — each returns {day, month, year} or null
const PATTERNS = [
    // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY (4-digit year)
    {
        re: /\b(\d{1,2})[\/.\-\s](\d{1,2})[\/.\-\s](\d{4})\b/g,
        parse: (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3], format: 'DD/MM/YYYY', ambiguous: true}),
    },
    // DD.MMYYYY (missing second dot, common in OCR noise)
    {
        re: /\b(\d{1,2})[\/.\-](\d{2})(20[2-3]\d)\b/g,
        parse: (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3], format: 'DD.MMYYYY', ambiguous: true}),
    },
    // DDMM.YYYY (missing first dot)
    {
        re: /\b(\d{2})(\d{2})[\/.\-](20[2-3]\d)\b/g,
        parse: (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3], format: 'DDMM.YYYY', ambiguous: true}),
    },
    // DD/MM/YY or DD.MM.YY or DD-MM-YY (2-digit year)
    {
        re: /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2})\b/g,
        parse: (m) => {
            const year = expandYear(+m[3]);
            return {day: +m[1], month: +m[2] - 1, year, format: 'DD/MM/YY', ambiguous: true};
        },
    },
    // MM.YY or MM/YY (month + 2-digit year, no day — not part of DD.MM.YY)
    {
        re: /(?<!\d[\/.\-])\b(\d{2})[\/.](\d{2})\b(?![\/.\-]\d)/g,
        parse: (m) => {
            const mo = +m[1] - 1;
            if (mo < 0 || mo > 11) return null;
            const year = expandYear(+m[2]);
            if (year < 1950 || year > 2100) return null;
            return {day: 1, month: mo, year, format: 'MM/YY', ambiguous: false, incomplete: true};
        },
        keywordOnly: true,
    },
    // YYYY-MM-DD (ISO)
    {
        re: /\b(\d{4})-(\d{2})-(\d{2})\b/g,
        parse: (m) => ({day: +m[3], month: +m[2] - 1, year: +m[1], format: 'YYYY-MM-DD', ambiguous: false}),
    },
    // DD MMM YYYY or DD-MMM-YYYY
    {
        re: new RegExp(`\\b(\\d{1,2})[\\s\\-]*(${MONTH_NAMES})\\.?[\\s\\-]*(\\d{4})\\b`, 'gi'),
        parse: (m) => {
            const mo = MONTHS[m[2].toUpperCase()];
            return mo !== undefined ? {day: +m[1], month: mo, year: +m[3], format: 'DD MMM YYYY', ambiguous: false} : null;
        },
    },
    // MMM YYYY (month + year only — no day, mark incomplete)
    {
        re: new RegExp(`\\b(${MONTH_NAMES})\\.?[\\s\\-]*(\\d{4})\\b`, 'gi'),
        parse: (m) => {
            const mo = MONTHS[m[1].toUpperCase()];
            if (mo === undefined) return null;
            const year = +m[2];
            return {day: 1, month: mo, year, format: 'MMM YYYY', ambiguous: false, incomplete: true};
        },
    },
    // MM/YYYY or MM.YYYY (month/year only — not when preceded by DD. which means DD.MM.YYYY)
    {
        re: /(?<!\d[\/.\-])\b(\d{2})[\/.](\d{4})\b/g,
        parse: (m) => {
            const mo = +m[1] - 1;
            if (mo < 0 || mo > 11) return null;
            const year = +m[2];
            return {day: 1, month: mo, year, format: 'MM/YYYY', ambiguous: false, incomplete: true};
        },
    },
    // MRZ date: 6-digit YYMMDD (only near keywords)
    {
        re: /\b(\d{2})(\d{2})(\d{2})\b/g,
        parse: (m) => {
            const mo = +m[2] - 1;
            const day = +m[3];
            if (mo < 0 || mo > 11 || day < 1 || day > 31) return null;
            const year = expandYear(+m[1]);
            return {day, month: mo, year, format: 'MRZ YYMMDD', ambiguous: false};
        },
        keywordOnly: true,
    },
];

/**
 * Extract expiry dates from OCR text.
 * @param {string} text  Raw OCR output
 * @returns {{date: Date, confidence: number, format: string, context: string}[]}
 */
export function extractExpiryDates(text) {
    const normalized = text.replace(/\s+/g, ' ');
    const upper = normalized.toUpperCase();

    // Detect European locale from German/French keywords — suppresses MM/DD interpretation
    const EU_LOCALE_RE = /G[UÜ]LTIG|F[AÄ]LLIG|MAHNUNG|STEUER|EINKOMMENS|ZAHLBAR|VERFALLS?|ABLAUF|SCADENZA|EXPIRATION|BEST\s*BEFORE/i;
    const isEuropean = EU_LOCALE_RE.test(upper);

    // Find keyword positions
    const keywordPositions = [];
    let km;
    KEYWORDS_RE.lastIndex = 0;
    while ((km = KEYWORDS_RE.exec(upper)) !== null) {
        keywordPositions.push({start: km.index, end: km.index + km[0].length, keyword: km[0]});
    }

    const results = [];
    const seen = new Set();

    for (const pattern of PATTERNS) {
        let m;
        pattern.re.lastIndex = 0;
        while ((m = pattern.re.exec(normalized)) !== null) {
            const parsed = pattern.parse(m);
            if (!parsed) continue;

            const {day, month, year, format, ambiguous, incomplete} = parsed;
            if (day < 1 || day > 31 || month < 0 || month > 11 || year < 1950 || year > 2100) continue;

            const date = new Date(year, month, day);
            if (isNaN(date.getTime())) continue;

            // Check keyword proximity (wider radius: 150 chars for OCR text with noise)
            const pos = m.index;
            const nearKeyword = keywordPositions.some(kp =>
                Math.abs(pos - kp.end) < 150 || Math.abs(pos - kp.start) < 150
            );

            if (pattern.keywordOnly && !nearKeyword) continue;

            // Context snippet (wider for display)
            const ctxStart = Math.max(0, pos - 40);
            const ctxEnd = Math.min(normalized.length, pos + m[0].length + 40);
            const context = normalized.slice(ctxStart, ctxEnd).trim();

            // Score
            const isFuture = date > new Date();
            let confidence = 0;
            if (nearKeyword) confidence += 50;
            if (isFuture) confidence += 30;
            if (!ambiguous) confidence += 20;
            // Prefer full date (DD/MM/YY) over partial (MM/YY)
            if (format.startsWith('DD')) confidence += 5;
            // Deprioritize incomplete dates (no day component)
            if (incomplete) confidence -= 15;

            const key = `${format}-${date.getTime()}`;
            if (seen.has(key)) continue;
            seen.add(key);

            results.push({date, confidence, format, context, ambiguous, incomplete: !!incomplete, textStart: pos, textEnd: pos + m[0].length});

            // For ambiguous DD/MM vs MM/DD, add swapped interpretation only if not European locale
            if (ambiguous && !isEuropean && day <= 12 && day !== month) {
                const swapped = new Date(year, day - 1, month + 1);
                if (!isNaN(swapped.getTime())) {
                    const swapKey = `${format}-swap-${swapped.getTime()}`;
                    if (!seen.has(swapKey)) {
                        seen.add(swapKey);
                        const swapFuture = swapped > new Date();
                        results.push({
                            date: swapped,
                            confidence: (nearKeyword ? 50 : 0) + (swapFuture ? 30 : 0),
                            format: format + ' (MM/DD)',
                            context,
                            ambiguous: true,
                        });
                    }
                }
            }
        }
    }

    results.sort((a, b) => b.confidence - a.confidence);
    return results;
}

/**
 * Extract a date from a known region of OCR text using a known format.
 * Used by document memory: once we know a document type, we know *where*
 * the date is and *what format* it uses — no need to scan the whole text.
 *
 * @param {string} text        Full OCR text
 * @param {number} relPos      Relative position (0–1) where the date was last seen
 * @param {string} format      Format string from a previous extraction (e.g. 'DD/MM/YYYY')
 * @param {string} [anchor]    Short text snippet near the date for anchoring
 * @returns {{date: Date, confidence: number, format: string, context: string, textStart: number, textEnd: number} | null}
 */
export function extractDateAtPosition(text, relPos, format, anchor) {
    const normalized = text.replace(/\s+/g, ' ');

    // Normalize format to canonical key: DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY all → 'DD/MM/YYYY'
    function canonicalFormat(fmt) {
        let f = fmt.replace(/ \(MM\/DD\)$/, ''); // strip swap suffix
        // Collapse separator variants to slash form
        f = f.replace(/[.\-]/g, '/');
        // Map compact formats
        if (f === 'DDMMYYYY') return 'DDMMYYYY';
        if (f === 'DDMMYY') return 'DDMMYY';
        return f;
    }

    // Format-specific regexes — lenient separators, handles OCR noise
    const FORMAT_REGEXES = {
        'DD/MM/YYYY':  /(\d{1,2})\s*[\/.\-\s]\s*(\d{1,2})\s*[\/.\-\s]\s*(\d{4})/g,
        'DD.MMYYYY':   /(\d{1,2})\s*[\/.\-]\s*(\d{2})\s*(20[2-3]\d)/g,
        'DDMM.YYYY':   /(\d{2})\s*(\d{2})\s*[\/.\-]\s*(20[2-3]\d)/g,
        'DD/MM/YY':    /(\d{1,2})\s*[\/.\-\s]\s*(\d{1,2})\s*[\/.\-\s]\s*(\d{2})(?!\d)/g,
        'DD MM YY':    /(\d{1,2})\s+(\d{1,2})\s+(\d{2})(?!\d)/g,
        'YYYY/MM/DD':  /(\d{4})\s*[\/.\-\s]\s*(\d{1,2})\s*[\/.\-\s]\s*(\d{1,2})/g,
        'MM/YYYY':     /(\d{1,2})\s*[\/.\-\s]\s*(\d{4})/g,
        'MM/YY':       /(\d{1,2})\s*[\/.\-\s]\s*(\d{2})(?!\d)/g,
        'DDMMYYYY':    /(\d{2})(\d{2})(\d{4})/g,
        'DDMMYY':      /(\d{2})(\d{2})(\d{2})(?!\d)/g,
        'MRZ YYMMDD':  /(\d{2})(\d{2})(\d{2})/g,
    };

    const FORMAT_PARSERS = {
        'DD/MM/YYYY':  (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3]}),
        'DD.MMYYYY':   (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3]}),
        'DDMM.YYYY':   (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3]}),
        'DD/MM/YY':    (m) => ({day: +m[1], month: +m[2] - 1, year: expandYear(+m[3])}),
        'DD MM YY':    (m) => ({day: +m[1], month: +m[2] - 1, year: expandYear(+m[3])}),
        'YYYY/MM/DD':  (m) => ({day: +m[3], month: +m[2] - 1, year: +m[1]}),
        'MM/YYYY':     (m) => ({day: 1, month: +m[1] - 1, year: +m[2], incomplete: true}),
        'MM/YY':       (m) => ({day: 1, month: +m[1] - 1, year: expandYear(+m[2]), incomplete: true}),
        'DDMMYYYY':    (m) => ({day: +m[1], month: +m[2] - 1, year: +m[3]}),
        'DDMMYY':      (m) => ({day: +m[1], month: +m[2] - 1, year: expandYear(+m[3])}),
        'MRZ YYMMDD':  (m) => ({day: +m[3], month: +m[2] - 1, year: expandYear(+m[1])}),
    };

    // Named-month formats
    const MONTH_RE = new RegExp(`(\\d{1,2})\\s*[\\s\\-.]\\s*(${MONTH_NAMES})\\s*\\.?\\s*[\\s\\-.]\\s*(\\d{4})`, 'gi');
    const MONTH_ONLY_RE = new RegExp(`(${MONTH_NAMES})\\s*\\.?\\s*[\\s\\-.]\\s*(\\d{4})`, 'gi');

    // Strategy: anchor-first (searches entire document), then fall back to position-based

    let searchStart = 0;
    let searchEnd = normalized.length;
    let anchorFound = false;

    // 1. Try to find anchor text anywhere in the document
    if (anchor && anchor.length > 3) {
        const normLower = normalized.toLowerCase();
        const anchorLower = anchor.toLowerCase().trim();

        let anchorIdx = normLower.indexOf(anchorLower);

        // Fuzzy: try first 20 chars of anchor
        if (anchorIdx < 0 && anchorLower.length > 20) {
            anchorIdx = normLower.indexOf(anchorLower.slice(0, 20));
        }
        // Fuzzy: try individual significant words from anchor (≥3 chars)
        if (anchorIdx < 0) {
            const words = anchorLower.split(/\s+/).filter(w => w.length >= 3);
            for (const w of words) {
                const wIdx = normLower.indexOf(w);
                if (wIdx >= 0) { anchorIdx = wIdx; break; }
            }
        }
        // Fuzzy: try without spaces (OCR merges/splits differently)
        if (anchorIdx < 0) {
            const anchorNoSpace = anchorLower.replace(/\s+/g, '');
            const normNoSpace = normLower.replace(/\s+/g, '');
            const nsIdx = normNoSpace.indexOf(anchorNoSpace.slice(0, Math.min(15, anchorNoSpace.length)));
            if (nsIdx >= 0) {
                anchorIdx = Math.round(nsIdx / normNoSpace.length * normalized.length);
            }
        }

        if (anchorIdx >= 0) {
            anchorFound = true;
            searchStart = Math.max(0, anchorIdx - 200);
            searchEnd = Math.min(normalized.length, anchorIdx + anchor.length + 200);
        }
    }

    // 2. If anchor not found, search entire document but track distance from original position
    if (!anchorFound) {
        searchStart = 0;
        searchEnd = normalized.length;
    }

    const centerChar = Math.round(relPos * normalized.length);
    const region = normalized.slice(searchStart, searchEnd);

    const candidates = [];

    // Helper to score a match based on proximity to relPos
    const getProximityScore = (absPos) => {
        const dist = Math.abs(absPos - centerChar);
        const maxDist = normalized.length || 1;
        return Math.max(0, 30 * (1 - dist / maxDist));
    };

    // Resolve canonical format key
    const canonical = canonicalFormat(format);
    // Also try YYYY-MM-DD → YYYY/MM/DD mapping
    const key = canonical === 'YYYY/MM/DD' ? 'YYYY/MM/DD' : canonical;
    const re = FORMAT_REGEXES[key];
    const parser = FORMAT_PARSERS[key];

    if (re && parser) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(region)) !== null) {
            const parsed = parser(m);
            if (!parsed) continue;
            const {day, month, year, incomplete} = parsed;
            if (month < 0 || month > 11 || day < 1 || day > 31 || year < 1950 || year > 2100) continue;
            const date = new Date(year, month, day);
            if (isNaN(date.getTime())) continue;
            const absPos = searchStart + m.index;
            const score = (anchorFound ? 60 : 40) + getProximityScore(absPos);
            candidates.push({
                date, confidence: score, format: canonical,
                absPos,
                m0: m[0],
                incomplete: !!incomplete,
            });
        }
    }

    // Try DD MMM YYYY (named months)
    if (canonical === 'DD MMM YYYY' || canonical === 'MMM YYYY') {
        const namedRe = canonical === 'MMM YYYY' ? MONTH_ONLY_RE : MONTH_RE;
        namedRe.lastIndex = 0;
        let m;
        while ((m = namedRe.exec(region)) !== null) {
            const mo = MONTHS[(canonical === 'MMM YYYY' ? m[1] : m[2]).toUpperCase()];
            if (mo === undefined) continue;
            const year = +(canonical === 'MMM YYYY' ? m[2] : m[3]);
            const day = canonical === 'MMM YYYY' ? 1 : +m[1];
            const date = new Date(year, mo, day);
            if (isNaN(date.getTime())) continue;
            const absPos = searchStart + m.index;
            const score = (anchorFound ? 60 : 40) + getProximityScore(absPos);
            candidates.push({
                date, confidence: score, format: canonical,
                absPos,
                m0: m[0],
                incomplete: canonical === 'MMM YYYY',
            });
        }
    }

    // Fallback: try all numeric formats in the region if specific format didn't match
    for (const [fmtKey, fmtRe] of Object.entries(FORMAT_REGEXES)) {
        if (fmtKey === key) continue; // already tried
        const fmtParser = FORMAT_PARSERS[fmtKey];
        if (!fmtParser) continue;
        fmtRe.lastIndex = 0;
        let m;
        while ((m = fmtRe.exec(region)) !== null) {
            const parsed = fmtParser(m);
            if (!parsed) continue;
            const {day, month, year, incomplete} = parsed;
            if (month < 0 || month > 11 || day < 1 || day > 31 || year < 1950 || year > 2100) continue;
            const date = new Date(year, month, day);
            if (isNaN(date.getTime())) continue;
            const absPos = searchStart + m.index;
            const score = (anchorFound ? 40 : 20) + getProximityScore(absPos);
            candidates.push({
                date, confidence: score, format: fmtKey,
                absPos,
                m0: m[0],
                incomplete: !!incomplete,
            });
        }
    }

    if (candidates.length > 0) {
        candidates.sort((a, b) => b.confidence - a.confidence);
        const best = candidates[0];
        const ctxStart = Math.max(0, best.absPos - 30);
        const ctxEnd = Math.min(normalized.length, best.absPos + best.m0.length + 30);
        return {
            date: best.date,
            confidence: best.confidence,
            format: best.format,
            context: normalized.slice(ctxStart, ctxEnd).trim(),
            incomplete: best.incomplete,
            textStart: best.absPos,
            textEnd: best.absPos + best.m0.length,
        };
    }

    return null;
}
