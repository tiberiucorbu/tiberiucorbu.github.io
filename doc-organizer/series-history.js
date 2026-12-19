/**
 * Series history — remembers the fields of documents you have already filed so
 * the next one in the same series (this month's invoice, next year's contract)
 * can be filled in with one click instead of retyped.
 *
 * Stored in the existing IndexedDB config store, newest entry first, capped.
 * One entry per *series*, not per document: refiling the same series updates
 * the entry and bumps its count instead of piling up duplicates.
 */

import {getConfig, setConfig} from './scan-store.js';

const KEY = 'series-history';
const MAX_ENTRIES = 60;

/**
 * The whole form is remembered. Loading puts all of it back except `date`,
 * which always belongs to the document in front of you, never to the series.
 */
export const SERIES_FIELDS = [
    'category', 'subCategory', 'thirdLevel', 'fourthLevel', 'title', 'what', 'who', 'toWhom',
    'amount', 'ids', 'expiryDate', 'dueDate', 'time', 'additional', 'importance', 'tags',
];

/** Stored so you can see when the series was last used, never loaded back. */
export const KEPT_NOT_LOADED = ['date'];

const norm = (s) => (s ?? '').toString().trim().toLowerCase();
const tokenize = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter(t => t.length > 2);

/** Identity of a series: where it is filed, from whom, and what it is. */
export function seriesKey(o = {}) {
    return [o.category, o.subCategory, o.thirdLevel, o.fourthLevel, o.who, o.what].map(norm).join('|');
}

/** Short human label for the dropdown. */
export function seriesLabel(entry) {
    if (!entry) return '';
    const head = [entry.who, entry.what].filter(Boolean).join(' · ') || entry.sourceName || 'untitled';
    const path = [entry.category, entry.subCategory, entry.thirdLevel, entry.fourthLevel].filter(Boolean).join('/');
    return path ? `${head} — ${path}` : head;
}

export async function loadHistory() {
    const raw = await getConfig(KEY);
    return Array.isArray(raw) ? raw : [];
}

/** Remember (or refresh) the series this document belongs to. Returns the new list. */
export async function recordSeries(o, sourceName) {
    if (!o) return loadHistory();
    const key = seriesKey(o);
    if (key.replace(/\|/g, '') === '') return loadHistory();   // nothing identifying to remember

    const entry = {key, sourceName: sourceName || '', ts: Date.now(), count: 1};
    for (const f of [...SERIES_FIELDS, ...KEPT_NOT_LOADED]) {
        const v = o[f];
        if (Array.isArray(v)) {
            if (v.length) entry[f] = [...v];
        } else if (v) {
            entry[f] = v;
        }
    }
    entry.metadata = (o.metadata || [])
        .filter(m => (m.field || '').trim())
        .map(m => ({field: (m.field || '').trim(), value: m.value || ''}));

    const list = await loadHistory();
    const at = list.findIndex(e => e.key === key);
    if (at >= 0) {
        entry.count = (list[at].count || 1) + 1;
        entry.firstSeen = list[at].firstSeen || list[at].ts;
        list.splice(at, 1);
    }
    list.unshift(entry);
    const capped = list.slice(0, MAX_ENTRIES);
    await setConfig(KEY, capped);
    return capped;
}

/**
 * Merge a batch of series entries (e.g. imported from doc-organizer.json) in a
 * single IndexedDB read+write instead of N sequential transactions.
 */
export async function mergeSeriesBatch(entries) {
    const list = await loadHistory();
    if (!Array.isArray(entries) || !entries.length) return list;

    const byKey = new Map(list.map(e => [e.key, e]));
    let changed = false;

    for (const o of entries) {
        if (!o || typeof o !== 'object') continue;
        const key = seriesKey(o);
        if (key.replace(/\|/g, '') === '') continue;

        const entry = {
            key,
            sourceName: o.sourceName || '',
            ts: o.ts || Date.now(),
            count: o.count || 1,
        };
        for (const f of [...SERIES_FIELDS, ...KEPT_NOT_LOADED]) {
            const v = o[f];
            if (Array.isArray(v)) {
                if (v.length) entry[f] = [...v];
            } else if (v) {
                entry[f] = v;
            }
        }
        entry.metadata = (o.metadata || [])
            .filter(m => (m?.field || '').trim())
            .map(m => ({field: (m.field || '').trim(), value: m.value || ''}));

        const prev = byKey.get(key);
        if (prev) {
            entry.count = Math.max(prev.count || 1, entry.count || 1);
            entry.firstSeen = prev.firstSeen || prev.ts || entry.ts;
            entry.ts = Math.max(prev.ts || 0, entry.ts || 0);
            byKey.delete(key);
        }
        byKey.set(key, entry);
        changed = true;
    }

    if (!changed) return list;

    const merged = Array.from(byKey.values())
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, MAX_ENTRIES);
    await setConfig(KEY, merged);
    return merged;
}

