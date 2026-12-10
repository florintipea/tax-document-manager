# Implementation Status — TaxDoc

**Stand:** RUN 2.3 technical complete (PRE-RUN-3 GATE) — awaiting PO  
**Basis:** RUN 2.2 Final Integration + Targeted Data-Loss & Jurisdiction Fixes  
**Live:** https://taxdoc-beta.onrender.com *(kein Deploy in RUN 2.3)*  

---

## RUN 2.3 — Targeted Data-Loss & Jurisdiction Fixes (technical complete, awaiting PO)

| # | Korrektur | Status | Hinweis |
|---|-----------|--------|---------|
| P0-1 | `lib/security/credentials.ts` resolves | ✅ | File present in repo (git-tracked), `@/lib/security/credentials` imports resolve; tsc + `npm run build` succeed. **Not** a ZIP-only exclusion. |
| P0-2 | `patchExtractedDataMeta` V1 preserve | ✅ | Legacy V1 always migrates full payload into encrypted V2 before meta patch — never drops `{ taxAmount, year, category }` via plaintext heuristics. |
| P1-3 | No silent DE in scenario / audit | ✅ | `buildBaseInputFromDraft` DE-only; CH/unresolved/unsupported → no German calc. Audited `batch-autofill` (documented intentional DE ELSTER default), `beleg-to-calculator` + `missing-documents` (DE-only guards). |
| P1-4 | Field-correction dry-run backfill | ✅ | `migrate-field-corrections` lib + CLI; dry-run default; idempotent; no double-encrypt; no delete on error; **not against prod**. |
| P1-5 | tax-intelligence consent-first query | ✅ | Stage 1 select = `profileFieldMeta` only; country/provenance deferred until purpose consent. |

### Verification (RUN 2.3)

| Check | Exit | Count / note |
|-------|------|----------------|
| `tsc --noEmit` | **0** | clean |
| eslint (modified files) | **0** | clean |
| `vitest run` | **0** | **296** passed / 58 files |
| `npm run build` | **0** | Next.js 16 compile + TS + 116 pages OK |

### Wichtige Dateien (RUN 2.3)

- `lib/security/credentials.ts` — verified present / importable
- `lib/documents/extracted-data-store.ts` — V1→V2 preserve on meta patch
- `lib/tax/scenario-simulator.ts` — DE-only jurisdiction gate
- `lib/tax/beleg-to-calculator.ts` / `batch-autofill.ts` / `missing-documents.ts` — DE guards / docs
- `lib/documents/migrate-field-corrections.ts` / `scripts/migrate-field-corrections.ts`
- `app/api/tax-intelligence/route.ts` — Stage 1 consent-only query
- `docs/IMPLEMENTATION_STATUS.md` (diese Datei)

### Tests (RUN 2.3)

- `tests/documents/extracted-data-store.test.ts` — V1 `{ taxAmount, year, category }` preserved
- `tests/documents/field-correction-crypto.test.ts` — dry-run backfill / idempotent
- `tests/tax/scenario-simulator.test.ts` — CH / UNKNOWN / XX never silent DE
- `tests/tax/missing-documents.test.ts` — CH / unresolved empty
- `tests/tax/intelligence-consent.test.ts` — consent-only Stage 1 contract

### Explizite Grenzen (RUN 2.3)

1. **Keine** neuen Produktfeatures / kein RUN 3.
2. **Kein** Production-/Render-Deploy.
3. Field-correction / extractedData migration `--apply` **nicht** gegen Prod ohne PO.
4. Intentionale UI-Country-Defaults bleiben dokumentiert — keine stillen Tax-Rule-Fallbacks.

---

## RUN 2.2 — Final Integration, Security & Data Integrity (fertig)

| # | Korrektur | Status | Hinweis |
|---|-----------|--------|---------|
| P0-1 | Centralized encrypted `extractedData` writes | ✅ | Alle Write-Pfade über `serializeExtractedDataForStore` / `patchExtractedDataMeta` |
| P0-2 | Legacy V1 → V2 migration safety | ✅ | dry-run default, idempotent; **Nicht gegen Prod ausgeführt.** |
| P1-3 | Field corrections at rest | ✅ | `fc:v1:` Versionierung; RUN 2.3 adds backfill CLI |
| P1-4 | Real per-page `extractionMethod` | ✅ | Mixed PDF methods preserved |
| P1-5 | Consent BEFORE personal data | ✅ | Foundation; sharpened in 2.3 (country deferred) |
| P1-6 | No silent country defaults | ✅ | Foundation; sharpened in 2.3 (scenario/checklist/autofill) |

---

## RUN 2.1 / RUN 2 — Foundations (fertig)

Siehe Historie in Git; Foundations unverändert gültig.

---

## STOP

**RUN 2.3 technical complete — awaiting PO-Freigabe.** Kein Start von RUN 3+. Kein Render-Deploy ohne PO. Migration `--apply` nicht gegen Prod ohne explizite Freigabe.
