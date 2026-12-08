# Phase 2 / Security P1 — Progress (GPT second-review alignment)

**Date:** 2026-12-08  
Liviu received a second GPT review. Work realigned to GPT’s recommended order.  
Fair claims; **Hilfsmittel**; **no ELSTER auto-submit**.

## Phase 1 (confirmed — do not undo)

| Item | Status |
|------|--------|
| Magic-link (no token/link in prod API; hashed store) | **Kept** |
| BYO AI document analyze; rules without key | **Kept** |
| Middleware fail-closed on auth errors | **Kept** |
| 2FA jti + stronger backup entropy | **Kept** (hardened further below) |
| Password-reset via shared mailer | **Kept** |
| PII field encryption (steuernummer/idNr/extractedText) | **Kept** |
| OCR/DOCX extract + DE year tables | **Kept** |

## Parallel security P1 (GPT order — done this pass)

| # | Item | Status | Notes / verification |
|---|------|--------|----------------------|
| 1 | Password-reset: SHA-256 hash only | **Done** | `hashResetToken`; raw only in email URL; atomic `deleteMany` on use |
| 2 | Rate-limit inside Auth.js `authorize()` (incl. admins) | **Done** | `ratelimit:authorize` for pw / magic / 2fa-complete |
| 3 | 2FA: consume pending jti **only after** TOTP/backup OK | **Done** | `parsePending2FAToken` peek + `consumePending2FAToken` after success |
| 4 | JTI store: Redis required in production (fail-closed) | **Done** | No silent memory fallback; see `docs/ops/NEXT-INFRA-REDIS-POSTGRES-S3.md` |
| 5 | DOCX zip-bomb limits | **Done** | Max entries + total uncompressed + inflate cap |
| 6 | Magic-link consume atomic | **Done** | `deleteMany` with expiry guard (single-use) |
| 7 | `extractYear`: unknown / needs review | **Done** | `extractYearReliable` — no silent confident current-year |
| 8 | Zod strict AI JSON + untrusted PDF text | **Done** | Strict schema; clamp confidence 0–1; `wrapUntrustedDocumentForPrompt` |

## Phase 2.1 (only — this freigabe slice)

| Item | Status |
|------|--------|
| Unified validated extraction schema | **Done** (`extraction-schema.ts`) |
| Evidence-linked extraction (quote/page) | **Done** (`field-evidence.ts` + UI panel) |
| Per-field confidence + review UX foundation | **Done** (panel + `DocumentFieldCorrection`, not auto ground truth) |

## Deferred (do NOT expand now)

| Item | Status |
|------|--------|
| Full file-at-rest encryption of originals | **Deferred** — files remain disk/host-level only; field encryption stays |
| Missing-docs checklist (2.4) | **Deferred for freigabe** — code may exist from earlier pass; not the focus / not expand |
| Document relationships graph (2.5) | **Deferred for freigabe** — same |
| PDF-scan OCR | **Deferred** (Starter RAM) |
| Plausibility engine (2.2) beyond basic hooks | **Deferred** |

## How to try (2.1 + security)

1. `npx prisma migrate deploy` (if Phase-2 schema columns not applied yet).
2. Production: set `REDIS_URL` for 2FA jti (or explicit `JTI_ALLOW_MEMORY_FALLBACK=true` only on single instance).
3. Dokumente → expand **Extraktion / Felder** → per-field %, evidence, correction.
4. Upload doc without year → suggestion „Steuerjahr unklar“.

## Tests run

```bash
npm run test:unit -- \
  tests/auth/password-reset-hash.test.ts \
  tests/auth/jti-fail-closed.test.ts \
  tests/auth/jti-store.test.ts \
  tests/auth/magic-link.test.ts \
  tests/documents/extract-year.test.ts \
  tests/documents/extraction-schema.test.ts \
  tests/documents/field-evidence.test.ts \
  tests/ai/document-analyzer-byo.test.ts \
  tests/utils/extract-docx.test.ts
```

All focused tests passed (**29**).

## Review ZIP

- Desktop: `TaxDoc-REVIEW-READONLY-2.zip` (refresh) and dated `TaxDoc-REVIEW-READONLY-3.zip`
- Sanitized: address → `[REDACTED-ADDRESS]`; `.env` / uploads / secrets excluded

## Push / deploy

- Local commit: security P1 files committed.
- `npm run github:push` ✅ → `https://github.com/florintipea/tax-document-manager.git`
- `npm run render:deploy` ✅ → `https://taxdoc-beta.onrender.com` (login-check 200)
- Review ZIPs on Desktop: `TaxDoc-REVIEW-READONLY-2.zip`, `TaxDoc-REVIEW-READONLY-3.zip`, `TaxDoc-REVIEW-READONLY-3-2026-12-08.zip`
