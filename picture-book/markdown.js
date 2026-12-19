/**
 * A tiny, safe Markdown subset for picture-book text: headings (# ## ###), **bold**, *italic*, ~~strike~~,
 * `code`, bullet and numbered lists, > quotes, blank-line paragraphs, single newlines as line breaks.
 * Everything is HTML-escaped first, so the output can be inserted as-is. No links, no raw HTML.
 */
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function inline(s) {
    return esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/__([^_]+)__/g, '<strong>$1</strong>')
        .replace(/~~([^~]+)~~/g, '<del>$1</del>')
        .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>')
        .replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>');
}

export function mdToHtml(src) {
    const out = [];
    let para = [];
    let list = null;
    const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br/>')}</p>`); para = []; } };
    const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; } };
    const item = (tag, text) => { flushPara(); if (list?.tag !== tag) { flushList(); list = {tag, items: []}; } list.items.push(text); };
    for (const raw of String(src ?? '').replace(/\r\n?/g, '\n').split('\n')) {
        const line = raw.trimEnd();
        let m;
        if (!line.trim()) { flushPara(); flushList(); }
        else if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
        else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) item('ul', m[1]);
        else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) item('ol', m[1]);
        else if ((m = /^>\s?(.*)$/.exec(line))) { flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); }
        else { flushList(); para.push(line); }
    }
    flushPara(); flushList();
    return out.join('');
}

/** Plain text of a Markdown source (for page names and the pairing manifest). */
export function mdToText(src) {
    return String(src ?? '').replace(/^#{1,3}\s+/gm, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '').replace(/^>\s?/gm, '')
        .replace(/(\*\*|__|~~|`|\*|_)/g, '').trim();
}
