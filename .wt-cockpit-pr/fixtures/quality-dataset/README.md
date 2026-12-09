# Fictional quality test dataset

**All data is fictional.** No real Steuer-IDs, no real people, no ELSTER submit.

## Contents

| File | Purpose |
|------|---------|
| `persona-anstellung.json` | Arbeitnehmer path (Lohn / Anlage N) |
| `persona-vermietung.json` | Vermieter path (Anlage V) |
| `sample-docs-meta.json` | Synthetic document metadata for checklist / relations / plausibility |
| `tax-relevance-gold.json` | Fictional gold cases for tax-relevance gate + Apotheke impact (**accuracy note:** orientation only, not ML ground truth) |

## How to use

1. Set Steuerprofil flags from a persona JSON (Einstellungen).
2. Upload any non-sensitive sample PDFs/photos named like the meta entries (or invent empty PDFs with those names).
3. Check: missing-docs panel, extraction/plausibility flags, related clusters (property/year).
4. Measure with `docs/ops/QUALITY-METRICS.md`.

```bash
npm run qa:fictional   # existing live smoke against beta (uses tester account)
```
