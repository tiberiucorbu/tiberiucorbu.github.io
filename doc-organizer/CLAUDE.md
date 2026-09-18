# Doc Organizer — LLM Context

## What this is

Document page management tool for organizing scanned documents. Select a folder, view all pages from PDFs and images, adjust/crop/rotate/OCR individual pages, select and reorder pages across sources, and export as a searchable PDF. Entirely client-side.

## Architecture

- **Lit web component** (`<tc-doc-organizer>`) in `doc-organizer.js`
- **OCR**: shared PaddleOCR engine from `/components/ocr-engine/`
- **PDF writing**: `pdf-lib` (MIT) for creating searchable PDFs with invisible text layer
- **PDF reading**: `pdfjs-dist` for rendering source PDF pages + reading embedded text layer on scan
- **Storage**: IndexedDB (`scan-store.js`) for persisting scan sets
- **File access**: File System Access API with `readwrite` mode for saving back to originals
- **Brain**: shared text-gen pipeline from `/components/brain/` for title extraction + folder classification

## Data model

### `_files` — flat array of individual pages
Each PDF is expanded into separate page entries during folder scan. Each entry:
```
{name, handle, thumbUrl, size, type:'image', source, pageNum, totalPages, file, rotation, ocrData?, modified?}
```
- `handle` — FSA FileSystemFileHandle to the original file (for save-back)
- `source` — original filename (all pages from same PDF share this)
- `modified` — true if rotated/cropped/quality-reduced (shows orange border on card)

### `_sources` — computed getter
Groups `_files` by `source` field into `[{name, pages: [{index, ...}]}]`. Used for rendering polaroid cards.

### `_selectedPages` — ordered Array of file indices
Order determines the output PDF page order. NOT a Set — array order matters.

### `_usedPages` — Set of indices
Pages that have been saved/downloaded. Shown with "Used" badge on cards.

## UI structure

### Polaroid source cards
- White background, shadow, rounded corners
- Large preview of active page
- Mini filmstrip of all pages (horizontal scroll, left/right arrows)
- Per-source checkbox (select all pages) + per-page checkboxes in filmstrip
- Footer: source name, page count, searchable indicator (green/orange/red dot), OCR button, rotate-all buttons (left/right/180), Save button

### Selection filmstrip (sticky bottom)
- Horizontal strip of selected pages in order
- Each item: thumbnail, source name, page number, searchable dot, OCR text snippet
- Controls per item: `[<] [position input] [>]` for reorder, x to remove
- Auto-order presets above filmstrip:
  - **Flatbed**: interleaves fronts + reversed backs `[F1,F2,F3,B3,B2,B1] → [F1,B1,F2,B2,F3,B3]`
  - **Booklet**: separates spread pairs `[1,N,2,N-1,...] → [1,2,...,N-1,N]`
  - **Reverse**: flips order
- Date quick buttons: extracted from OCR, click prefixes to filename
- Save bar: filename input + Download PDF + Save to DB

### Inline editor (expands within active card)
- Corner quad: 4 draggable corners for crop/perspective (SVG overlay with `viewBox="0 0 100 100"`)
- Snap mode: adjacent corners follow on shared axis
- Auto-detect: rectangular = crop, skewed = perspective warp
- Rotate: -90, micro (-1, -0.5, -0.1, +0.1, +0.5, +1), +90, direct input
- Quality slider (default 100%)
- OCR button (single page)

## Series history (`series-history.js`)

Remembers the **whole form** of every document you file so the next one in the same
series (this month's invoice, next year's contract) can be put back with one click.

- Stored in the existing IndexedDB **config** store under `series-history` — no schema bump.
- **One entry per series, not per document.** `seriesKey` = `category|subCategory|thirdLevel|who|what`;
  refiling the same series updates the entry and bumps `count` instead of duplicating it. Capped at 60.
- `SERIES_FIELDS` is everything on the form — folders, title, what, who, toWhom, amount,
  ids, expiry, due, time, additional — plus the custom metadata pairs. **`date` is stored
  but never loaded back** (`KEPT_NOT_LOADED`): it belongs to the document in front of you.
