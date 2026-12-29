/**
 * One source of truth for how a page looks. Everything is positioned in % of the page and sized in cqw
 * (1% of the page's width), so the live editor, the thumbnails, the HTML export and the PDF raster
 * are the same picture at different sizes.
 */
import {FONTS, bgCss, manifest} from './model.js';
import {esc, mdToHtml} from './markdown.js';
import {createNarrator, hasNarration, narrationEntries} from './narrate.js';

export const PAGE_CSS = `
.pb-page{position:relative;width:100%;overflow:hidden;container-type:inline-size;font-synthesis:none}
.pb-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;display:block;pointer-events:none;-webkit-user-drag:none}
.pb-item{position:absolute;transform-origin:50% 50%;box-sizing:border-box}
.pb-hotspot{width:100%;height:100%;border:2px dashed rgba(0,201,167,.8);background:rgba(0,201,167,.14);border-radius:4px;box-sizing:border-box}
.pb-hotspot-svg{width:100%;height:100%;display:block;overflow:visible}
.pb-hotspot-svg polygon{fill:rgba(0,201,167,.16);stroke:rgba(0,201,167,.88);stroke-width:2;stroke-dasharray:4 3;vector-effect:non-scaling-stroke}
@media print{.pb-hotspot{border-color:transparent;background:transparent}.pb-hotspot-svg polygon{fill:none;stroke:none}}
.pb-img{width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;-webkit-user-drag:none}
.pb-emoji{width:100%;height:100%;display:flex;align-items:center;justify-content:center;line-height:1;font-family:"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif}
.pb-text{line-height:1.3;overflow-wrap:break-word}
.pb-text h1{font-size:1.7em;margin:.2em 0;line-height:1.15}.pb-text h2{font-size:1.35em;margin:.2em 0;line-height:1.2}.pb-text h3{font-size:1.15em;margin:.2em 0}
.pb-text p{margin:.3em 0}.pb-text ul,.pb-text ol{margin:.3em 0;padding-left:1.3em}
.pb-text blockquote{margin:.3em 0;padding-left:.7em;border-left:.22em solid currentColor;opacity:.85}
.pb-text code{font-family:Consolas,"Courier New",monospace;background:rgba(128,128,128,.2);padding:0 .2em;border-radius:.2em}
.pb-text>:first-child{margin-top:0}.pb-text>:last-child{margin-bottom:0}
.pb-tap{cursor:pointer}
.speaking{animation:pb-pulse .9s ease-in-out infinite}
@keyframes pb-pulse{50%{filter:drop-shadow(0 0 1.4cqw #00c9a7) brightness(1.12)}}
`;

const pct = (v, total) => `${((v / total) * 100).toFixed(4)}%`;
const cqw = (mm, W) => `${((mm / W) * 100).toFixed(4)}cqw`;

/** CSS position/size/rotation of an item's box. Text boxes grow with their content. */
export function itemBox(book, it) {
    const {w: W, h: H} = book.page;
    let s = `left:${pct(it.x, W)};top:${pct(it.y, H)};width:${pct(it.w, W)};`;
    if (it.type !== 'text') s += `height:${pct(it.h, H)};`;
    return `${s}transform:rotate(${it.rot || 0}deg);`;
}

export function itemInner(book, it) {
    const W = book.page.w;
    if (it.type === 'hotspot') {
        if (Array.isArray(it.points) && it.points.length >= 3) {
            const pts = it.points.map(([rx, ry]) => `${(rx * 100).toFixed(2)},${(ry * 100).toFixed(2)}`).join(' ');
            return `<svg class="pb-hotspot-svg" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="${pts}"/></svg>`;
        }
        return `<div class="pb-hotspot"></div>`;
    }
    if (it.type === 'emoji') return `<div class="pb-emoji" style="font-size:${cqw(it.w * 0.82, W)}">${esc(it.char)}</div>`;
    if (it.type === 'image') {
        const a = book.assets[it.asset];
        return a ? `<img class="pb-img" src="${a.src}" alt="${esc(it.alt || '')}" draggable="false"/>` : '';
    }
    const font = (FONTS.find((f) => f.id === it.font) || FONTS[0]).css;
    const style = `font-family:${font.replace(/"/g, "'")};font-size:${cqw(it.size * 0.352778, W)};color:${esc(it.color || '#222')};text-align:${it.align || 'left'}`;
    return `<div class="pb-text" style="${style}">${mdToHtml(it.md)}</div>`;
}

