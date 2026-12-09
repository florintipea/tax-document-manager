# PDF Engine (Phase 1)

Hilfsmittel — Document Intelligence Kern.

## Page count vs OCR limit

- `pageCount` = echte PDF-Länge (`getPdfPageCount` / `extractPdfTextDetailed`).
- `PDF_SCAN_OCR_MAX_PAGES` (Default 12) = **Verarbeitungslimit**, nie als Seitenanzahl.
- Progress: `Seite X von pageCount` (z. B. 30), OCR verarbeitet bis `ocrPageLimit`.

## Page-by-page

- Guter Textlayer → behalten; leer/schwach/Encoding → OCR; Merge mit Original-Seitenzahlen.
- Leere Seite ≠ Fehler.
- Per-Page-Qualität: `pageTextQuality` / `isWeakPdfPageText` (ohne Tax-Vokabular-Gate).

## JPEG vs Raster

- Rasterisierte PDF-Seiten = Source of Truth.
- Embedded JPEGs nur Optimierung, wenn Anzahl zum Seitenbereich passt; Thumbnails keine Extra-Seiten.

## Modi

- `full_document_intelligence` (Default final): kein Early-Abort bei Beträgen; Legal-/Zahlungsseiten nicht überspringen.
- `quick_preview`: darf früh stoppen (unvollständig markieren).

## Limits / Resume / Sprachen

- OCR-PDF-Größenlimit aligned mit Upload (`UPLOAD_MAX_MB`).
- Chunked OCR + `ocrPartial` Resume; `complete=false` solange Chunk offen.
- Tesseract-Langs: `deu/eng/fra/ita/spa/ron/nld` via UI-Sprache + Doc-Land (Language ≠ Tax-Country).
- Passwort-PDFs: erkennen + Hinweis; Passwort nie loggen/speichern.

## Dependencies (Dockerfile / Render)

| Need | Status |
|------|--------|
| System `tesseract` apt | **Nicht** installiert — `tesseract.js` WASM |
| System `poppler` / pdftoppm | **Nicht** nötig — `pdf-parse` / pdf.js Screenshots |
| Lang packs deu/eng/fra/ita/spa/ron/nld | Runtime-Download via tesseract.js; max **2** gleichzeitig (`OCR_MAX_LANGS`) |
| `TESS_CACHE_PATH` | Empfohlen auf `/var/data/tess-cache` (Persistenz) |

Fehlende Lang-Packs → Fallback `deu` / `deu+eng`, Note `pdf_scan_ocr_failed` wenn Worker startet nicht.

## Render Env

```
OCR_ENABLED=true
PDF_SCAN_OCR_ENABLED=true
PDF_SCAN_OCR_MAX_PAGES=12
OCR_PAGES_PER_CHUNK=1
OCR_MAX_LANGS=2
OCR_MAX_PIXELS=4000000
OCR_MAX_EDGE=2400
PDF_SCAN_OCR_MAX_PDF_BYTES=   # optional; Default = Upload-Limit
TESS_CACHE_PATH=/var/data/tess-cache
UPLOAD_MAX_MB=25
```

## Security / RAM

- PDF-Passwort: nie loggen/persistieren; `pdf_password_protected` / `pdf_corrupt` safe fail.
- Preprocess auf **Kopien**; Pixel-Downscale vor Tesseract.
- Chunk = 1 Seite (max 2); Worker `terminate()` im `finally`.
- Quick Preview → `isPartial: true`; Full → kein Early-Abort bei Beträgen.
