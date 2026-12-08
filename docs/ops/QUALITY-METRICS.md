# Quality metrics (personal / beta)

Hilfsmittel — how to measure extraction, checklist, and UX without claiming tax advice.

## Core metrics

| Metric | How to measure | Healthy signal |
|--------|----------------|----------------|
| **Extraction coverage** | Share of uploads with `extractionStatus=ok` vs `filename_only` / `no_text` | Rising when camera photos + OCR_ENABLED; scanned PDFs may stay low unless PDF_SCAN_OCR_ENABLED |
| **User corrections** | Count `DocumentFieldCorrection` / week (not ground truth) | Corrections happen = review UX used; spike may mean bad rules |
| **Plausibility confirm rate** | Flags shown vs fields corrected after flag | Flags should not auto-change values |
| **Missing-docs precision** | For persona fixtures: only profile paths appear | Vermietung persona shows Anlage-V items; Anstellung-only does not |
| **Duplicate false positives** | User “keep both” vs “remove new” | Prefer under-flagging exact fileHash |
| **Mobile upload success** | Camera → upload → list shows doc | Primary path for Liviu phone use |
| **File encryption** | New uploads start with `TDENC1` when ENCRYPTION_KEY set | Download still opens for owner |

## Quick local checks

```bash
npm run test:unit -- \
  tests/documents/plausibility.test.ts \
  tests/documents/property-relations.test.ts \
  tests/tax/missing-documents.test.ts \
  tests/security/file-crypto.test.ts

# Optional live:
npm run qa:fictional
```

## Dataset

See `fixtures/quality-dataset/` (fictional only).
