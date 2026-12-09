# GPT Review Fixes — Progress (2026-12-08)

Liviu approved implementing all verified ChatGPT security/product fixes serially.
Fair claims; Hilfsmittel; no ELSTER auto-submit.

## Checklist

| # | Item | Status | Verification |
|---|------|--------|--------------|
| 1 | Magic-link: no token/link in prod API; no full link logs; neutral SMTP error | **Done** | Code path review + `tests/auth/magic-link.test.ts` |
| 2 | Document analyze BYO via `getUserOwnedAIServiceOrNull`; rules without key; guest rules-only | **Done** | Code path + `tests/ai/document-analyzer-byo.test.ts` |
| 3 | Login rate-limit includes admins; middleware fail-closed on auth errors (matcher excludes health) | **Done** | `login-check` + `middleware.ts` review |
| 4 | 2FA single-use jti; stronger backup entropy; rate-limit verify (already present) | **Done** | `tests/auth/jti-store.test.ts` |
| 5 | At-rest encryption for steuernummer/idNr (+ partner) and extractedText; files stay disk-level | **Done** | `tests/security/field-crypto.test.ts` + ops note |
| 6 | OCR/images/DOCX: DOCX XML extract; image OCR via tesseract opt-in (`OCR_ENABLED`); PDF scan UX note | **Done** | `tests/utils/extract-docx.test.ts` |
| 7 | Tax calculator year-specific DE tables; stub countries marked in API/UI | **Done** | `tests/tax/calculator.test.ts` |
| 8 | Meta Pixel only after analytics cookie consent | **Done** | Cookie notice + MetaPixel gate code review |
| 9 | Forgot-password via shared mailer; generic responses; token invalidate on use (already) | **Done** | Route + `password-reset.ts` review |
| 10 | Request-size limits before heavy parse; Redis/Postgres/S3 next-infra doc | **Done** | `request-limits.ts` + `docs/ops/NEXT-INFRA-REDIS-POSTGRES-S3.md` |

## GPT second-review security P1 (2026-12-08) — Done

| # | Item | Status | Verification |
|---|------|--------|--------------|
| S1 | Password-reset: SHA-256 hash only; compare by hash; atomic invalidate | **Done** | `lib/auth/password-reset.ts` + `tests/auth/password-reset-hash.test.ts` |
| S2 | Rate-limit inside Auth.js `authorize()` (incl. admins) | **Done** | `lib/auth/config.ts` `assertAuthorizeRateLimit` |
| S3 | 2FA: consume pending jti only after successful TOTP/backup | **Done** | `app/api/auth/2fa/verify/route.ts` |
| S4 | JTI: Redis required in production OR fail-closed; ops documented | **Done** | `lib/auth/jti-store.ts` + `docs/ops/NEXT-INFRA-REDIS-POSTGRES-S3.md` |
| S5 | DOCX unzip: max uncompressed + max entry count | **Done** | `lib/utils/extract-document-text.ts` + `tests/utils/extract-docx.test.ts` |
| S6 | Magic-link consume: atomic single-use | **Done** | `consumeMagicLinkToken` `deleteMany` |
| S7 | extractYear: never silent current year — needs review | **Done** | `lib/documents/extract-year.ts` |
| S8 | Strict Zod AI JSON; clamp confidence; untrusted PDF text | **Done** | `lib/documents/extraction-schema.ts` + analyzer prompt fence |

Also tracked in `docs/ops/PHASE2-PROGRESS.md`.

## Deferred / honest limits

- **Document file encryption** — not done; files remain on local disk (host-level encryption only). See ops note.
- **Postgres migration** — not started (SQLite remains).
- **PDF-scan OCR** — deferred (Starter RAM); clear “no text / scan” UX instead.
- **Image OCR on Render** — off unless `OCR_ENABLED=true` (tesseract.js is heavy).
- **Impressum / DPA legal finalization** — not faked; only technical cookie consent gate.
- **es/ro/el cookie/calculator i18n** — DE/EN updated; other locales fall back via existing i18n behavior.

## Tests run

```bash
npm run test:unit -- \
  tests/auth/magic-link.test.ts \
  tests/ai/document-analyzer-byo.test.ts \
  tests/auth/jti-store.test.ts \
  tests/security/field-crypto.test.ts \
  tests/utils/extract-docx.test.ts \
  tests/tax/calculator.test.ts
```

All focused tests passed (19).

## Review ZIP

- `/Users/liviuflorintipea/Desktop/TaxDoc-REVIEW-READONLY-2.zip` (also copied over `TaxDoc-REVIEW-READONLY.zip`)
- Sanitized: address → `[REDACTED-ADDRESS]`; tester passwords / secret patterns scrubbed in zip copy only
- Includes `README-REVIEW-CHATGPT.md`

## Push / deploy

- `GITHUB_TOKEN` unset in this environment; `gh` not installed; `git push` failed with auth (`could not read Username for 'https://github.com'`).
- **For Liviu:** set `GITHUB_TOKEN` / `gh auth login`, then push + Render deploy separately.
