# TaxDoc-Vermieter (second app)

TaxDoc stays the **full product**. Vermieter/Haus-und-Grund pilot work lives in a **second app** in this monorepo:

**Canonical path:** [`apps/taxdoc-vermieter/`](../../apps/taxdoc-vermieter/)  
**Sibling symlink:** `/Users/liviuflorintipea/taxdoc-vermieter`

- Same GitHub repo + same `GITHUB_TOKEN` (TaxDoc root `.env`) via `npm run github:push`
- Separate Render service: `taxdoc-vermieter` (static) vs `taxdoc-beta` (TaxDoc)
- Working set: `apps/taxdoc-vermieter/docs/VERMIETER-PILOT-4-WOCHEN.md`
- Optional soft door only: `/vermieter` inside TaxDoc — does **not** redefine TaxDoc positioning

See `apps/taxdoc-vermieter/README.md`.
