# TaxDoc — Investor-Kurzpräsentation

**Produkt:** TaxDoc (tax-document-manager)  
**Live (Beta):** https://taxdoc-beta.onrender.com  
**Stand:** Aug/Sep 2026 · DE-first · Quellen: interne Competitive-/Pricing-/Growth-Docs  
**Rechtlich klar:** Hilfsmittel zur Vorbereitung — **keine** Steuerberatung, **kein** ELSTER-/ERiC-Auto-Submit.

---

## 1. Problem

Steuererklärung in DE ist für Arbeitnehmer und Grenzgänger **Belegchaos + Formularstress**:

- Belege liegen das Jahr über verstreut; Filing-Season = Panik.
- Mein ELSTER ist kostenlos, aber **ungeführt** und zeitintensiv.
- Klassische Steuersoftware (WISO & Co.) ist stark bei Abgabe — oft **Abo-/Saison-Logik**, schwächer bei **ganzjähriger Belegpflege** und **Grenzgänger-Tiefe** (DE-Wohnsitz + Arbeit AT/CH/…).
- KI in Steuer-Apps ist meist **Vendor-locked**; Privacy-Story selten glaubwürdig.

---

## 2. Lösung / Produkt

**Ein Satz:** TaxDoc ist **ganzjähriges Beleg-OS + ehrliche Mein-ELSTER-Vorbereitung** — Privacy-first KI (BYO), Grenzgänger-Modul, fairer Einmallizenz-Pfad. Nutzer bereitet vor, prüft und **gibt selbst in Mein ELSTER ab**.

| Heute (Beta, live) | Roadmap-Potenzial (legal, nicht fake) |
|--------------------|----------------------------------------|
| Dokument-Upload, Suche, Bulk | Export-Paket Steuerjahr (PDF/JSON/ZIP) |
| Beleg → ELSTER-Zeile + Confidence / Prüfen-Queue | Härtere Validierung & Calibration |
| Interview-Happy-Path (~20 Min Richtung) | Mobile Kamera-Upload, UX-Speed |
| Mein-ELSTER-Checkliste (Copy, Feld-für-Feld) | Optional später: echtes ERiC **nur** mit Zertifizierung |
| Grenzgänger-Checkliste (DE↔AT/CH/…) | Länder-Deepening, Gap-Score |
| Multi-Provider KI mit **BYO-Keys** | Local-first / stärkere Privacy-Architektur |
| Trust Center, 2FA, DSGVO Export/Löschen | Lawyer-Pack final, Pentest vor Scale |
| Beta-Funnel + In-App-Support MVP | Referral, Self-Signup, Partner-Kanäle |

**Positionierung:** kein WISO-Klon, kein „TurboTax-DE“ — **Vorbereitung + Belege + Niche**, gemessen am Weltniveau (Präzision, Privacy, Speed).

---

## 3. Marktchance

| Ebene | Fokus | Hinweis |
|-------|--------|---------|
| **TAM (Richtung)** | DACH Self-Filer + Arbeitnehmer mit Belegbedarf | Großer Consumer-Steuermarkt; genaue TAM-Zahl **nicht** in Repo-Docs — Schätzung extern nötig |
| **SAM** | DE Self-Filer, die **bezahlte** Software nutzen (~35–46 €/Saison-Cluster) | Direkter Vergleichsmarkt zu WISO/Smartsteuer/Taxfix/SteuerGo |
| **SOM (Nische → Masse)** | **1)** Grenzgänger DE↔AT/CH (+ Expats) als Keil · **2)** Massenmarkt Arbeitnehmer DE (Belege ganzjährig + ELSTER-Prep) | Growth-Doc: Stretch **1 Mio. registrierte** DE-Accounts / parallel **50k–200k zahlende** Lizenzen in 12 Monaten — **ambitioniert**, kapital- & kanalabhängig |

**Revenue-Skizze (Einmallizenz, aus Growth-Doc, Annahmen):** ~26,50 € Mix-ARPU → bei 50k / 100k / 200k Paid ≈ **~1,3 / 2,7 / 5,3 Mio. €** (ohne Updates; keine Traction-Garantie).

---

## 4. Differenzierung / Moat-Potenzial

