import { describe, expect, it } from 'vitest';
import {
  buildBaseInputFromDraft,
  isScenarioSimulatorJurisdictionSupported,
  simulateTaxScenario,
} from '@/lib/tax/scenario-simulator';

describe('scenario simulator', () => {
  it('computes illustrative delta when WK increases (DE)', () => {
    const built = buildBaseInputFromDraft({
      country: 'DE',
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
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const result = simulateTaxScenario(built.input, {
      werbungskosten: 2500,
      homeoffice: 1260,
    });

    expect(result.isEstimate).toBe(true);
    expect(result.disclaimerDe).toMatch(/illustrativ|hilfsmittel/i);
    expect(result.scenario.totalDeductions).toBeGreaterThanOrEqual(
      result.baseline.totalDeductions
    );
    expect(result.scenario.taxOwed).toBeLessThanOrEqual(result.baseline.taxOwed);
  });

  it('applies income override for DE', () => {
    const built = buildBaseInputFromDraft({
      country: 'DE',
      year: 2025,
      incomeFallback: 40000,
      calculatorDraft: null,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const result = simulateTaxScenario(built.input, { income: 80000 });
    expect(result.applied.income).toBe(80000);
    expect(result.scenario.taxOwed).toBeGreaterThan(result.baseline.taxOwed);
  });

  it('CH never gets silent DE deductions/scenario', () => {
    expect(isScenarioSimulatorJurisdictionSupported('CH')).toBe(false);
    const built = buildBaseInputFromDraft({
      country: 'CH',
      year: 2025,
      incomeFallback: 60000,
      calculatorDraft: JSON.stringify({
        income: 60000,
        deductions: [{ id: 'werbungskosten', enabled: true, amount: 1230 }],
      }),
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.reason).toBe('unsupported');
    expect(built.country).toBe('CH');
  });

  it('UNKNOWN / unresolved never gets silent DE deductions/scenario', () => {
    expect(isScenarioSimulatorJurisdictionSupported(null)).toBe(false);
    expect(isScenarioSimulatorJurisdictionSupported('UNKNOWN')).toBe(false);
    const unresolved = buildBaseInputFromDraft({
      country: null,
      year: 2025,
      incomeFallback: 50000,
    });
    expect(unresolved.ok).toBe(false);
    if (!unresolved.ok) {
      expect(unresolved.reason).toBe('unresolved');
    }

    // Non-ISO / unknown token → unresolved (no silent DE)
    const unknownToken = buildBaseInputFromDraft({
      country: 'UNKNOWN',
      year: 2025,
      incomeFallback: 50000,
    });
    expect(unknownToken.ok).toBe(false);
    if (!unknownToken.ok) {
      expect(unknownToken.reason).toBe('unresolved');
    }

    // Valid ISO but not DE → unsupported
    const xx = buildBaseInputFromDraft({
      country: 'XX',
      year: 2025,
      incomeFallback: 50000,
    });
    expect(xx.ok).toBe(false);
    if (!xx.ok) {
      expect(xx.reason).toBe('unsupported');
      expect(xx.country).toBe('XX');
    }
  });
});
