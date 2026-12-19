/**
 * Lightweight, zero-dependency OpenDocument Text (.odt) renderer.
 *
 * Uses native browser APIs (DecompressionStream('deflate-raw') + DOMParser) to:
 *  - Extract embedded Thumbnails/thumbnail.png (if present)
 *  - Render content.xml + styles.xml + Pictures/* to safe, styled HTML
 *  - Extract clean plain text for instant search, date detection & Brain autofill
 */

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function guessMime(path) {
    const ext = (path.split('.').pop() || '').toLowerCase();
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'svg') return 'image/svg+xml';
    if (ext === 'bmp') return 'image/bmp';
    return 'application/octet-stream';
}

async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
        throw new Error('Browser does not support DecompressionStream');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
}

/**
 * Index all entries in a ZIP ArrayBuffer via its Central Directory.
 * Returns a Map<filename, () => Promise<Uint8Array>> for lazy decompression.
 */
function indexZip(arrayBuf) {
    const u8 = new Uint8Array(arrayBuf);
    const dv = new DataView(arrayBuf);
    const len = u8.length;

    // Locate End of Central Directory (search backwards, max comment 64KB)
    let eocdOffset = -1;
    const minOff = Math.max(0, len - 65557);
    for (let i = len - 22; i >= minOff; i--) {
        if (dv.getUint32(i, true) === EOCD_SIG) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset < 0) throw new Error('Not a valid ODT/ZIP archive');

    const cdCount = dv.getUint16(eocdOffset + 10, true);
    const cdOffset = dv.getUint32(eocdOffset + 16, true);
    const dec = new TextDecoder();
    const entries = new Map();

    let pos = cdOffset;
    for (let i = 0; i < cdCount && pos + 46 <= len; i++) {
        if (dv.getUint32(pos, true) !== CEN_SIG) break;
        const method = dv.getUint16(pos + 10, true);
        const compSize = dv.getUint32(pos + 20, true);
        const nameLen = dv.getUint16(pos + 28, true);
        const extraLen = dv.getUint16(pos + 30, true);
        const commentLen = dv.getUint16(pos + 32, true);
        const localHeaderOffset = dv.getUint32(pos + 42, true);
        const name = dec.decode(u8.subarray(pos + 46, pos + 46 + nameLen));

        entries.set(name, async () => {
            if (localHeaderOffset + 30 > len || dv.getUint32(localHeaderOffset, true) !== LOC_SIG) {
                throw new Error(`Corrupt ZIP entry: ${name}`);
            }
            const lNameLen = dv.getUint16(localHeaderOffset + 26, true);
            const lExtraLen = dv.getUint16(localHeaderOffset + 28, true);
            const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
            const slice = u8.subarray(dataStart, dataStart + compSize);
            if (method === 0) return slice.slice();
            if (method === 8) return inflateRaw(slice);
            throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
        });

        pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

function collectStyles(xmlDoc, styleMap) {
    if (!xmlDoc) return;
    const styleEls = xmlDoc.getElementsByTagName('*');
    for (const el of styleEls) {
        if (el.localName !== 'style') continue;
        const name = el.getAttribute('style:name');
        if (!name) continue;
        const css = {};
        for (const child of el.children) {
            if (child.localName === 'text-properties') {
                const fw = child.getAttribute('fo:font-weight');
                const fs = child.getAttribute('fo:font-style');
                const ul = child.getAttribute('style:text-underline-style');
                const lt = child.getAttribute('style:text-line-through-style');
                const color = child.getAttribute('fo:color');
                const bg = child.getAttribute('fo:background-color');
                const size = child.getAttribute('fo:font-size');
                if (fw === 'bold' || Number(fw) >= 600) css['font-weight'] = 'bold';
                if (fs === 'italic' || fs === 'oblique') css['font-style'] = 'italic';
                if (ul && ul !== 'none') css['text-decoration'] = 'underline';
                if (lt && lt !== 'none') css['text-decoration'] = css['text-decoration'] ? `${css['text-decoration']} line-through` : 'line-through';
                if (color && /^#[0-9a-f]{3,8}$/i.test(color)) css['color'] = color;
                if (bg && /^#[0-9a-f]{3,8}$/i.test(bg)) css['background-color'] = bg;
                if (size && /^\d+(\.\d+)?(pt|px|em|%)$/i.test(size)) css['font-size'] = size;
            } else if (child.localName === 'paragraph-properties') {
                const align = child.getAttribute('fo:text-align');
                if (align === 'center' || align === 'right' || align === 'end' || align === 'justify') {
                    css['text-align'] = align === 'end' ? 'right' : align;
                }
            }
        }
        if (Object.keys(css).length) {
            styleMap.set(name, Object.entries(css).map(([k, v]) => `${k}:${v}`).join(';'));
        }
    }
}

/**
 * Parse an ODT File/Blob/ArrayBuffer into { html, text, thumbBlob, blobUrls }.
 */
export async function parseOdt(fileOrBuf) {
    const arrayBuf = fileOrBuf instanceof ArrayBuffer ? fileOrBuf : await fileOrBuf.arrayBuffer();
    const entries = indexZip(arrayBuf);
    const dec = new TextDecoder('utf-8');
    const parser = new DOMParser();

    // 1. Optional embedded LibreOffice/OpenOffice thumbnail
    let thumbBlob = null;
    const thumbReader = entries.get('Thumbnails/thumbnail.png');
    if (thumbReader) {
        try {
            const bytes = await thumbReader();
            if (bytes?.byteLength > 8) thumbBlob = new Blob([bytes], { type: 'image/png' });
        } catch {}
    }

    // 2. Parse styles.xml (optional) + content.xml (required)
    const contentReader = entries.get('content.xml');
    if (!contentReader) throw new Error('ODT archive missing content.xml');
    const contentXml = parser.parseFromString(dec.decode(await contentReader()), 'application/xml');

    const styleMap = new Map();
    const stylesReader = entries.get('styles.xml');
    if (stylesReader) {
        try {
            const stylesXml = parser.parseFromString(dec.decode(await stylesReader()), 'application/xml');
            collectStyles(stylesXml, styleMap);
        } catch {}
    }
    collectStyles(contentXml, styleMap);

    // 3. Pre-load referenced Pictures/* as blob URLs
    const pictureUrls = new Map();
    const blobUrls = [];
    for (const [path, readFn] of entries) {
        if (!path.startsWith('Pictures/') || path.endsWith('/')) continue;
        try {
            const bytes = await readFn();
            const url = URL.createObjectURL(new Blob([bytes], { type: guessMime(path) }));
            pictureUrls.set(path, url);
            blobUrls.push(url);
        } catch {}
    }

    // 4. Walk office:body -> office:text to produce safe HTML + plain text
    const textChunks = [];

    const renderChildren = (node) => {
        let out = '';
        for (const child of node.childNodes) {
            out += renderNode(child);
        }
        return out;
    };

    const styleAttr = (el) => {
        const sName = el.getAttribute?.('text:style-name') || el.getAttribute?.('table:style-name');
        const css = sName ? styleMap.get(sName) : '';
        return css ? ` style="${css}"` : '';
    };

    const renderNode = (node) => {
        if (node.nodeType === 3) {
            const raw = node.nodeValue || '';
            textChunks.push(raw);
            return escapeHtml(raw);
        }
        if (node.nodeType !== 1) return '';
        const tag = node.localName;

        if (tag === 'h') {
            const lvl = Math.max(1, Math.min(6, Number(node.getAttribute('text:outline-level') || 2)));
            const inner = renderChildren(node);
            textChunks.push('\n');
            return `<h${lvl}${styleAttr(node)}>${inner || '&nbsp;'}</h${lvl}>`;
        }
        if (tag === 'p') {
            const inner = renderChildren(node);
            textChunks.push('\n');
            return `<p${styleAttr(node)}>${inner || '&nbsp;'}</p>`;
        }
        if (tag === 'span') {
            return `<span${styleAttr(node)}>${renderChildren(node)}</span>`;
        }
        if (tag === 'a') {
            const href = node.getAttribute('xlink:href') || '';
            const safeHref = /^(https?:|mailto:)/i.test(href) ? escapeHtml(href) : '';
            const inner = renderChildren(node);
            return safeHref ? `<a href="${safeHref}" target="_blank" rel="noopener">${inner}</a>` : inner;
        }
        if (tag === 'line-break') {
            textChunks.push('\n');
            return '<br>';
        }
        if (tag === 'tab') {
            textChunks.push('\t');
            return '&emsp;';
        }
        if (tag === 's') {
            const c = Math.max(1, Math.min(20, Number(node.getAttribute('text:c') || 1)));
            textChunks.push(' '.repeat(c));
            return '&nbsp;'.repeat(c);
        }
        if (tag === 'list') {
            return `<ul>${renderChildren(node)}</ul>`;
        }
        if (tag === 'list-item') {
            return `<li>${renderChildren(node)}</li>`;
        }
        if (tag === 'table') {
            const inner = renderChildren(node);
            textChunks.push('\n');
            return `<table>${inner}</table>`;
        }
        if (tag === 'table-row') {
            const inner = renderChildren(node);
            textChunks.push('\n');
            return `<tr>${inner}</tr>`;
        }
        if (tag === 'table-cell') {
            const cs = Number(node.getAttribute('table:number-columns-spanned') || 1);
            const rs = Number(node.getAttribute('table:number-rows-spanned') || 1);
            const spans = `${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}`;
            const inner = renderChildren(node);
            textChunks.push(' | ');
            return `<td${spans}>${inner}</td>`;
        }
        if (tag === 'image') {
            const href = node.getAttribute('xlink:href') || '';
            const url = pictureUrls.get(href) || pictureUrls.get(href.replace(/^\.\//, ''));
            if (!url) return '';
            return `<img src="${url}" alt="" style="max-width:100%;height:auto;display:block;margin:8px 0;">`;
        }
        if (tag === 'frame' || tag === 'section' || tag === 'text' || tag === 'body' || tag === 'table-header-rows') {
            return renderChildren(node);
        }
        // Skip non-content metadata / annotations / tracked changes
        if (tag === 'annotation' || tag === 'tracked-changes' || tag === 'sequence-decls' || tag === 'variable-decls') {
            return '';
        }
        return renderChildren(node);
    };

    const bodyTextEl = contentXml.getElementsByTagNameNS('*', 'text')[0]
        || contentXml.getElementsByTagNameNS('*', 'body')[0];
    const bodyHtml = bodyTextEl ? renderChildren(bodyTextEl) : '';
    const plainText = textChunks.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

    const html = `<div class="odt-page" style="background:#fff;color:#1e293b;padding:24px 28px;max-width:780px;margin:0 auto;font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.55;box-shadow:0 2px 10px rgba(0,0,0,0.18);border-radius:4px;text-align:left;word-break:break-word;">
        <style>
            .odt-page h1{font-size:1.5em;margin:0.6em 0 0.35em;}
            .odt-page h2{font-size:1.25em;margin:0.6em 0 0.3em;}
            .odt-page h3{font-size:1.1em;margin:0.5em 0 0.25em;}
            .odt-page p{margin:0 0 0.55em;}
            .odt-page ul{margin:0.3em 0 0.6em;padding-left:1.5em;}
            .odt-page table{border-collapse:collapse;width:100%;margin:0.7em 0;font-size:0.92em;}
            .odt-page td{border:1px solid #cbd5e1;padding:5px 8px;vertical-align:top;}
            .odt-page a{color:#0284c7;text-decoration:underline;}
        </style>
        ${bodyHtml || '<p style="color:#64748b;">(Empty ODT document)</p>'}
    </div>`;

    return { html, text: plainText, thumbBlob, blobUrls };
}
