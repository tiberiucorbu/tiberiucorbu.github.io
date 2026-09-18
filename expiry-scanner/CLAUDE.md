# Expiry Scanner — LLM Context

## What this is

Document scanning tool that extracts expiry dates, field values, and creates calendar reminders. Entirely client-side — images never leave the device.

## Architecture

- **Lit web component** (`<tc-template-editor>`) in `template-editor.js` (~2050 lines)
- **OCR**: PaddleOCR v5 via ONNX runtime (shared component at `/components/ocr-engine/`)
- **Template matching**: embedding-based (multilingual-e5-base) via `/components/embedding-search/`
- **Storage**: IndexedDB (`template-store.js`) for templates and history
- **Calendar**: ICS generation + Google Calendar deep links (`ics-generator.js`)

## Key concepts

### Field system
- **Builtin fields**: Expiry Date, Issue Date, Send Date, Issuer, Issuer Contact, Issuer Address, Recipient, Recipient Contact, Recipient Address, Amount, ID/Serial, Title
- **Custom fields**: user-defined, stored in `localStorage` key `expiry-scanner-custom-fields`, auto-appear in field selectors
- Fields are assigned by clicking OCR word groups on the document, using range sliders to extract sub-strings
- Same word group can be assigned to multiple fields (no merge — each assign creates a new entry)
- Date fields have a format token dropdown: `DD`, `MM`, `YY`, `YYYY`, `MMM`, full formats like `DD.MM.YYYY`
- Date concatenation: multiple date fields of same type are assembled in order (DD + MM + YYYY = full date)
- Annotated fields have up/down reorder arrows — order matters for date assembly

### Template extraction (text-based)
- Templates store: field type, anchor text, label anchor (nearest static text), positions relative to content bbox
- On new document: finds `labelAnchor` text in OCR, then grabs nearest word group as the value
- Falls back to content-relative bbox positioning if label not found
- `_findClosestGroup` uses content-relative coordinates (normalized to OCR text bounding box, not page edges)
- `_extractFieldByText` is the main extraction method — label search first, position fallback

### Month name support (MMM token)
`MONTH_MAP` dict supports English, French, German, and Romanian month names/abbreviations.

### Date parser (`date-parser.js`)
Separate module for positional date extraction with multilingual keyword detection and confidence scoring.

## Important patterns

- `_assignField` always creates a new word group entry (never merges with existing)
- `_applyExtractedField` always creates new (no update-existing logic)
- Clicking a word group ADDS to selection (no toggle-off, no replace). User clicks "Done" to clear.
- `_allFieldTypes` getter merges `BUILTIN_FIELD_TYPES` + `_customFields`
- `fieldColor(type, customFields)` needs both args — custom fields passed explicitly
- Only OCR-originated word groups (without `fieldType`) render as clickable overlays on the document
- Assigned field colors are traced back to OCR groups via `wordIndices` mapping

## Files

| File | Purpose |
|------|---------|
| `template-editor.js` | Main UI component (all rendering and logic) |
| `expiry-scanner.js` | Thin wrapper that loads template-editor |
| `ocr-engine.js` | Re-exports from `/components/ocr-engine/` |
| `template-store.js` | IndexedDB CRUD for templates and history |
| `date-parser.js` | Date extraction with multilingual support |
| `ics-generator.js` | RFC 5545 calendar file generation |
| `ocr-models/` | PaddleOCR v5 ONNX models (det + rec + dict) |

## Dependencies (via importmap)

- `lit` — web components
- `onnxruntime-web/webgpu` — ONNX inference
- `paddleocr` — OCR service wrapper
- `@huggingface/transformers` — embedding model
- `pdfjs-dist` — PDF rendering and text extraction