export async function forgetSeries(key) {
    const list = (await loadHistory()).filter(e => e.key !== key);
    await setConfig(KEY, list);
    return list;
}

export async function clearHistory() {
    await setConfig(KEY, []);
    return [];
}

/**
 * Best-matching series for a document, or null when nothing is close enough.
 * Looks at the filename, whatever OCR text we have, and the fields already set.
 */
export function suggestSeries(list, {name = '', text = '', organize = {}} = {}) {
    if (!list?.length) return null;
    const haystack = `${norm(name)} ${norm(text).slice(0, 4000)}`;
    const nameTokens = new Set(tokenize(name));

    let best = null;
    let bestScore = 0;
    for (const e of list) {
        let score = 0;
        if (e.who && haystack.includes(norm(e.who))) score += 3;
        if (e.what && haystack.includes(norm(e.what))) score += 2;
        if (e.who && organize.who && norm(e.who) === norm(organize.who)) score += 2;
        if (e.what && organize.what && norm(e.what) === norm(organize.what)) score += 2;
        if (e.category && organize.category && norm(e.category) === norm(organize.category)) score += 1;

        let shared = 0;
        for (const t of tokenize(e.sourceName)) if (nameTokens.has(t)) shared++;
        score += Math.min(shared, 2);

        score += Math.min(e.count || 1, 4) * 0.25;   // a long-running series wins ties

        if (score > bestScore) { bestScore = score; best = e; }
    }
    return bestScore >= 3 ? {entry: best, score: bestScore} : null;
}

/**
 * The patch that loads a series onto a document: the whole remembered form,
 * minus `date`. Values already in the form are replaced — loading a series is
 * an explicit action, so it should visibly do something.
 * Pass `only` to pull a single field instead.
 */
export function seriesPatch(entry, current = {}, {only = null} = {}) {
    const patch = {};
    for (const f of (only ? [only] : SERIES_FIELDS)) {
        const value = entry[f];
        if (value === undefined || value === null || value === '') continue;
        if (Array.isArray(value)) {
            if (!value.length) continue;
            const curArr = Array.isArray(current[f]) ? current[f] : [];
            if (JSON.stringify(curArr) === JSON.stringify(value)) continue;
            patch[f] = [...value];
            continue;
        }
        if (current[f] === value) continue;
        patch[f] = value;
    }
    if (only) return patch;

    // Custom fields come along too; existing ones keep their position and value.
    if (entry.metadata?.length) {
        const existing = current.metadata || [];
        const merged = [...existing];
        const at = new Map(merged.map((m, i) => [(m.field || '').trim(), i]));
        for (const m of entry.metadata) {
            const i = at.get(m.field);
            if (i === undefined) merged.push({...m});
            else if (!merged[i].value && m.value) merged[i] = {...merged[i], value: m.value};
        }
        // Only report a change when there is one, so "nothing to do" stays honest.
        if (JSON.stringify(merged) !== JSON.stringify(existing)) patch.metadata = merged;
    }
    return patch;
}

/** Fields where this series differs from the form — used for per-field pulls. */
export function seriesDiff(entry, current = {}) {
    const diff = new Set();
    if (!entry) return diff;
    for (const f of SERIES_FIELDS) {
        const value = entry[f];
        if (Array.isArray(value)) {
            const curArr = Array.isArray(current[f]) ? current[f] : [];
            if (value.length && JSON.stringify(curArr) !== JSON.stringify(value)) diff.add(f);
        } else if (value && current[f] !== value) {
            diff.add(f);
        }
    }
    return diff;
}
