/**
 * DE deductible catalog — structured, data-driven.
 * Labels use „typischerweise abziehbar / bitte prüfen / abhängig von Voraussetzungen“.
 * Not a full legal engine.
 */

import type { CountryDeductibleCatalog } from '@/lib/tax/deductible-catalog/types';

export const DE_DEDUCTIBLE_CATALOG: CountryDeductibleCatalog = {
  country: 'DE',
  completeness: 'full',
  incompleteNoticeDe: null,
  disclaimerDe:
    'Deutschland-Katalog (Hilfsmittel): typischerweise abziehbar — bitte prüfen, abhängig von Voraussetzungen. Keine Steuerberatung, kein ELSTER-Auto-Submit.',
  entries: [
    {
      id: 'de-gesundheit-agb',
      bucket: 'aussergewoehnliche_belastungen',
      labelDe: 'Gesundheits- / Apothekenkosten (Außergewöhnliche Belastungen)',
      typicallyDeductibleNoteDe:
        'Typischerweise als außergewöhnliche Belastung prüfbar — nicht automatisch abziehbar.',
      caveatDe:
        'Oft zumutbare Belastung (Einkommensschwelle). Nur der übersteigende Teil kann wirken — bitte prüfen.',
      matchPatterns: [
        'apotheke',
        'pharmacy',
        'apothekenbeleg',
        'arzt',
        'ärztin',
        'zahnarzt',
        'gesundheit',
        'medizin',
        'rezept',
        'krankenhaustage',
        'physio',
        'heilpraktiker',
        'außergewöhnliche belastung',
        'aussergewoehnliche belastung',
      ],
      taxCategoryAliases: ['gesundheit', 'agb'],
      categoryAliases: ['Außergewöhnliche Belastungen', 'Apotheke/Gesundheit'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 90,
    },
    {
      id: 'de-spenden',
      bucket: 'spenden',
      labelDe: 'Spenden / Zuwendungen',
      typicallyDeductibleNoteDe:
        'Typischerweise als Sonderausgaben (Spenden) prüfbar — Zuwendungsbestätigung nötig.',
      caveatDe:
        'Höchstgrenzen und begünstigte Empfänger beachten — bitte prüfen.',
      matchPatterns: ['spende', 'zuwendung', 'donation', 'charit'],
      taxCategoryAliases: ['spenden', 'sonderausgaben'],
      categoryAliases: ['Spenden', 'Spende'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 85,
    },
    {
      id: 'de-vorsorge',
      bucket: 'vorsorge',
      labelDe: 'Vorsorgeaufwendungen / Versicherungen',
      typicallyDeductibleNoteDe:
        'Typischerweise als Vorsorgeaufwendungen prüfbar — je nach Versicherungsart.',
      caveatDe:
        'Höchstbeträge und Basis-/sonstige Vorsorge unterscheiden — bitte prüfen.',
      matchPatterns: [
        'vorsorge',
        'krankenversicherung',
        'rentenversicherung',
        'pflegeversicherung',
        'haftpflicht',
        'lebensversicherung',
        'versicherung',
      ],
      taxCategoryAliases: ['versicherung', 'vorsorge'],
      categoryAliases: ['Versicherungen', 'Versicherung'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 80,
    },
    {
      id: 'de-kinderbetreuung',
      bucket: 'kinderbetreuung',
      labelDe: 'Kinderbetreuungskosten',
      typicallyDeductibleNoteDe:
        'Typischerweise anteilig abziehbar (Kinderbetreuung) — abhängig von Alter und Nachweis.',
      caveatDe:
        'Oft nur 2/3 der Kosten, Höchstbetrag pro Kind — bitte prüfen.',
      matchPatterns: [
        'kinderbetreuung',
        'kita',
        'kindergarten',
        'hort',
        'tagesmutter',
        'tagesvater',
        'kinderhort',
      ],
      taxCategoryAliases: ['kinderbetreuung'],
      categoryAliases: ['Kinderbetreuung'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 78,
    },
    {
      id: 'de-haushaltsnah',
      bucket: 'haushaltsnahe_dienstleistungen',
      labelDe: 'Haushaltsnahe Dienstleistungen (§35a)',
      typicallyDeductibleNoteDe:
        'Typischerweise als haushaltsnahe Dienstleistung (§35a) prüfbar — Steuerermäßigung, nicht klassischer Abzug.',
      caveatDe:
        'Höchstbeträge / Prozentsatz der Arbeitskosten — Rechnung mit Ausweis der Arbeitsleistung prüfen.',
      matchPatterns: [
        'haushaltsnah',
        'reinigungskraft',
        'gartenpflege',
        'haushaltshilfe',
        '§35a',
        '35a',
      ],
      taxCategoryAliases: ['haushaltsnah', 'haushaltsnahe'],
      categoryAliases: ['Haushaltsnahe Dienstleistungen'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 76,
    },
    {
      id: 'de-handwerker',
      bucket: 'handwerkerleistungen',
      labelDe: 'Handwerkerleistungen (§35a)',
      typicallyDeductibleNoteDe:
        'Typischerweise Handwerkerleistungen (§35a) — Steuerermäßigung auf Arbeitskosten, nicht Material.',
      caveatDe:
        'Nur Arbeitskosten (Anteil), Höchstbetrag — Rechnung prüfen, keine Barzahlung ohne Beleg.',
      matchPatterns: [
        'handwerker',
        'handwerksrechnung',
        'sanitär',
        'elektriker',
        'maler',
        'heizungswartung',
        'schornsteinfeger',
      ],
      taxCategoryAliases: ['handwerker'],
      categoryAliases: ['Handwerkerleistungen'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 75,
    },
    {
      id: 'de-vv',
      bucket: 'vermietung_verpachtung',
      labelDe: 'Vermietung & Verpachtung (Werbungskosten)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Werbungskosten V&V prüfbar — abhängig von Vermietungsabsicht.',
      caveatDe:
        'Anlage V: AfA, Finanzierung, Betriebskosten — bitte zuordnen und prüfen.',
      matchPatterns: [
        'vermietung',
        'verpachtung',
        'hausgeld',
        'nebenkostenabrechnung',
        'betriebskosten',
        'afa',
        'mietvertrag',
        'anlage v',
      ],
      taxCategoryAliases: ['rental', 'property', 'vermietung'],
      categoryAliases: [
        'Mietvertrag',
        'Hausgeldabrechnung',
        'Vermietung & Verpachtung',
      ],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 74,
    },
    {
      id: 'de-fahrt-wk',
      bucket: 'werbungskosten',
      labelDe: 'Fahrt / Entfernungspauschale (Werbungskosten)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Werbungskosten (Entfernungspauschale) prüfbar.',
      caveatDe:
        'km × Pauschale, Arbeitstage, ggf. Höchstbeträge — bitte prüfen.',
      matchPatterns: [
        'fahrt',
        'pendel',
        'entfernungspauschale',
        'fahrtenbuch',
        'bahncard',
        'öpnv',
        'tankbeleg arbeit',
      ],
      taxCategoryAliases: ['werbungskosten', 'deduction'],
      categoryAliases: ['Fahrt', 'Werbungskosten'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 72,
    },
    {
      id: 'de-homeoffice-wk',
      bucket: 'werbungskosten',
      labelDe: 'Homeoffice / Arbeitszimmer (Werbungskosten)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Werbungskosten prüfbar — Homeoffice-Pauschale oder Arbeitszimmer.',
      caveatDe:
        'Pauschale vs. tatsächliche Kosten; Arbeitszimmer nur unter engen Voraussetzungen — bitte prüfen.',
      matchPatterns: [
        'homeoffice',
        'home office',
        'arbeitszimmer',
        'telearbeit',
      ],
      taxCategoryAliases: ['werbungskosten', 'homeoffice'],
      categoryAliases: ['Homeoffice'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 71,
    },
    {
      id: 'de-fortbildung-wk',
      bucket: 'werbungskosten',
      labelDe: 'Fortbildung / Fachliteratur (Werbungskosten)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Werbungskosten prüfbar — beruflich veranlasst.',
      caveatDe:
        'Private Mitveranlassung / Erstausbildung vs. Fortbildung unterscheiden — bitte prüfen.',
      matchPatterns: [
        'fortbildung',
        'weiterbildung',
        'fachliteratur',
        'seminar',
        'fachbuch',
      ],
      taxCategoryAliases: ['werbungskosten', 'fortbildung'],
      categoryAliases: ['Fortbildung'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 70,
    },
    {
      id: 'de-wk-general',
      bucket: 'werbungskosten',
      labelDe: 'Werbungskosten (allgemein)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Werbungskosten prüfbar — abhängig vom beruflichen Bezug.',
      caveatDe:
        'Arbeitnehmer-Pauschbetrag kann greifen; Einzelbelege nur wenn höher — bitte prüfen.',
      matchPatterns: ['werbungskosten', 'berufsbedingt', 'arbeitsmittel'],
      taxCategoryAliases: ['werbungskosten', 'deduction'],
      categoryAliases: ['Werbungskosten', 'Rechnung', 'Rechnungen'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 55,
    },
    {
      id: 'de-sonderausgaben-general',
      bucket: 'sonderausgaben',
      labelDe: 'Sonderausgaben (sonstige)',
      typicallyDeductibleNoteDe:
        'Typischerweise als Sonderausgaben prüfbar — Art der Ausgabe entscheidend.',
      caveatDe: 'Pauschbeträge und Höchstbeträge beachten — bitte prüfen.',
      matchPatterns: ['sonderausgabe', 'kirchensteuer'],
      taxCategoryAliases: ['sonderausgaben'],
      categoryAliases: ['Sonderausgaben'],
      kind: 'expense',
      suggestTaxRelevant: true,
      priority: 50,
    },
    {
      id: 'de-gehalt',
      bucket: 'income',
      labelDe: 'Einkünfte / Lohnabrechnung',
      typicallyDeductibleNoteDe:
        'Einkünfte — kein Abzugsbeleg; fließt in die Steuerlast-Schätzung ein.',
      caveatDe: null,
      matchPatterns: [
        'gehaltsabrechnung',
        'lohnabrechnung',
        'lohnsteuerbescheinigung',
        'bruttoarbeitslohn',
      ],
      taxCategoryAliases: ['gehalt', 'income'],
      categoryAliases: ['Lohnabrechnung', 'Gehaltsabrechnungen'],
      kind: 'income',
      suggestTaxRelevant: true,
      priority: 60,
    },
    {
      id: 'de-steuerzahlung',
      bucket: 'tax_payment',
      labelDe: 'Steuerzahlung / Vorauszahlung / Lohnsteuer',
      typicallyDeductibleNoteDe:
        'Steuerzahlung / Anrechnung — keine „Abzugsposition“ im klassischen Sinn.',
      caveatDe: 'Mit Lohnsteuerbescheinigung / Vorauszahlungen abgleichen — bitte prüfen.',
      matchPatterns: [
        'lohnsteuer',
        'vorauszahlung',
        'steuerzahlung',
        'abschlusszahlung',
      ],
      taxCategoryAliases: ['tax', 'tax_payment'],
      categoryAliases: ['Steuerdokument', 'Steuerdokumente'],
      kind: 'tax_payment',
      suggestTaxRelevant: true,
      priority: 58,
    },
  ],
};
