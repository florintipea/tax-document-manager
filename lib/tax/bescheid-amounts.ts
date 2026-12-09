/**
 * Map DE Bescheid / prior-ELSTER labeled amounts into distinct buckets.
 * Never invents numbers — only returns values found by heuristics.
 */

import {
  extractPriorElsterProfile,
  looksLikePriorElster,
  type PriorElsterProfileExtract,
} from '@/lib/tax/prior-elster-extract';
import { extractLabeledAmount } from '@/lib/tax/extract-euro';
import { extractPriorElsterAcrossPages } from '@/lib/tax/merge-page-extracts';

export type BescheidAmountKey =
  | 'employmentIncome'
  | 'summeEinkuenfte'
  | 'taxWithheld'
  | 'kirchensteuer'
  | 'solidaritaetszuschlag'
  | 'festgesetzteEinkommensteuer'
  | 'vorauszahlungen'
  | 'sonderausgaben'
  | 'werbungskosten'
  | 'aussergewoehnlicheBelastungen'
  | 'kinderfreibetrag'
  | 'kinderzuschlag'
  | 'sparerpauschbetrag'
  | 'spouseIncome'
  | 'foreignEmploymentIncome'
  | 'foreignWithholdingTax'
  | 'erstattungOderNachzahlung'
  | 'zuVersteuerndesEinkommen'
  | 'verspaetungszuschlag'
  | 'nachzahlungszinsen';

export interface BescheidAmountField {
  key: BescheidAmountKey;
  labelDe: string;
  value: number | null;
  kind: 'income' | 'expense' | 'tax_payment' | 'unknown';
}

export interface BescheidAmountBreakdown {
  detected: boolean;
  fields: BescheidAmountField[];
  /** Prefer festgesetzte Steuer, else summe/brutto, else lohnsteuer — never invent */
  primaryAmount: number | null;
  profileExtract: PriorElsterProfileExtract | null;
}

const LABELS: Record<BescheidAmountKey, string> = {
  employmentIncome: 'Bruttoarbeitslohn / Einkünfte',
  summeEinkuenfte: 'Summe der Einkünfte',
  taxWithheld: 'Lohnsteuer',
  kirchensteuer: 'Kirchensteuer',
  solidaritaetszuschlag: 'Solidaritätszuschlag',
  festgesetzteEinkommensteuer: 'Festgesetzte Einkommensteuer',
  vorauszahlungen: 'Vorauszahlungen',
  sonderausgaben: 'Sonderausgaben',
  werbungskosten: 'Werbungskosten',
  aussergewoehnlicheBelastungen: 'Außergewöhnliche Belastungen',
  kinderfreibetrag: 'Kinderfreibetrag',
  kinderzuschlag: 'Kinderzuschlag',
  sparerpauschbetrag: 'Sparerpauschbetrag',
  spouseIncome: 'Einkünfte Ehegatte',
  foreignEmploymentIncome: 'Ausländischer Arbeitslohn',
  foreignWithholdingTax: 'Abzugsteuer Schweiz / Quellensteuer',
  erstattungOderNachzahlung: 'Noch zu zahlen / Nachzahlung',
  zuVersteuerndesEinkommen: 'Zu versteuerndes Einkommen',
  verspaetungszuschlag: 'Verspätungszuschlag',
  nachzahlungszinsen: 'Nachzahlungszinsen',
};

