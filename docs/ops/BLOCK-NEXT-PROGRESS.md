# Block Next Progress — A (1–6) + B personal use

**Date:** 2026-12-08  
**Freigabe:** Liviu approved block **1–6 ja**, then practical PC + phone use.  
Fair claims; **Hilfsmittel**; **no ELSTER auto-submit**.

## Block A — shipped

| # | Item | Status | Notes |
|---|------|--------|-------|
| 1 | Plausibility checks | **Done** | `lib/documents/plausibility.ts` — year/date/filename, gross/net, dupes, missing fields; **never auto-decide**; UI in Extraktion panel |
| 2 | PDF-scan OCR | **Done** | Best-effort embedded JPEG + tesseract; opt-in `PDF_SCAN_OCR_ENABLED` / `OCR_ENABLED`; graceful UX degrade on Render Starter |
| 3 | Missing-docs smarter | **Done** | Profile paths only (Anstellung / Vermietung / …); incomplete profile soft checklist; optional not counted as “offen” |
| 4 | Document relationships | **Done** | `property_year` clusters + same year/category; street/objekt key helper |
| 5 | Encrypt originals at rest | **Done** | `lib/security/file-crypto.ts` (`TDENC1` + AES-256-GCM); download decrypts; `docs/ops/FILE-ENCRYPTION.md` |
| 6 | Fictional QA dataset + metrics | **Done** | `fixtures/quality-dataset/` + `docs/ops/QUALITY-METRICS.md` |

## Block B — personal PC + phone

| Item | Status | Notes |
|------|--------|-------|
| PWA installability | **Done** | `manifest` hardened; `public/sw.js` shell cache; `RegisterServiceWorker` (prod) |
| Camera upload | **Done** | DE copy; `capture=environment`; bottom sheet on mobile |
| Documents list mobile | **Done** | Stacked rows, sticky Kamera/Upload bar, touch targets |
| DE UX (Arbeitnehmer + Vermieter) | **Done** | Missing-docs paths + camera hints; no Advisor/world expansion |
| Login / 2FA / calculator / review | **Kept** | Existing flows; mobile viewport already set |

### How Liviu uses on phone

1. Open `https://taxdoc-beta.onrender.com` in Safari/Chrome → **Add to Home Screen** (PWA).
2. Login (+ 2FA if enabled).
3. **Dokumente** → bottom **Kamera** → photo of Beleg → upload.
4. Open **Extraktion / Felder** → confirm plausibility flags (no auto-fix).
5. Set Steuerprofil (Arbeitnehmer / Vermietung) → **Was fehlt noch?** checklist.
6. Calculator + missing-docs + review work in the same mobile browser.

## Tests

```bash
npm run test:unit -- \
  tests/documents/plausibility.test.ts \
  tests/documents/property-relations.test.ts \
  tests/tax/missing-documents.test.ts \
  tests/security/file-crypto.test.ts
```

## Review ZIP

Sanitized Desktop zip after this milestone (see agent return).

## Push / deploy

`npm run github:push` + `npm run render:deploy` when `GITHUB_TOKEN` / Render creds present (never print secrets).
