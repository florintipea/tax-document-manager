# Implementation Status — TaxDoc

**Stand:** RUN 2 abgeschlossen (Document Intelligence Foundations)  
**Basis:** RUN 1 PDF engine (`4dcca5f`)  
**Live:** https://taxdoc-beta.onrender.com  

---

## RUN 2 — Document Intelligence & Foundations (fertig)

| Bereich | Status | Hinweis |
|--------|--------|---------|
| Strict Zod extraction schema + multi-factor confidence | ✅ | `modelConfidence`, `ocrQuality`, `extractionValidation`, `evidenceAvailability`, `userConfirmation`; `unknown` / `needs_review`; AI-Score nicht allein vertrauenswürdig |
| Evidence-linked extraction | ✅ | `documentId`, page (1-basiert), `fieldName`, method, sourceText/Position; bbox-Platzhalter für spätere UI; keine Fake-Seiten |
| Personal Tax Profile foundations | ✅ | Konflikt-Proposals; nie stilles Überschreiben von `user_confirmed` |
| CountryRuleRegistry foundation | ✅ | Dimensionen getrennt; **kein** automatischer DE-Fallback; Länder `unverified`/`coming_soon`; **keine** neuen DE/CH-Tax-Calcs |
| Schema-Erweiterbarkeit (Kundengruppen) | ✅ | Architektur-Hooks only (`grenzgaenger_*`, `immobilien`, `investoren`) |
| Granulare Consent-Foundation | ✅ | Document Intelligence unabhängig von Personal TI; Legacy vergibt neue Zwecke **nicht** automatisch |
| Tests | ✅ | extraction-schema, field-evidence, country-rule-registry, personal-tax-profile, intelligence-consent, optimization-engine (Guard) |

### Wichtige Dateien (RUN 2)

- `lib/documents/extraction-schema.ts`
- `lib/documents/field-evidence.ts`
- `lib/tax/personal-tax-profile.ts`
- `lib/tax/country-rule-registry.ts`
- `lib/tax/intelligence-consent.ts`
- `lib/tax/field-provenance.ts` (bestehend, genutzt)
- `app/api/documents/[id]/route.ts` (`evidenceLinks`)
- `docs/IMPLEMENTATION_STATUS.md` (diese Datei)

---

## Explizite Limitationen (RUN 2)

1. **Keine** neue Tax Optimization Engine / keine neuen DE- oder CH-Steuerberechnungen.
2. Länder sind **nicht** als „vollständig unterstützt“ beworben; Registry-Einträge sind `unverified` / `coming_soon`.
3. Learning Center / Scenario Simulator: nur Consent-Gates — **kein** Produkt-Feinschliff (RUN 3+).
4. BBox-Koordinaten für UI-Highlight sind Platzhalter (`null` / `unit: unknown`) — Layout-OCR folgt später.
5. Personal Tax Profile: Foundations + Konfliktlogik; kein vollständiger multi-year Fact Store.
6. `canApplyOptimizationRules()` ist in RUN 2 immer `false` (Packs nicht verified).

---

## Abhängigkeiten späterer RUNs

| RUN | Thema | Abhängigkeit von RUN 2 |
|-----|--------|-------------------------|
| 3 | Learning Center UI / Consent UX polish | Consent-Keys + Gates |
| 4/5 | Jurisdiction resolution | `CountryRuleRegistry` Dimensionen |
| 7 | DE Tax Intelligence | verified DE + Evidence/Profile |
| 8 | Cross-border (CH etc.) | `documentCountry` / `employmentCountry` / `taxJurisdiction` |
| 9 | Optimization Engine | Registry + `canApplyOptimizationRules` + verified packs |

---

## Bestehende Features (unverändert / erhalten)

- PDF engine (Quick/Full, OCR, echte Seitenzahlen) — RUN 1
- Encryption / Field crypto
- Bestehender Steuerrechner / Kataloge (Legacy-Pfade)
- Bestehender optionaler Optimierer-Pfad bleibt gated; **kein** DE-Katalog auf Nicht-DE

---

## STOP

**Nach RUN 2 warten auf PO-Freigabe.** Kein Start von RUN 3+.
