/**
 * Immediate post-upload impact preview for a single Beleg.
 * Honest labels: „geschätzte absetzbare Position / mögliche Steuerminderung (unverbindlich)“.
 * Never claims official tax reduction.
 */

import {
  isHealthReceiptText,
  healthReceiptLabels,
  ZUMUTBARE_BELASTUNG_HINT_DE,
} from '@/lib/tax/health-receipt';
import { mapBelegToElster } from '@/lib/tax/beleg-to-elster';

export const IMPACT_DISCLAIMER_DE =
  'Geschätzte absetzbare Position / mögliche Steuerminderung (unverbindlich). Hilfsmittel — keine Steuerberatung, kein offizieller Bescheid, kein ELSTER-Auto-Submit.';

export interface BelegImpactPreview {
  documentId: string;
  fileName: string;
  amount: number | null;
  amountMissing: boolean;
  categoryLabelDe: string;
  taxCategory: string | null;
  anlageHintDe: string | null;
  taxRelevantStatus: string;
  cockpitIncluded: boolean;
  /** Increase in deductible pool shown in cockpit */
  deductionIncrease: number | null;
  /** Rough tax-saving estimate only when marginal rate known — else null */
  roughTaxSavingEstimate: number | null;
  roughTaxSavingNoteDe: string | null;
  effectLabelDe: string;
  caveatDe: string | null;
  needsReview: boolean;
  disclaimerDe: string;
  isHealthReceipt: boolean;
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
  /** Optional marginal rate 0–1 from calculator (e.g. 0.3) */
  marginalRate?: number | null;
}): BelegImpactPreview {
  const health = isHealthReceiptText(
    input.fileName,
    input.content,
    input.categoryName
  );
  const labels = healthReceiptLabels();
  const mapping = mapBelegToElster(input.categoryName || input.taxCategory, {
    fileName: input.fileName,
    content: input.content || undefined,
  });

  const amount =
    input.taxAmount != null && Number.isFinite(input.taxAmount)
      ? Math.abs(input.taxAmount)
      : null;
  const amountMissing = amount == null || amount <= 0;

  const categoryLabelDe = health
    ? labels.fieldLabelDe
    : mapping.fieldLabelDe ||
      mapping.storageCategory ||
      input.categoryName ||
      'Unklar';

  const taxCategory = health
    ? labels.taxCategory
    : input.taxCategory || mapping.taxLineCategory || null;

  const anlageHintDe = health
    ? labels.anlage
    : mapping.anlage || null;

  let deductionIncrease: number | null = null;
  let roughTaxSavingEstimate: number | null = null;
  let roughTaxSavingNoteDe: string | null = null;
  let effectLabelDe =
    'Noch kein Betrag — bitte prüfen, keine geschätzte Minderung.';
  let needsReview = true;

  if (!amountMissing) {
    deductionIncrease = amount;
    effectLabelDe =
      'Geschätzte absetzbare Position +' +
      formatEur(amount) +
      ' (unverbindlich)';
    needsReview =
      (input.taxRelevantStatus || 'unclear') !== 'relevant' || health;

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
  }

  return {
    documentId: input.documentId,
    fileName: input.fileName,
    amount,
    amountMissing,
    categoryLabelDe,
    taxCategory,
    anlageHintDe,
    taxRelevantStatus: input.taxRelevantStatus || 'unclear',
    cockpitIncluded: Boolean(input.cockpitIncluded),
    deductionIncrease,
    roughTaxSavingEstimate,
    roughTaxSavingNoteDe,
    effectLabelDe,
    caveatDe: health ? ZUMUTBARE_BELASTUNG_HINT_DE : null,
    needsReview,
    disclaimerDe: IMPACT_DISCLAIMER_DE,
    isHealthReceipt: health,
  };
}

function formatEur(n: number): string {
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 2,
  }).format(n);
}
