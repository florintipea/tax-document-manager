import { describe, expect, it } from 'vitest';
import {
  decideTaxRelevance,
  taxRelevancePersistFields,
} from '@/lib/documents/tax-relevance';
import { classifyBelegRules } from '@/lib/ai/beleg-sort';
import { buildBelegImpactPreview } from '@/lib/tax/beleg-impact';
import { isHealthReceiptText } from '@/lib/tax/health-receipt';
import { buildVirtualYearBaseline } from '@/lib/tax/virtual-bescheid';

describe('tax relevance gate', () => {
  it('defaults unclear for opaque files', () => {
    const d = decideTaxRelevance({
      fileName: 'scan001.pdf',
      content: 'hello world',
      aiSaysRelevant: false,
      aiConfidence: 0.4,
    });
    expect(d.status).toBe('unclear');
    expect(taxRelevancePersistFields(d).isTaxRelevant).toBe(false);
  });

  it('flags obvious junk as not_relevant', () => {
    const d = decideTaxRelevance({
      fileName: 'whatsapp_meme_screenshot.png',
      content: 'lol meme',
    });
    expect(d.status).toBe('not_relevant');
    expect(d.junkSuggested).toBe(true);
  });

  it('Apotheke with amount → soft relevant + cockpit', () => {
    const d = decideTaxRelevance({
      fileName: 'Apothekenbeleg_Muster.pdf',
      content: 'Apotheke Gesamtbetrag 24,90 EUR',
      hasExtractedAmount: true,
      aiConfidence: 0.7,
    });
    expect(d.status).toBe('relevant');
    expect(d.softConfirmCockpit).toBe(true);
    const p = taxRelevancePersistFields(d);
    expect(p.isTaxRelevant).toBe(true);
    expect(p.cockpitIncluded).toBe(true);
  });

  it('Apotheke without amount → unclear, no soft cockpit', () => {
    const d = decideTaxRelevance({
      fileName: 'Apotheke_Scan.jpg',
      content: 'Apotheke Quittung',
      hasExtractedAmount: false,
    });
    expect(d.status).toBe('unclear');
    expect(d.softConfirmCockpit).toBe(false);
  });
});

describe('Apotheke classification + impact', () => {
  it('classifyBelegRules sets gesundheit', () => {
    const r = classifyBelegRules(
      'Apothekenbeleg_2024.pdf',
      'Apotheke am Markt Gesamtsumme 18,50 EUR'
    );
    expect(r.taxCategory).toBe('gesundheit');
    expect(r.isTaxRelevant).toBe(true);
    expect(r.confidence).toBeGreaterThanOrEqual(0.85);
  });

  it('impact preview shows deduction increase and zumutbare hint', () => {
    expect(isHealthReceiptText('Apothekenbeleg.pdf', 'Apotheke')).toBe(true);
    const impact = buildBelegImpactPreview({
      documentId: 'doc1',
      fileName: 'Apothekenbeleg.pdf',
      content: 'Apotheke 24,90 EUR',
      taxAmount: 24.9,
      taxCategory: 'gesundheit',
      taxRelevantStatus: 'relevant',
      cockpitIncluded: true,
      marginalRate: 0.3,
      country: 'DE',
    });
    expect(impact.amountMissing).toBe(false);
    expect(impact.deductionIncrease).toBe(24.9);
    expect(impact.roughTaxSavingEstimate).toBeCloseTo(7.47, 1);
    expect(impact.caveatDe).toMatch(/zumutbare Belastung/i);
    expect(impact.effectLabelDe).toMatch(/absetzbare Position/i);
  });

  it('no fake reduction without amount', () => {
    const impact = buildBelegImpactPreview({
      documentId: 'doc2',
      fileName: 'Apotheke.jpg',
      content: 'Apotheke',
      taxAmount: null,
    });
    expect(impact.amountMissing).toBe(true);
    expect(impact.deductionIncrease).toBeNull();
  });
});

describe('virtual year baseline', () => {
  it('builds baseline from fictional Bescheid text', () => {
    const b = buildVirtualYearBaseline(
      'Einkommensteuerbescheid_2023.pdf',
      'Festsetzungsbescheid Veranlagungszeitraum 2023 Identifikationsnummer 12345678901 Steuerklasse I Bruttoarbeitslohn 48000,00 EUR Lohnsteuer 6200,00 EUR'
    );
    expect(b.detected).toBe(true);
    expect(b.needsReview).toBe(true);
    expect(b.noticeDe).toMatch(/unverbindlich/i);
  });
});
