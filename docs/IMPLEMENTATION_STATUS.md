# Implementation Status — TaxDoc

**Stand:** RUN 2.2 abgeschlossen (Final Integration, Security & Data Integrity Hardening)  
**Basis:** RUN 2.1 Corrections + RUN 2 Document Intelligence Foundations + RUN 1 PDF engine  
**Live:** https://taxdoc-beta.onrender.com *(kein Deploy in RUN 2.2)*  

---

## RUN 2.2 — Final Integration, Security & Data Integrity (fertig)

| # | Korrektur | Status | Hinweis |
|---|-----------|--------|---------|
| P0-1 | Centralized encrypted `extractedData` writes | ✅ | Alle Write-Pfade über `serializeExtractedDataForStore` / `patchExtractedDataMeta` (upload stub, analyze-and-update, analysis-queue fail/heartbeat/stale, analysis resume/retry). Repo-Audit: keine Plaintext-`JSON.stringify(analysis)` mehr im Main. |
| P0-2 | Legacy V1 → V2 migration safety | ✅ | `lib/documents/migrate-extracted-data-v2.ts` + CLI `scripts/migrate-extracted-data-v2.ts` — dry-run default, idempotent, kein Double-Encrypt, Failure lässt Row intakt; Report nur Counts. **Nicht gegen Prod ausgeführt.** |
| P1-3 | Field corrections at rest | ✅ | `fc:v1:` Versionierung für `previousValue` / `correctedValue` / `note`; Owner-authorized reveal auf GET/PATCH Document |
| P1-4 | Real per-page `extractionMethod` | ✅ | `PdfPageText.method` + `EvidencePage.method` durch Extractor → Analyzer → Evidence; Mixed PDF 1/3 text, 2/4 ocr; keine Fake-Seiten |
| P1-5 | Consent BEFORE personal data | ✅ | Two-stage User-Load in tax-intelligence + cockpit; kein Umbrella-Load von calculatorDraft/kids/religion vor Zweck-Consent; Widerruf sofort |
| P1-6 | No silent country defaults | ✅ | DocumentAnalyzer → `UNRESOLVED` statt `US`; upload/reanalyze/queue/categories via `resolveCountryNoFallback`; Category-Catalog ohne US-Fallback für unknown; intentionale UI-Defaults dokumentiert |

### Audited `extractedData` write paths

| Path | Mechanism |
|------|-----------|
| `app/api/documents/upload/route.ts` (stub) | `serializeExtractedDataForStore` |
| `lib/documents/process-uploaded-document.ts` (completion / OCR patches) | serialize + `patchExtractedDataMeta` |
| `lib/documents/analyze-and-update.ts` (reanalyze) | `serializeExtractedDataForStore` |
| `lib/documents/analysis-queue.ts` (`markAnalysisFailed`, heartbeat, stale) | `patchExtractedDataMeta` |
| `app/api/documents/[id]/analysis/route.ts` (timeout response + POST resume) | `patchExtractedDataMeta` |

### Consent / country notes

- **Consent:** Stage 1 = `profileFieldMeta` (+ country for resolution display). Stage 2 = personal TI fields only after purpose grant. DI/OCR bleibt ohne TI-Consent.
- **Country:** Tax/AI paths use `UNRESOLVED` / registry; intentional UI defaults remain in `INTENTIONAL_UI_COUNTRY_DEFAULTS_DOC` (Settings DE, OCR lang `deu`, explicit US|DE|CA catalogs).

### Wichtige Dateien (RUN 2.2)

- `lib/documents/extracted-data-store.ts` — patch meta inkl. extractionStatus
- `lib/documents/migrate-extracted-data-v2.ts` / `scripts/migrate-extracted-data-v2.ts`
- `lib/documents/field-correction-crypto.ts`
- `lib/documents/field-evidence.ts` / `lib/utils/pdf.ts` / `lib/utils/extract-document-text.ts`
- `lib/ai/document-analyzer.ts`
- `app/api/tax-intelligence/route.ts` / `app/api/dashboard/cockpit/route.ts`
- `docs/IMPLEMENTATION_STATUS.md` (diese Datei)

### Tests (RUN 2.2)

- `tests/documents/extracted-data-write-paths.test.ts` — upload/reanalyze/resume/retry/timeout/stale/completion payloads + migration dry-run
- `tests/documents/field-correction-crypto.test.ts`
- `tests/ai/document-analyzer-country.test.ts`
- Erweitert: field-evidence (mixed pages), intelligence-consent (revoke), country-rule-registry
- Verifikation: `tsc --noEmit`, eslint (geänderte Dateien), `vitest run` (289), `npm run build`

### Explizite Grenzen (RUN 2.2)

1. **Keine** neuen Produktfeatures / kein RUN 3.
2. **Kein** Production-/Render-Deploy.
3. **Keine** destruktiven Migrationen auf Prod-Daten (CLI dry-run default; `--apply` nur bewusst).
4. Intentionale UI-Country-Defaults bleiben dokumentiert — keine stillen Tax-Rule-Fallbacks.

---

## RUN 2.1 — Integration, Security & Data Integrity (fertig)

| # | Korrektur | Status | Hinweis |
|---|-----------|--------|---------|
| P0-1 | Secure storage extracted data | ✅ | Foundation v2 store; in 2.2 alle Write-Pfade enforced |
| P0-2 | No false complete on incomplete OCR | ✅ | Page statuses + completeness |
| P1-3 | Real page refs & methods | ✅ | Foundation; in 2.2 per-page method preserved |
| P1-4 | Real multi-factor confidence | ✅ | Faktoren getrennt |
| P1-5 | Consent BEFORE data access | ✅ | Foundation; in 2.2 two-stage retrieval |
| P1-6 | Country registry no DE fallback | ✅ | Foundation; in 2.2 silent US defaults removed from AI/upload |

---

## RUN 2 — Document Intelligence & Foundations (fertig)

| Bereich | Status | Hinweis |
|--------|--------|---------|
| Strict Zod extraction schema + multi-factor confidence | ✅ | Foundation; in 2.1/2.2 gehärtet |
| Evidence-linked extraction | ✅ | Per-page methods in 2.2 |
| Personal Tax Profile foundations | ✅ | Consent gates verschärft |
| CountryRuleRegistry foundation | ✅ | No silent US/DE in AI paths |
| Schema-Erweiterbarkeit (Kundengruppen) | ✅ | Architektur-Hooks only |
| Granulare Consent-Foundation | ✅ | Two-stage before personal load |

---

## STOP

**Nach RUN 2.2 warten auf PO-Freigabe.** Kein Start von RUN 3+. Kein Render-Deploy ohne PO. Migration `--apply` nicht gegen Prod ohne explizite Freigabe.
