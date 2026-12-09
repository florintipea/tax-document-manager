# Musterbescheid-Struktur (Hilfsmittel)

**Kein offizieller Bescheid.** TaxDoc lernt aus realen Finanzamt-Layouts (Schreibmaschine / salt-pepper Scan) das **Format**, um:

1. OCR + Feld-Extraktion besser zu erkennen  
2. **einbaubare Muster-Vorlagen** (Schema + Sample-Beträge) für Erkennung, Anzeige und Export bereitzustellen  

## Code

| Pfad | Zweck |
|------|--------|
| `lib/tax/bescheid-format/schema.ts` | Abschnitte, Spaltenmodell Ehemann/Ehefrau/insgesamt, Label→Feld-Keys |
| `lib/tax/bescheid-format/muster-bescheid.ts` | Strukturierte Musterbescheid-Vorlage (Sample-Beträge) |
| `fixtures/bescheid-muster/musterbescheid-2024.json` | JSON-Fixture für Tests / UI |
| `fixtures/ocr/bescheid-finanzamt-typewriter-ocr.txt` | OCR-ähnlicher Text aus dem Layout |

## Abschnitte (analog Finanzamt)

1. **Art der Steuerfestsetzung** — Festgesetzt / Steuerabzug vom Lohn / KapESt / Abzugsteuer Schweiz / verbleibende Steuer  
2. **Abrechnung** — bereits getilgt / noch zu zahlen  
3. **Vorauszahlungen** — Quartale / Folgejahre  
4. **Besteuerungsgrundlagen** — Spalten Ehemann / Ehefrau / insgesamt  
5. **Einkünfte** — nichtselbständig (Brutto, WK, Entfernungspauschale), V+V, Kapital  
6. **Sonderausgaben** — Altersvorsorge, KV/PV, Kinderbetreuung  
7. **Außergewöhnliche Belastungen** — vs. zumutbare Belastung  
8. **zu versteuerndes Einkommen** / ESt-Tarif  
9. **Steuerberechnung**, Verspätungszuschlag, Soli, Nachzahlungszinsen  

## Provenienz

Übernommene Felder gehen ins Steuerprofil als **`pending_review` („zur Prüfung“)**.  
ELSTER-/Berater-Export erst nach Bestätigung. Keine Steuerberatung, kein Auto-Submit.
