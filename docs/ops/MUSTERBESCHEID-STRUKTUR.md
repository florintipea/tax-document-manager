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

1. **Festsetzung** — 4 Spalten: ESt / Zinsen / Verspätungszuschlag / Soli  
2. **Art der Steuerfestsetzung** — Festgesetzt / Steuerabzug vom Lohn / KapESt / Abzugsteuer Schweiz / verbleibende Steuer  
3. **Abrechnung** — bereits getilgt / noch zu zahlen  
4. **Vorauszahlungen** — Quartale 2026–2028  
5. **Jahresvorauszahlungen** — z. B. Berechnung 2027 (Orientierung)  
6. **Besteuerungsgrundlagen** — Spalten Ehemann / Ehefrau / insgesamt  
7. **Einkünfte** — nichtselbständig (Brutto, WK, Entfernungspauschale), Gewerbe, V+V, Kapital  
8. **Sonderausgaben** — Altersvorsorge, KV/PV, Kinderbetreuung; Kinder-Freibeträge  
9. **Außergewöhnliche Belastungen** — vs. zumutbare Belastung  
10. **zu versteuerndes Einkommen** / ESt-Tarif  
11. **Steuerberechnung**, Verspätungszuschlag, Soli, Nachzahlungszinsen  
12. **Rechtsbehelfsbelehrung** — Rechtsmittel-Text, **wenig Betragsfelder** (nicht als Festsetzung werten)  


## Provenienz

Übernommene Felder gehen ins Steuerprofil als **`pending_review` („zur Prüfung“)**.  
ELSTER-/Berater-Export erst nach Bestätigung. Keine Steuerberatung, kein Auto-Submit.
