import { describe, expect, it } from 'vitest';
import {
  emptyBucketTotals,
  runOptimizationEngine,
} from '@/lib/tax/optimization-engine';
import { canApplyOptimizationRules } from '@/lib/tax/country-rule-registry';

describe('optimization engine (existing path + registry guard)', () => {
  it('returns structured rule hits with eligibility/evidence/caveats for DE legacy path', () => {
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

  it('does not apply DE catalog rules for CH/ES (≠ DE)', () => {
    const ch = runOptimizationEngine({
      profile: { country: 'CH', hasEmploymentIncome: true },
      buckets: emptyBucketTotals(),
      totalIncome: 50000,
      confirmedDocCount: 1,
      unclearDocCount: 0,
      year: 2025,
    });
    expect(ch.hits.every((h) => h.source !== 'catalog_rule')).toBe(true);
    expect(
      ch.hits.some((h) => /§35a|Arbeitnehmer-Pauschbetrag/i.test(h.bodyDe))
    ).toBe(false);
    expect(canApplyOptimizationRules('CH')).toBe(false);

    const es = runOptimizationEngine({
      profile: { country: 'ES', hasEmploymentIncome: true },
      buckets: emptyBucketTotals(),
      totalIncome: 40000,
      confirmedDocCount: 0,
      unclearDocCount: 0,
    });
    expect(es.hits.some((h) => h.source === 'catalog_rule')).toBe(false);
    expect(
      es.hits.some((h) => /§35a|Arbeitnehmer-Pauschbetrag/i.test(h.bodyDe))
    ).toBe(false);
    expect(canApplyOptimizationRules('ES')).toBe(false);
  });

  it('does not apply DE catalog rules for other countries', () => {
    const us = runOptimizationEngine({
      profile: { country: 'US', hasEmploymentIncome: true },
      buckets: emptyBucketTotals(),
      totalIncome: 50000,
      confirmedDocCount: 1,
      unclearDocCount: 0,
      year: 2025,
    });
    expect(us.hits.every((h) => h.source !== 'catalog_rule')).toBe(true);
    expect(us.disclaimerDe).toMatch(/Stub|unvollständig|teilweise|DE-Regeln/i);

    const ro = runOptimizationEngine({
      profile: { country: 'RO', hasEmploymentIncome: true },
      buckets: emptyBucketTotals(),
      totalIncome: 20000,
      confirmedDocCount: 0,
      unclearDocCount: 0,
    });
    expect(ro.hits.some((h) => h.source === 'catalog_rule')).toBe(false);
  });
});
