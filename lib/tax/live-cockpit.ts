/**
 * Live personal tax cockpit — unofficial draft view.
 * Uses confirmed relevant docs + Steuerprofil + calculator draft + optional virtual baseline.
 * Hilfsmittel / unverbindliche Schätzung — KEINE Steuerberatung, KEIN Bescheid, KEIN Auto-Submit.
 */

import { calculateTax, type TaxCalculationInput } from '@/lib/tax/calculator';
import { isConfirmedTaxRelevant } from '@/lib/documents/tax-relevance';
import {
  VIRTUAL_BESCHEID_NOTICE_DE,
  type VirtualBescheidLine,
  type VirtualBescheidPauschalen,
  type VirtualBescheidPriorTotals,
} from '@/lib/tax/virtual-bescheid';

export const COCKPIT_DISCLAIMER_DE =
  'Virtuelle Vorschau (unverbindlich) — Hilfsmittel / unverbindliche Schätzung. Keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit. Bitte alle Beträge prüfen.';

export interface CockpitDocInput {
  id: string;
  year: number;
  taxAmount: number | null;
  taxCategory: string | null;
  categoryName?: string | null;
  taxRelevantStatus: string | null;
  cockpitIncluded: boolean;
  name?: string;
}

export interface CockpitContribution {
  documentId: string;
  name: string;
  amount: number;
  category: string | null;
  included: boolean;
  status: string;
}

export interface LiveTaxCockpit {
  year: number;
  disclaimerDe: string;
  baselineNoticeDe: string | null;
  estimatedTaxLiability: number | null;
  estimatedPayments: number;
  estimatedReductions: number;
  pauschalenTotal: number;
  deductionTotals: {
    werbungskosten: number;
    sonderausgaben: number;
    /** Außergewöhnliche Belastungen / Gesundheit — subject to zumutbare Belastung */
    aussergewoehnlicheBelastungen: number;
    other: number;
    total: number;
  };
  buckets: {
    relevantConfirmed: number;
    unclear: number;
    notRelevant: number;
  };
  contributions: CockpitContribution[];
  baseline: {
    year: number | null;
    lines: VirtualBescheidLine[];
    pauschalen: VirtualBescheidPauschalen;
    priorTotals: VirtualBescheidPriorTotals;
    needsReview: boolean;
  } | null;
  calculatorUsed: boolean;
  checkRequired: true;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
}