1. **BYO AI** — Nutzer bringt eigene Keys; keine SteuerGPT-Lock-in-Illusion; Margenhebel (LLM-COGS ≈ 0 bei BYO).
2. **Grenzgänger-Tiefe** — DE-Giganten schwach; Taxback/Sprintax = teurer Service, nicht Self-Serve-OS.
3. **Ganzjährige Belege** — nicht nur März–Juli-Tool.
4. **Ehrlichkeit als Feature** — klare Limits (Hilfsmittel, Schätzung, Selbstabgabe) → Trust vs. Upsell-Ärger.
5. **Beleg→Zeile mit sichtbarer Confidence** — Unsicherheit zeigen statt falsche Sicherheit.
6. **Preis unter dem DE-Cluster** bei Mehrwert ganzjährig + Privacy + Niche.

---

## 5. Business Model

| Tier | Preis (DE, Aug 2026) | Kern |
|------|----------------------|------|
| Free / Beta | **0 €** | Acquisition, Invites |
| Starter | **24,99 €** Einmallizenz | Docs + ELSTER-Prep + Mapping |
| Pro | **29,99 €** + **14,99 €**/Jahr Updates | + BYO-AI, Grenzgänger, Export, Validierung |
| Advisor Tools | **249 €** + **99 €**/Jahr | Multi-Client-Tooling — **keine** StBerG-Beratung |

Break-even grob (Solo/Hosting): wenige Pro-Lizenzen/Monat decken Fixkosten. Staatliche Portale (Mein ELSTER = 0 €) sind **Referenz**, kein Preisziel.

---

## 6. Traction / Status (nur Fakten)

- **Beta live** auf Render: https://taxdoc-beta.onrender.com  
- **P0 shipped** (u. a. Beleg→Zeile-Validierung, Interview v2, Trust Center, Security-UX, Pricing-Klarheit) — Stand 2026-08-01.  
- Beta-Infrastruktur: Invite-/Tester-Flow, Admin-Funnel, Support-MVP, Growth-/Ads-Playbooks, Referral-MVP dokumentiert.  
- KPI-Tracker vorhanden — **keine veröffentlichten Umsatz-/Nutzerzahlen** in den Docs; Traction = Produkt + Go-to-Market in Early Stage, nicht „Scale-Zahlen“.

---

## 7. Direkte Konkurrenz

### DE — direkte Wettbewerber (Filing / Self-Service)

| Anbieter | Rolle vs. TaxDoc |
|----------|------------------|
| **Mein ELSTER** | Kostenlose Baseline / Abgabe-Portal — TaxDoc führt **hin**, ersetzt nicht |
| **WISO Steuer** (Buhl) | Marktführer Abo/Einzelkauf + ELSTER-Übermittlung |
| **tax** / Buhl Desktop-Linie | Klassische Steuersoftware-Familie |
| **smartsteuer** | Online-Abgabe, Preiscluster ~36–40 € |
| **Taxfix** | Mobile-first Chat/Filing ~40–70 € |
| **SteuerGo** / **Lohnsteuer kompakt** | Günstiger Online-Cluster ~35 € |
| **SteuerSparErklärung** | Editionen ~26–60 € |
| **CHECK24 Steuer** | 0 €-Angebot im Marktvergleich |

### Cross-border / analog (relevant, nicht 1:1 DE-Filing)

- **Taxback / Sprintax** — Service für Expats/Grenzgänger (teurer, kein Beleg-OS).  
- Internationaler Qualitätsmaßstab (nicht DE-Konkurrenz direkt): **TurboTax**, **FreeTaxUSA**, **Wealthsimple Tax** — UX/Privacy/Preis-Klarheit als Benchmark.

**TaxDoc gewinnt nicht** durch Fake-Abgabe-Parität — sondern durch **Belege + Prep + Grenzgänger + Privacy/BYO + fairer Preis**.

---

## 8. Why now / Ask

**Why now:** Digitale Self-Filer + KI-Erwartung steigen; Filing-Season ist Peak; DE-Cluster ist teuer/Abo-lastig und Grenzgänger unterversorgt; Privacy-first Messaging differenziert, solange Claims ehrlich bleiben.

**Ask (high-level, ohne erfundene Round-Zahlen):** Kapital und/oder strategische Partner für (1) Trust/Legal-Abschluss, (2) Activation & Reliability vor Scale, (3) Paid+Organic Go-to-Market und Partner (Employer / Advisor Tools), (4) optional später echte Abgabe-Zertifizierung — nur wenn Budget/Recht passen.

**Nordstern (intern dokumentiert):** Stretch Reach + nachhaltiges Paid-Band; echte 1-Mio.-Paid nur mit großem Kapital/Viral/Distribution — ehrlich kommunizieren.

---

*Kontakt / Demo: Live-Beta-URL oben. Alle Marktpreise = öffentliche Stichproben Aug 2026; vor Investment Due Diligence aktualisieren.*
