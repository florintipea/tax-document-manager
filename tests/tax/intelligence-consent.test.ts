import { describe, expect, it } from 'vitest';
import {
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
    expect(hasPurposeConsent(c, 'optimizer')).toBe(false);
  });

  it('migrates legacy personalizedHints to master + features', () => {
    const meta = JSON.stringify({
      __consent: {
        personalizedHints: true,
        productImprovement: false,
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const c = parseIntelligenceConsent(meta);
    expect(c.purposes.tax_intelligence.granted).toBe(true);
    expect(c.purposes.optimizer.granted).toBe(true);
    expect(c.purposes.learning_center.granted).toBe(true);
    expect(c.personalizedHints).toBe(true);
  });

  it('stores purpose timestamps on merge', () => {
    const next = mergeIntelligenceConsentIntoMeta(null, {
      purposes: {
        tax_intelligence: true,
        optimizer: true,
        learning_center: false,
      },
    });
    const c = parseIntelligenceConsent(next);
    expect(c.purposes.tax_intelligence.granted).toBe(true);
    expect(c.purposes.tax_intelligence.updatedAt).toBeTruthy();
    expect(c.purposes.optimizer.granted).toBe(true);
    expect(hasPurposeConsent(c, 'optimizer')).toBe(true);
    expect(hasPurposeConsent(c, 'learning_center')).toBe(false);
  });

  it('gates features behind master', () => {
    const meta = mergeIntelligenceConsentIntoMeta(null, {
      purposes: {
        tax_intelligence: false,
        optimizer: true,
      },
    });
    const c = parseIntelligenceConsent(meta);
    expect(c.purposes.optimizer.granted).toBe(true);
    expect(hasPurposeConsent(c, 'optimizer')).toBe(false);
  });

  it('withdraws all purposes', () => {
    const on = mergeIntelligenceConsentIntoMeta(null, {
      personalizedHints: true,
      productImprovement: true,
    });
    const off = withdrawAllIntelligenceConsent(on);
    const c = parseIntelligenceConsent(off);
    expect(hasTaxIntelligenceConsent(c)).toBe(false);
    expect(c.productImprovement).toBe(false);
    expect(c.personalizedHints).toBe(false);
  });
});