function parseDraft(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function categorizeAmount(
  taxCategory: string | null,
  categoryName: string | null
): 'payment' | 'reduction' | 'deduction_wk' | 'deduction_sa' | 'deduction_agb' | 'other' {
  const t = `${taxCategory || ''} ${categoryName || ''}`.toLowerCase();
  if (/lohnsteuer|vorauszahlung|steuerzahlung|income.?tax.?withheld|tax_payment/.test(t)) {
    return 'payment';
  }
  if (
    /gesundheit|apotheke|arzt|medizin|außergewöhnlich|aussergewoehnlich|agb\b/.test(
      t
    )
  ) {
    return 'deduction_agb';
  }
  if (/spende|sonderausgabe|versicherung|vorsorge/.test(t)) return 'deduction_sa';
  if (/werbungskosten|fahrt|homeoffice|fortbildung|büro|office/.test(t)) {
    return 'deduction_wk';
  }
  if (/erstattung|minderung|abzug/.test(t)) return 'reduction';
  return 'other';
}

export function buildLiveTaxCockpit(input: {
  year: number;
  documents: CockpitDocInput[];
  calculatorDraft?: string | null;
  steuerklasse?: string | null;
  deFilingMode?: string | null;
  spouseIncome?: number | null;
  numberOfChildren?: number | null;
  baseline?: {
    year: number;
    linesJson: string;
    pauschalenJson: string;
    priorTotalsJson: string;
    needsReview: boolean;
    noticeDe: string | null;
  } | null;
}): LiveTaxCockpit {
  const draft = parseDraft(input.calculatorDraft ?? null);
  let estimatedTaxLiability: number | null = null;
  let calculatorUsed = false;

  if (draft) {
    try {
      const income = num(
        draft.employmentIncome ?? draft.brutto ?? draft.income
      );
      const taxWithheld = num(draft.taxWithheld ?? draft.lohnsteuer);
      const wkDraft = num(draft.werbungskosten);
      const saDraft = num(draft.sonderausgaben);
      const deductions: TaxCalculationInput['deductions'] = [];
      if (wkDraft > 0) {
        deductions.push({
          id: 'werbungskosten',
          enabled: true,
          amount: wkDraft,
        });
      }
      if (saDraft > 0) {
        deductions.push({
          id: 'sonderausgaben',
          enabled: true,
          amount: saDraft,
        });
      }
      if (income > 0) {
        const calcInput: TaxCalculationInput = {
          country: 'DE',
          year: input.year,
          income,
          taxWithheld,
          deductions,
          steuerklasse:
            (input.steuerklasse as TaxCalculationInput['steuerklasse']) || 'I',
          deFilingMode:
            (input.deFilingMode as TaxCalculationInput['deFilingMode']) ||
            'einzel',
          spouseIncome: num(input.spouseIncome ?? draft.spouseIncome),
        };
        const result = calculateTax(calcInput);
        estimatedTaxLiability = result.taxOwed;
        calculatorUsed = true;
      }
    } catch {
      calculatorUsed = false;
    }
  }

  const buckets = { relevantConfirmed: 0, unclear: 0, notRelevant: 0 };
  let estimatedPayments = 0;
  let estimatedReductions = 0;
  let wk = 0;
  let sa = 0;
  let agb = 0;
  let otherDed = 0;
  const contributions: CockpitContribution[] = [];

  for (const doc of input.documents) {
    if (doc.year !== input.year) continue;
    const status = doc.taxRelevantStatus || 'unclear';
    if (status === 'relevant') buckets.relevantConfirmed += 1;
    else if (status === 'not_relevant') buckets.notRelevant += 1;
    else buckets.unclear += 1;

    const amount =
      doc.taxAmount != null && Number.isFinite(doc.taxAmount)
        ? Math.abs(doc.taxAmount)
        : 0;

    const include =
      isConfirmedTaxRelevant(status) &&
      doc.cockpitIncluded &&
      amount > 0;

    contributions.push({
      documentId: doc.id,
      name: doc.name || doc.id,
      amount,
      category: doc.taxCategory || doc.categoryName || null,
      included: include,
      status,
    });

    if (!include) continue;

    const kind = categorizeAmount(doc.taxCategory, doc.categoryName ?? null);
    if (kind === 'payment') estimatedPayments += amount;
    else if (kind === 'reduction') estimatedReductions += amount;
    else if (kind === 'deduction_wk') wk += amount;
    else if (kind === 'deduction_sa') sa += amount;
    else if (kind === 'deduction_agb') agb += amount;
    else otherDed += amount;
  }

  // Draft deductions as soft overlay when docs don't cover them
  if (draft) {
    if (wk <= 0) wk = num(draft.werbungskosten);
    if (sa <= 0) sa = num(draft.sonderausgaben);
    if (agb <= 0) {
      agb = num(
        draft.aussergewoehnlicheBelastungen ??
          draft.außergewöhnlicheBelastungen ??
          draft.agb
      );
    }
    if (estimatedPayments <= 0) {
      estimatedPayments = num(draft.taxWithheld ?? draft.lohnsteuer);
    }
  }

  let baseline: LiveTaxCockpit['baseline'] = null;
  let baselineNoticeDe: string | null = null;
  if (input.baseline) {
    try {
      baseline = {
        year: input.baseline.year,
        lines: JSON.parse(input.baseline.linesJson || '[]'),
        pauschalen: JSON.parse(input.baseline.pauschalenJson || '{}'),
        priorTotals: JSON.parse(input.baseline.priorTotalsJson || '{}'),
        needsReview: input.baseline.needsReview,
      };
      baselineNoticeDe =
        input.baseline.noticeDe || VIRTUAL_BESCHEID_NOTICE_DE;
    } catch {
      baseline = null;
    }
  }

  const pauschalenTotal =
    num(baseline?.pauschalen?.arbeitnehmerPauschbetrag) +
    num(baseline?.pauschalen?.sonderausgabenPauschbetrag) +
    num(baseline?.pauschalen?.sparerpauschbetrag);

  return {
    year: input.year,
    disclaimerDe: COCKPIT_DISCLAIMER_DE,
    baselineNoticeDe,
    estimatedTaxLiability,
    estimatedPayments: round2(estimatedPayments),
    estimatedReductions: round2(estimatedReductions),
    pauschalenTotal: round2(pauschalenTotal),
    deductionTotals: {
      werbungskosten: round2(wk),
      sonderausgaben: round2(sa),
      aussergewoehnlicheBelastungen: round2(agb),
      other: round2(otherDed),
      total: round2(wk + sa + agb + otherDed),
    },
    buckets,
    contributions: contributions.filter((c) => c.amount > 0 || c.status === 'unclear').slice(0, 40),
    baseline,
    calculatorUsed,
    checkRequired: true,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
