/**
 * Live personal tax cockpit — unofficial draft view.
 * Aggregates by country deductible buckets with short legal caveats.
 * Hilfsmittel / unverbindliche Schätzung — KEINE Steuerberatung, KEIN Bescheid, KEIN Auto-Submit.
 */

import {
  calculateCountryTax,
  type TaxCalculationInput,
} from '@/lib/tax/calculator';
import { isConfirmedTaxRelevant } from '@/lib/documents/tax-relevance';
import {
  DEDUCTIBLE_BUCKET_CAVEATS_DE,
  DEDUCTIBLE_BUCKET_LABELS_DE,
  getDeductibleCatalog,
  isExpenseDeductibleBucket,
  matchDeductibleBucket,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';
import {
  buildDeductibleLimitHint,
  type DeductibleLimitHint,
} from '@/lib/tax/deductible-limits';
import {
  VIRTUAL_BESCHEID_NOTICE_DE,
  type VirtualBescheidLine,
  type VirtualBescheidPauschalen,
  type VirtualBescheidPriorTotals,
} from '@/lib/tax/virtual-bescheid';

export const COCKPIT_DISCLAIMER_DE =
  'Virtuelle Vorschau (unverbindlich) — Hilfsmittel / unverbindliche Schätzung. Typischerweise abziehbar / bitte prüfen / abhängig von Voraussetzungen. Keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit.';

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
  deductibleBucket: DeductibleBucketId;
  included: boolean;
  status: string;
}

export interface CockpitDeductibleBucketRow {
  bucket: DeductibleBucketId;
  labelDe: string;
  amount: number;
  caveatDe: string | null;
  docCount: number;
  /** Bottom legal-limit / rule hint for this bucket */
  limitHint: DeductibleLimitHint | null;
}

export interface LiveTaxCockpit {
  year: number;
  country: string;
  catalogCompleteness: string;
  incompleteNoticeDe: string | null;
  disclaimerDe: string;
  baselineNoticeDe: string | null;
  estimatedTaxLiability: number | null;
  estimatedPayments: number;
  estimatedReductions: number;
  pauschalenTotal: number;
  deductionTotals: {
    werbungskosten: number;
    sonderausgaben: number;
    aussergewoehnlicheBelastungen: number;
    vorsorge: number;
    haushaltsnahe: number;
    handwerker: number;
    kinderbetreuung: number;
    vermietung: number;
    spenden: number;
    other: number;
    total: number;
  };
  deductibleBuckets: CockpitDeductibleBucketRow[];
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

export function buildLiveTaxCockpit(input: {
  year: number;
  country?: string | null;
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
  const catalog = getDeductibleCatalog(input.country);
  const draft = parseDraft(input.calculatorDraft ?? null);
  let estimatedTaxLiability: number | null = null;
  let calculatorUsed = false;

  if (draft && catalog.country === 'DE') {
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
        const result = calculateCountryTax(calcInput);
        estimatedTaxLiability = result.taxOwed;
        calculatorUsed = true;
      }
    } catch {
      calculatorUsed = false;
    }
  }

  const statusBuckets = { relevantConfirmed: 0, unclear: 0, notRelevant: 0 };
  let estimatedPayments = 0;
  let estimatedReductions = 0;
  const byBucket = new Map<
    DeductibleBucketId,
    { amount: number; docCount: number }
  >();
  const contributions: CockpitContribution[] = [];

  for (const doc of input.documents) {
    if (doc.year !== input.year) continue;
    const status = doc.taxRelevantStatus || 'unclear';
    if (status === 'relevant') statusBuckets.relevantConfirmed += 1;
    else if (status === 'not_relevant') statusBuckets.notRelevant += 1;
    else statusBuckets.unclear += 1;

    const amount =
      doc.taxAmount != null && Number.isFinite(doc.taxAmount)
        ? Math.abs(doc.taxAmount)
        : 0;

    const match = matchDeductibleBucket({
      country: catalog.country,
      fileName: doc.name,
      categoryName: doc.categoryName,
      taxCategory: doc.taxCategory,
    });

    const include =
      isConfirmedTaxRelevant(status) &&
      doc.cockpitIncluded &&
      amount > 0;

    contributions.push({
      documentId: doc.id,
      name: doc.name || doc.id,
      amount,
      category: doc.taxCategory || doc.categoryName || null,
      deductibleBucket: match.bucket,
      included: include,
      status,
    });

    if (!include) continue;

    if (match.kind === 'tax_payment') {
      estimatedPayments += amount;
    } else if (match.kind === 'income') {
      // income feeds calculator path; not a deduction bucket total
    } else if (isExpenseDeductibleBucket(match.bucket)) {
      const row = byBucket.get(match.bucket) || { amount: 0, docCount: 0 };
      row.amount = round2(row.amount + amount);
      row.docCount += 1;
      byBucket.set(match.bucket, row);
    } else {
      estimatedReductions += amount;
    }
  }

