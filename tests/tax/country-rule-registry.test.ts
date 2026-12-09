import { describe, expect, it } from 'vitest';
import {
  buildCountryContext,
  canApplyOptimizationRules,
  getCountryRuleEntry,
  listRegisteredCountries,
  normalizeCountryCode,
  requireExplicitCountry,
  resolveTaxJurisdiction,
} from '@/lib/tax/country-rule-registry';

describe('CountryRuleRegistry foundation', () => {
  it('never falls back to DE for unknown / empty codes', () => {
    expect(normalizeCountryCode(null)).toBeNull();
    expect(normalizeCountryCode('')).toBeNull();
    expect(normalizeCountryCode('??')).toBeNull();
    expect(getCountryRuleEntry(null)).toBeNull();
    expect(requireExplicitCountry(undefined).ok).toBe(false);
  });

  it('registers countries as unverified / coming_soon — not fully supported', () => {
    const de = getCountryRuleEntry('DE');
    const ch = getCountryRuleEntry('CH');
    const es = getCountryRuleEntry('ES');
    expect(de?.verification).not.toBe('verified');
    expect(ch?.verification).not.toBe('verified');
    expect(es?.verification).toMatch(/unverified|coming_soon/);
    expect(de?.supportLabelDe).not.toMatch(/vollständig unterstützt|fully supported/i);
    expect(ch?.capabilities.hasOptimizationRulePack).toBe(false);
  });

  it('keeps country dimensions separate without collapsing', () => {
    const ctx = buildCountryContext({
      documentCountry: 'CH',
      residenceCountry: 'DE',
      employmentCountry: 'CH',
      taxJurisdiction: null,
    });
    expect(ctx.documentCountry).toBe('CH');
    expect(ctx.residenceCountry).toBe('DE');
    expect(ctx.employmentCountry).toBe('CH');
    expect(ctx.taxJurisdiction).toBeNull();

    const juris = resolveTaxJurisdiction(ctx);
    expect(juris.unresolved).toBe(true);
    expect(juris.taxJurisdiction).toBeNull();
  });

  it('blocks optimization rule packs until verified (RUN 9)', () => {
    expect(canApplyOptimizationRules('DE')).toBe(false);
    expect(canApplyOptimizationRules('CH')).toBe(false);
    expect(canApplyOptimizationRules('ES')).toBe(false);
    expect(canApplyOptimizationRules(null)).toBe(false);
  });

  it('lists registered countries including AT/ES/RO/US/CA', () => {
    const codes = listRegisteredCountries().map((c) => c.code);
    for (const c of ['DE', 'CH', 'AT', 'ES', 'RO', 'US', 'CA']) {
      expect(codes).toContain(c);
    }
  });
});
