/** Data model of a picture book. Coordinates are millimetres on the page, so the same book prints at any scale. */
import {mdToText} from './markdown.js';

export const PAGE_SIZES = [
    {id: 'a5p', label: 'A5 portrait', w: 148, h: 210},
    {id: 'a5l', label: 'A5 landscape', w: 210, h: 148},
    {id: 'a4p', label: 'A4 portrait', w: 210, h: 297},
    {id: 'a4l', label: 'A4 landscape', w: 297, h: 210},
    {id: 'sq', label: 'Square 200 mm', w: 200, h: 200},
];

export const FONTS = [
    {id: 'sans', label: 'Sans', css: '"Segoe UI", Helvetica, Arial, sans-serif'},
    {id: 'serif', label: 'Serif', css: 'Georgia, "Times New Roman", serif'},
    {id: 'round', label: 'Rounded', css: '"Arial Rounded MT Bold", "Chalkboard SE", "Comic Sans MS", sans-serif'},
    {id: 'hand', label: 'Handwritten', css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'},
    {id: 'mono', label: 'Typewriter', css: 'Consolas, "Courier New", monospace'},
];

export const BACKGROUNDS = [
    {id: 'paper', label: 'Paper', css: '#ffffff'},
    {id: 'cream', label: 'Cream', css: '#fff6e0'},
    {id: 'sky', label: 'Sky', css: 'linear-gradient(#bfe9ff, #eefaff)'},
    {id: 'meadow', label: 'Meadow', css: 'linear-gradient(#81ECEC 0%, #74B9FF 50%, #55EFC4 50%, #00B894 100%)'},
    {id: 'ocean', label: 'Ocean', css: 'linear-gradient(#0984E3 0%, #00CEC9 65%, #FFEAA7 95%)', dark: true},
    {id: 'castle', label: 'Castle', css: 'linear-gradient(135deg, #FD79A8 0%, #A29BFE 60%, #FFEAA7 100%)'},
    {id: 'space', label: 'Space', css: 'radial-gradient(circle at 50% 30%, #2c3e50 0%, #000 100%)', dark: true},
    {id: 'night', label: 'Night', css: '#1b1f3b', dark: true},
];

export const bgCss = (bg) => (typeof bg === 'string' && bg.startsWith('#') ? bg : (BACKGROUNDS.find((b) => b.id === bg) || BACKGROUNDS[0]).css);
export const bgIsDark = (bg) => !!BACKGROUNDS.find((b) => b.id === bg)?.dark;

export const rid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 8)}`;

export function newPage(bg = 'paper') {
    return {id: rid('pg'), title: '', bg, items: []};
}

/** Effective physical dimensions (mm) of a page: its own `page.page` override (e.g. imported PDF/scan) or the book default. */
export function pageSize(book, page) {
    if (page?.page?.w > 0 && page?.page?.h > 0) return page.page;
    return book?.page || {w: 210, h: 297};
}

export function newBook(title = 'My picture book', sizeId = 'a5p') {
    const size = PAGE_SIZES.find((s) => s.id === sizeId) || PAGE_SIZES[0];
    const now = new Date().toISOString();
    return {format: 'picture-book/1', id: rid('pb'), title, size: size.id, page: {w: size.w, h: size.h}, assets: {}, sounds: {}, guides: [], pages: [newPage()], created: now, updated: now};
}

/** Text presets for the "Text" tab. size is in points, w is the share of the page width. */
export const TEXT_PRESETS = [
    {label: 'Heading', md: '# Heading', size: 28, font: 'round', align: 'center', w: 0.8},
    {label: 'Paragraph', md: 'Once upon a time…', size: 15, font: 'serif', align: 'left', w: 0.8},
    {label: 'Caption', md: '*A short caption*', size: 11, font: 'sans', align: 'center', w: 0.6},
];

/** Plain-text summary of a page, used for page names and the pairing manifest. */
export function pageText(page) {
    return page.items.filter((i) => i.type === 'text').map((i) => mdToText(i.md)).filter(Boolean).join('\n');
}

/** A human name for an element: the name you gave it, else what it is (emoji, picture description, start of its text). */
export function labelOf(it) {
    if (it.label?.trim()) return it.label.trim();
    if (it.type === 'hotspot') return 'hotspot';
    if (it.type === 'emoji') return it.char;
    if (it.type === 'image') return it.alt || 'picture';
    return mdToText(it.md).split('\n')[0].slice(0, 40) || 'text';
}

/**
 * A small JSON describing the book structure for external tools. No images or audio.
 * Every element has a stable id; `narration` says what it says when tapped.
 */
export function manifest(book) {
    return {format: 'picture-book-manifest/2', bookId: book.id, title: book.title, page: book.page,
        pages: book.pages.map((p, i) => ({id: p.id, number: i + 1, title: p.title || '', page: pageSize(book, p), text: pageText(p),
            elements: p.items.map((it) => {
                const n = it.narr || {};
                const snd = n.sound ? book.sounds?.[n.sound] : null;
                return {id: it.id, type: it.type, label: labelOf(it), x: Math.round(it.x * 10) / 10, y: Math.round(it.y * 10) / 10, w: Math.round(it.w * 10) / 10, ...(it.h ? {h: Math.round(it.h * 10) / 10} : {}), ...(Array.isArray(it.points) && it.points.length >= 3 ? {points: it.points} : {}),
                    narration: {text: n.text || '', lang: n.lang || '', audio: !!snd, seconds: snd ? Math.round(snd.secs * 10) / 10 : 0}};
            })}))};
}
