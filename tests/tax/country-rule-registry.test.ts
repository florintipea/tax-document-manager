import { describe, expect, it } from 'vitest';
import {
  buildCountryContext,
  canApplyOptimizationRules,
  getCountryRuleEntry,
  INTENTIONAL_DE_DEFAULTS_DOC,
  INTENTIONAL_UI_COUNTRY_DEFAULTS_DOC,
  listRegisteredCountries,
  normalizeCountryCode,
  requireExplicitCountry,
  resolveCountryNoFallback,
  resolveTaxJurisdiction,
} from '@/lib/tax/country-rule-registry';
import { getDeductibleCatalog } from '@/lib/tax/deductible-catalog';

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

  it('resolveCountryNoFallback: unknown→unsupported, empty→unresolved', () => {
    expect(resolveCountryNoFallback(null).status).toBe('unresolved');
    expect(resolveCountryNoFallback('ZZ').status).toBe('unsupported');
    expect(resolveCountryNoFallback('CH').status).toBe('resolved');
    expect(resolveCountryNoFallback('ES').code).toBe('ES');
  });

  it('CH/ES catalogs never fall back to DE entries', () => {
    const ch = getDeductibleCatalog('CH');
    const es = getDeductibleCatalog('ES');
    const unknown = getDeductibleCatalog('ZZ');
    const missing = getDeductibleCatalog(null);
    expect(ch.country).toBe('CH');
    expect(es.country).toBe('ES');
    expect(ch.country).not.toBe('DE');
    expect(es.country).not.toBe('DE');
    expect(unknown.country).toBe('UNSUPPORTED');
    expect(missing.country).toBe('UNSUPPORTED');
    expect(unknown.entries).toEqual([]);
    expect(INTENTIONAL_DE_DEFAULTS_DOC.length).toBeGreaterThan(0);
    expect(INTENTIONAL_UI_COUNTRY_DEFAULTS_DOC.length).toBeGreaterThan(
      INTENTIONAL_DE_DEFAULTS_DOC.length
    );
  });
});

