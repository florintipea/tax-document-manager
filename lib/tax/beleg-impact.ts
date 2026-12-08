/**
 * Immediate post-upload impact preview for any potentially deductible Beleg.
 * Country-aware via deductible catalog. Honest labels only.
 * Bottom limit hints unified for all buckets with Grenzen/Regeln.
 */

import {
  isExpenseDeductibleBucket,
  matchDeductibleBucket,
  type DeductibleBucketId,
} from '@/lib/tax/deductible-catalog';
import {
  buildDeductibleLimitHint,
  type DeductibleLimitHint,
} from '@/lib/tax/deductible-limits';

export const IMPACT_DISCLAIMER_DE =
  'Geschätzte absetzbare Position / mögliche Steuerminderung (unverbindlich). Typischerweise abziehbar — bitte prüfen, abhängig von Voraussetzungen. Keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit.';

export interface BelegImpactPreview {
  documentId: string;
  fileName: string;
  amount: number | null;
  amountMissing: boolean;
  categoryLabelDe: string;
  taxCategory: string | null;
  deductibleBucket: DeductibleBucketId;
  anlageHintDe: string | null;
  taxRelevantStatus: string;
  cockpitIncluded: boolean;
  deductionIncrease: number | null;
  roughTaxSavingEstimate: number | null;
  roughTaxSavingNoteDe: string | null;
  effectLabelDe: string;
  typicallyDeductibleNoteDe: string;
  caveatDe: string | null;
  needsReview: boolean;
  disclaimerDe: string;
  isHealthReceipt: boolean;
  catalogCompleteness: string;
  incompleteNoticeDe: string | null;
  /** Unified bottom legal-limit / rule note (AGB, §35a, WK, Spenden, …) */
  limitHint: DeductibleLimitHint | null;
  /** @deprecated use limitHint — kept for older UI checks */
  zumutbareBelastung: DeductibleLimitHint | null;
}

/**
 * Build UI payload after upload/analysis.
 * No fake reduction when amount missing.
 */
export function buildBelegImpactPreview(input: {
  documentId: string;
  fileName: string;
  content?: string | null;
  categoryName?: string | null;
  taxCategory?: string | null;
  taxAmount?: number | null;
  taxRelevantStatus?: string | null;
  cockpitIncluded?: boolean;
  country?: string | null;
  marginalRate?: number | null;
  totalIncome?: number | null;
  deFilingMode?: string | null;
  numberOfChildren?: number | null;
  /** Prior totals by bucket for the tax year */
  priorBucketTotals?: Partial<Record<DeductibleBucketId, number>> | null;
  /** @deprecated prefer priorBucketTotals.aussergewoehnliche_belastungen */
  priorAgbTotal?: number | null;
}): BelegImpactPreview {
  const match = matchDeductibleBucket({
    country: input.country,
    fileName: input.fileName,
    content: input.content,
    categoryName: input.categoryName,
    taxCategory: input.taxCategory,
  });

  const amount =
    input.taxAmount != null && Number.isFinite(input.taxAmount)
      ? Math.abs(input.taxAmount)
      : null;
  const amountMissing = amount == null || amount <= 0;
  const isHealth =
    match.bucket === 'aussergewoehnliche_belastungen' &&
    /gesundheit|apotheke|arzt|medizin/i.test(
      `${input.fileName} ${input.content || ''} ${match.labelDe}`
    );

  const taxCategory =
    input.taxCategory ||
    match.entry?.taxCategoryAliases?.[0] ||
    null;

  let deductionIncrease: number | null = null;
  let roughTaxSavingEstimate: number | null = null;
  let roughTaxSavingNoteDe: string | null = null;
  let effectLabelDe =
    'Noch kein Betrag — bitte prüfen, keine geschätzte Minderung.';
  let needsReview = true;

  const expenseLike = isExpenseDeductibleBucket(match.bucket);

  if (!amountMissing && expenseLike) {
    deductionIncrease = amount;
    effectLabelDe =
      'Geschätzte absetzbare Position +' +
      formatEur(amount) +
      ' · ' +
      match.labelDe +
      ' (unverbindlich)';
    needsReview =
      (input.taxRelevantStatus || 'unclear') !== 'relevant' ||
      Boolean(match.caveatDe);

    const rate =
      typeof input.marginalRate === 'number' &&
      input.marginalRate > 0 &&
      input.marginalRate < 1
        ? input.marginalRate
        : null;
    if (rate != null) {
      roughTaxSavingEstimate = Math.round(amount * rate * 100) / 100;
      roughTaxSavingNoteDe = `Grobe Orientierung (~${Math.round(rate * 100)} % Grenzsteuersatz): mögliche Steuerminderung ca. ${formatEur(roughTaxSavingEstimate)} — unverbindlich, keine offizielle Minderung.`;
    }
  } else if (!amountMissing && match.kind === 'income') {
    effectLabelDe =
      'Einkünfte +' +
      formatEur(amount) +
      ' — fließt in Steuerlast-Schätzung (kein Abzugsbeleg).';
    needsReview = (input.taxRelevantStatus || 'unclear') !== 'relevant';
  } else if (!amountMissing && match.kind === 'tax_payment') {
    effectLabelDe =
      'Steuerzahlung / Anrechnung +' + formatEur(amount) + ' (unverbindlich).';
    needsReview = (input.taxRelevantStatus || 'unclear') !== 'relevant';
  }

  const priorForBucket =
    input.priorBucketTotals?.[match.bucket] ??
    (match.bucket === 'aussergewoehnliche_belastungen'
      ? input.priorAgbTotal
      : null) ??
    0;

  const limitHint = buildDeductibleLimitHint({
    bucket: match.bucket,
    country: input.country,
    currentAmount: amount,
    priorBucketTotal: priorForBucket,
    totalIncome: input.totalIncome,
    deFilingMode: input.deFilingMode,
    numberOfChildren: input.numberOfChildren,
  });

  return {
    documentId: input.documentId,
    fileName: input.fileName,
    amount,
    amountMissing,
    categoryLabelDe: match.labelDe,
    taxCategory,
    deductibleBucket: match.bucket,
    anlageHintDe: match.labelDe,
    taxRelevantStatus: input.taxRelevantStatus || 'unclear',
    cockpitIncluded: Boolean(input.cockpitIncluded),
    deductionIncrease,
    roughTaxSavingEstimate,
    roughTaxSavingNoteDe,
    effectLabelDe,
    typicallyDeductibleNoteDe: match.typicallyDeductibleNoteDe,
    caveatDe: match.caveatDe,
    needsReview,
    disclaimerDe: IMPACT_DISCLAIMER_DE,
    isHealthReceipt: isHealth,
    catalogCompleteness: match.completeness,
    incompleteNoticeDe: match.incompleteNoticeDe,
    limitHint,
    zumutbareBelastung:
      match.bucket === 'aussergewoehnliche_belastungen' ? limitHint : null,
  };
}

function formatEur(n: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(n);
}
