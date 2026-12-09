/**
 * Learning Center content — short DE educational cards.
 * Hilfsmittel / Bildungsinhalt — keine Steuerberatung.
 */

import { LEARNING_CENTER_DISCLAIMER_DE } from '@/lib/tax/legal-disclaimers';

export const LEARNING_DISCLAIMER_DE = LEARNING_CENTER_DISCLAIMER_DE;

export type LearningCardId =
  | 'werbungskosten'
  | 'belege'
  | 'pauschalen'
  | 'homeoffice'
  | 'annahmen'
  | 'consent-stberg'
  | 'facts-provenance';

export interface LearningCard {
  id: LearningCardId;
  titleDe: string;
  summaryDe: string;
  bodyDe: string;
  relatedHref?: string;
}

export const LEARNING_CARDS: LearningCard[] = [
  {
    id: 'werbungskosten',
    titleDe: 'Werbungskosten (WK)',
    summaryDe:
      'Berufliche Kosten, die Einkünfte aus nichtselbständiger Arbeit mindern können.',
    bodyDe:
      'Typische WK: Pendeln (Entfernungspauschale), Homeoffice, Arbeitsmittel, Fortbildung. Oft greift zuerst der Arbeitnehmer-Pauschbetrag (Orientierung ca. 1.230 €). Einzelbelege wirken typischerweise erst oberhalb dieses Pauschbetrags. Unverbindlich — Voraussetzungen prüfen.',
    relatedHref: '/tax-intelligence?tab=simulator',
  },
  {
    id: 'belege',
    titleDe: 'Belege & Nachweise',
    summaryDe:
      'Ohne Beleg oft keine Abzugschance — Relevanz in TaxDoc bestätigen.',
    bodyDe:
      'Laden Sie Rechnungen/Quittungen hoch und bestätigen Sie „steuerrelevant“. Unklare Belege zählen nicht im Cockpit. Für §35a oft Rechnung + Überweisung nötig. TaxDoc speichert und sortiert — Sie entscheiden, was zählt.',
    relatedHref: '/documents',
  },
  {
    id: 'pauschalen',
    titleDe: 'Pauschalen vs. Einzelnachweis',
    summaryDe:
      'Pauschbeträge greifen ohne Einzelbelege — Einzelnachweis nur wenn höher.',
    bodyDe:
      'Beispiele: Arbeitnehmer-Pauschbetrag (WK), geringer Sonderausgaben-Pauschbetrag. Wenn Ihre belegten Kosten die Pauschale übersteigen, kann der Einzelnachweis vorteilhafter sein — das ist eine Orientierung, keine Garantie.',
    relatedHref: '/tax-intelligence?tab=optimizer',
  },
  {
    id: 'homeoffice',
    titleDe: 'Homeoffice (Orientierung)',
    summaryDe:
      'Tageweise Pauschale oder Einzelnachweis — Höchstgrenzen beachten.',
    bodyDe:
      'Illustrativ: Homeoffice-Pauschale mit Jahresdeckel (Orientierung im Rechner). Alternative: anteilige Kosten des Arbeitszimmers unter engen Voraussetzungen. Simulator zeigt nur grobe Deltas — bitte aktuelle Regeln prüfen.',
    relatedHref: '/tax-intelligence?tab=simulator',
  },
  {
    id: 'annahmen',
    titleDe: 'Rechner-Annahmen',
    summaryDe:
      'Der Steuerrechner vereinfacht — Ergebnisse sind Schätzungen.',
    bodyDe:
      'Annahmen u. a.: vereinfachter Tarif, grobe Kirchensteuer, optionale Abzüge aus dem Entwurf, kein vollständiger ESt-Bescheid. Vorauszahlungen und Splitting sind Hilfsmittel. Nie als verbindliche Steuerschuld lesen.',
    relatedHref: '/calculator',
  },
  {
    id: 'consent-stberg',
    titleDe: 'StBerG & Einwilligung',
    summaryDe:
      'Document Intelligence ist Kern — Tax Intelligence optional.',
    bodyDe:
      'TaxDoc gibt keine Steuerberatung (StBerG) und sendet nichts automatisch an ELSTER. Tax Intelligence braucht Ihre Einwilligung (Zwecke: Hinweise, Optimierer, Lernen, Simulator, ggf. Profiling-Transparenz). Jederzeit widerrufbar unter Einstellungen / Meine Tax Intelligence.',
    relatedHref: '/tax-intelligence?tab=consent',
  },
  {
    id: 'facts-provenance',
    titleDe: 'Fakten & Provenienz',
    summaryDe:
      'Quelle, Jahr, Vertrauen, Bestätigung — Nutzer bestätigt gewinnt.',
    bodyDe:
      'Ablauf: erkannt → übernommen (zur Prüfung) → von Ihnen bestätigt → erst dann Export/ELSTER-Paket. Bestätigte Felder werden bei Bescheid-Import nicht blind überschrieben. Sie können jederzeit korrigieren und widerrufen.',
    relatedHref: '/tax-intelligence?tab=profile',
  },
];

export function listLearningCards(): LearningCard[] {
  return LEARNING_CARDS;
}

export function getLearningCard(id: string): LearningCard | null {
  return LEARNING_CARDS.find((c) => c.id === id) ?? null;
}
