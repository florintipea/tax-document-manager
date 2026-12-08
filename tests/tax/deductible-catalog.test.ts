import { describe, expect, it } from 'vitest';
import {
  getDeductibleCatalog,
  matchDeductibleBucket,
} from '@/lib/tax/deductible-catalog';
import { buildBelegImpactPreview } from '@/lib/tax/beleg-impact';
import { decideTaxRelevance } from '@/lib/documents/tax-relevance';
import { buildLiveTaxCockpit } from '@/lib/tax/live-cockpit';

describe('deductible catalog DE', () => {
  it('is marked full', () => {
    expect(getDeductibleCatalog('DE').completeness).toBe('full');
  });

  it('matches Apotheke → AGB', () => {
    const m = matchDeductibleBucket({
      country: 'DE',
      fileName: 'Apothekenbeleg.pdf',
      content: 'Apotheke 24,90 EUR',
    });
    expect(m.bucket).toBe('aussergewoehnliche_belastungen');
    expect(m.caveatDe).toMatch(/zumutbare/i);
    expect(m.typicallyDeductibleNoteDe).toMatch(/Typischerweise/i);
  });

  it('matches Spende, Handwerker, Fahrt', () => {
    expect(
      matchDeductibleBucket({ country: 'DE', fileName: 'Spendenbescheinigung.pdf' })
        .bucket
    ).toBe('spenden');
    expect(
      matchDeductibleBucket({
        country: 'DE',
        fileName: 'Handwerkerrechnung_Bad.pdf',
      }).bucket
    ).toBe('handwerkerleistungen');
    expect(
      matchDeductibleBucket({ country: 'DE', fileName: 'Fahrtenbuch_2024.pdf' })
        .bucket
    ).toBe('werbungskosten');
  });

  it('US catalog is stub incomplete', () => {
    const c = getDeductibleCatalog('US');
    expect(c.completeness).toBe('stub');
    expect(c.incompleteNoticeDe).toBeTruthy();
  });
});

describe('relevance + impact via catalog', () => {
  it('soft-relevant for any DE deductible with amount', () => {
    const d = decideTaxRelevance({
      country: 'DE',
      fileName: 'Spendenquittung.pdf',
      content: 'Zuwendung 100 EUR',
      hasExtractedAmount: true,
      aiConfidence: 0.7,
    });
    expect(d.status).toBe('relevant');
    expect(d.softConfirmCockpit).toBe(true);
  });

  it('impact uses typically-deductible wording', () => {
    const impact = buildBelegImpactPreview({
      documentId: '1',
      fileName: 'Kita_Rechnung.pdf',
      content: 'Kinderbetreuung 200 EUR',
      taxAmount: 200,
      country: 'DE',
      taxRelevantStatus: 'relevant',
      cockpitIncluded: true,
    });
    expect(impact.deductibleBucket).toBe('kinderbetreuung');
    expect(impact.deductionIncrease).toBe(200);
    expect(impact.typicallyDeductibleNoteDe).toMatch(/Typischerweise/i);
    expect(impact.disclaimerDe).not.toMatch(/garantiert abziehbar/i);
  });
});

describe('cockpit aggregates by bucket', () => {
  it('groups confirmed docs into deductibleBuckets', () => {
    const cockpit = buildLiveTaxCockpit({
      year: 2024,
      country: 'DE',
      documents: [
        {
          id: 'a',
          year: 2024,
          name: 'Apothekenbeleg.pdf',
          taxAmount: 30,
          taxCategory: 'gesundheit',
          taxRelevantStatus: 'relevant',
          cockpitIncluded: true,
        },
        {
          id: 'b',
          year: 2024,
          name: 'Spende.pdf',
          taxAmount: 50,
          taxCategory: 'spenden',
          taxRelevantStatus: 'relevant',
          cockpitIncluded: true,
        },
      ],
    });
    expect(cockpit.deductionTotals.total).toBe(80);
    expect(cockpit.deductibleBuckets.some((b) => b.bucket === 'spenden')).toBe(
      true
    );
    expect(
      cockpit.deductibleBuckets.some(
        (b) => b.bucket === 'aussergewoehnliche_belastungen'
      )
    ).toBe(true);
    expect(cockpit.disclaimerDe).toMatch(/Typischerweise abziehbar/i);
  });
});
