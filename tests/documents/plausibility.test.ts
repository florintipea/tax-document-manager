import { describe, expect, it } from 'vitest';
import {
  buildPlausibilityFlags,
  plausibilitySummaryDe,
} from '@/lib/documents/plausibility';

describe('plausibility flags', () => {
  it('flags missing year with needsUserConfirm', () => {
    const flags = buildPlausibilityFlags({
      fileName: 'beleg.pdf',
      yearNeedsReview: true,
      year: null,
      category: 'Gehaltsabrechnungen',
    });
    expect(flags.some((f) => f.code === 'missing_year')).toBe(true);
    expect(flags.every((f) => f.needsUserConfirm === true)).toBe(true);
  });

  it('flags gross/net mismatch when net > gross', () => {
    const flags = buildPlausibilityFlags({
      fileName: 'lohn.pdf',
      year: 2024,
      extractedText: 'Brutto: 3.000,00 € Netto: 4.500,00 €',
      category: 'Gehaltsabrechnungen',
      isTaxRelevant: true,
      taxAmount: 3000,
    });
    expect(flags.some((f) => f.code === 'gross_net_mismatch')).toBe(true);
  });

  it('flags year vs filename mismatch', () => {
    const flags = buildPlausibilityFlags({
      fileName: 'Lohn_2023.pdf',
      year: 2025,
      category: 'Gehaltsabrechnungen',
    });
    expect(flags.some((f) => f.code === 'year_vs_filename')).toBe(true);
  });

  it('flags possible duplicate without auto-deciding', () => {
    const flags = buildPlausibilityFlags({
      fileName: 'x.pdf',
      year: 2024,
      category: 'Rechnungen',
      duplicateMatchType: 'file',
    });
    const dup = flags.find((f) => f.code === 'possible_duplicate');
    expect(dup?.needsUserConfirm).toBe(true);
    expect(plausibilitySummaryDe(flags)).toMatch(/bestätigen/);
  });
});