- **`↺ Load` overwrites.** An earlier version filled only empty fields, which looked
  broken because `_autoStage` pre-fills category and the brain fills what/who — the
  patch came back empty every time. Loading is an explicit action; it must visibly act.
- `seriesDiff` drives the per-field `↺` buttons (`_renderPull`) so one field can be
  pulled without loading the rest. `💾 Save` records the form without filing — that is
  how the **first** document of a series gets in, before anything has been filed. It
  needs a folder, who or what to key on, and says so instead of failing silently.
- `_activeSeriesKey` picks in order: what the user chose → what the document looks like
  → **the last saved series**. Filing a run of related documents needs no pick at all.
- `suggestSeries` scores history against filename + OCR text + already-set fields;
  returns `null` below a score of 3, so a random scan never inherits someone else's series.
- Automatic pre-fill during `_autoStage` (`_seriesDefaultsFor`) still fills *empty*
  fields only, and takes precedence over the cruder `_lastUsed*` fallbacks.
- `_suggestCache` memoises suggestions per source; **clear it whenever history changes**
  (`_fileAway`, `_saveSeries`, `_forgetSeries`) or the grid keeps showing stale matches.

## One document, one file

Filing attaches the metadata markdown **inside** the PDF (`pdfDoc.attach`, built by
`_buildDocumentMd`), so a filed document is never a document plus a sidecar.

- The front matter carries every form field *and* the custom metadata pairs, written
  as `x_<field_name>`. `parseMdFrontMatter` reads them back into `metadata`.
- `thumb-worker.js` calls `pdf.getAttachments()` on page 1 and posts `mdText`, which is
  how a re-scanned document restores its fields. A legacy `<doc>.md` sidecar is the fallback.
- **Sidecars are not documents.** `_scanFolder` moves any `.md` whose basename matches
  another entry into `this._sidecars` instead of `_allEntries`. Left in, it would group
  into the same source (`baseName` collision), show up as an extra page, and get written
  out a second time as `<newname>.md`. Filing or trashing removes it (`_removeSidecar`).

## Destination collisions

`_checkConflict` (debounced from `_updateOrganize`) resolves the destination folder
without `create` and probes `getFileHandle` for each extension in the group. A hit puts
the path in `_conflicts[srcName]`, which shows the 🚫 note and disables **File it** in
both the panel and the editor. `_writeOne` re-checks at write time — *after* the refile
cleanup, so refiling to the same name is allowed while landing on another file is not.

## Dates

Everything becomes `YYYY-MM-DD`; day-first formats sort uselessly otherwise.
`parseDateToIso` handles `11.04.2024`, `11/4/24`, `11042024`, `110424`, `20240411`,
`11 Apr 2024`, `11th April 2024`, `Apr 11, 2024`, `Montag, 11. April 2024` (English +
German month names), with day-first when ambiguous and a swap when the first number is
clearly a month. `findDateInText` hunts inside filenames and OCR text — note the patterns
use explicit non-alphanumeric edges, since `\b` treats `_` as a word character and
filenames are full of them. `_updateOrganize` normalizes date/expiry/due on **every**
path (filename, OCR, brain, markdown, series, typing), so a date that arrives in any
format is fixed once and stays fixed. `allowPartial` (typing only) fills missing parts
from today: `11 3` → this year, `11` → this year and month.

**Bounds are checked, always.** Every path returns through `isoIfValid`, which rejects
impossible calendar dates (`2024-02-31`) as well as out-of-range parts. An ISO-shaped
string whose month can't be a month is treated as a swap and repaired
(`2002-17-08` → `2002-08-17`); one that can't be salvaged (`2002-17-81`) is kept
verbatim, shown with the orange square, and — this is the part that matters — `isIsoDate`
keeps the document out of `ready`, so it cannot be filed under a nonsense filename.

## Key methods

