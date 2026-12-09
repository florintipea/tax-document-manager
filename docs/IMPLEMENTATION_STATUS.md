# Implementation Status — TaxDoc

**Stand:** RUN 2.1 abgeschlossen (Integration, Security & Data Integrity Corrections)  
**Basis:** RUN 2 Document Intelligence Foundations + RUN 1 PDF engine  
**Live:** https://taxdoc-beta.onrender.com *(kein Deploy in RUN 2.1)*  

---

## RUN 2.1 — Integration, Security & Data Integrity (fertig)

| # | Korrektur | Status | Hinweis |
|---|-----------|--------|---------|
| P0-1 | Secure storage extracted data | ✅ | Versionierter Store v2: `meta` (technisch) + `protected` (AES/PII); Legacy v1 lesbar; APIs decrypten; Tests gegen Plaintext in JSON/Logs |
| P0-2 | No false complete on incomplete OCR | ✅ | Page statuses `extracted\|ocr_extracted\|empty\|failed\|not_processed`; complete nur wenn alle Seiten handled; OCR off/failed/limit → `partial`; digitales Voll-PDF vs. Scan-Lücken; Resume bleibt |
| P1-3 | Real page refs & methods | ✅ | Echte PDF-Seiten an `DocumentAnalyzer`; `splitTextIntoPages` ≠ Seitenzahlen; `pageNumber=null` wenn unbekannt; Methoden `pdf_text\|ocr\|hybrid` |
| P1-4 | Real multi-factor confidence | ✅ | Faktoren getrennt; Feldtyp-Validation; niedrige OCR-Qualität → `needs_review`; kein Auto-Use in Tax-Calc |
| P1-5 | Consent BEFORE data access | ✅ | Zweckchecks vor Docs/Cockpit; kein Umbrella-Load; Widerruf sofort; DI/OCR ohne TI-Consent; Legacy ohne Auto-Grant |
| P1-6 | Country registry no DE fallback | ✅ | `resolveCountryNoFallback`; unknown→unsupported/unresolved; CH/ES nie DE-Katalog; intentionale DE-Defaults dokumentiert |

### Wichtige Dateien (RUN 2.1)

- `lib/documents/extracted-data-store.ts` — Secure persist / reveal / patch
- `lib/documents/page-extraction-status.ts` — Page statuses + completeness
- `lib/documents/process-uploaded-document.ts` — Wire encrypt + completeness + real pages
- `lib/documents/field-evidence.ts` / `extraction-schema.ts` — Page null + multi-factor
- `lib/ai/document-analyzer.ts` — pages + extractionMethod + ocrQuality
- `lib/tax/intelligence-consent.ts` — (Foundation; API gates verschärft)
- `app/api/tax-intelligence/route.ts` / `app/api/dashboard/cockpit/route.ts` — Consent before load
- `lib/tax/country-rule-registry.ts` / `lib/tax/deductible-catalog/index.ts` — No DE fallback
- `docs/IMPLEMENTATION_STATUS.md` (diese Datei)

### Tests (RUN 2.1)

- `tests/documents/extracted-data-store.test.ts`
- `tests/documents/page-extraction-status.test.ts`
- Erweitert: field-evidence, extraction-schema, country-rule-registry, intelligence-consent, tax-relevance
- Verifikation: `tsc --noEmit`, eslint (geänderte Dateien), `vitest run` (273), `npm run build`

### Explizite Grenzen (RUN 2.1)

1. **Keine** neuen Produktfeatures / kein RUN 3.
2. **Keine** neuen DE/CH-Steuerberechnungen.
3. **Kein** Production-/Render-Deploy in diesem RUN.
4. Intentionale DE-Defaults (UI Settings, OCR-Lang `deu`, Legacy-Rechner bei explizitem DE) bleiben — dokumentiert in `INTENTIONAL_DE_DEFAULTS_DOC`.

---

## RUN 2 — Document Intelligence & Foundations (fertig)

| Bereich | Status | Hinweis |
|--------|--------|---------|
| Strict Zod extraction schema + multi-factor confidence | ✅ | Foundation; in 2.1 gehärtet |
| Evidence-linked extraction | ✅ | Foundation; in 2.1 echte Seiten |
| Personal Tax Profile foundations | ✅ | Konflikt-Proposals; nie stilles Überschreiben |
| CountryRuleRegistry foundation | ✅ | In 2.1 in Resolver verdrahtet |
| Schema-Erweiterbarkeit (Kundengruppen) | ✅ | Architektur-Hooks only |
| Granulare Consent-Foundation | ✅ | In 2.1 vor Datenladen enforced |

---

## STOP

**Nach RUN 2.1 warten auf PO-Freigabe.** Kein Start von RUN 3+. Kein Render-Deploy ohne PO.
