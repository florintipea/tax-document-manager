/**
 * Map Steuerprofil + TaxLines / Belege → Steuerrechner draft.
 * Unverbindlich — keine Garantie, bitte prüfen.
 */

import {
  createDefaultDeductions,
  type CrossBorderInput,
  type DeductionInput,
  type DEFilingMode,
  type RentalIncomeInput,
  type VorauszahlungInput,
} from '@/lib/tax/calculator';
import type { DeductionId, Steuerklasse } from '@/lib/tax/country-config';
import { resolveCountryNoFallback } from '@/lib/tax/country-rule-registry';

export const CALCULATOR_AUTOFILL_DISCLAIMER_DE =
  'KI-Vorschlag aus Steuerprofil + Belegen — unverbindlich, bitte prüfen. Keine Steuerberatung, keine Auto-Abgabe.';

/** DE-only: German calculator autofill must not silently run for CH/unresolved. */
export const CALCULATOR_AUTOFILL_DE_ONLY_DOC =
  'buildCalculatorDraftFromBelege is DE-only; non-DE / unresolved → empty draft, no German deductions.';

export interface TaxLineForCalculator {
  kind: string;
  category: string;
  amount: number;
  needsReview?: boolean;
}

export interface RentalForCalculator {
  grossRent: number;
  operatingCosts: number;
  werbungskosten?: number;
}

export interface ProfileForCalculator {
  country?: string | null;
  steuerklasse?: string | null;
  deFilingMode?: string | null;
  spouseIncome?: number | null;
  numberOfChildren?: number | null;
  hasRentalIncome?: boolean | null;
  isCrossBorder?: boolean | null;
  workCountry?: string | null;
}

export interface CalculatorAutofillDraft {
  income: string;
  taxWithheld: string;
  steuerklasse?: Steuerklasse;
  deFilingMode?: DEFilingMode;
  spouseIncome?: string;
  deductions: DeductionInput[];
  rental: RentalIncomeInput;
  crossBorder: CrossBorderInput;
  vorauszahlungen: VorauszahlungInput;
  showVorauszahlungen: boolean;
  sourceSummaryDe: string;
  needsReview: boolean;
  confidenceLabel: 'high' | 'medium' | 'low';
  disclaimerDe: string;
}

const DEDUCTION_MAP: Record<string, DeductionId> = {
  werbungskosten: 'werbungskosten',
  versicherung: 'vorsorgeaufwendungen',
  sonderausgaben: 'sonderausgaben',
  spenden: 'sonderausgaben',
  gesundheit: 'aussergewoehnliche_belastungen',
  agb: 'aussergewoehnliche_belastungen',
  homeoffice: 'homeoffice',
};

function sumBy(
  lines: TaxLineForCalculator[],
  pred: (l: TaxLineForCalculator) => boolean
): number {
  return lines
    .filter(pred)
    .reduce((s, l) => s + (Number.isFinite(l.amount) ? l.amount : 0), 0);
}

export interface BescheidCalculatorHints {
  employmentIncomeHint?: number | null;
  taxWithheldHint?: number | null;
  vorauszahlungenHint?: number | null;
  werbungskostenHint?: number | null;
  sonderausgabenHint?: number | null;
  aussergewoehnlicheBelastungenHint?: number | null;
  spouseIncomeHint?: number | null;
  foreignEmploymentIncomeHint?: number | null;
  foreignWithholdingTaxHint?: number | null;
  kinderfreibetragHint?: number | null;
  kinderzuschlagHint?: number | null;
  festgesetzteEinkommensteuerHint?: number | null;
}

