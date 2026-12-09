# Tax Intelligence (optional) — Ops / Compliance note

**Stand:** Liviu-Freigabe GPT-Vision v1  
**Kern:** Document Intelligence bleibt ohne Einwilligung nutzbar.  
**Optional:** Meine Tax Intelligence (`/tax-intelligence`) — nur mit Consent.

## Was es ist

Hilfsmittel / unverbindliche Orientierung:

- Consent Manager (Zweck-Keys + Timestamps in `User.profileFieldMeta.__consent`)
- Facts/Provenienz (`source`, `year`, `trust`, `pending_review` / `user_confirmed`) — bestätigte Felder werden nicht blind überschrieben
- Optimization Engine (`lib/tax/optimization-engine.ts`) — **regel-/katalogbasiert**, getrennt vom LLM
- Learning Center + Scenario Simulator (illustrativ, Calculator-Deltas)
- StBerG/DSGVO-safe UX: Disclaimers, kein Auto-ELSTER, keine Garantie auf Ersparnis, Profiling-Transparenz, Recht auf Korrektur/Widerruf

## Was es nicht ist

- **Keine Steuerberatung** (StBerG)
- **Keine garantierte Steuerersparnis**
- **Kein automatischer ELSTER-Submit**
- Keine ausschließlich automatisierte Entscheidung mit Rechtswirkung (Nutzer bestätigt / korrigiert)

## Zweck-Keys

| Key | Bedeutung |
|-----|-----------|
| `tax_intelligence` | Master-Gate für den Bereich |
| `personalized_hints` | Personalisierte Hinweise |
| `optimizer` | Regelbasierter Optimierer |
| `learning_center` | Lernzentrum |
| `scenario_simulator` | What-if Simulator |
| `product_improvement` | Anonymisierte Produktsignale |
| `profiling` | Profilbasierte Orientierung (Transparenz) |

Widerruf: UI „Alle widerrufen“ oder `PATCH /api/user/settings` mit `{ "withdrawIntelligenceConsent": true }`.

## Wichtige Pfade

| Pfad | Rolle |
|------|--------|
| `/tax-intelligence` | UI (Consent / Profil / Optimierer / Lernen / Simulator) |
| `/api/tax-intelligence` | GET Payload (consent-gated), POST simulate |
| `/api/user/settings` | Consent speichern / widerrufen |
| `lib/tax/intelligence-consent.ts` | Consent parse/merge |
| `lib/tax/field-provenance.ts` | Facts layer |
| `lib/tax/optimization-engine.ts` | Rules engine |
| `lib/tax/learning-center.ts` | DE Lernkarten |
| `lib/tax/scenario-simulator.ts` | Calculator what-if |
| `lib/tax/legal-disclaimers.ts` | StBerG/DSGVO Copy |

## International (Phase 3)

- Optimization Engine nutzt `profile.country`.
- **DE-Katalog / DE-Limits nur bei `country === 'DE'`** — keine DE-Regeln für US/RO/…
- Andere Länder: Stub-Katalog + Hinweis `incompleteNoticeDe`; Cockpit-Tips früh return ohne DE-WK/§35a.

## Feinschliff (nicht v1-Blocker)

- Per-year fact store außerhalb von `profileFieldMeta`
- LLM-Erklärungsschicht strikt read-only auf Engine-Hits
- Erweiterte i18n für alle TI-Strings
- UI-Anbindung „Profil-Feld einzeln bestätigen“ mit Trust-Badges überall im Steuerprofil