  // Draft soft overlay for empty DE buckets
  if (draft && catalog.country === 'DE') {
    const ensure = (bucket: DeductibleBucketId, value: number) => {
      if (value <= 0) return;
      const cur = byBucket.get(bucket);
      if (!cur || cur.amount <= 0) {
        byBucket.set(bucket, { amount: round2(value), docCount: cur?.docCount || 0 });
      }
    };
    ensure('werbungskosten', num(draft.werbungskosten));
    ensure('sonderausgaben', num(draft.sonderausgaben));
    ensure(
      'aussergewoehnliche_belastungen',
      num(
        draft.aussergewoehnlicheBelastungen ??
          draft.außergewöhnlicheBelastungen ??
          draft.agb
      )
    );
    if (estimatedPayments <= 0) {
      estimatedPayments = num(draft.taxWithheld ?? draft.lohnsteuer);
    }
  }

  let profileIncome = 0;
  if (draft) {
    profileIncome = num(draft.employmentIncome ?? draft.brutto ?? draft.income);
    if (
      input.deFilingMode === 'zusammen' &&
      num(input.spouseIncome) > 0
    ) {
      profileIncome += num(input.spouseIncome);
    }
  }

  const deductibleBuckets: CockpitDeductibleBucketRow[] = Array.from(
    byBucket.entries()
  )
    .map(([bucket, v]) => ({
      bucket,
      labelDe: DEDUCTIBLE_BUCKET_LABELS_DE[bucket],
      amount: v.amount,
      caveatDe: DEDUCTIBLE_BUCKET_CAVEATS_DE[bucket] || null,
      docCount: v.docCount,
      limitHint: buildDeductibleLimitHint({
        bucket,
        country: catalog.country,
        currentAmount: 0,
        priorBucketTotal: v.amount,
        totalIncome: profileIncome > 0 ? profileIncome : null,
        deFilingMode: input.deFilingMode,
        numberOfChildren: input.numberOfChildren,
      }),
    }))
    .sort((a, b) => b.amount - a.amount);

  const pick = (id: DeductibleBucketId) => byBucket.get(id)?.amount || 0;
  const wk = pick('werbungskosten');
  const sa = pick('sonderausgaben');
  const agb = pick('aussergewoehnliche_belastungen');
  const vorsorge = pick('vorsorge');
  const haushaltsnahe = pick('haushaltsnahe_dienstleistungen');
  const handwerker = pick('handwerkerleistungen');
  const kinderbetreuung = pick('kinderbetreuung');
  const vermietung = pick('vermietung_verpachtung');
  const spenden = pick('spenden');
  const other =
    pick('other_deductible') +
    deductibleBuckets
      .filter(
        (b) =>
          ![
            'werbungskosten',
            'sonderausgaben',
            'aussergewoehnliche_belastungen',
            'vorsorge',
            'haushaltsnahe_dienstleistungen',
            'handwerkerleistungen',
            'kinderbetreuung',
            'vermietung_verpachtung',
            'spenden',
          ].includes(b.bucket)
      )
      .reduce((s, b) => s + b.amount, 0);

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

  const expenseTotal = deductibleBuckets
    .filter((b) => isExpenseDeductibleBucket(b.bucket))
    .reduce((s, b) => s + b.amount, 0);

  return {
    year: input.year,
    country: catalog.country,
    catalogCompleteness: catalog.completeness,
    incompleteNoticeDe: catalog.incompleteNoticeDe,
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
      vorsorge: round2(vorsorge),
      haushaltsnahe: round2(haushaltsnahe),
      handwerker: round2(handwerker),
      kinderbetreuung: round2(kinderbetreuung),
      vermietung: round2(vermietung),
      spenden: round2(spenden),
      other: round2(other),
      total: round2(expenseTotal),
    },
    deductibleBuckets,
    buckets: statusBuckets,
    contributions: contributions
      .filter((c) => c.amount > 0 || c.status === 'unclear')
      .slice(0, 40),
    baseline,
    calculatorUsed,
    checkRequired: true,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
