import { describe, expect, it } from 'vitest';
import {
  emptyBucketTotals,
  runOptimizationEngine,
} from '@/lib/tax/optimization-engine';

describe('optimization engine', () => {
  it('returns structured rule hits with eligibility/evidence/caveats', () => {
    const result = runOptimizationEngine({
      profile: {
        country: 'DE',
        hasEmploymentIncome: true,
        steuerklasse: null,
        incomeMissing: true,
        numberOfChildren: 0,
      },
      buckets: emptyBucketTotals(),
      totalIncome: null,
      confirmedDocCount: 0,
      unclearDocCount: 1,
      year: 2025,
    });

    expect(result.disclaimerDe).toMatch(/regel|katalog|unverbindlich/i);
    expect(result.hits.length).toBeGreaterThan(0);
    const first = result.hits[0];
    expect(first.eligibilityDe.length).toBeGreaterThan(5);
    expect(first.evidenceNeededDe.length).toBeGreaterThan(5);
    expect(first.caveatDe).toMatch(/prüfen|unverbindlich|bitte/i);
    expect(first.estimatedOrientationEur).toBeNull();
  });

  it('never claims guaranteed savings in disclaimer', () => {
    const result = runOptimizationEngine({
      profile: { country: 'DE', hasEmploymentIncome: true },
      buckets: emptyBucketTotals(),
      totalIncome: 50000,
      confirmedDocCount: 2,
      unclearDocCount: 0,
    });
    expect(result.disclaimerDe).not.toMatch(/garantiert.*ersparnis|garantierte steuer/i);
    expect(result.disclaimerDe).toMatch(/keine llm|regel/i);
  });
});
