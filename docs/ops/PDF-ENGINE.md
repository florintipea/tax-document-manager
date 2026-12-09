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

## Render Env

```
OCR_ENABLED=true
PDF_SCAN_OCR_ENABLED=true
PDF_SCAN_OCR_MAX_PAGES=12
OCR_PAGES_PER_CHUNK=1
PDF_SCAN_OCR_MAX_PDF_BYTES=   # optional; Default = Upload-Limit
TESS_CACHE_PATH=              # optional WASM/lang cache
UPLOAD_MAX_MB=25
```

## Security / Performance (Phase 5)

- PDF-Passwort: nur Request-Option, **nie** loggen/persistieren; UI-Hinweis `pdf_password_protected`.
- Preprocess arbeitet auf **Kopien** (Original-Upload unverändert).
- Chunked OCR (`OCR_PAGES_PER_CHUNK`) hält Render-Starter (~512 MB) stabil; `complete=false` bis Resume fertig.
- Tesseract-Langpacks (`deu+eng+…`) müssen im Deploy/Cache erreichbar sein (`TESS_CACHE_PATH` empfohlen).