export function buildCalculatorDraftFromBelege(opts: {
  profile: ProfileForCalculator;
  taxLines: TaxLineForCalculator[];
  rentals?: RentalForCalculator[];
  employmentIncomeHint?: number | null;
  taxWithheldHint?: number | null;
  bescheidHints?: BescheidCalculatorHints | null;
}): CalculatorAutofillDraft {
  const { profile, taxLines } = opts;
  const hints = opts.bescheidHints || {};
  const employmentHint =
    opts.employmentIncomeHint ?? hints.employmentIncomeHint ?? null;
  const withheldHint = opts.taxWithheldHint ?? hints.taxWithheldHint ?? null;
  // RUN 2.3: no silent DE — only explicit DE gets German default deductions
  const resolved = resolveCountryNoFallback(profile.country);
  if (resolved.status !== 'resolved' || resolved.code !== 'DE') {
    return {
      income: '',
      taxWithheld: '',
      deductions: [],
      rental: {
        enabled: false,
        grossRent: 0,
        operatingCosts: 0,
        useFlatExpensePercent: false,
      },
      crossBorder: {
        enabled: false,
        workCountry: profile.workCountry || '',
        residenceCountry: resolved.code || '',
        foreignTaxPaid: 0,
        foreignIncome: 0,
      },
      vorauszahlungen: { q1: 0, q2: 0, q3: 0, q4: 0 },
      showVorauszahlungen: false,
      sourceSummaryDe:
        'Steuerrechner-Autofill nur für DE — CH/unresolved ohne stille deutsche Abzüge.',
      needsReview: true,
      confidenceLabel: 'low',
      disclaimerDe: CALCULATOR_AUTOFILL_DISCLAIMER_DE,
    };
  }
  const deductions = createDefaultDeductions('DE');

  const gehalt = sumBy(
    taxLines,
    (l) => l.kind === 'income' && (l.category === 'gehalt' || l.category === 'income')
  );
  const kapital = sumBy(
    taxLines,
    (l) => l.category === 'kapital' || l.category === 'sonstige_einnahmen'
  );

  let income = gehalt;
  if (income <= 0 && employmentHint && employmentHint > 0) {
    income = employmentHint;
  }

  const expenseBuckets = new Map<DeductionId, number>();
  for (const line of taxLines) {
    if (line.kind !== 'expense') continue;
    const dedId = DEDUCTION_MAP[line.category];
    if (!dedId) continue;
    expenseBuckets.set(dedId, (expenseBuckets.get(dedId) || 0) + line.amount);
  }

  // Bescheid amount hints fill empty deduction buckets (never invent)
  const seedDeduction = (id: DeductionId, amount: number | null | undefined) => {
    if (amount == null || amount <= 0) return;
    if ((expenseBuckets.get(id) || 0) <= 0) {
      expenseBuckets.set(id, amount);
    }
  };
  seedDeduction('werbungskosten', hints.werbungskostenHint);
  seedDeduction('sonderausgaben', hints.sonderausgabenHint);
  seedDeduction(
    'aussergewoehnliche_belastungen',
    hints.aussergewoehnlicheBelastungenHint ?? hints.kinderzuschlagHint
  );

  const nextDeductions = deductions.map((d) => {
    const fromBelege = expenseBuckets.get(d.id);
    if (fromBelege != null && fromBelege > 0) {
      return { ...d, enabled: true, amount: Math.round(fromBelege * 100) / 100 };
    }
    if (d.id === 'kinderfreibetrag') {
      if (hints.kinderfreibetragHint != null && hints.kinderfreibetragHint > 0) {
        return {
          ...d,
          enabled: true,
          amount: Math.round(hints.kinderfreibetragHint * 100) / 100,
        };
      }
      if ((profile.numberOfChildren || 0) > 0) {
        return {
          ...d,
          enabled: true,
          amount: profile.numberOfChildren || 0,
        };
      }
    }
    return d;
  });

  const rentalSum = (opts.rentals || []).reduce(
    (acc, r) => ({
      grossRent: acc.grossRent + (r.grossRent || 0),
      operatingCosts: acc.operatingCosts + (r.operatingCosts || 0),
      werbungskosten: (acc.werbungskosten || 0) + (r.werbungskosten || 0),
    }),
    { grossRent: 0, operatingCosts: 0, werbungskosten: 0 }
  );

  const rentalEnabled =
    Boolean(profile.hasRentalIncome) ||
    rentalSum.grossRent > 0 ||
    rentalSum.operatingCosts > 0;

  const review =
    taxLines.some((l) => l.needsReview) ||
    income <= 0 ||
    (expenseBuckets.size > 0 && gehalt <= 0);

  let confidenceLabel: 'high' | 'medium' | 'low' = 'medium';
  if (gehalt > 0 && expenseBuckets.size > 0 && !review) confidenceLabel = 'high';
  if (gehalt <= 0 && expenseBuckets.size === 0) confidenceLabel = 'low';
  if (review) confidenceLabel = confidenceLabel === 'high' ? 'medium' : confidenceLabel;

  const parts: string[] = [];
  if (gehalt > 0 || (employmentHint && employmentHint > 0)) {
    parts.push(
      `Einkünfte ${(income || employmentHint || 0).toLocaleString('de-DE')} €`
    );
  }
  if (kapital > 0) parts.push(`sonst. Einnahmen ${kapital.toLocaleString('de-DE')} €`);
  if (expenseBuckets.size) parts.push(`${expenseBuckets.size} Abzugsarten`);
  if (rentalEnabled) parts.push('V&V');
  if (hints.vorauszahlungenHint && hints.vorauszahlungenHint > 0) {
    parts.push('Vorauszahlungen');
  }
  if (profile.isCrossBorder || hints.foreignEmploymentIncomeHint) {
    parts.push('Grenzgänger');
  }

  const spouse =
    (profile.spouseIncome && profile.spouseIncome > 0
      ? profile.spouseIncome
      : null) ??
    (hints.spouseIncomeHint && hints.spouseIncomeHint > 0
      ? hints.spouseIncomeHint
      : null);

  const vzTotal =
    hints.vorauszahlungenHint && hints.vorauszahlungenHint > 0
      ? hints.vorauszahlungenHint
      : 0;
  const vzQuarter =
    vzTotal > 0 ? Math.round((vzTotal / 4) * 100) / 100 : 0;

  return {
    income: income > 0 ? String(Math.round(income * 100) / 100) : '',
    taxWithheld:
      withheldHint && withheldHint > 0
        ? String(Math.round(withheldHint * 100) / 100)
        : '',
    steuerklasse: (profile.steuerklasse as Steuerklasse) || 'I',
    deFilingMode: (profile.deFilingMode as DEFilingMode) || 'einzel',
    spouseIncome: spouse != null ? String(spouse) : '',
    deductions: nextDeductions,
    rental: {
      enabled: rentalEnabled,
      grossRent: rentalSum.grossRent,
      operatingCosts: rentalSum.operatingCosts + (rentalSum.werbungskosten || 0),
      useFlatExpensePercent: false,
    },
    crossBorder: {
      enabled: Boolean(
        profile.isCrossBorder ||
          (hints.foreignEmploymentIncomeHint != null &&
            hints.foreignEmploymentIncomeHint > 0)
      ),
      workCountry: profile.workCountry || 'AT',
      residenceCountry: 'DE',
      foreignTaxPaid: hints.foreignWithholdingTaxHint || 0,
      foreignIncome: hints.foreignEmploymentIncomeHint || 0,
    },
    vorauszahlungen: {
      q1: vzQuarter,
      q2: vzQuarter,
      q3: vzQuarter,
      q4: vzQuarter,
    },
    showVorauszahlungen: vzTotal > 0,
    sourceSummaryDe: parts.length
      ? `Aus Bescheid/Belegen übernommen: ${parts.join(' · ')} — jederzeit editierbar`
      : 'Wenige Belegdaten — Profilwerte / manuelle Eingabe prüfen',
    needsReview: true, // always truthful
    confidenceLabel,
    disclaimerDe: CALCULATOR_AUTOFILL_DISCLAIMER_DE,
  };
}
