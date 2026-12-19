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
- **Folder combos**: Category, Subcategory, 3rd, and 4th folder fields use an editable combo
  (`_renderFolderCombo`) combining an input with a companion dropdown picker. Typing directly
  enforces existing matches (exact, case-insensitive, or substring). For 1st level (Category),
  typing just a number (e.g. `1` or `01`) matches existing categories by number prefix regardless
  (e.g. `1` matches `01_finance`). Unmatched entries are accepted as new values and registered in
  the tree. Loading documents (`_scanFolder`) automatically updates and refreshes the tree.
- **Folder Setup & Status Indicators**:
  - All folder pickers are categorized under the Settings drawer (`.tools-drawer`):
    - 📂 **Scan Inbox Folder** (incoming scans, images, PDFs, rescan, grant access, file chooser fallback)
    - 📁 **Master Documents Archive** (destination archive tree, rescan structure, grant access)
    - 📦 **Shared Hoard Store** (optional physical/digital binder & #ID tracker store)
  - **Auto-collapse**: If both Scan and Master documents folders are allowed (handles granted), the
    Settings drawer automatically collapses to keep the workspace clean; if either is unselected or needs
    permission, it stays open.
  - **Top Bar Status Indicators**: The compact toolbar displays live status pills with emojis and dots:
    `📂 Scans` (🟢/🔴/🟡), `📁 Master` (🟢/🔴/🟡), and `🧠 Brain` (🟢/🔴). Clicking any status pill
    smoothly opens the Settings drawer directly to that category.

## Mobile and non-FSA fallbacks

- **File Input Fallback**: On browsers lacking the File System Access API (`showDirectoryPicker`),
  users can load documents via standard multi-file picker (`<input type="file" multiple>`).
- **Demo Mode**: `_loadDemoMode()` synthesizes realistic documents directly on HTML5 canvases
  (Telekom Internet invoice, Finanzamt income tax assessment, Techniker Krankenkasse membership certificate)
  complete with embedded OCR text and pre-staged fields. Users can test the complete archiving workflow
  without needing to select or upload any files.
- **Filing without FSA**: If filed without a directory handle (in Demo Mode or file input fallback),
  documents are built with metadata/OCR layers and downloaded directly (`triggerDownload`) rather
  than failing.
- **Mobile View & Split Proportions**:
  - **Exact 100vh Layout & Dynamic 40/60 Flex Ratio**: Mobile view uses pure flexbox (`display: contents` on wrapper panels) to strictly dock the 46px action bar at the viewport bottom without overflow (`offscreenBy: 0px`). The top toolbar/banners occupy their natural height, and the remaining space is divided strictly 4:6 (40% for PDF `.split-left`, 60% for fields `.organize-scroll-body`).
  - **Visible Legal Links (Privacy & Impressum)**: Integrated directly into `.actions-left` alongside `🗑️ Trash` and in the Settings panel header, eliminating floating fixed-overlay z-index conflicts and ensuring they are always visible and clickable without blocking bottom action buttons.
  - **Sticky Action Bar**: Action buttons (`[🗑️ Trash]`, `[◀ 1/N ▶]`, `[🧠 Brain it]`, `[✓ File it]`) stay permanently visible in the docked 46px bottom action bar.
  - **Independent Scrollable Edit Pane**: Form fields scroll inside `.organize-scroll-body` without shifting the action buttons offscreen.
  - **Zoom Combobox & 2x Zoom**: Zoom percentage is a dropdown combobox (`<select class="zoom-select">`) with preselected `↔ Width` (fit width), `100% (1x)`, `150% (1.5x)`, `200% (2x)`, and `300% (3x)`, accompanied by `−` and `＋` stepper buttons.
  - **Page Zoom Removed on Mobile**: Microscopic "📄 Page" fit zoom is completely removed on mobile where full-page A4 scaling was illegibly small; double-tap on mobile toggles between `↔ Width` and `200% (2x)`.
  - **Zoom Bar & Page Navigation**: Small `[◀] p.1/2 [▶]` page controls are embedded in `.split-zoom-bar`. The redundant fullscreen `Expand` button is removed so document preview and edit fields remain visible side-by-side / stacked.
  - **Strictly Single-Line Toolbar**: Top toolbar (`📂 Scans`, `📁 Master`, `🧠 Brain`, `✨ Demo`, `⚙️ Settings`, `🗂 Split/Grid`) stays on a single horizontal row (`flex-wrap: nowrap`, horizontal scroll); non-functional top search input removed.
  - Mobile layout (`@media (max-width: 650px)`): Folder rows stay on **a single compact line** with
    `<tc-folder-picker>`, inputs and companion buttons (`.pull-btn`, `.revert-btn`) share a standardized
    **32px height**, and field grid collapses to single column without horizontal overflow.
  - Single top toolbar with status dots (`📂 Scans`, `📁 Master`, `🧠 Brain`, `✨ Demo`, `⚙️ Settings ▴/▾`),
    eliminating redundant summary bars. Settings panel automatically collapses once folders are connected.
  - Smart folder picker component (`<tc-folder-picker>`): 32px input with integrated arrow toggle, auto-matches
    number prefixes (e.g. "1" -> "01_Finanzamt_Tax") for Category level, supports typing custom new folders
    (`✨ Create new: ...` with `[new]` badge), and clears to `(None / Root)`.
  - **Mobile Touch-Scroll & Popout**: On screens `<= 650px`, the picker renders as a full-width bottom-sheet modal
    with dark backdrop, header, and search filter to prevent offscreen clipping. Touch scrolling uses `@click` instead
    of `@pointerdown`, preventing dragging from accidentally selecting what was first tapped.
  - **Smart Party Pickers & `doc-organizer.json`**:
    - `who` (Sender) and `toWhom` (Recipient) use `<tc-folder-picker>` populated with known parties (`_knownWho`, `_knownToWhom`).
    - Settings, series history, and parties are saved to `doc-organizer.json` directly inside the documents folder (`_destFolderHandle` or `_folderHandle`) and automatically loaded on folder connection.
  - **OCR Text Tab**:
    - The split preview area features dedicated tabs: `[📄 Document]` and `[📝 OCR Text]`.
    - Clicking `[📝 OCR Text]` displays full-size, legible monospace OCR text with a `📋 Copy Text` button, replacing cramped text previews.

### Card Mode vs Grid Mode & On-Demand Loading
- **Card / Split Mode (`_viewMode === 'split'`)**:
  - Dedicated single-document focus view with 40% preview, 50% form fields, 10% bottom action bar.
  - Loads **one document at a time on demand** (`_ensureEntryLoaded(idx)`); avoids background queue freezes or pre-rendering thumbnails for hundreds of unviewed files.
  - Bottom action bar squeeze navigation `[◀] (idx + 1) / total [▶]` steps sequentially through documents via `_goToNextDocument()` and `_goToPrevDocument()`.
  - "Load More" button is never shown in Card / Split Mode.
- **Grid Mode (`_viewMode === 'grid'`)**:
  - Multi-card overview showing document cards in a responsive grid.
  - Paginated in batches of 10 items (`_loadMoreEntries(10)`).
  - "Load More" button appears exclusively at the bottom of the grid view when additional items remain.
- **Worker Safety & Queue Resilience**:
  - Web workers in `_workerPool` have explicit `worker.onerror` handlers and 6-second watchdog timeouts to prevent infinite stalls on corrupted files or failed initialization.

## Card / Split Mode & Mobile Experience

- **Split Mode Layout**:
  - Compact top toolbar (~34px) with status indicators (dots for Scans, Master, Hoard, Brain) and quick toggles.
  - Automatically collapses the settings drawer once folders are configured or files/demo are loaded. Opening settings displays an overlay modal rather than shifting page content.
  - Proportions: ~40% Document Preview, ~50% Sticky Edit Pane, ~10% Bottom Actions Bar.
- **Controls & Toolbars**:
  - `✂️ Adjust` and `⤾ 90°` rotate buttons live directly inside the document preview zoom header.
  - Zoom pan and drag: `.split-iframe-container` uses `justify-content: flex-start` with image `margin: auto` to prevent flexbox negative coordinate cutoff (scroll data loss). Zooming centers `scrollLeft`, allowing smooth bi-directional dragging (left-to-right and right-to-left) via touch or mouse pointer panning (`cursor: grab/grabbing`).
  - Consolidated PDF view action: on mobile, provides a single `↗ Open PDF` link opening the blob URL in a new tab; on desktop, defaults to embedded PDF viewer iframe with an image/iframe toggle.
  - Streamlined organize pane: top `.status-row` removed to maximize form height; pane starts directly with Series and Folder fields.
  - Bottom action bar cleanly reordered: `[🗑️ Trash]` in the left corner, document pagination (`[◀] 1/N [▶]`) in the center, and `[🧠 Brain it]` + primary action `[File it]` / `[✓ Refile]` in the right corner. Clicking `File it` automatically advances to the next document (`p. 1/N`) in split view.
  - Legal links (Privacy / Impressum): on mobile (`_isMobileContext`), rendered at the top replacing the redundant "Listing files..." status line, keeping the bottom action bar ultra-compact with zero overflow; on desktop, rendered at the bottom in `.actions-left` and the status line remains on top.
- **Required Fields & Deactivation Guidance**:
  - Required fields (`Date *`, `Category *`, `What *`, `Who *`) are marked with an asterisk.
  - Inputs listen to `@input` and `@change` for immediate reactivity and unblocking.
  - `File it` button dynamically switches variant and label: `✓ File it` / `✓ Refile` with primary accent when ready, or secondary with missing fields hint when incomplete.
  - Background thumbnail generation (`isStillLoading`) never blocks filing once mandatory fields are present.
- **Hoard Integration & Auto-Minting**:
  - Hoard configuration and auto-minting toggle ("Automatically mint & assign Hoard #ID when filing") live in the Settings drawer under `#settings-hoard`.
  - When enabled and a Hoard store is connected, Hoard #IDs are minted during `File it` execution (`_writeOne`).
- **Form Enhancements**:
  - **All Fields One-Liner**: Every field row (Category, Subcategory, 3rd, 4th, Date, Amount, Expiry, Due, What, Who, To Whom, Importance, IDs, Extra) is a compact 32px horizontal one-liner.
  - **Shortnames & Fixed 68px Label Width**: Labels are fixed to 68px width with shortnames (`📁 Cat *`, `📂 Sub`, `🗂 3rd`, `📁 4th`, `📅 Date *`, `💶 Amt`, `⌛ Exp`, `⏰ Due`, `📝 What *`, `🙋 Who *`, `📨 To`, `⭐ Imp`, `🔢 IDs`, `➕ Extra`, `🔁 Series`, `📦 Hoard`) to prevent label wrapping or two-line jumps.
  - **Date Field Tinting (No Square Emoji)**: Replaced the preceding square indicator with direct border and background tinting on the `<input>` element (`.date-input.ok` subtle green, `.date-input.bad` subtle amber, `.date-input.empty` neutral).
  - **Shared Combobox & Modal Picker (`<tc-combo>` in `/components/combo/combo.js`)**: Extracted as a shared web component (`<tc-combo>` with backwards-compatible alias `<tc-folder-picker>`). Prefills search input with the current scanned/bot value and autoselects it on open so the user can immediately type to overwrite. If changed, a `↺ Restore` button appears next to the search box to recover the initial scanned value in case of a typo. Uses `visualViewport` tracking to stay cleanly positioned above the mobile on-screen keyboard, integrated `Fuzzysort` for real-time fuzzy search, and dynamic `✨ Create new: "..."` when no exact match exists.
  - **Single-line Series Row with Trash**: Compact single line with `<tc-combo>`, a dedicated `🗑️` delete button to the left of the `✓ Save` autosave checkbox for forgetting the active series, plus individual `🗑️` delete buttons inside the picker list.
  - **Importance Field**: Dropdown with 4 tiers (`⭐ Ultimate (Signed / Legal)`, `⚡ High (Contracts / Taxes)`, `📄 Normal (Bills / Invoices)`, `📋 Low (Receipts / Info)`), persisted in Markdown front matter and series history.
  - **Single-line Hoard**: Reduced to a single row showing `#ID` badge (or `+ Mint #ID`) and quick link to VibeCheck Hoard.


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
