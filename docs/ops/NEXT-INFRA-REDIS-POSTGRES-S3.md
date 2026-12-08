# Next infra (not migrated in this pass)

Honest ops note after the 2026-12-08 GPT security/product fix batch.

## Current state

| Layer | Today | Notes |
|-------|--------|--------|
| DB | SQLite (Prisma `file:`) on Render disk / local | Fine for beta; not multi-instance HA |
| Rate limits | In-memory `TtlMap` + **optional Redis** if `REDIS_URL` is set | Memory resets on restart; Redis preferred for multi-instance |
| 2FA jti store | **Production: Redis required (fail-closed)** | No silent memory fallback in prod. Set `REDIS_URL`, or only for explicit single-instance emergency set `JTI_ALLOW_MEMORY_FALLBACK=true` |
| File uploads | Local disk under user upload dir | **Not application-level encrypted** — rely on disk / host encryption for now |
| PII fields | `steuernummer` / `idNr` (+ partner) and `extractedText` encrypted at rest via `protectSecret` | Document **files** remain plaintext on disk |
| Object storage | `@aws-sdk/client-s3` present but not the primary upload path | Ready for a later cutover |

## Production ops (jti / multi-instance)

- **Required:** `REDIS_URL=redis://…` or `rediss://…` in production so 2FA pending/`jti` single-use works across instances and restarts.
- **Fail-closed:** without Redis (and without the explicit escape hatch), `consumeJti` / pending 2FA peek treat the store as unavailable — 2FA login fails rather than accepting replay via per-process memory.
- **Emergency only:** `JTI_ALLOW_MEMORY_FALLBACK=true` on a **single** instance when Redis is temporarily down. Never enable this for multi-instance.

## Recommended next steps (do not half-migrate here)

1. **Redis** — set `REDIS_URL` (Render Redis / Upstash) for production jti (required) and for login / magic-link rate limits across instances.
2. **Postgres** — migrate Prisma datasource when beta traffic or multi-instance requires it; keep SQLite only for local/dev after cutover.
3. **S3-compatible storage** — move uploads off ephemeral disk; then optionally add server-side encryption (SSE-S3 / SSE-KMS) or app-level envelope encryption for files.

## Explicitly deferred

- Full Postgres migration
- Full document-file encryption at rest
- PDF-scan OCR (image OCR via tesseract is opt-in with `OCR_ENABLED=true`; scanned PDFs stay “no text” UX for Starter RAM)
