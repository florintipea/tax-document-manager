/**
 * Structured Musterbescheid template — mirrors Finanzamt section layout.
 * Clearly labeled Hilfsmittel / Muster. Never presented as an official Bescheid.
 */

import {
  EINKOMMENSTEUERBESCHEID_FORMAT,
  type BescheidFieldKey,
  type BescheidSectionId,
} from '@/lib/tax/bescheid-format/schema';

export const MUSTERBESCHEID_NOTICE_DE =
  'Musterbescheid-Struktur (Hilfsmittel) — analog zum Finanzamt-Layout, keine amtliche Festsetzung, keine Steuerberatung.';

export interface MusterBescheidCell {
  ehemann?: number | null;
  ehefrau?: number | null;
  insgesamt?: number | null;
  single?: number | null;
}

export interface MusterBescheidLine {
  sectionId: BescheidSectionId;
  labelDe: string;
  fieldKey?: BescheidFieldKey;
  values: MusterBescheidCell;
  noteDe?: string;
}

export interface MusterBescheidTemplate {
  id: string;
  titleDe: string;
  year: number;
  noticeDe: string;
  disclaimerDe: string;
  filingMode: 'einzel' | 'zusammen';
  formatSchemaId: string;
  lines: MusterBescheidLine[];
  /** Sample profile-apply mapping (pending_review) */
  profileHints: Partial<Record<BescheidFieldKey, number | boolean | string>>;
}

/** Synthetic sample amounts — layout calibration only (from anonymized Muster OCR). */
export const MUSTERBESCHEID_2024: MusterBescheidTemplate = {
  id: 'musterbescheid-2024-zusammen',
  titleDe: 'Musterbescheid 2024 (Zusammenveranlagung) — Strukturvorlage',
  year: 2024,
  noticeDe: MUSTERBESCHEID_NOTICE_DE,
  disclaimerDe: EINKOMMENSTEUERBESCHEID_FORMAT.disclaimerDe,
  filingMode: 'zusammen',
  formatSchemaId: EINKOMMENSTEUERBESCHEID_FORMAT.id,
  lines: [
    {
      sectionId: 'art_der_steuerfestsetzung',
      labelDe: 'Festgesetzt werden (Einkommensteuer)',
      fieldKey: 'festgesetzteEinkommensteuer',
      values: { single: 13158 },
    },
    {
      sectionId: 'art_der_steuerfestsetzung',
      labelDe: 'ab Steuerabzug vom Lohn',
      fieldKey: 'taxWithheld',
      values: { single: 331 },
    },
    {
      sectionId: 'art_der_steuerfestsetzung',
      labelDe: 'Abzugsteuer Schweiz',
      fieldKey: 'foreignWithholdingTax',
      values: { single: 2846 },
      noteDe: 'Grenzgänger / CH',
    },
    {
      sectionId: 'abrechnung',
      labelDe: 'bereits getilgt',
      fieldKey: 'vorauszahlungen',
      values: { single: 8099 },
    },
    {
      sectionId: 'abrechnung',
      labelDe: 'noch zu zahlen',
      fieldKey: 'erstattungOderNachzahlung',
      values: { single: 1864.07 },
    },
    {
      sectionId: 'einkuenfte_nichtselbstaendig',
      labelDe: 'Bruttoarbeitslohn',
      fieldKey: 'employmentIncome',
      values: { ehemann: 65382, ehefrau: 18346 },
    },
    {
      sectionId: 'einkuenfte_nichtselbstaendig',
      labelDe: 'Summe der Werbungskosten',
      fieldKey: 'werbungskosten',
      values: { ehemann: 1191 },
      noteDe: 'inkl. Entfernungspauschale Tage×km×0,30',
    },
    {
      sectionId: 'einkuenfte_gewerbe',
      labelDe: 'Einkünfte aus Gewerbebetrieb (Einzelunternehmer)',
      fieldKey: 'hasBusinessIncome',
      values: { ehemann: 3330 },
    },
    {
      sectionId: 'einkuenfte_vermietung',
      labelDe: 'Einkünfte V+V',
      fieldKey: 'hasRentalIncome',
      values: { ehemann: 1458, ehefrau: 2696 },
    },
    {
      sectionId: 'jahresvorauszahlungen',
      labelDe: 'Jahresvorauszahlungsbetrag 2027 (ESt)',
      fieldKey: 'vorauszahlungen',
      values: { single: 9949 },
      noteDe: 'Folgejahr-Orientierung — nicht mit bereits getilgt vermischen',
    },
    {
      sectionId: 'summe_einkuenfte',
      labelDe: 'Summe der Einkünfte',
      fieldKey: 'summeEinkuenfte',
      values: { ehemann: 68940, ehefrau: 19812, insgesamt: 88752 },
    },
    {
      sectionId: 'sonderausgaben',
      labelDe: 'Vorsorge / Sonderausgaben (Orientierung)',
      fieldKey: 'sonderausgaben',
      values: { insgesamt: 11482 },
    },
    {
      sectionId: 'zu_versteuerndes_einkommen',
      labelDe: 'zu versteuerndes Einkommen',
      fieldKey: 'zuVersteuerndesEinkommen',
      values: { insgesamt: 74297 },
    },
    {
      sectionId: 'verspaetungszuschlag',
      labelDe: 'Verspätungszuschlag',
      fieldKey: 'verspaetungszuschlag',
      values: { single: 75 },
    },
    {
      sectionId: 'zinsen',
      labelDe: 'Nachzahlungszinsen',
      fieldKey: 'nachzahlungszinsen',
      values: { single: 16 },
    },
    {
      sectionId: 'solidaritaetszuschlag',
      labelDe: 'Solidaritätszuschlag',
      fieldKey: 'solidaritaetszuschlag',
      values: { single: 0 },
    },
  ],
  profileHints: {
    deFilingMode: 'zusammen',
    numberOfChildren: 2,
    employmentIncome: 65382,
    spouseIncome: 18346,
    summeEinkuenfte: 88752,
    festgesetzteEinkommensteuer: 13158,
    taxWithheld: 331,
    vorauszahlungen: 8099,
    erstattungOderNachzahlung: 1864.07,
    zuVersteuerndesEinkommen: 74297,
    foreignWithholdingTax: 2846,
    isCrossBorder: true,
    hasRentalIncome: true,
    hasCapitalIncome: true,
    hasBusinessIncome: true,
    verspaetungszuschlag: 75,
    nachzahlungszinsen: 16,
    werbungskosten: 1191,
  },
};

export function musterLineAmount(line: MusterBescheidLine): number | null {
  const v = line.values;
  const n = v.insgesamt ?? v.single ?? v.ehemann ?? null;
  return n != null && Number.isFinite(n) ? n : null;
}

export function listMusterSections(
  template: MusterBescheidTemplate = MUSTERBESCHEID_2024
): BescheidSectionId[] {
  return [...new Set(template.lines.map((l) => l.sectionId))];
}
