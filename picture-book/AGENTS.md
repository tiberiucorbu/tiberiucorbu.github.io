# picture-book — illustrate a story page by page

Its own tool (the preschool "Sticker Board" in `preschool-games/stickers` is untouched). A book has an id (`pb-xxxxxx`), a paper size and
pages (`pg-xxxxxx`); each page has a background and items: `emoji`, `image` (cutouts included) and `text` (Markdown).
Standalone browser picture-book builder; exports carry element ids and narration metadata cleanly.

- `model.js`: data model, sizes, fonts, backgrounds, `pageSize(book, page)` (per-page physical mm override for imported PDFs/scans, falling back to `book.page`), `manifest(book)`. **Coordinates are mm on the page**, text size is pt.
  Images are not inside items but in `book.assets` (`{src: dataUrl, w, h, orig?}`), so undo snapshots (`JSON.stringify(pages)`) stay small.
- `magic-wand.js` & `pdf-import.js`: shared PDF (`pdfjs-dist`) and scan importer (stores exact per-page `page.page = {w, h}` so portrait, landscape, and mixed-orientation PDFs never skew), aspect-preserving canvas renderer, and Magic Wand (color-blob polygon trace & text-block tight box).
- `render.js`: the single place that decides how a page looks (`itemBox`, `itemInner`, `pageHtml`, `exportHtml`). Positions are % of the
  page, sizes are `cqw` (the page is a size container), so editor, thumbnails, HTML and PDF are the same picture at different sizes. Background scans use `object-fit: contain`.
  In digital Read mode and exported HTML (`.pb-digital`), `hotspot` zones stay invisible until hovered/tapped (with `clip-path: polygon(...)` accurate hit testing for polygons and an optional `👁 Show zones` toggle), and are omitted from exported PDFs (`hideHotspots: true`).
- **Interactive Zones & Hosted Mode (`hosted` attribute)**: `tc-picture-book` includes a `🎯 Zones` tab and top-bar drawing tools (`✋ Select`, `⬜ Box`, `⬡ Poly`, `🪄 Wand`, `🖍 Marker` powered by **SAM 2.1 Hiera-Tiny** in `/components/sam2` — Apache-2.0, encodes each page once and decodes clicks/strokes in ~20–50 ms — or freehand paint, plus `📄 Import PDF / Scan`), zoom (`−/100%/＋` & Ctrl+wheel), editable per-page dimensions, and offscreen bleed support so standalone digital books can define clickable narrated regions over illustrations or scans. Setting `hosted` embeds the full illustrator inline inside companion tools, exposing `.badges`, `book-change`, `selection-change`, `page-change`, `item-created`, cancelable `item-tap`, and `<slot name="inspector-item">` / `<slot name="palette-bottom">` / `<slot name="top-tools">` without duplicating the editor.
- `markdown.js`: tiny escaped Markdown subset (headings, bold, italic, strike, code, lists, quotes). No raw HTML, no links.
- `export.js`: HTML (self-contained, prints at true size, embeds a `picture-book-manifest` JSON; if anything is narrated it also inlines the narrator script and becomes a tappable "virtual book"), PDF (each page is rendered by the browser
  through an SVG `foreignObject` to a canvas, then embedded as JPEG with pdf-lib, loaded by full `/node_modules/...` path; text in the PDF
  is not selectable), `.book.json` backup (with images), pairing manifest (ids + page texts).
- `store.js`: IndexedDB (`picture-book`), autosave 600 ms after a change; last open book remembered.
- `picture-book.js`: `<tc-picture-book>`: palette (emoji from `website-commons/media/emoji-lib.json`, pictures, the shared sticker library
  `<tc-sticker-manager>`, text presets), stage (drag, resize and rotate handles, Shift snaps the turn, arrows nudge, Ctrl+Z/Y/D, Delete),
  inspector (page background; item text/font/size/colour/align, position, layer, duplicate), page strip, books dialog, undo/redo.
- Cutouts: `website-commons/js/cutout.js` `removeBackground(dataUrl, {soft})` (U²-Net-P from `components/u2net`), shared with
  `tc-sticker-manager` (which now calls it, same default behaviour). The book uses `soft: true` (smoother edge). "Save to my stickers" writes to the
  library (`sticker-store.js`).
- Fonts are system fonts only (offline, nothing downloaded); the exported HTML uses the viewer's fonts too, the PDF is a raster so it keeps the look.

- **Narration:** any element can have `narr: {text, lang, sound}` (+ optional `label`). `sound` points into `book.sounds`
  (`{src: WAV data URL, secs, name}`; recordings and files go through `website-commons/js/wav.js` `toWav`, mono 22.05 kHz).
  `narrate.js` `createNarrator` is dependency-free on purpose: the editor and the HTML export (via `createNarrator.toString()`) run the same code.
  "▶ Read" mode: panels hidden, tapping an element narrates it (recording first, else the text by `speechSynthesis`), one at a time, with a pulsing highlight;
  "Read this page" goes through narrated elements top to bottom. Each element has a stable id (`it-xxxxxx`); `manifest(book)` (format `picture-book-manifest/2`)
  lists every page's `elements` with id, type, label, position and narration summary.

