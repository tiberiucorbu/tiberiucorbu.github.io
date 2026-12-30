/**
 * PowerPoint (.pptx) export, built like a BOOK rather than a slideshow:
 *  - every page is a slide; a dark navigation strip below the page holds ◀  3 / 12  ▶ (links to the neighbouring pages and to the contents slide)
 *  - a contents slide links to every page, so a reader can skip around
 *  - click-to-advance is switched off (per slide, plus "browsed at a kiosk"), so only the buttons turn pages
 *  - a narrated element with a recording plays it on every click ("Play sound" action, WAV), so tapping again repeats it
 *  - text stays real text (Markdown mapped to bold/italic/headings/lists); emoji become pictures; narration text goes into the alt text
 * The file is OOXML written by hand and zipped with fflate. It is checked structurally in the tests, but only PowerPoint itself can say it is happy.
 */
import {FONTS, bgCss, labelOf, pageSize} from './model.js';
import {esc, mdToHtml} from './markdown.js';
import {pageHtml} from './render.js';
import {hasNarration} from './narrate.js';

const EMU = 36000; // per millimetre
const mm = (v) => Math.round(v * EMU);
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const clean = (s) => esc(String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''));
const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.slice(1).toUpperCase() : '222222');
const face = (id) => (FONTS.find((f) => f.id === id) || FONTS[0]).css.split(',')[0].replace(/"/g, '').trim();
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

function dataUrlBytes(url) {
    const b = atob(url.slice(url.indexOf(',') + 1));
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
}

const canvasBytes = (canvas, type, q) => new Promise((res) => canvas.toBlob(async (b) => res(new Uint8Array(await b.arrayBuffer())), type, q));

/** PNG or JPEG bytes for a picture of any browser-readable type. */
async function imageBytes(src) {
    const m = /^data:image\/(png|jpeg);base64,/.exec(src);
    if (m) return {bytes: dataUrlBytes(src), ext: m[1]};
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return {bytes: await canvasBytes(c, 'image/png'), ext: 'png'};
}

async function emojiBytes(char) {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    g.font = '200px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(char, 128, 138);
    return canvasBytes(c, 'image/png');
}

/** Heights (mm) of the text boxes as the browser lays them out, so the PowerPoint boxes start at the right size. */
function measureText(book, page) {
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-99999px;top:0;width:1000px;visibility:hidden';
    host.innerHTML = pageHtml(book, page);
    document.body.appendChild(host);
    const out = {};
    const ps = pageSize(book, page);
    for (const el of host.querySelectorAll('.pb-item[data-id]')) out[el.dataset.id] = (el.offsetHeight / 1000) * ps.w;
    host.remove();
    return out;
}

/** Markdown -> paragraphs of runs, using the same parser as the editor so the two cannot drift apart. */
function blocks(md) {
    const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${mdToHtml(md)}</body>`, 'text/html');
    const runs = (node, fmt = {}, out = []) => {
        for (const c of node.childNodes) {
            if (c.nodeType === 3) out.push({text: c.textContent, ...fmt});
            else if (c.nodeName === 'BR') out.push({br: true});
            else if (c.nodeType === 1) runs(c, {...fmt, ...(c.nodeName === 'STRONG' ? {b: 1} : {}), ...(c.nodeName === 'EM' ? {i: 1} : {}), ...(c.nodeName === 'DEL' ? {strike: 1} : {}), ...(c.nodeName === 'CODE' ? {mono: 1} : {})}, out);
        }
        return out;
    };
    const out = [];
    for (const el of doc.body.children) {
        const tag = el.nodeName;
        if (/^H[1-3]$/.test(tag)) out.push({runs: runs(el, {b: 1}), mult: {H1: 1.7, H2: 1.35, H3: 1.15}[tag]});
        else if (tag === 'P') out.push({runs: runs(el)});
        else if (tag === 'UL' || tag === 'OL') [...el.children].forEach((li) => out.push({runs: runs(li), list: tag === 'UL' ? 'ul' : 'ol'}));
        else if (tag === 'BLOCKQUOTE') out.push({runs: runs(el, {i: 1}), quote: 1});
    }
    return out;
}

function runXml(r, size, color, family) {
    if (r.br) return '<a:br/>';
    if (!r.text) return '';
    const f = r.mono ? 'Consolas' : family;
    return `<a:r><a:rPr lang="en-US" sz="${size}"${r.b ? ' b="1"' : ''}${r.i ? ' i="1"' : ''}${r.strike ? ' strike="sngStrike"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${clean(f)}"/><a:cs typeface="${clean(f)}"/></a:rPr><a:t>${clean(r.text)}</a:t></a:r>`;
}

function paragraphXml(b, it) {
    const sz = Math.max(100, Math.round(it.size * (b.mult || 1) * 100));
    const algn = {left: 'l', center: 'ctr', right: 'r'}[it.align] || 'l';
    const ind = b.list ? ` marL="${mm(5)}" indent="-${mm(5)}"` : b.quote ? ` marL="${mm(4)}"` : '';
    const bu = b.list === 'ul' ? '<a:buFont typeface="Arial"/><a:buChar char="&#8226;"/>' : b.list === 'ol' ? '<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>' : '<a:buNone/>';
    const color = hex(it.color), family = face(it.font);
    return `<a:p><a:pPr algn="${algn}"${ind}><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${Math.round(it.size * 0.3 * 100)}"/></a:spcAft>${bu}</a:pPr>${b.runs.map((r) => runXml(r, sz, color, family)).join('')}</a:p>`;
}

/** A slide under construction: shapes, relationships and a running shape id. */
class Slide {
    constructor() { this.shapes = []; this.rels = []; this.next = 2; this.cache = new Map(); }
    id() { return this.next++; }
    rel(type, target) {
        const key = `${type}|${target}`;
        if (!this.cache.has(key)) { const id = `rId${this.rels.length + 2}`; this.rels.push({id, type: `${REL}/${type}`, target}); this.cache.set(key, id); }
        return this.cache.get(key);
    }
    xml() {
        return `${XML}<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="222222"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${GROUP}${this.shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr><p:transition advClick="0"/></p:sld>`;
    }
    relsXml() {
        return `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${this.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join('')}</Relationships>`;
    }
}

const xfrm = (x, y, w, h, rot = 0) => `<a:xfrm${rot ? ` rot="${Math.round((((rot % 360) + 360) % 360) * 60000)}"` : ''}><a:off x="${mm(x)}" y="${mm(y)}"/><a:ext cx="${mm(w)}" cy="${mm(h)}"/></a:xfrm>`;

export async function pptxBlob(book, {nav = true, contents = true, onProgress = () => {}} = {}) {
    const {zipSync, strToU8} = await import('/node_modules/fflate/esm/browser.js');
    const {w: W, h: H} = book.page;
    const strip = nav ? 14 : 0;
    const hasContents = contents && book.pages.length >= 3;
    const first = hasContents ? 2 : 1; // slide number of page 1
    const slides = [];
    const media = {};
    const mediaCache = new Map();
    const addMedia = (key, bytes, ext, prefix) => {
        if (!mediaCache.has(key)) { const name = `${prefix}${mediaCache.size + 1}.${ext}`; media[`ppt/media/${name}`] = bytes; mediaCache.set(key, name); }
        return mediaCache.get(key);
    };

    const button = (s, x, y, w, h, text, targetNo, {fill = '3A3A3A', color = 'FFFFFF', size = 1400} = {}) => {
        const id = s.id();
        const link = targetNo ? `<a:hlinkClick r:id="${s.rel('slide', `slide${targetNo}.xml`)}" action="ppaction://hlinksldjump"/>` : '';
        s.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Button ${id}" descr="${clean(text)}">${link}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(x, y, w, h)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${targetNo ? fill : '2C2C2C'}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="36000" tIns="0" rIns="36000" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" sz="${size}" dirty="0"><a:solidFill><a:srgbClr val="${targetNo ? color : '777777'}"/></a:solidFill><a:latin typeface="Segoe UI"/></a:rPr><a:t>${clean(text)}</a:t></a:r></a:p></p:txBody></p:sp>`);
    };

    // ---- contents slide -------------------------------------------------------------------------------------------------------------------
    if (hasContents) {
        const s = new Slide();
        const id = s.id();
        s.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Title"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(10, 8, W - 20, 22)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="en-US" sz="2400" b="1" dirty="0"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Segoe UI"/></a:rPr><a:t>${clean(book.title)}</a:t></a:r></a:p></p:txBody></p:sp>`);
        const n = book.pages.length, top = 36, rowH = 11, maxRows = Math.max(3, Math.floor((H + strip - top - 10) / (rowH + 2)));
        const cols = Math.ceil(n / maxRows), colW = (W - 20 - (cols - 1) * 4) / cols;
        book.pages.forEach((p, i) => {
            const col = Math.floor(i / maxRows), row = i % maxRows;
            button(s, 10 + col * (colW + 4), top + row * (rowH + 2), colW, rowH, `${i + 1} · ${p.title || ''}`.replace(/ · $/, ''), first + i, {size: 1300});
        });
        slides.push(s);
    }

    // ---- one slide per page ---------------------------------------------------------------------------------------------------------------
    for (let pi = 0; pi < book.pages.length; pi++) {
        onProgress(pi, book.pages.length);
        const page = book.pages[pi];
        const s = new Slide();
        const heights = measureText(book, page);

        // the paper: a solid rectangle, or a picture when the background is a gradient
        const bg = bgCss(page.bg);
        const bid = s.id();
        if (bg.startsWith('#')) {
            s.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${bid}" name="Page"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 0, W, H)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${hex(bg)}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`);
        } else {
            const {pageToCanvas} = await import('./export.js');
            const canvas = await pageToCanvas(book, {id: 'bg', bg: page.bg, items: []}, 100);
            const name = addMedia(`bg:${page.bg}`, await canvasBytes(canvas, 'image/jpeg', 0.9), 'jpeg', 'image');
            s.shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="${bid}" name="Page"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${s.rel('image', `../media/${name}`)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, W, H)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
        }

        // imported PDF / scan background image (aspect-preserving contain fit)
        const bgAsset = page.bgAsset && book.assets?.[page.bgAsset];
        if (bgAsset?.src) {
            const {bytes, ext} = await imageBytes(bgAsset.src);
            const name = addMedia(`bgas:${page.bgAsset}`, bytes, ext, 'image');
            const k = Math.min(W / (bgAsset.w || W), H / (bgAsset.h || H));
            const bw = (bgAsset.w || W) * k, bh = (bgAsset.h || H) * k;
            const bgId = s.id();
            s.shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="${bgId}" name="Scan background"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${s.rel('image', `../media/${name}`)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm((W - bw) / 2, (H - bh) / 2, bw, bh)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
        }

        const ps = pageSize(book, page);
        const fitK = Math.min(W / ps.w, H / ps.h);
        const offX = (W - ps.w * fitK) / 2;
        const offY = (H - ps.h * fitK) / 2;

        for (const it of page.items) {
            const id = s.id();
            const alt = clean(hasNarration(it) && it.narr.text ? it.narr.text : labelOf(it));
            let click = '';
            const snd = it.narr?.sound ? book.sounds?.[it.narr.sound] : null;
            if (snd) {
                const name = addMedia(`snd:${it.narr.sound}`, dataUrlBytes(snd.src), 'wav', 'audio');
                click = `<a:hlinkClick r:id="" action="ppaction://noaction"><a:snd r:embed="${s.rel('audio', `../media/${name}`)}" name="${clean(name)}"/></a:hlinkClick>`;
            }
            const cNvPr = `<p:cNvPr id="${id}" name="${clean(labelOf(it))}" descr="${alt}">${click}</p:cNvPr>`;
            const ix = offX + it.x * fitK, iy = offY + it.y * fitK, iw = it.w * fitK, ih = (it.h || it.w) * fitK;
            if (it.type === 'hotspot') {
                // Invisible clickable hit-zone for interactive PowerPoint playback
                if (click || hasNarration(it)) {
                    s.shapes.push(`<p:sp><p:nvSpPr>${cNvPr}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(ix, iy, iw, ih, it.rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`);
                }
                continue;
            }
            if (it.type === 'text') {
                const h = Math.max((heights[it.id] || it.size * 0.5) * fitK, 4);
                s.shapes.push(`<p:sp><p:nvSpPr>${cNvPr}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(ix, iy, iw, h, it.rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0"><a:spAutoFit/></a:bodyPr><a:lstStyle/>${blocks(it.md).map((b) => paragraphXml(b, it)).join('') || '<a:p/>'}</p:txBody></p:sp>`);
                continue;
            }
            let bytes, ext, x = ix, y = iy, w = iw, h = ih;
            if (it.type === 'emoji') { bytes = await emojiBytes(it.char); ext = 'png'; }
            else {
                const a = book.assets[it.asset];
                if (!a) continue;
                ({bytes, ext} = await imageBytes(a.src));
                const k = Math.min(iw / a.w, ih / a.h); // "contain", like the page
                w = a.w * k; h = a.h * k; x = ix + (iw - w) / 2; y = iy + (ih - h) / 2;
            }
            const name = addMedia(it.type === 'emoji' ? `em:${it.char}` : `as:${it.asset}`, bytes, ext, 'image');
            s.shapes.push(`<p:pic><p:nvPicPr>${cNvPr}<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${s.rel('image', `../media/${name}`)}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, y, w, h, it.rot)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
        }

        // the navigation strip: previous, "3 / 12" (back to the contents), next
        if (nav) {
            const sid = s.id();
            s.shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${sid}" name="Navigation strip"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, H, W, strip)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="222222"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`);
            const bw = Math.min(30, W * 0.22), by = H + 2, bh = strip - 4;
            button(s, 4, by, bw, bh, '◀', pi > 0 ? first + pi - 1 : (hasContents ? 1 : 0), {size: 1600});
            button(s, W / 2 - bw / 2 - 5, by, bw + 10, bh, `${pi + 1} / ${book.pages.length}`, hasContents ? 1 : 0, {size: 1300});
            button(s, W - 4 - bw, by, bw, bh, '▶', pi < book.pages.length - 1 ? first + pi + 1 : 0, {size: 1600});
        }
        slides.push(s);
    }
    onProgress(book.pages.length, book.pages.length);

    // ---- the package ------------------------------------------------------------------------------------------------------------------------
    const files = {};
    const put = (path, text) => { files[path] = strToU8(text); };
    const n = slides.length;
    put('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="wav" ContentType="audio/wav"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`);
    put('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`);
    put('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${clean(book.title)}</dc:title><dc:subject>picture-book ${clean(book.id)}</dc:subject><dc:creator>picture-book</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</dcterms:created></cp:coreProperties>`);
    put('docProps/app.xml', `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>picture-book</Application><Slides>${n}</Slides></Properties>`);
    put('ppt/presentation.xml', `${XML}<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${mm(W)}" cy="${mm(H + strip)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
    put('ppt/_rels/presentation.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="slideMasters/slideMaster1.xml"/>${slides.map((_, i) => `<Relationship Id="rId${i + 2}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 2}" Type="${REL}/presProps" Target="presProps.xml"/><Relationship Id="rId${n + 3}" Type="${REL}/theme" Target="theme/theme1.xml"/></Relationships>`);
    // "Browsed at a kiosk": clicking does not advance, only the buttons (links) do
    put('ppt/presProps.xml', `${XML}<p:presentationPr ${NS}><p:showPr loop="0" showNarration="1"><p:kiosk/><p:sldAll/></p:showPr></p:presentationPr>`);
    const clr = (n, v) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`;
    const fills = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3);
    put('ppt/theme/theme1.xml', `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Picture Book"><a:themeElements><a:clrScheme name="Picture Book"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>${clr('dk2', '44546A')}${clr('lt2', 'E7E6E6')}${clr('accent1', '00C9A7')}${clr('accent2', 'ED7D31')}${clr('accent3', 'A5A5A5')}${clr('accent4', 'FFC000')}${clr('accent5', '5B9BD5')}${clr('accent6', '70AD47')}${clr('hlink', '0563C1')}${clr('folHlink', '954F72')}</a:clrScheme><a:fontScheme name="Picture Book"><a:majorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Segoe UI"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Picture Book"><a:fillStyleLst>${fills}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fills}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`);
    put('ppt/slideMasters/slideMaster1.xml', `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`);
    put('ppt/slideMasters/_rels/slideMaster1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="${REL}/theme" Target="../theme/theme1.xml"/></Relationships>`);
    put('ppt/slideLayouts/slideLayout1.xml', `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
    put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`);
    slides.forEach((s, i) => { put(`ppt/slides/slide${i + 1}.xml`, s.xml()); put(`ppt/slides/_rels/slide${i + 1}.xml.rels`, s.relsXml()); });
    Object.assign(files, media);

    const zipped = zipSync(files, {level: 6});
    return new Blob([zipped], {type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'});
}
