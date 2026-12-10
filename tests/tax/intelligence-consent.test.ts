import { describe, expect, it } from 'vitest';
import {
  documentIntelligenceRequiresConsent,
  hasPurposeConsent,
  hasTaxIntelligenceConsent,
  mergeIntelligenceConsentIntoMeta,
  parseIntelligenceConsent,
  withdrawAllIntelligenceConsent,
} from '@/lib/tax/intelligence-consent';

describe('intelligence consent', () => {
  it('defaults to all off', () => {
    const c = parseIntelligenceConsent(null);
    expect(hasTaxIntelligenceConsent(c)).toBe(false);
    expect(hasPurposeConsent(c, 'tax_optimization')).toBe(false);
    expect(documentIntelligenceRequiresConsent()).toBe(false);
  });

  it('does NOT auto-grant new purposes from legacy personalizedHints', () => {
    const meta = JSON.stringify({
      __consent: {
        personalizedHints: true,
        productImprovement: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const c = parseIntelligenceConsent(meta);
    expect(c.purposes.personal_tax_profile.granted).toBe(false);
    expect(c.purposes.tax_optimization.granted).toBe(false);
    expect(c.purposes.learning_center.granted).toBe(false);
    expect(c.purposes.scenario_simulator.granted).toBe(false);
    expect(c.purposes.profiling.granted).toBe(false);
    expect(hasTaxIntelligenceConsent(c)).toBe(false);
  });

  it('maps legacy productImprovement only to product_improvement', () => {
    const meta = JSON.stringify({
      __consent: {
        personalizedHints: true,
        productImprovement: true,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const c = parseIntelligenceConsent(meta);
    expect(c.purposes.product_improvement.granted).toBe(true);
    expect(c.purposes.tax_optimization.granted).toBe(false);
    expect(c.purposes.learning_center.granted).toBe(false);
  });

  it('renames explicit legacy purpose keys without unlocking others', () => {
    const meta = JSON.stringify({
      __consent: {
        purposes: {
          optimizer: { granted: true, updatedAt: '2026-01-01T00:00:00.000Z' },
        },
      },
    });
    const c = parseIntelligenceConsent(meta);
    expect(c.purposes.tax_optimization.granted).toBe(true);
    expect(c.purposes.learning_center.granted).toBe(false);
  });

  it('stores purpose timestamps on merge', () => {
    const next = mergeIntelligenceConsentIntoMeta(null, {
      purposes: {
        personal_tax_profile: true,
        tax_optimization: true,
        learning_center: false,
      },
    });
    const c = parseIntelligenceConsent(next);
    expect(c.purposes.personal_tax_profile.granted).toBe(true);
    expect(c.purposes.personal_tax_profile.updatedAt).toBeTruthy();
    expect(c.purposes.tax_optimization.granted).toBe(true);
    expect(hasPurposeConsent(c, 'tax_optimization')).toBe(true);
    expect(hasPurposeConsent(c, 'learning_center')).toBe(false);
  });

  it('does not cascade personalizedHints patch to other purposes', () => {
    const next = mergeIntelligenceConsentIntoMeta(null, {
      personalizedHints: true,
    });
    const c = parseIntelligenceConsent(next);
    expect(c.purposes.personal_tax_profile.granted).toBe(true);
    expect(c.purposes.tax_optimization.granted).toBe(false);
    expect(c.purposes.learning_center.granted).toBe(false);
    expect(c.purposes.scenario_simulator.granted).toBe(false);
  });

  it('withdraws all purposes', () => {
    const on = mergeIntelligenceConsentIntoMeta(null, {
      purposes: {
        personal_tax_profile: true,
        tax_optimization: true,
        product_improvement: true,
      },
    });
    const off = withdrawAllIntelligenceConsent(on);
    const c = parseIntelligenceConsent(off);
    expect(hasTaxIntelligenceConsent(c)).toBe(false);
    expect(c.productImprovement).toBe(false);
    expect(c.personalizedHints).toBe(false);
  });

  it('purpose-specific grants do not umbrella-load other purposes (P1-5)', () => {
    const meta = mergeIntelligenceConsentIntoMeta(null, {
      purposes: { learning_center: true },
    });
    const c = parseIntelligenceConsent(meta);
    expect(hasPurposeConsent(c, 'learning_center')).toBe(true);
    expect(hasPurposeConsent(c, 'personal_tax_profile')).toBe(false);
    expect(hasPurposeConsent(c, 'tax_optimization')).toBe(false);
    // Umbrella true because one purpose granted — callers must still check purposes
    expect(hasTaxIntelligenceConsent(c)).toBe(true);
    expect(documentIntelligenceRequiresConsent()).toBe(false);
  });

  it('revoke is immediate — withdrawn purposes fail hasPurposeConsent', () => {
    const on = mergeIntelligenceConsentIntoMeta(null, {
      purposes: {
        personal_tax_profile: true,
        tax_optimization: true,
        scenario_simulator: true,
      },
    });
    expect(hasPurposeConsent(parseIntelligenceConsent(on), 'personal_tax_profile')).toBe(
      true
    );
    const off = withdrawAllIntelligenceConsent(on);
    const c = parseIntelligenceConsent(off);
    expect(hasPurposeConsent(c, 'personal_tax_profile')).toBe(false);
    expect(hasPurposeConsent(c, 'tax_optimization')).toBe(false);
    expect(hasPurposeConsent(c, 'scenario_simulator')).toBe(false);
  });

  it('RUN 2.3: consent parse needs only __consent — no country/profile required', () => {
    // Mirrors tax-intelligence Stage 1 select: profileFieldMeta only
    const metaOnly = mergeIntelligenceConsentIntoMeta(null, {
      purposes: { learning_center: true },
    });
    const c = parseIntelligenceConsent(metaOnly);
    expect(hasPurposeConsent(c, 'learning_center')).toBe(true);
    expect(hasPurposeConsent(c, 'personal_tax_profile')).toBe(false);
    expect(hasPurposeConsent(c, 'scenario_simulator')).toBe(false);
    // Country/profile are deferred to Stage 2 after purpose consent (route contract)
    expect(documentIntelligenceRequiresConsent()).toBe(false);
  });
});
