# Document file encryption at rest

**Status:** App-level AES-256-GCM for original uploads (in addition to PII field encryption).

## What is encrypted

| Data | Mechanism |
|------|-----------|
| Steuernummer / IdNr / partner IDs | `protectPiiField` → `ENCRYPTION_KEY` |
| `extractedText` | same field crypto |
| **Original upload bytes** (PDF/JPG/…) | `lib/security/file-crypto.ts` magic `TDENC1` + AES-256-GCM |

Files are encrypted **before** write to `uploads/` (or `DATA_DIR`). Download decrypts in the authenticated `/api/documents/[id]/file` route.

Legacy plaintext files (no `TDENC1` header) still open.

## Key management

1. Set **`ENCRYPTION_KEY`** (≥32 random chars) in local `.env` and Render.
2. Optional: `FILE_ENCRYPTION_ENABLED=true|false`  
   - Default: **on** when `ENCRYPTION_KEY` length ≥ 32  
   - Set `false` only for migration/debug (not recommended in production).
3. Key material is derived as `SHA-256("taxdoc-file-v1:" + ENCRYPTION_KEY)` so file keys differ from string-field ciphertexts.
4. Decrypt tries `ENCRYPTION_KEY` then `NEXTAUTH_SECRET` (rotation / order safety).
5. **Never commit** `.env`. Rotate by setting a new `ENCRYPTION_KEY` only after re-encrypting existing files (re-upload or a future migrate script). Losing the key = losing access to ciphertext files.

## Ops checklist

- [ ] `ENCRYPTION_KEY` set on Render before enabling production uploads
- [ ] Backup of key in password manager (offline)
- [ ] Disk / host volume encryption still recommended (defense in depth)
- [ ] No Zero-Access claim: server process holds the key while serving downloads

## Fair claims

Hilfsmittel only. Encryption protects resting files on disk; the app can still decrypt for the logged-in owner. No ELSTER auto-submit.
