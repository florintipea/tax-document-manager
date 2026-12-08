# TaxDoc-Vermieter

**Second app** next to TaxDoc — same GitHub account / `GITHUB_TOKEN`, **separate product surface**.

| App | Path | Role |
|-----|------|------|
| **TaxDoc** | `/Users/liviuflorintipea/tax-document-manager` (repo root) | Full product (Arbeitnehmer, Grenzgänger, Newcomer, …) |
| **TaxDoc-Vermieter** | `/Users/liviuflorintipea/tax-document-manager/apps/taxdoc-vermieter` | Privatvermieter / Haus-und-Grund pilot landing + GTM |

Sibling convenience path (symlink): `/Users/liviuflorintipea/taxdoc-vermieter` → this folder.

## 2-in-1 architecture

- **One GitHub repo** (`florintipea/tax-document-manager`) pushed with TaxDoc’s `.env` `GITHUB_TOKEN` via `npm run github:push` from the TaxDoc root.
- **Two apps** in that repo: TaxDoc at root + this static app under `apps/taxdoc-vermieter`.
- **Two Render services** (same Render/GitHub account): `taxdoc-beta` (Docker, root) and `taxdoc-vermieter` (static publish of `apps/taxdoc-vermieter/public`).
- Do **not** market TaxDoc as landlord-only. Optional soft door: `https://taxdoc-beta.onrender.com/vermieter`.

## Token / secrets

Use `GITHUB_TOKEN` (and `RENDER_API_KEY`) only from TaxDoc root `.env`. Never commit `.env`. Never print the token.

## Run locally

```bash
cd /Users/liviuflorintipea/tax-document-manager/apps/taxdoc-vermieter
npm run serve
# → http://127.0.0.1:4173
```

Or open `public/index.html` directly.

## Deploy

From TaxDoc root (after code is ready):

```bash
cd /Users/liviuflorintipea/tax-document-manager
npm run github:push          # whole monorepo, excludes .env
npm run render:deploy        # TaxDoc → taxdoc-beta
# Then create/sync Render static service taxdoc-vermieter (see render.yaml)
```

### URLs

| Surface | URL |
|---------|-----|
| TaxDoc (product) | `https://taxdoc-beta.onrender.com/` |
| TaxDoc soft door (optional) | `https://taxdoc-beta.onrender.com/vermieter` |
| TaxDoc-Vermieter (this app) | `https://taxdoc-vermieter.onrender.com/` (after Render static service) |
| Pilot CTA (product onboarding) | `https://taxdoc-beta.onrender.com/beta-anfrage?utm_source=taxdoc_vermieter&utm_medium=landing&utm_campaign=vermieter_pilot` |

## Open next (4-week pilot)

1. `docs/VERMIETER-PILOT-4-WOCHEN.md`
2. Landing: `npm run serve`
3. `docs/FOUNDERBLOCKS-ZUSAGE-VERSCHIEBEN.md` when ready
4. `docs/PIPELINE.md` + `docs/OUTREACH-SNIPPETS.md`

## Legal

Hilfsmittel only — no Steuerberatung, no ELSTER/ERiC auto-submit.