export function buildBescheidAmountBreakdown(
  fileName: string,
  content?: string | null,
  pages?: Array<{ page: number; text: string }>
): BescheidAmountBreakdown {
  const text = content || '';
  if (!looksLikePriorElster(fileName, text) && !(pages && pages.length > 0)) {
    return {
      detected: false,
      fields: [],
      primaryAmount: null,
      profileExtract: null,
    };
  }

  const pe =
    pages && pages.some((p) => p.text.trim())
      ? extractPriorElsterAcrossPages(fileName, pages, text)
      : extractPriorElsterProfile(fileName, text);

  if (!pe.detected) {
    return {
      detected: false,
      fields: [],
      primaryAmount: null,
      profileExtract: pe,
    };
  }

  const werbungskosten =
    pe.werbungskosten ??
    pe.arbeitnehmerPauschbetrag ??
    extractLabeledAmount(text, /Werbungskosten|Arbeitnehmer-Pauschbetrag/) ??
    null;
  const sonderausgaben =
    pe.sonderausgaben ??
    pe.sonderausgabenPauschbetrag ??
    extractLabeledAmount(text, /Sonderausgaben/) ??
    null;
  const nachzahlung =
    extractLabeledAmount(text, /noch\s+zu\s+zahlen/) ??
    extractLabeledAmount(text, /mithin\s+sind\s+zu\s+wenig\s+entrichtet/) ??
    extractLabeledAmount(
      text,
      /Nachzahlung|Abschlusszahlung|verbleibende\s+Steuer/
    ) ??
    null;
  const erstattung =
    extractLabeledAmount(
      text,
      /mithin\s+sind\s+zu\s+viel\s+entrichtet|Erstattung|Steuererstattung|Guthaben/
    ) ?? null;

  const fields: BescheidAmountField[] = [
    {
      key: 'employmentIncome',
      labelDe: LABELS.employmentIncome,
      value: pe.employmentIncome ?? null,
      kind: 'income',
    },
    {
      key: 'summeEinkuenfte',
      labelDe: LABELS.summeEinkuenfte,
      value: pe.summeEinkuenfte ?? null,
      kind: 'income',
    },
    {
      key: 'spouseIncome',
      labelDe: LABELS.spouseIncome,
      value: pe.spouseIncome ?? null,
      kind: 'income',
    },
    {
      key: 'taxWithheld',
      labelDe: LABELS.taxWithheld,
      value: pe.taxWithheld ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'kirchensteuer',
      labelDe: LABELS.kirchensteuer,
      value: pe.kirchensteuer ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'solidaritaetszuschlag',
      labelDe: LABELS.solidaritaetszuschlag,
      value: pe.solidaritaetszuschlag ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'festgesetzteEinkommensteuer',
      labelDe: LABELS.festgesetzteEinkommensteuer,
      value: pe.festgesetzteEinkommensteuer ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'vorauszahlungen',
      labelDe: LABELS.vorauszahlungen,
      value: pe.vorauszahlungen ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'werbungskosten',
      labelDe: LABELS.werbungskosten,
      value: werbungskosten,
      kind: 'expense',
    },
    {
      key: 'sonderausgaben',
      labelDe: LABELS.sonderausgaben,
      value: sonderausgaben,
      kind: 'expense',
    },
    {
      key: 'aussergewoehnlicheBelastungen',
      labelDe: LABELS.aussergewoehnlicheBelastungen,
      value: pe.aussergewoehnlicheBelastungen ?? null,
      kind: 'expense',
    },
    {
      key: 'kinderfreibetrag',
      labelDe: LABELS.kinderfreibetrag,
      value: pe.kinderfreibetrag ?? null,
      kind: 'expense',
    },
    {
      key: 'kinderzuschlag',
      labelDe: LABELS.kinderzuschlag,
      value: pe.kinderzuschlag ?? null,
      kind: 'expense',
    },
    {
      key: 'sparerpauschbetrag',
      labelDe: LABELS.sparerpauschbetrag,
      value: pe.sparerpauschbetrag ?? null,
      kind: 'expense',
    },
    {
      key: 'foreignEmploymentIncome',
      labelDe: LABELS.foreignEmploymentIncome,
      value: pe.foreignEmploymentIncome ?? null,
      kind: 'income',
    },
    {
      key: 'foreignWithholdingTax',
      labelDe: LABELS.foreignWithholdingTax,
      value: pe.foreignWithholdingTax ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'erstattungOderNachzahlung',
      labelDe: LABELS.erstattungOderNachzahlung,
      value: pe.erstattungOderNachzahlung ?? nachzahlung ?? erstattung,
      kind: 'unknown',
    },
    {
      key: 'zuVersteuerndesEinkommen',
      labelDe: LABELS.zuVersteuerndesEinkommen,
      value: pe.zuVersteuerndesEinkommen ?? null,
      kind: 'income',
    },
    {
      key: 'verspaetungszuschlag',
      labelDe: LABELS.verspaetungszuschlag,
      value: pe.verspaetungszuschlag ?? null,
      kind: 'tax_payment',
    },
    {
      key: 'nachzahlungszinsen',
      labelDe: LABELS.nachzahlungszinsen,
      value: pe.nachzahlungszinsen ?? null,
      kind: 'tax_payment',
    },
  ];

  const primaryAmount =
    pe.festgesetzteEinkommensteuer ??
    pe.summeEinkuenfte ??
    pe.employmentIncome ??
    pe.taxWithheld ??
    pe.vorauszahlungen ??
    null;

  return {
    detected: true,
    fields,
    primaryAmount,
    profileExtract: pe,
  };
}