/** `narr: true` marks narrated elements as tappable (the interactive HTML export); the PDF and thumbnails leave it off. */
export function pageHtml(book, page, {id = true, narr = false} = {}) {
    const {w: W, h: H} = book.page;
    const bgAsset = page.bgAsset && book.assets?.[page.bgAsset];
    const bgImg = bgAsset ? `<img class="pb-bg" src="${bgAsset.src}" alt="" draggable="false"/>` : '';
    const items = page.items.map((it) => {
        const tap = narr && hasNarration(it);
        return `<div class="pb-item${tap ? ' pb-tap' : ''}"${id ? ` data-id="${esc(it.id)}"` : ''}${tap ? ` data-n="${esc(it.id)}"` : ''} style="${itemBox(book, it)}">${itemInner(book, it)}</div>`;
    }).join('');
    return `<div class="pb-page" style="aspect-ratio:${W}/${H};background:${bgCss(page.bg)}">${bgImg}${items}</div>`;
}

/** A single self-contained HTML document: every page, printable at its true size, no scripts. */
export function exportHtml(book) {
    const {w: W, h: H} = book.page;
    const entries = narrationEntries(book);
    const interactive = Object.keys(entries).length > 0;
    const sheets = book.pages.map((p, i) => `<section class="sheet" id="${esc(p.id)}" data-page="${i + 1}">${pageHtml(book, p, {id: false, narr: true})}<div class="no">${p.title ? `${esc(p.title)} · ` : ''}${i + 1} / ${book.pages.length}</div></section>`).join('\n');
    const data = JSON.stringify(manifest(book)).replace(/</g, '\\u003c');
    // The same narrator the editor uses, inlined, so a book with narration works as a standalone "virtual book".
    const script = interactive ? `<script>
${createNarrator.toString()}
const NARR = ${JSON.stringify(entries).replace(/</g, '\\u003c')};
let cur = null;
function mark(id) { if (cur) cur.classList.remove('speaking'); cur = id ? document.querySelector('[data-n="' + id + '"]') : null; if (cur) cur.classList.add('speaking'); }
const narrator = createNarrator(NARR, {onStart: mark, onEnd: () => mark(null)});
document.addEventListener('click', (e) => { const el = e.target.closest('[data-n]'); if (el) narrator.play(el.dataset.n); else narrator.stop(); });
</script>` : '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(book.title)}</title>
<meta name="generator" content="picture-book">
<style>
${PAGE_CSS}
body{margin:0;background:#e9e9e9;font-family:system-ui,sans-serif;color:#333}
header{max-width:${W}mm;margin:0 auto;padding:14px 12px 4px}header h1{font-size:1.2rem;margin:0}header small{color:#777}
main{max-width:${W}mm;margin:0 auto;padding:8px 12px 24px}
.sheet{margin:0 0 22px;box-shadow:0 2px 12px #0003;background:#fff}.no{font-size:.75rem;color:#777;text-align:center;padding:4px 0 0}
@page{size:${W}mm ${H}mm;margin:0}
@media print{body{background:#fff}header,.no{display:none}main{max-width:none;padding:0}.sheet{width:${W}mm;margin:0;box-shadow:none;break-after:page}}
</style>
</head>
<body data-book-id="${esc(book.id)}">
<header><h1>${esc(book.title)}</h1><small>${esc(book.id)}${interactive ? ' · tap the pictures and words to hear them' : ''}</small></header>
<main>
${sheets}
</main>
<script type="application/json" id="picture-book-manifest">${data}</script>
${script}
</body>
</html>`;
}
