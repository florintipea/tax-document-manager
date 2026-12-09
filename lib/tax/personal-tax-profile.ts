/**
 * Personal Tax Profile — apply confirmed extraction into Steuerprofil.
 * Never silently overwrite user_confirmed values; conflicts become proposals.
 * Hilfsmittel only.
 */

import {
  isUsableForTaxCalc,
  type ExtractableFieldKey,
} from '@/lib/documents/extraction-schema';
import type { FieldEvidenceLink } from '@/lib/documents/field-evidence';
import {
  isUserConfirmedField,
  markPendingReview,
  type ProfileFieldMetaMap,
  type ProfileFieldProvenance,
} from '@/lib/tax/field-provenance';

/** Map extractable analysis keys → user profile field names */
export const EXTRACTION_TO_PROFILE_KEY: Partial<
  Record<ExtractableFieldKey, string>
> = {
  spouseIncome: 'spouseIncome',
  year: 'taxYearHint',
  employmentIncome: 'employmentIncomeHint',
  taxWithheld: 'taxWithheldHint',
};

export type ProfileConflictProposal = {
  fieldName: string;
  currentValue: unknown;
  proposedValue: unknown;
  reason: 'conflict_user_confirmed';
  evidence: FieldEvidenceLink | null;
  messageDe: string;
};

export type ProfileApplyResult = {
  /** Safe writes (empty / pending_review only) */
  applied: Record<string, unknown>;
  fieldMetaPatch: ProfileFieldMetaMap;
  /** Conflicts against user_confirmed — never auto-applied */
  proposals: ProfileConflictProposal[];
  skippedLowConfidence: string[];
};

export type ConfirmedExtractionField = {
  fieldName: string;
  value: unknown;
  confidence: number;
  reviewStatus?: 'unknown' | 'needs_review' | 'ok' | 'confirmed';
  userConfirmed?: boolean;
  evidence?: FieldEvidenceLink | null;
};

/**
 * Merge confirmed / high-confidence extraction into a personal tax profile.
 * - Low confidence / unknown / needs_review → not auto-used
 * - user_confirmed profile fields → proposal only (no silent overwrite)
 */
export function applyExtractionToPersonalTaxProfile(input: {
  currentProfile: Record<string, unknown>;
  fieldMeta: ProfileFieldMetaMap;
  fields: ConfirmedExtractionField[];
  year?: number | null;
}): ProfileApplyResult {
  const applied: Record<string, unknown> = {};
  const fieldMetaPatch: ProfileFieldMetaMap = {};
  const proposals: ProfileConflictProposal[] = [];
  const skippedLowConfidence: string[] = [];

  for (const field of input.fields) {
    const profileKey =
      EXTRACTION_TO_PROFILE_KEY[field.fieldName as ExtractableFieldKey] ||
      field.fieldName;

    const usable = isUsableForTaxCalc({
      value: field.value,
      confidence: field.confidence,
      reviewStatus: field.reviewStatus,
      userConfirmed: field.userConfirmed === true,
    });

    if (!usable) {
      skippedLowConfidence.push(profileKey);
      continue;
    }

    if (field.value == null || field.value === '') continue;

    const current = input.currentProfile[profileKey];
    const hasCurrent =
      current != null &&
      !(typeof current === 'string' && current.trim() === '');

    if (isUserConfirmedField(input.fieldMeta, profileKey)) {
      if (hasCurrent && valuesDiffer(current, field.value)) {
        proposals.push({
          fieldName: profileKey,
          currentValue: current,
          proposedValue: field.value,
          reason: 'conflict_user_confirmed',
          evidence: field.evidence ?? null,
          messageDe:
            'Bestätigter Profilwert bleibt erhalten — Vorschlag aus Beleg zur manuellen Prüfung.',
        });
      }
      continue;
    }

    applied[profileKey] = field.value;
    fieldMetaPatch[profileKey] = markPendingReview({
      confidence: field.confidence,
      source: 'document',
      year: input.year ?? undefined,
      relevanceUnclear: field.confidence < 0.75,
    });
  }

  return { applied, fieldMetaPatch, proposals, skippedLowConfidence };
}

function valuesDiffer(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) > 0.005;
  }
  return String(a).trim() !== String(b).trim();
}

/** Merge meta patch without touching untouched user_confirmed entries. */
export function mergeProfileMetaPreservingConfirmed(
  existing: ProfileFieldMetaMap,
  patch: ProfileFieldMetaMap
): ProfileFieldMetaMap {
  const next: ProfileFieldMetaMap = { ...existing };
  for (const [key, val] of Object.entries(patch)) {
    if (isUserConfirmedField(existing, key)) continue;
    next[key] = val;
  }
  return next;
}

export function acceptProfileProposal(
  meta: ProfileFieldMetaMap,
  fieldName: string
): ProfileFieldProvenance {
  const prev = meta[fieldName];
  return markPendingReview({
    confidence: prev?.confidence ?? 0.9,
    source: 'document',
    year: prev?.year,
  });
}
