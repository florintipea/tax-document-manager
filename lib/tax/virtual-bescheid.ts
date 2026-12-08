/**
 * Virtueller Bescheid / Jahr-Baseline — REFERENCE only.
 * Unverbindliche Schätzung aus Vorjahr-Bescheid / prior ELSTER.
 * KEINE Steuerberatung, KEIN offizieller Bescheid, KEIN ELSTER-Auto-Submit.
 */

import { extractLabeledAmount } from '@/lib/tax/extract-euro';
import {
  extractPriorElsterProfile,
  PROFILE_REFRESH_NOTICE_DE,
  type PriorElsterProfileExtract,
} from '@/lib/tax/prior-elster-extract';

export const VIRTUAL_BESCHEID_NOTICE_DE =
  'Virtuelle Vorschau (unverbindlich) — Referenz aus Vorjahr, bitte prüfen. Kein offizieller Bescheid.';

export interface VirtualBescheidLine {
  key: string;
  labelDe: string;
  amount: number | null;
  confidence: number;
  needsReview: boolean;
}

export interface VirtualBescheidPauschalen {
  arbeitnehmerPauschbetrag?: number | null;
  sonderausgabenPauschbetrag?: number | null;
  sparerpauschbetrag?: number | null;
  notesDe?: string;
}

export interface VirtualBescheidPriorTotals {
  festgesetzteSteuer?: number | null;
  erstattungOderNachzahlung?: number | null;
  bruttoArbeitslohn?: number | null;
  lohnsteuer?: number | null;
}

export interface ProfileFieldMetaEntry {
  confidence: number;
  needsReview: boolean;
  source: 'prior_bescheid' | 'user' | 'ai';
}

export interface VirtualYearBaselinePayload {
  year: number;
  detected: boolean;
  confidence: number;
  needsReview: boolean;
  noticeDe: string;
  lines: VirtualBescheidLine[];
  pauschalen: VirtualBescheidPauschalen;
  priorTotals: VirtualBescheidPriorTotals;
  stammdaten: Record<string, unknown>;
  fieldMeta: Record<string, ProfileFieldMetaEntry>;
  profileExtract: PriorElsterProfileExtract;
}

function line(
  key: string,
  labelDe: string,
  amount: number | null,
  confidence: number
): VirtualBescheidLine {
  return {
    key,
    labelDe,
    amount,
    confidence,
    needsReview: amount == null || confidence < 0.7,
  };
}

function inferBescheidYear(fileName: string, content: string): number | null {
  const m =
    `${fileName} ${content}`.match(
      /(?:Veranlagungszeitraum|Bescheid\s+für(?:\s+das)?\s+Jahr|Einkommensteuer\s+)(20\d{2})/i
    ) || `${fileName} ${content}`.match(/\b(20[1-2]\d)\b/);
  if (!m?.[1]) return null;
  const y = parseInt(m[1], 10);
  return y >= 2000 && y <= 2100 ? y : null;
}

/**
 * Build unofficial year baseline from prior ELSTER / Steuerbescheid text.
 */
