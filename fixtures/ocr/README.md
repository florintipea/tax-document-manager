# OCR fixtures (Hilfsmittel)

- `bescheid-legal-boilerplate-aged.jpg` — anonymes Beispiel einer **rechtlichen Hinweis-Seite** eines Altpapier-/Schreibmaschinen-Scans (Zahlung, Datenschutz, Grundlagenbescheid). **Kein** Name, **keine** IdNr, **keine** Festsetzungsbeträge.
- `bescheid-finanzamt-typewriter-ocr.txt` — **synthetischer** OCR-ähnlicher Text (Muster) der typischen Finanzamt-Layouts: Art der Steuerfestsetzung, Besteuerungsgrundlagen (Ehemann/Ehefrau/insgesamt), Vorauszahlungen, Splittingtarif, Verspätungszuschlag, Soli, Nachzahlungszinsen, Abzugsteuer Schweiz. Beträge sind Layout-Samples; **keine** echten Stammdaten.
- Zweck: Preprocess-Kalibrierung (high-contrast typewriter / salt-pepper) und Parser-Tests für Multi-Page-Bescheid-Import.

Struktur-Schema / einbaubare Muster-Vorlagen: siehe `../bescheid-muster/` und `lib/tax/bescheid-format/` sowie `docs/ops/MUSTERBESCHEID-STRUKTUR.md`.

Keine echten Personen-Scans committen — bei Layout-Kalibrierung anonymisierte/synthetische Fixtures bevorzugen.
