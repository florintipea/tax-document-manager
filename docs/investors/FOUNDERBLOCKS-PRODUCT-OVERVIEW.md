# TaxDoc — Product Overview (FounderBlocks)

**Produkt:** TaxDoc (tax-document-manager)  
**Stand:** Sep 2026 · DE-first · Beta live  
**Rechtlich:** Hilfsmittel zur Vorbereitung — **keine** Steuerberatung, **kein** ELSTER-/ERiC-Auto-Submit. Nutzer prüft und gibt **selbst** in Mein ELSTER ab.

**Live-Demo:** https://taxdoc-beta.onrender.com

---

## Was ist TaxDoc

TaxDoc ist ein **ganzjähriges Beleg-OS mit ehrlicher Mein-ELSTER-Vorbereitung**: Belege das Jahr über strukturiert ablegen, per KI sortieren und Feld-für-Feld für die Selbstabgabe vorbereiten — Privacy-first (BYO-KI-Keys), mit Tiefe für Grenzgänger und Immobilien/V&V. Kein WISO-Klon, kein Fake-Auto-Submit: Nutzer bleibt in der Kontrolle und reicht in Mein ELSTER selbst ein.

---

## Für wen

| Persona | Nutzen (kurz) |
|---------|----------------|
| **Arbeitnehmer / DE Self-Filer** | Belege ganzjährig, geführte Prep statt Formularpanik in der Saison |
| **Grenzgänger** (DE-Wohnsitz, Arbeit AT/CH) | Checklisten, Auslandsbelege, Quick-Checks — Self-Serve, kein teurer Service |
| **Selbständige** | Rechnungen/Belege strukturieren + ELSTER-Prep-Hilfsmittel, kein Buchhaltungsersatz |
| **Kleinunternehmen** | Beleg-OS + optional Multi-Client-Tooling (Advisor Tools) — **keine** StBerG-Beratung |
| **Immobilieninvestoren / Vermieter** | Mietvertrag, Hausgeld, V&V-Hinweise Richtung Anlage V — jeweils prüfen-pflichtig |
| **Neuankömmlinge / Expats** | Orientierung im DE-Steuersystem + Prep, ohne Beratungsclaim |

---

## Kernfunktionen heute (fair claims)

- **Belege:** Upload, Suche, Bulk, Kategorien — ganzjährig zentral statt Papierchaos in der Filing-Season
- **ELSTER-Prep:** Interview-Happy-Path, Mein-ELSTER-Checkliste (Copy, Feld-für-Feld) — Vorbereitung, **nicht** Abgabe
- **Mapping + Confidence:** Beleg → ELSTER-Zeile mit sichtbarer Unsicherheit und Prüfen-Queue (keine Black-Box „fertig“)
- **Grenzgänger:** Checklisten / Quick-Checks DE↔AT/CH (öffentliche Tools u. a. `/grenze`, `/rechner`)
- **Immobilien / V&V:** Hinweise z. B. Mietvertrag → Objekt, Hausgeld → Nebenkosten/Anlage-V-Richtung — Nutzer prüft
- **BYO-KI:** Multi-Provider mit eigenen API-Keys; Sortierhilfe auch als Guest auf `/beleg-check`
- **Trust:** Trust Center (`/trust`), 2FA, DSGVO Export/Löschen — Limits sichtbar kommuniziert

---

## Was es NICHT ist

- **Keine Steuerberatung** und kein Steuerberater-Ersatz  
- **Kein ELSTER-Auto-Submit** / kein ERiC-„fertig abgegeben“ — Abgabe nur durch den Nutzer in Mein ELSTER  
- Kein Buchhaltungs-ERP, kein Erstattungsversprechen, kein Fake-„TurboTax-DE mit Auto-Filing“

---

## Markt heute DE / Vision international

| Ebene | Fokus |
|-------|--------|
| **Heute** | Deutscher Markt: Self-Filer, Grenzgänger DACH, Selbständige/Kleinunternehmen, Immobilien, Neuankömmlinge/Expats in DE |
| **Vision** | Länder mit üblicher/pflichtiger Steuererklärung — z. B. USA Self-Filer, USA↔Canada Cross-Border, vergleichbare Paare weltweit |

USA/Canada und weitere Märkte sind **Roadmap**, nicht heutiger Feature-Scope. Deutschland ist der Keil.

---

## Status (ehrlich)

- **Beta live** auf Render: https://taxdoc-beta.onrender.com  
- **PWA / mobil nutzbar** (Web-App mit Manifest; installierbar / responsive)  
- **Noch keine zahlenden Kunden** — Early Stage; Fokus Beta-Tester und Paying Pilots  
- **Zahlungsintegration (Stripe):** Checkout-UI vorhanden, **Live-Zahlung noch nicht abgeschlossen** (Stripe-Keys/Preis-IDs in Produktion müssen final konfiguriert sein)  
- Öffentliche Demo ohne Login: `/`, `/grenze`, `/rechner`, `/beleg-check`, `/pricing`, `/trust` · Beta-Anfrage: `/beta-anfrage`

---

## Link zur Live-Demo

**https://taxdoc-beta.onrender.com**

---

*Quellen: FounderBlocks-4P-Framework, Investor-Kurzpräsentation, Growth-/Product-Docs. Vor externer Nutzung Claims mit Live-Produkt abgleichen.*
