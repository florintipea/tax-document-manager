import { describe, expect, it } from 'vitest';
import {
  buildBaseInputFromDraft,
  simulateTaxScenario,
} from '@/lib/tax/scenario-simulator';

describe('scenario simulator', () => {
  it('computes illustrative delta when WK increases', () => {
    const base = buildBaseInputFromDraft({
      year: 2025,
      calculatorDraft: JSON.stringify({
        income: 60000,
        taxWithheld: 12000,
        steuerklasse: 'I',
        deFilingMode: 'einzel',
        deductions: [
          { id: 'werbungskosten', enabled: true, amount: 500 },
          { id: 'homeoffice', enabled: false, amount: 0 },
        ],
      }),
    });

    const result = simulateTaxScenario(base, {
      werbungskosten: 2500,
      homeoffice: 1260,
    });

    expect(result.isEstimate).toBe(true);
    expect(result.disclaimerDe).toMatch(/illustrativ|hilfsmittel/i);
    expect(result.scenario.totalDeductions).toBeGreaterThanOrEqual(
      result.baseline.totalDeductions
    );
    // Higher deductions → tax owed should not increase
    expect(result.scenario.taxOwed).toBeLessThanOrEqual(result.baseline.taxOwed);
  });

  it('applies income override', () => {
    const base = buildBaseInputFromDraft({
      year: 2025,
      incomeFallback: 40000,
      calculatorDraft: null,
    });
    const result = simulateTaxScenario(base, { income: 80000 });
    expect(result.applied.income).toBe(80000);
    expect(result.scenario.taxOwed).toBeGreaterThan(result.baseline.taxOwed);
  });
});