export function buildVirtualYearBaseline(
  fileName: string,
  content?: string | null,
  opts?: { fallbackYear?: number }
): VirtualYearBaselinePayload {
  const text = content || '';
  const profileExtract = extractPriorElsterProfile(fileName, text);
  const year =
    inferBescheidYear(fileName, text) ??
    opts?.fallbackYear ??
    new Date().getFullYear() - 1;

  if (!profileExtract.detected) {
    return {
      year,
      detected: false,
      confidence: 0,
      needsReview: true,
      noticeDe: 'Kein Vorjahr-Bescheid / ELSTER erkannt.',
      lines: [],
      pauschalen: {},
      priorTotals: {},
      stammdaten: {},
      fieldMeta: {},
      profileExtract,
    };
  }

  const brutto =
    profileExtract.employmentIncome ??
    extractLabeledAmount(text, /Bruttoarbeitslohn|Summe\s+der\s+Einkünfte/) ??
    null;
  const lohnsteuer =
    profileExtract.taxWithheld ??
    extractLabeledAmount(text, /Lohnsteuer|einbehaltene\s+Lohnsteuer/) ??
    null;
  const festgesetzt =
    extractLabeledAmount(
      text,
      /festgesetzte\s+Einkommensteuer|Einkommensteuer\s+festgesetzt|festgesetzte\s+Steuer/
    ) ?? null;
  const nachzahlung =
    extractLabeledAmount(
      text,
      /Nachzahlung|verbleibende\s+Steuer|Abschlusszahlung/
    ) ?? null;
  const erstattung =
    extractLabeledAmount(text, /Erstattung|Steuererstattung|Guthaben/) ?? null;
  const werbungskosten =
    extractLabeledAmount(text, /Werbungskosten|Arbeitnehmer-Pauschbetrag/) ??
    null;
  const sonderausgaben =
    extractLabeledAmount(text, /Sonderausgaben/) ?? null;

  const lines: VirtualBescheidLine[] = [
    line('brutto_arbeitslohn', 'Bruttoarbeitslohn (Referenz)', brutto, brutto != null ? 0.7 : 0.3),
    line('lohnsteuer', 'Lohnsteuer einbehalten (Referenz)', lohnsteuer, lohnsteuer != null ? 0.7 : 0.3),
    line('werbungskosten', 'Werbungskosten / Pauschale (Referenz)', werbungskosten, werbungskosten != null ? 0.55 : 0.25),
    line('sonderausgaben', 'Sonderausgaben (Referenz)', sonderausgaben, sonderausgaben != null ? 0.5 : 0.25),
    line(
      'festgesetzte_steuer',
      'Festgesetzte Einkommensteuer (Referenz)',
      festgesetzt,
      festgesetzt != null ? 0.65 : 0.3
    ),
    line(
      'erstattung_nachzahlung',
      'Erstattung / Nachzahlung (Referenz)',
      erstattung ?? nachzahlung,
      erstattung != null || nachzahlung != null ? 0.55 : 0.25
    ),
  ];

  const pauschalen: VirtualBescheidPauschalen = {
    arbeitnehmerPauschbetrag: werbungskosten,
    sonderausgabenPauschbetrag: sonderausgaben,
    notesDe:
      'Pauschalen nur als Prüf-Referenz aus Vorjahr — aktuelle Werte können abweichen.',
  };

  const priorTotals: VirtualBescheidPriorTotals = {
    festgesetzteSteuer: festgesetzt,
    erstattungOderNachzahlung: erstattung ?? nachzahlung,
    bruttoArbeitslohn: brutto,
    lohnsteuer,
  };

  const stammdaten: Record<string, unknown> = {};
  const fieldMeta: Record<string, ProfileFieldMetaEntry> = {};
  const conf = profileExtract.confidence;
  const addField = (key: string, value: unknown) => {
    if (value == null || value === '') return;
    stammdaten[key] = value;
    fieldMeta[key] = {
      confidence: conf,
      needsReview: conf < 0.7,
      source: 'prior_bescheid',
    };
  };
  addField('vorname', profileExtract.vorname);
  addField('nachname', profileExtract.nachname);
  addField('idNr', profileExtract.idNr);
  addField('steuernummer', profileExtract.steuernummer);
  addField('street', profileExtract.street);
  addField('zip', profileExtract.zip);
  addField('city', profileExtract.city);
  addField('steuerklasse', profileExtract.steuerklasse);
  addField('numberOfChildren', profileExtract.numberOfChildren);
  addField('deFilingMode', profileExtract.deFilingMode);

  const hitLines = lines.filter((l) => l.amount != null).length;
  const confidence = Math.min(
    0.9,
    0.3 + profileExtract.fieldsUpdated.length * 0.06 + hitLines * 0.05
  );

  return {
    year,
    detected: true,
    confidence,
    needsReview: true,
    noticeDe: `${VIRTUAL_BESCHEID_NOTICE_DE} ${PROFILE_REFRESH_NOTICE_DE}`,
    lines,
    pauschalen,
    priorTotals,
    stammdaten,
    fieldMeta,
    profileExtract,
  };
}

export function serializeBaseline(payload: VirtualYearBaselinePayload): {
  linesJson: string;
  pauschalenJson: string;
  priorTotalsJson: string;
  stammdatenJson: string;
  confidence: number;
  needsReview: boolean;
  noticeDe: string;
  year: number;
} {
  return {
    year: payload.year,
    linesJson: JSON.stringify(payload.lines),
    pauschalenJson: JSON.stringify(payload.pauschalen),
    priorTotalsJson: JSON.stringify(payload.priorTotals),
    stammdatenJson: JSON.stringify({
      fields: payload.stammdaten,
      fieldMeta: payload.fieldMeta,
    }),
    confidence: payload.confidence,
    needsReview: payload.needsReview,
    noticeDe: payload.noticeDe,
  };
}
