import { describe, expect, it } from 'vitest';
import {
  applyExtractionToPersonalTaxProfile,
  mergeProfileMetaPreservingConfirmed,
} from '@/lib/tax/personal-tax-profile';
import {
  markPendingReview,
  markUserConfirmed,
} from '@/lib/tax/field-provenance';

describe('personal tax profile foundations', () => {
  it('never silently overwrites user_confirmed — emits conflict proposal', () => {
    const result = applyExtractionToPersonalTaxProfile({
      currentProfile: { spouseIncome: 12000 },
      fieldMeta: {
        spouseIncome: markUserConfirmed(null),
      },
      fields: [
        {
          fieldName: 'spouseIncome',
          value: 15000,
          confidence: 0.95,
          reviewStatus: 'ok',
          userConfirmed: false,
        },
      ],
      year: 2024,
    });
    expect(result.applied.spouseIncome).toBeUndefined();
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].reason).toBe('conflict_user_confirmed');
    expect(result.proposals[0].proposedValue).toBe(15000);
  });

  it('skips low confidence / needs_review for auto-apply', () => {
    const result = applyExtractionToPersonalTaxProfile({
      currentProfile: {},
      fieldMeta: {},
      fields: [
        {
          fieldName: 'spouseIncome',
          value: 9000,
          confidence: 0.2,
          reviewStatus: 'needs_review',
        },
      ],
    });
    expect(result.applied).toEqual({});
    expect(result.skippedLowConfidence).toContain('spouseIncome');
  });

  it('applies usable fields as pending_review when not user_confirmed', () => {
    const result = applyExtractionToPersonalTaxProfile({
      currentProfile: {},
      fieldMeta: {},
      fields: [
        {
          fieldName: 'spouseIncome',
          value: 8000,
          confidence: 0.85,
          reviewStatus: 'ok',
          userConfirmed: true,
        },
      ],
      year: 2025,
    });
    expect(result.applied.spouseIncome).toBe(8000);
    expect(result.fieldMetaPatch.spouseIncome?.status).toBe('pending_review');
  });

  it('mergeProfileMetaPreservingConfirmed keeps user_confirmed intact', () => {
    const existing = {
      spouseIncome: markUserConfirmed(null),
      vorname: markPendingReview({ confidence: 0.5 }),
    };
    const next = mergeProfileMetaPreservingConfirmed(existing, {
      spouseIncome: markPendingReview({ confidence: 0.9 }),
      vorname: markPendingReview({ confidence: 0.9 }),
    });
    expect(next.spouseIncome.status).toBe('user_confirmed');
    expect(next.vorname.confidence).toBe(0.9);
  });
});