| Method | Purpose |
|--------|---------|
| `_scanFolder` | Reads directory, expands PDFs into individual page entries |
| `_toggleSelect` | Add/remove page from `_selectedPages` array |
| `_toggleSourceSelect` | Toggle all pages of a source |
| `_moveToPosition` | Jump a page to exact position in selection |
| `_autoOrderFlatbed/Booklet/Reverse` | Auto-reorder presets |
| `_rotateAllPages` | Batch rotate all pages of a source |
| `_runOcrAll` | Batch OCR all pages of a source (skips already processed) |
| `_applyCorners` | Auto-detect crop vs perspective from corner positions |
| `_saveToOriginal` | Write modifications + OCR back to original file via FSA |
| `_downloadPdf` | Build multi-page PDF with pdf-lib (JPEG images + invisible OCR text) |
| `_collectedDates` | Getter — scans all selected pages' OCR for dates |
| `_prefixDate` | Prepends a date string to the filename |
| `_openOrganize` | Collects source OCR text, asks brain for title + category, opens organize panel |
| `_openSplit` | Grid card click — focuses that source and switches `_viewMode` to `split` |
| `_applySeries` | Loads a remembered series onto a document; `{only: field}` pulls one field |
| `_saveSeries` | Remembers the current form as a series without filing |
| `_seriesDefaultsFor` | Series-based defaults used while staging a newly scanned source |
| `_buildFileBaseName` / `_destPathFor` | Destination name + folder path (shared by filing, preview and conflict check) |
| `_checkConflict` | Flags a destination that is already occupied; disables **File it** |
| `_buildDocumentMd` / `parseMdFrontMatter` | Metadata markdown attached inside the PDF, and back out |
| `_removeSidecar` | Deletes a legacy `<doc>.md` once its content lives in the PDF |
| `_fileAway` | Writes renamed copy into category subfolder + removes original via FSA |

## Form binding gotchas (these broke series load)

- **`?selected` on `<option>` does not move a select.** It writes the *attribute*,
  i.e. `defaultSelected`; once a select has been touched the browser ignores it, so a
  programmatic change (loading a series) left the old choice on screen while state had
  already changed. Use **`.selected`** — the property — everywhere. `folderOptions()`
  renders every folder select and always marks exactly one option, including the empty one.
- **A value that isn't among the options can't be selected.** A series can name a folder
  that doesn't exist in this destination yet, and the category list is rebuilt from disk
  by `_scanMasterStructure`, so `folderOptions` always offers the current value, labelled
  `(new)`. The editor panel used the hard-coded `CATEGORY_FOLDERS` rather than the merged
  `_categories`, which had the same effect — it now uses `_categories`.
- **`.value` is skipped when Lit's cached value already matches.** Type into a field
  without blurring, then load a series whose value equals what Lit last committed, and
  the typed text stays on screen. Text inputs use **`live()`** (`lit/directives/live.js`,
  in the importmap) so the DOM is compared instead of the cache.
- The 3rd folder is a `<select>` now, not an input with a `datalist` — a datalist is only
  a suggestion list, it never shows the current value as chosen. `✎` prompts for a new name.

## SVG gotcha

SVG `<polygon points>` does NOT accept `%` values. The quad overlay uses `viewBox="0 0 100 100"` so corner values (0-100) map directly as unitless coordinates.

## Files

| File | Purpose |
|------|---------|
| `doc-organizer.js` | Main component (all UI, logic, PDF generation) |
| `series-history.js` | Remembered document series + suggestion/fill helpers |
| `scan-store.js` | IndexedDB CRUD for scan sets |
| `index.html` | Entry point with importmap |

## Dependencies (via importmap)

- `lit` — web components
- `pdf-lib` — PDF creation with text layer (`/node_modules/pdf-lib/dist/pdf-lib.esm.min.js`)
- `pdfjs-dist` — PDF page rendering
- `onnxruntime-web/webgpu` — ONNX inference for OCR
- `paddleocr` — OCR service wrapper