- **Layout tools:** Shift+click multi-selects (`sel` is the primary element, `also` the rest; dragging, arrows, Delete and Ctrl+D act on the group; Ctrl+A selects all).
  Align / distribute (`align()`, `distribute()`) work on real bounding boxes measured from the DOM (`_bboxes`, so rotated and auto-height text are right):
  one element aligns to the page, several to their own bounds unless "to the page" is ticked. **Guides** are book-wide (`book.guides = [{id, axis:'x'|'y', pos mm}]`),
  made by dragging from the rulers or the Guides buttons (＋|, ＋―, ＋Margins = 10 mm), moved by dragging, deleted by dragging off the page; never exported.
  **Snapping** (`_targets`, `_snapAxis`, 6 px threshold): while moving, the group's left/centre/right and top/middle/bottom snap to page edges+centre, guides and the
  other elements' edges+centres; resizing snaps the right edge (unrotated only); Alt skips snapping; snap lines are drawn while snapping. Guides can be locked (`locked: true`): they cannot be moved, edited or deleted, they ignore the pointer (`pointer-events: none`, so they never get in the way of moving elements) but still snap. Undo snapshots are `{pages, guides, size, page, title}` (`_snapshot`/`_restore`, 100 steps; typing is one step per burst via `_burst`); images and sounds are not in it because they only grow. Autosave: `_changed()` saves 300 ms after the last change, and `pagehide`/`beforeunload`/tab-hidden flush at once.

- **PowerPoint export (`pptx.js`):** a BOOK in .pptx form, not a slideshow. OOXML written by hand, zipped with `fflate` (already in node_modules, loaded by full path).
  Slide = page (mm -> EMU, rotation kept) + a 14 mm dark navigation strip below it (◀, "3 / 12" back to the contents, ▶ as `ppaction://hlinksldjump` links, disabled at the ends);
  a contents slide (3+ pages) links to every page; `<p:transition advClick="0"/>` on every slide and `<p:kiosk/>` in presProps so a click does not advance;
  a narrated element with a recording gets a "play sound" click action (`a:hlinkClick` > `a:snd`, WAV) so re-tapping repeats it. Text stays real text (Markdown mapped
  from the same `mdToHtml` through `DOMParser`), emoji and gradient backgrounds become pictures, narration text goes in the alt text (no notes pages).
  Text box heights are measured from the browser layout. **Only structurally verified** (well-formed parts, relationship targets, content types, ids); nobody has opened it in PowerPoint yet,
  and Google Slides/LibreOffice will ignore the kiosk setting and probably the sound actions.

- **Embeddable (`embedded` attribute), used by PDF Adjust:** `<tc-picture-book embedded .pageSize=${{w,h}}>` is a scratch editor for one or more blank pages: no books list, exports,
  narration or storage (`_changed` does not save, the last-book key is untouched). It fires `illustration-save` {pdf: Blob (one page per illustration page via `pdfBlob`), pages, size}
  and `illustration-close`. `pdf-adjust` lazy-imports it (`import('../picture-book/picture-book.js')`) from the Pages tab ("🎨 New illustration page…", sized like the current page,
  inserted after it with pdf-lib `copyPages`/`insertPage`) and from its empty start screen (a new PDF, A4). The module imports `unsafeHTML` by full `/node_modules/lit-html/...` path,
  so embedding pages need no extra import-map entries. Standalone page: `<html class="fullscreen">`, the editor fills the window (`:host` is a flex column; `.work` takes the rest; below 900 px it scrolls).

- **Re-editing illustration pages in PDF Adjust:** `illustration-save` also returns `sources` (one self-contained one-page book JSON per page, `_pageSources()`: only the
  pictures that page uses, plus the originals behind cutouts). PDF Adjust writes each source into the PDF as a flate stream hanging off the page dictionary
  (`/PictureBookSource`, helpers `writeIllustrationSource`/`readIllustrationSource`); pdf-lib `copyPages` carries unknown page keys, so the source follows the page through
  move / extract / merge / split, download and reload. `_scanIllustrations()` runs after every `_loadInputFile` and fills `_illusPages` (🎨 badge in the Pages tab, "Edit illustration"
  in the top bar and sidebar, double-click on a page card). Editing passes `.source` to the embedded editor and **replaces the page in place**; pages added while editing follow it.
  Lost on purpose-built raster operations (perspective crop, compress) because those rebuild the page; a CropBox crop keeps it, but re-editing then starts from the full authored page.

Not done: text in the PDF as real text, per-item shadows/outlines, page templates, drag-reorder of pages, mobile pinch gestures.