/** Contribution to dashboard receipt buckets — only found amounts, no double-count of festgesetzte when Lohnsteuer already counted. */
export function bescheidFieldsToReceiptParts(
  fields: BescheidAmountField[]
): {
  income: number;
  expenses: number;
  taxPayments: number;
  unclassified: number;
  parts: Array<{
    label: string;
    kind: BescheidAmountField['kind'];
    amount: number;
  }>;
} {
  let income = 0;
  let expenses = 0;
  let taxPayments = 0;
  let unclassified = 0;
  const parts: Array<{
    label: string;
    kind: BescheidAmountField['kind'];
    amount: number;
  }> = [];

  const byKey = new Map(fields.map((f) => [f.key, f]));

  // Income: prefer Summe der Einkünfte over Brutto to avoid double-count
  const summe = byKey.get('summeEinkuenfte')?.value;
  const brutto = byKey.get('employmentIncome')?.value;
  if (summe != null && summe > 0) {
    income += summe;
    parts.push({ label: LABELS.summeEinkuenfte, kind: 'income', amount: summe });
  } else if (brutto != null && brutto > 0) {
    income += brutto;
    parts.push({
      label: LABELS.employmentIncome,
      kind: 'income',
      amount: brutto,
    });
  }

  for (const key of [
    'taxWithheld',
    'vorauszahlungen',
    'kirchensteuer',
    'solidaritaetszuschlag',
  ] as const) {
    const f = byKey.get(key);
    if (f?.value != null && f.value > 0) {
      taxPayments += f.value;
      parts.push({ label: f.labelDe, kind: 'tax_payment', amount: f.value });
    }
  }

  // Festgesetzte Steuer only if no withheld/Vorauszahlung already captured
  const fest = byKey.get('festgesetzteEinkommensteuer');
  if (
    fest?.value != null &&
    fest.value > 0 &&
    taxPayments <= 0
  ) {
    taxPayments += fest.value;
    parts.push({
      label: fest.labelDe,
      kind: 'tax_payment',
      amount: fest.value,
    });
  }

  for (const key of [
    'werbungskosten',
    'sonderausgaben',
    'aussergewoehnlicheBelastungen',
    'kinderfreibetrag',
    'kinderzuschlag',
    'sparerpauschbetrag',
  ] as const) {
    const f = byKey.get(key);
    if (f?.value != null && f.value > 0) {
      expenses += f.value;
      parts.push({ label: f.labelDe, kind: 'expense', amount: f.value });
    }
  }

  const spouse = byKey.get('spouseIncome');
  if (spouse?.value != null && spouse.value > 0) {
    income += spouse.value;
    parts.push({
      label: spouse.labelDe,
      kind: 'income',
      amount: spouse.value,
    });
  }

  const erst = byKey.get('erstattungOderNachzahlung');
  if (erst?.value != null && Math.abs(erst.value) > 0) {
    // Nachzahlung → tax_payment; Erstattung stays unclassified orientation
    if (erst.value > 0 && /nachzahl|zu\s+zahl/i.test(erst.labelDe)) {
      taxPayments += erst.value;
      parts.push({
        label: erst.labelDe,
        kind: 'tax_payment',
        amount: erst.value,
      });
    } else {
      unclassified += Math.abs(erst.value);
      parts.push({
        label: erst.labelDe,
        kind: 'unknown',
        amount: Math.abs(erst.value),
      });
    }
  }

  return {
    income: Math.round(income * 100) / 100,
    expenses: Math.round(expenses * 100) / 100,
    taxPayments: Math.round(taxPayments * 100) / 100,
    unclassified: Math.round(unclassified * 100) / 100,
    parts,
  };
}
