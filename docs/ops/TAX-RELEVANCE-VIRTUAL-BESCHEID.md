# Tax-Relevance Gate + Virtueller Bescheid + Live-Cockpit

**Status:** freigegeben (Liviu 1–6 + Produktvision)  
**Rechtlicher Rahmen (UI-pflichtig):** Hilfsmittel / unverbindliche Schätzung — **keine** Steuerberatung, **kein** offizieller Bescheid, **kein** ELSTER-Auto-Submit.

## A) Tax-Relevance Gate (1–6)

| # | Regel | Umsetzung |
|---|--------|-----------|
| 1 | `taxRelevantStatus` = `relevant` \| `not_relevant` \| `unclear` (Default **unclear**) | `Document.taxRelevantStatus`; `isTaxRelevant` nur bei `relevant` |
| 2 | Dashboard / Missing-Docs / Finance nur **confirmed relevant** | Filter in `finance-overview`, `missing-documents`, Stats |
| 3 | Regel-Vorschläge für offensichtlichen Non-Tax-Junk | `lib/documents/tax-relevance.ts` |
| 4 | Prüfliste bei niedriger Konfidenz / unclear | `/api/documents/review-queue` + UI |
| 5 | Fiktive Gold-Fixtures + Accuracy-Hinweis | `fixtures/quality-dataset/tax-relevance-gold.json` |
| 6 | Ehrliche UI-Copy | Keine Claims à la „wir senken Ihre Steuer automatisch“ |

## B) Vorjahr-Bescheid → Steuerprofil + Virtueller Bescheid

1. Upload unter **Einstellungen** oder **Dokumente** → Panel „Steuerprofil aus Vorjahr-Bescheid (bitte prüfen)“.
2. Extraktion Stammdaten (`prior-elster-extract`) mit Konfidenz / `needsReview` in `profileFieldMeta`.
3. Upsert `VirtualYearBaseline` (Zeilen, Pauschalen, Prior-Totals) — **nur Referenz**.
4. Label: **Virtuelle Vorschau (unverbindlich)**.

## C) Live-Cockpit / Finance-Story (unverbindlich)

Dashboard-Panel (`LiveTaxCockpitPanel`) zeigt **eine** Orientierungskette aus Steuerprofil + bestätigten Belegen + Rechner-Entwurf:

1. **Gesamteinkommen** — aus `calculatorDraft` (Brutto/Einkünfte) + ggf. Ehegatte bei Zusammenveranlagung  
2. **Geschätzte Steuerlast** — `calculateCountryTax` mit Steuerklasse, Veranlagung, Kindern, Kirchensteuer-Flag, Beleg-Abzügen  
3. **Bereits abgeführt** — Lohnsteuer-/Vorauszahlungs-Belege und/oder Draft (`taxWithheld` + Quartals-Vorauszahlungen)  
4. **Differenz** — Erstattung- vs. Nachzahlung-Orientierung (`gezahlt − Steuerlast`)  
5. **Beleg-bedingte Minderung** — Differenz Steuerlast (nur Pauschalen) vs. Steuerlast (Belege) + grobe §35a-Steuerermäßigung (20 %, Caps)  
6. **Weiteres Potenzial** — `lib/tax/cockpit-potential-tips.ts` (WK unter Pauschbetrag, Spenden, §35a, AGB/zumutbare Belastung, Kinderbetreuung, V&V, Grenzgänger, …)

- Soft-Confirm bei hoher Konfidenz + Undo  
- Rechtlicher Banner immer sichtbar — **keine** Steuerberatung, **keine** Garantie auf Ersparnis  
- API: `GET /api/dashboard/cockpit?year=` (Profilfelder inkl. Religion, Einkommenspfade)

### Apothekenbeleg-Flow (Beispiel für alle Abzugs-Buckets)

1. Upload `Apothekenbeleg_….pdf` (oder Dateiname/Text mit Apotheke/Arzt/Gesundheit).
2. Klassifikation über **Country Deductible Catalog** → Bucket `aussergewoehnliche_belastungen`, `taxCategory=gesundheit`.
3. Betrag extrahiert → Vorschlag **relevant** (soft bei Konfidenz ≥ 0,85) → Sofort-Effekt-Karte: Belegbetrag → Kategorie → **geschätzte absetzbare Position / mögliche Steuerminderung (unverbindlich)**.
4. Hinweis **zumutbare Belastung** kurz anzeigen.
5. Ohne Betrag → `unclear`, **keine** Fake-Minderung.
6. Dashboard-Cockpit aktualisiert den Bucket, sobald Status `relevant` + `cockpitIncluded`.

Gleiches Muster für **alle** katalogisierten Abzüge (WK, SA, Vorsorge, §35a, Kinderbetreuung, V&V, Spenden, …) — landesspezifisch.

## Country Deductible Catalog

| Land | Completeness | Pfad |
|------|--------------|------|
| DE | `full` | `lib/tax/deductible-catalog/de.ts` |
| AT, CH | `partial` | stubs |
| US, CA, RO, ES, GR | `stub` | stubs |

UI-Copy: nie „laut Gesetz garantiert abziehbar“ — immer **„typischerweise abziehbar / bitte prüfen / abhängig von Voraussetzungen“**.

## Bottom legal-limit notes (alle Buckets mit Grenzen)

Unified in `lib/tax/deductible-limits.ts` → Sofort-Effekt + Cockpit:

| Bucket | Bottom-Hinweis |
|--------|----------------|
| AGB / Apotheke | Zumutbare Belastung — nur Summe oberhalb der Schwelle |
| Werbungskosten | Arbeitnehmer-Pauschbetrag — erst darüber zusätzlich |
| §35a haushaltsnah | Höchstbeträge, Arbeitskosten, Rechnung+Überweisung |
| §35a Handwerker | nur Arbeitskosten, Höchstbetrag Steuerermäßigung |
| Spenden | Zuwendungsbestätigung, oft % vom Einkommen |
| Vorsorge | Höchstbeträge (Orientierung) |
| Kinderbetreuung | anteilig (z. B. 2/3) + Cap/Kind |
| Sonderausgaben | Pauschale / Voraussetzungen |
| V&V | Anlage-V-Zuordnung |

Schätzungen aus Profil/Rechner + bereits inkludierten Belegen; sonst Regel + „Daten fehlen“.

## Accuracy note (Ops)

Fiktive Gold-Fixtures sind **Orientierung**, keine Ground-Truth für ML-Training. Nutzerkorrekturen sind Qualitätssignale (`useAsGroundTruth` nur bei explizitem Opt-in). Messwerte: `docs/ops/QUALITY-METRICS.md`.

## APIs

- `PATCH /api/documents/[id]/tax-relevance` — Status / Cockpit-Include
- `GET /api/documents/review-queue`
- `GET /api/dashboard/cockpit?year=`
- Upload-Response: `impactPreviews[]`
