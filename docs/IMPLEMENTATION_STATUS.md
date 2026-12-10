# Implementation Status — TaxDoc

**Stand:** RUN 3A technical complete — awaiting independent review + PO  
**Basis:** Personal Knowledge Profile Engine — Core Architecture, Data Foundation & Security  
**Live:** https://taxdoc-beta.onrender.com *(kein Deploy in RUN 3A)*  

---

## RUN 3A – TECHNICALLY IMPLEMENTED / AWAITING INDEPENDENT REVIEW AND PRODUCT OWNER APPROVAL

### Phase A — Architecture decision (audit)

| Option | Verdict |
|--------|---------|
| (1) Extend User Steuerprofil columns / `profileFieldMeta` | Insufficient for multi-domain facts, validity windows, supersession, typed values, per-fact jurisdiction |
| (2) Single encrypted JSON blob on User | Weaker query/index/history; harder integrity + scale |
| **(3) Dedicated models + encrypted values** | **Chosen** — additive `KnowledgeProfileFact` + `PossibleProfileDuplicate`; reuses field-crypto, field-evidence pointers, `personal_tax_profile` consent |

**Reuse:** `lib/security/field-crypto` + `credentials`, `lib/documents/field-evidence` (pointers only), `lib/tax/intelligence-consent` (`personal_tax_profile`), existing Document identity / `duplicates.ts` strategies for 3B matching. Flat Steuerprofil columns remain; knowledge profile is parallel/additive.

**No fundamental conflict** with RUN 2.x evidence/encryption/consent.

### Delivered

| Area | Status | Hinweis |
|------|--------|---------|
| Domains (10) | ✅ | personal → cross_border |
| Fact model | ✅ | id, user, domain, fieldKey, typed encrypted value, country axes, taxYear, validFrom/Until, source, documentId, pageNumber\|null, method, confidence, verification, timestamps, supersede |
| No silent DE/CH/US | ✅ | jurisdiction nullable or explicit `UNKNOWN`; axes separated |
| Evidence reuse | ✅ | pointer only — no second evidence system / no content copy |
| Encryption | ✅ | `kpf:v1:` + field-crypto; searchable metadata plaintext; legacy plaintext readable |
| Consent | ✅ | server-side `personal_tax_profile` before create/read/update; Stage-1 meta-only query; revoked blocks; other purposes do not grant |
| History | ✅ | supersede without destroy; **no** auto conflict resolution |
| Duplicate foundation | ✅ | document_identity / extracted_fact / economic_event + match strategies; **no** auto aggregation |
| API | ✅ | `/api/knowledge-profile` + `/[id]`; auth+consent; user-scoped |
| Migration | ✅ | additive SQL committed; **not executed against prod** |
| UI | ✅ | min change (API-only foundation) |

### Verification (RUN 3A)

| Check | Exit | Count / note |
|-------|------|----------------|
| `tsc --noEmit` | **0** | clean |
| eslint (modified files) | **0** | 0 errors / 0 warnings |
| `vitest run` | **0** | **310** passed / 59 files |
| `npm run build` | **0** | Next.js 16 compile + TS + 117 pages OK |

### Wichtige Dateien (RUN 3A)

- `prisma/schema.prisma` — `KnowledgeProfileFact`, `PossibleProfileDuplicate`
- `prisma/migrations/20261210160000_knowledge_profile_facts/`
- `lib/tax/knowledge-profile/*` — types, crypto, validate, evidence, consent, store, duplicate-foundation, prisma-repository
- `app/api/knowledge-profile/route.ts`, `app/api/knowledge-profile/[id]/route.ts`
- `tests/tax/knowledge-profile/run-3a-foundation.test.ts`
- `docs/IMPLEMENTATION_STATUS.md` (diese Datei)

### Migration / Rollback

- **Apply (non-prod):** `DATABASE_URL=… npx prisma migrate deploy` (PO-approved environments only)
- **Rollback:** `DROP TABLE "PossibleProfileDuplicate"; DROP TABLE "KnowledgeProfileFact";`
- **Prod:** not executed in RUN 3A

### Explizite Grenzen (RUN 3A)

1. **Kein RUN 3B** — no auto conflict resolution / full duplicate engine / tax optimization.
2. **Keine** neuen Tax-Calculations / Country-Engines.
3. **Kein** Production-/Render-Deploy.
4. Migration **nicht** gegen Prod ohne PO.
5. Plaintext legacy knowledge values readable until separately approved migration.

### Next step

Independent review + PO Freigabe → then RUN 3B (conflict/duplicate engine) only if approved.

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

---

## STOP

**RUN 3A – TECHNICALLY IMPLEMENTED / AWAITING INDEPENDENT REVIEW AND PRODUCT OWNER APPROVAL.** Kein RUN 3B. Kein Render-Deploy ohne PO. Migration nicht gegen Prod ohne explizite Freigabe.
