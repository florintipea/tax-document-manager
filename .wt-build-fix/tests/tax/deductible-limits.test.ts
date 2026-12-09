import { describe, expect, it } from 'vitest';
import {
  buildDeductibleLimitHint,
  DE_BUCKET_LIMIT_RULES,
} from '@/lib/tax/deductible-limits';
import { buildBelegImpactPreview } from '@/lib/tax/beleg-impact';

describe('deductible limit hints (all DE buckets with rules)', () => {
  it('defines rules for core DE buckets', () => {
    const expected = [
      'aussergewoehnliche_belastungen',
      'werbungskosten',
      'haushaltsnahe_dienstleistungen',
      'handwerkerleistungen',
      'spenden',
      'vorsorge',
      'kinderbetreuung',
      'sonderausgaben',
      'vermietung_verpachtung',
    ] as const;
    for (const b of expected) {
      expect(DE_BUCKET_LIMIT_RULES[b]).toBeTruthy();
    }
  });

  it('AGB shows zumutbare Belastung and remaining when income known', () => {
    const h = buildDeductibleLimitHint({
      bucket: 'aussergewoehnliche_belastungen',
      country: 'DE',
      totalIncome: 40000,
      numberOfChildren: 0,
      deFilingMode: 'einzel',
      priorBucketTotal: 200,
      currentAmount: 50,
    });
    expect(h?.titleDe).toMatch(/Zumutbare Belastung/i);
    expect(h?.ruleNoteDe).toMatch(/oberhalb/i);
    expect(h?.estimated).toBe(true);
    expect(h?.thresholdOrCapEur).toBeTruthy();
    expect(h?.estimateNoteDe).toMatch(/fehlen|oberhalb|Schwelle/i);
  });

  it('WK shows Pauschbetrag remaining', () => {
    const h = buildDeductibleLimitHint({
      bucket: 'werbungskosten',
      country: 'DE',
      priorBucketTotal: 400,
      currentAmount: 100,
    });
    expect(h?.titleDe).toMatch(/Pauschbetrag/i);
    expect(h?.estimateNoteDe).toMatch(/1\.230|1230|Pauschbetrag/i);
  });

  it('§35a Handwerker shows Höchstbetrag', () => {
    const h = buildDeductibleLimitHint({
      bucket: 'handwerkerleistungen',
      country: 'DE',
      priorBucketTotal: 1000,
      currentAmount: 500,
    });
    expect(h?.ruleNoteDe).toMatch(/Arbeitskosten|§35a/i);
    expect(h?.estimateNoteDe).toMatch(/Höchst|Spielraum|1\.200|1200/i);
  });

  it('Spenden needs income for relative cap', () => {
    const missing = buildDeductibleLimitHint({
      bucket: 'spenden',
      country: 'DE',
      currentAmount: 100,
    });
    expect(missing?.missingDataNoteDe).toBeTruthy();
    const ok = buildDeductibleLimitHint({
      bucket: 'spenden',
      country: 'DE',
      totalIncome: 50000,
      currentAmount: 100,
    });
    expect(ok?.estimated).toBe(true);
    expect(ok?.estimateNoteDe).toMatch(/20|Höchstgrenze/i);
  });

  it('impact preview attaches limitHint for Apotheke and Spende', () => {
    const apo = buildBelegImpactPreview({
      documentId: '1',
      fileName: 'Apothekenbeleg.pdf',
      content: 'Apotheke 30 EUR',
      taxAmount: 30,
      country: 'DE',
      totalIncome: 36000,
    });
    expect(apo.limitHint?.bucket).toBe('aussergewoehnliche_belastungen');
    expect(apo.limitHint?.ruleNoteDe).toMatch(/zumutbare Belastung/i);

    const spende = buildBelegImpactPreview({
      documentId: '2',
      fileName: 'Spendenbescheinigung.pdf',
      taxAmount: 200,
      country: 'DE',
      totalIncome: 40000,
    });
    expect(spende.limitHint?.bucket).toBe('spenden');
    expect(spende.limitHint?.titleDe).toMatch(/Spenden/i);
  });
});
