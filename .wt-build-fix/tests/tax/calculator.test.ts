import { describe, expect, it } from 'vitest';
import { calculateCountryTax, calculateTax, getMarginalRate } from '@/lib/tax/calculator';
import { resolveDeYearTaxParams } from '@/lib/tax/country-config';

describe('US tax calculator basics', () => {
  it('calculates positive tax for taxable income', () => {
    const tax = calculateTax(75000, 'single');
    expect(tax).toBeGreaterThan(0);
  });

  it('returns zero tax for zero income', () => {
    expect(calculateTax(0, 'single')).toBe(0);
  });

  it('returns marginal rate within bracket range', () => {
    const rate = getMarginalRate(50000, 'single');
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThanOrEqual(37);
  });
});

describe('DE year-specific rates', () => {
  it('uses different Grundfreibetrag for 2023 vs 2025', () => {
    expect(resolveDeYearTaxParams(2023).params.grundfreibetrag).toBe(10908);
    expect(resolveDeYearTaxParams(2025).params.grundfreibetrag).toBe(12096);
    expect(resolveDeYearTaxParams(2023).yearSupported).toBe(true);
  });

  it('warns and falls back for unsupported years', () => {
    const resolved = resolveDeYearTaxParams(2019);
    expect(resolved.yearSupported).toBe(false);
    expect(resolved.warningKey).toBe('unsupportedYearFallback');
    expect(resolved.appliedYear).toBe(2023);
  });

  it('marks stub countries clearly', () => {
    const result = calculateCountryTax({
      country: 'AT',
      income: 50000,
      taxWithheld: 0,
      year: 2025,
      deductions: [],
    });
    expect(result.mode).toBe('stub');
    expect(result.supportLevel).toBe('basic');
  });

  it('applies year table in DE result metadata', () => {
    const result = calculateCountryTax({
      country: 'DE',
      income: 50000,
      taxWithheld: 8000,
      year: 2025,
      steuerklasse: 'I',
      deductions: [],
    });
    expect(result.yearSupported).toBe(true);
    expect(result.appliedRateYear).toBe(2025);
    expect(result.supportLevel).toBe('full');
  });
});
