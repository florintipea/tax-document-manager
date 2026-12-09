/**
 * Scenario Simulator — illustrative what-if on top of the tax calculator.
 * Hilfsmittel only. Never claim guaranteed savings.
 */

import {
  calculateCountryTax,
  createDefaultDeductions,
  type DeductionInput,
  type TaxCalculationInput,
  type TaxCalculationResult,
} from '@/lib/tax/calculator';
import type { DeductionId, Steuerklasse } from '@/lib/tax/country-config';
import { SCENARIO_SIMULATOR_DISCLAIMER_DE } from '@/lib/tax/legal-disclaimers';

export const SIMULATOR_DISCLAIMER_DE = SCENARIO_SIMULATOR_DISCLAIMER_DE;

export interface ScenarioDeltas {
  /** Absolute income override (annual) */
  income?: number;
  /** Absolute Werbungskosten amount (enables deduction) */
  werbungskosten?: number;
  /** Absolute Homeoffice amount (enables deduction) */
  homeoffice?: number;
  /** Absolute tax withheld override */
  taxWithheld?: number;
}

export interface ScenarioSimulationResult {
  disclaimerDe: string;
  baseline: {
    taxOwed: number;
    refundOrOwed: number;
    taxableIncome: number;
    totalDeductions: number;
  };
  scenario: {
    taxOwed: number;
    refundOrOwed: number;
    taxableIncome: number;
    totalDeductions: number;
  };
  /** Positive ≈ niedriger geschätzte Steuerlast im Szenario (illustrativ) */
  deltaTaxOwed: number;
  /** Positive ≈ bessere Erstattungs-Orientierung im Szenario */
  deltaRefundOrOwed: number;
  applied: ScenarioDeltas;
  isEstimate: true;
}

function cloneDeductions(list: DeductionInput[]): DeductionInput[] {
  return list.map((d) => ({ ...d }));
}

function setDeduction(
  list: DeductionInput[],
  id: DeductionId,
  amount: number
): DeductionInput[] {
  const next = cloneDeductions(list);
  const row = next.find((d) => d.id === id);
  if (row) {
    row.enabled = amount > 0;
    row.amount = Math.max(0, amount);
  } else {
    next.push({ id, enabled: amount > 0, amount: Math.max(0, amount) });
  }
  return next;
}

export function buildBaseInputFromDraft(opts: {
  country?: string | null;
  year?: number;
  calculatorDraft?: string | null;
  steuerklasse?: string | null;
  deFilingMode?: string | null;
  spouseIncome?: number | null;
  incomeFallback?: number;
}): TaxCalculationInput {
  const year = opts.year ?? new Date().getFullYear();
  let draft: Record<string, unknown> = {};
  if (opts.calculatorDraft) {
    try {
      const parsed = JSON.parse(opts.calculatorDraft) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        draft = parsed as Record<string, unknown>;
      }
    } catch {
      draft = {};
    }
  }

  const incomeRaw = draft.income;
  const income =
    typeof incomeRaw === 'number'
      ? incomeRaw
      : typeof incomeRaw === 'string'
        ? parseFloat(incomeRaw) || 0
        : opts.incomeFallback ?? 0;

  const withheldRaw = draft.taxWithheld;
  const taxWithheld =
    typeof withheldRaw === 'number'
      ? withheldRaw
      : typeof withheldRaw === 'string'
        ? parseFloat(withheldRaw) || 0
        : 0;

  let deductions: DeductionInput[] = createDefaultDeductions('DE');
  if (Array.isArray(draft.deductions)) {
    deductions = (draft.deductions as DeductionInput[]).map((d) => ({
      id: d.id,
      enabled: Boolean(d.enabled),
      amount: Number(d.amount) || 0,
    }));
  }

  const sk =
    (typeof draft.steuerklasse === 'string'
      ? draft.steuerklasse
      : opts.steuerklasse) || 'I';

  const mode =
    (typeof draft.deFilingMode === 'string'
      ? draft.deFilingMode
      : opts.deFilingMode) || 'einzel';

  const spouse =
    typeof draft.spouseIncome === 'number'
      ? draft.spouseIncome
      : typeof draft.spouseIncome === 'string'
        ? parseFloat(draft.spouseIncome) || 0
        : opts.spouseIncome ?? 0;

  return {
    country: 'DE',
    income: Math.max(0, income),
    taxWithheld: Math.max(0, taxWithheld),
    year,
    steuerklasse: sk as Steuerklasse,
    deFilingMode: mode === 'zusammen' ? 'zusammen' : 'einzel',
    spouseIncome: spouse > 0 ? spouse : undefined,
    deductions,
  };
}

export function applyScenarioDeltas(
  base: TaxCalculationInput,
  deltas: ScenarioDeltas
): TaxCalculationInput {
  let deductions = cloneDeductions(base.deductions || []);
  if (deltas.werbungskosten != null) {
    deductions = setDeduction(deductions, 'werbungskosten', deltas.werbungskosten);
  }
  if (deltas.homeoffice != null) {
    deductions = setDeduction(deductions, 'homeoffice', deltas.homeoffice);
  }
  return {
    ...base,
    income:
      deltas.income != null ? Math.max(0, deltas.income) : base.income,
    taxWithheld:
      deltas.taxWithheld != null
        ? Math.max(0, deltas.taxWithheld)
        : base.taxWithheld,
    deductions,
  };
}

function slim(result: TaxCalculationResult) {
  return {
    taxOwed: result.taxOwed,
    refundOrOwed: result.refundOrOwed,
    taxableIncome: result.taxableIncome,
    totalDeductions: result.totalDeductions,
  };
}

/**
 * Compare baseline calculator run vs. scenario deltas.
 * Output is illustrative orientation only.
 */
export function simulateTaxScenario(
  base: TaxCalculationInput,
  deltas: ScenarioDeltas
): ScenarioSimulationResult {
  const baselineResult = calculateCountryTax(base);
  const scenarioInput = applyScenarioDeltas(base, deltas);
  const scenarioResult = calculateCountryTax(scenarioInput);

  return {
    disclaimerDe: SIMULATOR_DISCLAIMER_DE,
    baseline: slim(baselineResult),
    scenario: slim(scenarioResult),
    deltaTaxOwed: round2(baselineResult.taxOwed - scenarioResult.taxOwed),
    deltaRefundOrOwed: round2(
      scenarioResult.refundOrOwed - baselineResult.refundOrOwed
    ),
    applied: deltas,
    isEstimate: true,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
