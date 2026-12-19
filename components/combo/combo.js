import {LitElement, html, css, nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {Fuzzysort} from '/components/fuzzysearch/fuzzysearch.js';

/** Match a "NN_…" prefix or leading number; returns the digits string, or null if not prefixed. */
export function categoryPrefix(name) {
    const m = String(name).match(/^0*(\d+)(?:[_.\s-]|$)/);
    return m ? m[1] : null;
}

/** Match user input against existing categories:
 * - If input is just a number (e.g. "1", "01", "1_"), matches category with that number prefix.
 * - Exact match or case-insensitive match.
 * - Substring match.
 * Returns the matched category name, or null if no match found.
 */
export function matchCategory(rawInput, categories = []) {
    if (!rawInput || typeof rawInput !== 'string') return null;
    const str = rawInput.trim();
    if (!str) return null;

    // 1. Check if input is just a number (e.g. "1", "01", " 1 ", "1_", "01_") or starts with digits
    const justNumberMatch = str.match(/^0*(\d+)[_.\s-]*$/);
    if (justNumberMatch) {
        const num = parseInt(justNumberMatch[1], 10);
        const found = categories.find(c => {
            const pfx = categoryPrefix(c);
            return pfx !== null && parseInt(pfx, 10) === num;
        });
        if (found) return found;
    }

    // 2. Exact match (case sensitive)
    const exact = categories.find(c => c === str);
    if (exact) return exact;

    // 3. Case-insensitive exact match
    const lower = str.toLowerCase();
    const caseMatch = categories.find(c => c.toLowerCase() === lower);
    if (caseMatch) return caseMatch;

    // 4. Number prefix with title, e.g. "1 finance" or "01_finance"
    const numTitleMatch = str.match(/^0*(\d+)[_.\s-]+(.+)$/);
    if (numTitleMatch) {
        const num = parseInt(numTitleMatch[1], 10);
        const foundByNum = categories.find(c => {
            const pfx = categoryPrefix(c);
            return pfx !== null && parseInt(pfx, 10) === num;
        });
        if (foundByNum) return foundByNum;
    }

    // 5. Substring match
    const subMatch = categories.find(c => {
        const cLower = c.toLowerCase();
        return cLower.includes(lower) || lower.includes(cLower);
    });
    if (subMatch) return subMatch;

    return null;
}

/** Match user input against an existing list of folder names:
 * - Exact or case-insensitive match.
 * - Unique substring match.
 * Returns the matched folder name, or null if no match found.
 */
export function matchFolder(rawInput, existingList = []) {
    if (!rawInput || typeof rawInput !== 'string') return null;
    const str = rawInput.trim();
    if (!str) return null;

    const exact = existingList.find(item => item === str);
    if (exact) return exact;

    const lower = str.toLowerCase();
    const caseMatch = existingList.find(item => item.toLowerCase() === lower);
    if (caseMatch) return caseMatch;

    const subMatches = existingList.filter(item => item.toLowerCase().includes(lower));
    if (subMatches.length === 1) return subMatches[0];

    return null;
}

/**
 * Smart Combobox Component (<tc-combo>)
 * - Single 32px high box with integrated text input and toggle arrow.
 * - Shows [new] badge when value is a new/custom folder not in options.
 * - Floating dropdown / mobile dialog allows fuzzy searching, selecting existing folder,
 *   clearing to (None / Root), or creating a new folder ("✨ Create new: ...").
 * - Prefills with current / scanned value, autoselects on open for instant overwriting,
 *   and provides a restore button (↺) if changed to recover original value.
 * - Supports keyboard navigation (Enter commits, Escape closes).
 * - Matches number prefixes (e.g. "1" -> "01_Finance") for categories.
 * - Supports deleting options (onDelete callback).
 */
export class TcCombo extends LitElement {
    static properties = {
        value: { type: String },
        options: { type: Array },
        placeholder: { type: String },
        isCategory: { type: Boolean },
        disabled: { type: Boolean },
        onDelete: { type: Function },
        onSave: { type: Function },
        canSave: { type: Function },
        paneRect: { type: Object },
        _open: { state: true },
        _filter: { state: true },
        _userTyped: { state: true },
        _initialValue: { state: true },
        _viewportHeight: { state: true },
        _viewportOffsetTop: { state: true },
    };

    static styles = css`
        :host {
            display: inline-block;
            position: relative;
            width: 100%;
            min-width: 0;
            font-family: inherit;
            box-sizing: border-box;
            vertical-align: middle;
        }
        .picker-box {
            display: flex;
            align-items: center;
            height: 32px;
            background: var(--input-bg, #fff);
            color: var(--input-color, #222);
            border: 1px solid var(--input-border, #ccc);
            border-radius: 4px;
            box-sizing: border-box;
            transition: border-color 0.15s ease, box-shadow 0.15s ease;
            position: relative;
            cursor: pointer;
        }
        .picker-box:focus-within, .picker-box.open {
            border-color: var(--accent, #00C9A7);
            box-shadow: 0 0 0 1px var(--accent, #00C9A7);
        }
        .picker-box.disabled {
            opacity: 0.6;
            pointer-events: none;
        }
        .picker-input {
            flex: 1;
            min-width: 0;
            height: 30px;
            border: none;
            outline: none;
            background: transparent;
            color: inherit;
            font-size: 1em;
            line-height: 1.1;
            font-family: inherit;
            padding: 0 8px;
            box-sizing: border-box;
            cursor: pointer;
        }
        .picker-badge {
            flex: 0 0 auto;
            font-size: 0.65em;
            font-weight: 700;
            background: rgba(0, 201, 167, 0.18);
            color: var(--accent, #00876f);
            border: 1px solid var(--accent, #00C9A7);
            border-radius: 3px;
            padding: 1px 4px;
            margin-right: 4px;
            pointer-events: none;
            user-select: none;
            line-height: 1.2;
        }
        .picker-toggle {
            flex: 0 0 28px;
            height: 30px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: transparent;
            border: none;
            border-left: 1px solid var(--input-border, #e0e0e0);
            cursor: pointer;
            color: inherit;
            opacity: 0.7;
            padding: 0;
            font-size: 0.8em;
            user-select: none;
            transition: opacity 0.15s, background 0.15s;
        }
        .picker-toggle:hover {
            opacity: 1;
            background: rgba(0, 0, 0, 0.05);
        }

        /* Desktop dropdown */
        @media (min-width: 851px) {
            .modal-header { display: none; }
            .picker-backdrop { display: contents; }
            .picker-dropdown {
                position: absolute;
                top: calc(100% + 2px);
                left: 0;
                min-width: 100%;
                width: max(100%, 260px);
                max-width: min(420px, 90vw);
                max-height: 280px;
                overflow: hidden;
                display: flex;
                flex-direction: column;
                background: #1e1e1e;
                color: #eee;
                border: 1px solid #444;
                border-radius: 6px;
                box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
                z-index: 1000;
                padding: 0;
                font-size: 0.86em;
                box-sizing: border-box;
            }
            .modal-search-box {
                padding: 6px 8px;
                border-bottom: 1px solid #333;
                background: #18181b;
                flex: 0 0 auto;
            }
            .search-input-wrap {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
            }
            .modal-search {
                height: 28px;
                background: #27272a;
                border: 1px solid #444;
                border-radius: 4px;
                color: #fff;
                padding: 0 8px;
                font-size: 0.9em;
                flex: 1 1 auto;
                min-width: 0;
                box-sizing: border-box;
                outline: none;
            }
            .modal-search:focus {
                border-color: var(--accent, #00C9A7);
            }
            .modal-restore-btn {
                flex: 0 0 auto;
                height: 28px;
                padding: 0 8px;
                background: rgba(0, 201, 167, 0.15);
                border: 1px solid var(--accent, #00C9A7);
                border-radius: 4px;
                color: var(--accent, #00C9A7);
                font-size: 0.8em;
                font-weight: 600;
                cursor: pointer;
                white-space: nowrap;
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }
            .modal-restore-btn:hover {
                background: var(--accent, #00C9A7);
                color: #000;
            }
            .picker-list {
                flex: 1 1 auto;
                min-height: 0;
                max-height: 230px;
                overflow-y: auto;
                overscroll-behavior: contain;
                padding: 4px 0;
            }
        }

        /* Mobile full-screen / visual viewport modal */
        @media (max-width: 850px) {
            .picker-backdrop {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                width: 100vw;
                height: 100%;
                height: 100dvh;
                background: rgba(0, 0, 0, 0.75);
                z-index: 10000;
                display: flex;
                flex-direction: column;
                justify-content: flex-start;
                align-items: center;
                padding: 6px;
                box-sizing: border-box;
                overflow: hidden;
            }
            .picker-dropdown {
                width: 100%;
                max-width: 480px;
                max-height: calc(100dvh - 12px);
                display: flex;
                flex-direction: column;
                background: #18181b;
                color: #f8fafc;
                border: 1px solid #444;
                border-radius: 12px;
                box-shadow: 0 10px 40px rgba(0, 0, 0, 0.85);
                overflow: hidden;
                box-sizing: border-box;
            }
            .modal-header {
                flex: 0 0 auto;
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 8px 12px;
                border-bottom: 1px solid #333;
                font-weight: 700;
                font-size: 0.95em;
                color: var(--accent, #00C9A7);
                background: #202024;
            }
            .modal-close-btn {
                background: transparent;
                border: none;
                color: #aaa;
                font-size: 1.2em;
                cursor: pointer;
                padding: 4px 8px;
                border-radius: 4px;
            }
            .modal-close-btn:hover {
                color: #fff;
                background: rgba(255, 255, 255, 0.1);
            }
            .modal-search-box {
                flex: 0 0 auto;
                padding: 8px 10px;
                background: #18181b;
                border-bottom: 1px solid #2e2e32;
            }
            .search-input-wrap {
                display: flex;
                align-items: center;
                gap: 8px;
                width: 100%;
            }
            .modal-search {
                height: 38px;
                background: #27272a;
                border: 1px solid #444;
                border-radius: 6px;
                color: #fff;
                padding: 0 10px;
                font-size: 0.95em;
                flex: 1 1 auto;
                min-width: 0;
                box-sizing: border-box;
                outline: none;
            }
            .modal-search:focus {
                border-color: var(--accent, #00C9A7);
            }
            .modal-restore-btn {
                flex: 0 0 auto;
                height: 38px;
                padding: 0 10px;
                background: rgba(0, 201, 167, 0.15);
                border: 1px solid var(--accent, #00C9A7);
                border-radius: 6px;
                color: var(--accent, #00C9A7);
                font-size: 0.85em;
                font-weight: 600;
                cursor: pointer;
                white-space: nowrap;
                display: inline-flex;
                align-items: center;
                gap: 4px;
            }
            .modal-restore-btn:hover {
                background: var(--accent, #00C9A7);
                color: #000;
            }
            .picker-list {
                flex: 1 1 0%;
                min-height: 0;
                max-height: 100%;
                overflow-y: auto;
                -webkit-overflow-scrolling: touch;
                overscroll-behavior: contain;
                padding: 4px 0;
            }
            .picker-backdrop.pane-docked {
                right: auto;
                bottom: auto;
                padding: 0;
                background: #18181b;
                align-items: stretch;
                border-top: 1px solid var(--accent, #00C9A7);
            }
            .picker-dropdown.pane-docked {
                width: 100%;
                max-width: 100%;
                height: 100%;
                max-height: 100%;
                border-radius: 0;
                border: none;
                box-shadow: none;
            }
            .picker-dropdown.pane-docked .modal-header {
                padding: 4px 10px;
                font-size: 0.85em;
            }
            .picker-dropdown.pane-docked .modal-search-box {
                padding: 4px 8px;
            }
            .picker-dropdown.pane-docked .modal-search {
                height: 32px;
                font-size: 1.02em;
                line-height: 1.1;
            }
            .picker-dropdown.pane-docked .picker-item {
                min-height: 30px;
                padding: 4px 10px;
                font-size: 1.02em;
                line-height: 1.1;
            }
            .modal-new-btn {
                flex: 0 0 auto;
                height: 32px;
                padding: 0 8px;
                background: var(--accent, #00C9A7);
                border: 1px solid var(--accent, #00C9A7);
                border-radius: 6px;
                color: #000;
                font-size: 0.85em;
                font-weight: 700;
                cursor: pointer;
                white-space: nowrap;
                display: inline-flex;
                align-items: center;
                gap: 3px;
            }
            .picker-item {
                min-height: 36px;
                padding: 6px 12px;
                font-size: 1em;
            }
        }

        .picker-item {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 6px 10px;
            cursor: pointer;
            user-select: none;
            color: #f8fafc;
            line-height: 1.15;
            transition: background 0.1s;
        }
        .picker-item:hover, .picker-item.highlighted {
            background: rgba(0, 201, 167, 0.2);
            color: var(--accent, #00C9A7);
        }
        .picker-item.selected {
            font-weight: 600;
            color: #34d399;
            background: rgba(0, 201, 167, 0.12);
        }
        .picker-item.empty-opt {
            color: #cbd5e1;
            font-style: italic;
            border-bottom: 1px solid #333;
        }
        .picker-item.create-new {
            color: var(--accent, #00C9A7);
            font-weight: 600;
            border-top: 1px solid #333;
            background: rgba(0, 201, 167, 0.1);
        }
        .picker-item.create-new:hover {
            background: rgba(0, 201, 167, 0.25);
        }
        .create-tag {
            font-size: 0.72em;
            padding: 1px 5px;
            background: var(--accent, #00C9A7);
            color: #000;
            border-radius: 3px;
            font-weight: 700;
        }
        .item-del-btn {
            background: transparent;
            border: none;
            color: #ef4444;
            opacity: 0.6;
            cursor: pointer;
            padding: 2px 6px;
            font-size: 0.85em;
            border-radius: 4px;
            transition: opacity 0.15s, background 0.15s;
        }
        .item-del-btn:hover {
            opacity: 1;
            background: rgba(239, 68, 68, 0.2);
        }
    `;

    constructor() {
        super();
        this.value = '';
        this.options = [];
        this.placeholder = '';
        this.isCategory = false;
        this.disabled = false;
        this.onDelete = null;
        this.onSave = null;
        this.canSave = null;
        this.paneRect = null;
        this._open = false;
        this._filter = '';
        this._userTyped = false;
        this._initialValue = '';
        this._fuzzysort = new Fuzzysort();
    }

    connectedCallback() {
        super.connectedCallback();
        window.addEventListener('pointerdown', this._handleOutsidePointer);
        if (typeof window !== 'undefined' && window.visualViewport) {
            this._onViewportChange = () => {
                if (this._open) {
                    this._viewportHeight = window.visualViewport.height;
                    this._viewportOffsetTop = window.visualViewport.offsetTop;
                    this.requestUpdate();
                }
            };
            window.visualViewport.addEventListener('resize', this._onViewportChange);
            window.visualViewport.addEventListener('scroll', this._onViewportChange);
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener('pointerdown', this._handleOutsidePointer);
        if (typeof window !== 'undefined' && window.visualViewport && this._onViewportChange) {
            window.visualViewport.removeEventListener('resize', this._onViewportChange);
            window.visualViewport.removeEventListener('scroll', this._onViewportChange);
        }
    }

    _handleOutsidePointer = (e) => {
        if (!this._open) return;
        const path = e.composedPath ? e.composedPath() : [];
        if (!path.includes(this)) {
            this._commitTypedOrClose();
        }
    };

    _setOpen(nextOpen) {
        if (this._open === nextOpen) return;
        this._open = nextOpen;
        this.dispatchEvent(new CustomEvent(nextOpen ? 'combo-open' : 'combo-close', {
            detail: { combo: this },
            bubbles: true,
            composed: true,
        }));
    }

    _openDropdown = (e) => {
        if (e) e.stopPropagation();
        if (this.disabled) return;
        if (this._open) {
            this._commitTypedOrClose();
        } else {
            this._setOpen(true);
            this._initialValue = this.value || '';
            this._filter = this._initialValue;
            this._userTyped = false;
            if (typeof window !== 'undefined' && window.visualViewport) {
                this._viewportHeight = window.visualViewport.height;
                this._viewportOffsetTop = window.visualViewport.offsetTop;
            }
            this.updateComplete.then(() => {
                const search = this.shadowRoot?.querySelector('.modal-search');
                if (search) {
                    search.focus();
                    if (search.select) search.select();
                }
            });
        }
    };

    _restoreInitialValue = (e) => {
        if (e) e.stopPropagation();
        this._filter = this._initialValue || '';
        this._userTyped = false;
        this.updateComplete.then(() => {
            const search = this.shadowRoot?.querySelector('.modal-search');
            if (search) {
                search.focus();
                if (search.select) search.select();
            }
        });
    };

    _handleSearchInput = (e) => {
        this._filter = e.target.value;
        this._userTyped = true;
    };

    _handleSearchKeydown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const query = (this._filter || '').trim();
            const filtered = this._getFilteredOptions();
            if (filtered.length === 1) {
                this._commitValue(filtered[0]);
            } else if (query) {
                const exact = (this.options || []).find(o => o.toLowerCase() === query.toLowerCase());
                if (exact) {
                    this._commitValue(exact);
                } else if (filtered.length > 0) {
                    this._commitValue(filtered[0]);
                } else {
                    this._commitValue(query);
                }
            } else {
                this._commitTypedOrClose();
            }
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this._filter = '';
            this._setOpen(false);
        }
    };

    _commitValue(raw) {
        let finalVal = '';
        if (raw && typeof raw === 'string') {
            if ((this.options || []).includes(raw)) {
                finalVal = raw;
            } else {
                const clean = raw.trim().replace(/[<>:"|?*\\/]/g, '');
                if (clean) {
                    const matched = this.isCategory
                        ? matchCategory(clean, this.options)
                        : matchFolder(clean, this.options);
                    finalVal = matched || clean;
                }
            }
        }
        this.value = finalVal;
        this._filter = '';
        this._setOpen(false);
        this.dispatchEvent(new CustomEvent('input', {
            detail: { value: finalVal },
            bubbles: true,
            composed: true,
        }));
        this.dispatchEvent(new CustomEvent('change', {
            detail: { value: finalVal },
            bubbles: true,
            composed: true,
        }));
    }

    _commitTypedOrClose() {
        const query = (this._filter || '').trim();
        if (query && query !== (this.value || '').trim()) {
            this._commitValue(query);
        } else {
            this._filter = '';
            this._setOpen(false);
        }
    }

    _foldFuzzy(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/ß/g, 'ss')
            .toLowerCase()
            .replace(/[_\-./\\·—:,;()[\]]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    _editDistance(a, b, maxDist = 2) {
        if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
        const m = a.length, n = b.length;
        let prev = new Array(n + 1);
        let curr = new Array(n + 1);
        for (let j = 0; j <= n; j++) prev[j] = j;
        for (let i = 1; i <= m; i++) {
            curr[0] = i;
            let rowMin = curr[0];
            for (let j = 1; j <= n; j++) {
                const cost = a[i - 1] === b[j - 1] ? 0 : 1;
                let v = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
                // Damerau transposition
                if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                    v = Math.min(v, (prev[j - 2] ?? maxDist + 1) + 1);
                }
                curr[j] = v;
                if (v < rowMin) rowMin = v;
            }
            if (rowMin > maxDist) return maxDist + 1;
            [prev, curr] = [curr, prev];
        }
        return prev[n];
    }

    _fuzzyRank(query, known) {
        const qNorm = this._foldFuzzy(query);
        if (!qNorm) return [];
        const qTokens = qNorm.split(' ').filter(Boolean);
        const catMatch = this.isCategory ? matchCategory(query, known) : null;

        const scored = [];
        for (let i = 0; i < known.length; i++) {
            const opt = known[i];
            const oNorm = this._foldFuzzy(opt);
            let score = -Infinity;

            // 1. Exact or category prefix match
            if (catMatch && opt === catMatch) {
                score = 10000;
            } else if (oNorm === qNorm) {
                score = 9500;
            } else if (oNorm.startsWith(qNorm)) {
                score = 9000 - (oNorm.length - qNorm.length);
            } else if (oNorm.includes(qNorm)) {
                score = 8000 - oNorm.indexOf(qNorm) * 5;
            }

            // 2. Fuzzysort on raw & normalized string
            if (this._fuzzysort) {
                const rRaw = this._fuzzysort.single(query, opt);
                if (rRaw) score = Math.max(score, 7000 + rRaw.score);
                const rNorm = this._fuzzysort.single(qNorm, oNorm);
                if (rNorm) score = Math.max(score, 6800 + rNorm.score);
            }

            // 3. Multi-word order-independent & typo-tolerant token match
            if (score === -Infinity && qTokens.length > 0) {
                const oWords = oNorm.split(' ').filter(Boolean);
                let tokenScoreSum = 0;
                let allMatched = true;

                for (const qt of qTokens) {
                    let bestTok = -Infinity;
                    // Substring or fuzzysort against whole normalized target
                    if (oNorm.includes(qt)) {
                        bestTok = 5000;
                    } else if (this._fuzzysort) {
                        const rf = this._fuzzysort.single(qt, oNorm);
                        if (rf && rf.score > -3000) bestTok = 4500 + rf.score;
                    }
                    // Typo-tolerant edit distance against individual words / word prefixes
                    if (bestTok === -Infinity && qt.length >= 3) {
                        const maxDist = qt.length >= 7 ? 2 : 1;
                        for (const ow of oWords) {
                            const cmp = ow.length > qt.length + maxDist ? ow.slice(0, qt.length + maxDist) : ow;
                            const dist = this._editDistance(qt, cmp, maxDist);
                            if (dist <= maxDist) {
                                bestTok = Math.max(bestTok, 3000 - dist * 500 - Math.abs(ow.length - qt.length) * 10);
                            }
                        }
                    }
                    if (bestTok === -Infinity) {
                        allMatched = false;
                        break;
                    }
                    tokenScoreSum += bestTok;
                }
                if (allMatched) {
                    score = tokenScoreSum / qTokens.length;
                }
            }

            if (score > -Infinity) {
                scored.push({ opt, score, idx: i });
            }
        }

        scored.sort((a, b) => (b.score - a.score) || (a.idx - b.idx));
        return scored.map(s => s.opt);
    }

    _getFilteredOptions() {
        const known = this.options || [];
        const query = (this._filter || '').trim();
        if (!query) return known;

        const ranked = this._fuzzyRank(query, known);
        if (!this._userTyped) {
            // Keep all options visible before user edits, but float best fuzzy matches to the top
            const seen = new Set(ranked);
            return [...ranked, ...known.filter(opt => !seen.has(opt))];
        }
        return ranked;
    }

    render() {
        const known = this.options || [];
        const isCurrentNew = Boolean(this.value && !known.includes(this.value));
        const query = (this._filter || '').trim();
        const filtered = this._getFilteredOptions();

        const exactMatch = known.some(opt => opt.toLowerCase() === query.toLowerCase());
        const showCreateNew = Boolean(query && !exactMatch);
        const hasChangedFromInitial = Boolean(this._initialValue && this._filter !== this._initialValue);

        return html`
            <div class="picker-box ${this._open ? 'open' : ''} ${this.disabled ? 'disabled' : ''}"
                 @click=${this._openDropdown}>
                <input type="text"
                       class="picker-input"
                       .value=${live(this.value || '')}
                       placeholder="${this.placeholder}"
                       ?disabled=${this.disabled}
                       autocomplete="off"
                       autocorrect="off"
                       autocapitalize="off"
                       spellcheck="false"
                       readonly
                       tabindex="0">
                ${isCurrentNew ? html`<span class="picker-badge" title="New custom folder created">[new]</span>` : nothing}
                <button type="button"
                        class="picker-toggle"
                        tabindex="-1"
                        title="Choose existing or new folder">
                    ${this._open ? '▴' : '▾'}
                </button>
            </div>

            ${this._open ? (() => {
                const pr = this.paneRect;
                const backdropStyle = pr
                    ? `top:${pr.top}px; left:${pr.left}px; width:${pr.width}px; height:${pr.height}px;`
                    : (this._viewportHeight ? `height:${this._viewportHeight}px; top:${this._viewportOffsetTop || 0}px;` : '');
                const dropdownStyle = pr
                    ? 'max-height:100%;'
                    : (this._viewportHeight ? `max-height:${this._viewportHeight - 12}px;` : '');
                return html`
                <div class="picker-backdrop ${pr ? 'pane-docked' : ''}"
                     style="${backdropStyle}"
                     @click=${(e) => { if (e.target === e.currentTarget) this._commitTypedOrClose(); }}>
                    <div class="picker-dropdown ${pr ? 'pane-docked' : ''}"
                         style="${dropdownStyle}"
                         @pointerdown=${(e) => e.stopPropagation()}
                         @click=${(e) => e.stopPropagation()}>
                        <div class="modal-header">
                            <span>📁 ${this.placeholder || 'Select or Enter'}</span>
                            <button type="button" class="modal-close-btn" @click=${() => this._commitTypedOrClose()}>✕</button>
                        </div>
                        <div class="modal-search-box">
                            <div class="search-input-wrap">
                                <input type="text"
                                       class="modal-search"
                                       placeholder="🔍 Type to filter or create new..."
                                       autocomplete="off"
                                       autocorrect="off"
                                       autocapitalize="off"
                                       spellcheck="false"
                                       .value=${live(this._filter)}
                                       @input=${this._handleSearchInput}
                                       @keydown=${this._handleSearchKeydown}>
                                ${hasChangedFromInitial ? html`
                                    <button type="button"
                                            class="modal-restore-btn"
                                            title="Restore prefilled: '${this._initialValue}'"
                                            @click=${this._restoreInitialValue}>
                                        ↺ Restore
                                    </button>
                                ` : nothing}
                                ${showCreateNew ? html`
                                    <button type="button"
                                            class="modal-new-btn"
                                            title="Create new: '${query}'"
                                            @click=${() => this._commitValue(query)}>
                                        + New
                                    </button>
                                ` : nothing}
                            </div>
                        </div>
                        <div class="picker-list">
                            ${!query ? html`
                                <div class="picker-item empty-opt ${!this.value ? 'selected' : ''}"
                                     @click=${() => this._commitValue('')}>
                                    <span>(None / Root)</span>
                                    ${!this.value ? html`<span>✓</span>` : nothing}
                                </div>
                            ` : nothing}

                            ${filtered.map(opt => html`
                                <div class="picker-item ${opt === this.value ? 'selected' : ''}"
                                     @click=${() => this._commitValue(opt)}>
                                    <span class="picker-item-label">${opt}</span>
                                    <div style="display:flex; align-items:center; gap:6px;">
                                        ${this.onSave && (!this.canSave || this.canSave(opt)) ? html`
                                            <button type="button"
                                                    class="item-del-btn"
                                                    style="color:#00C9A7; opacity:0.9;"
                                                    title="Save draft permanently"
                                                    @click=${(e) => {
                                                        e.stopPropagation();
                                                        this.onSave(opt);
                                                    }}>
                                                💾
                                            </button>
                                        ` : nothing}
                                        ${this.onDelete ? html`
                                            <button type="button"
                                                    class="item-del-btn"
                                                    title="Delete item"
                                                    @click=${(e) => {
                                                        e.stopPropagation();
                                                        if (this.onDelete) this.onDelete(opt);
                                                    }}>
                                                🗑️
                                            </button>
                                        ` : nothing}
                                        ${opt === this.value ? html`<span class="picker-check">✓</span>` : nothing}
                                    </div>
                                </div>
                            `)}

                            ${showCreateNew ? html`
                                <div class="picker-item create-new"
                                     @click=${() => this._commitValue(query)}>
                                    <span>✨ Create new: "${query}"</span>
                                    <span class="create-tag">+ New</span>
                                </div>
                            ` : nothing}

                            ${filtered.length === 0 && !showCreateNew ? html`
                                <div class="picker-item" style="color:#888; font-style:italic">No matching items</div>
                            ` : nothing}
                        </div>
                    </div>
                </div>
            `; })() : nothing}
        `;
    }
}

customElements.get('tc-combo') || customElements.define('tc-combo', TcCombo);
customElements.get('tc-folder-picker') || customElements.define('tc-folder-picker', TcCombo);
export { TcCombo as TcFolderPicker };
