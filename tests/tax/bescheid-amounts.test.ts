import { describe, expect, it } from 'vitest';
import {
  bescheidFieldsToReceiptParts,
  buildBescheidAmountBreakdown,
} from '@/lib/tax/bescheid-amounts';
import { buildReceiptBreakdown } from '@/lib/dashboard/finance-overview';

describe('bescheid amounts', () => {
  const text = `
Einkommensteuerbescheid Veranlagungszeitraum 2024
Bruttoarbeitslohn 62.400,00 EUR
Summe der Einkünfte 61.200,00 EUR
Lohnsteuer 9.800,00 EUR
Vorauszahlungen 4.000,00 EUR
festgesetzte Einkommensteuer 11.200,00 EUR
Sonderausgaben 1.200,00 EUR
`;

  it('maps distinct Bescheid fields (not only one total)', () => {
    const b = buildBescheidAmountBreakdown('Bescheid_2024.pdf', text);
    expect(b.detected).toBe(true);
    expect(b.primaryAmount).toBe(11200);
    const byKey = Object.fromEntries(b.fields.map((f) => [f.key, f.value]));
    expect(byKey.summeEinkuenfte).toBe(61200);
    expect(byKey.taxWithheld).toBe(9800);
    expect(byKey.vorauszahlungen).toBe(4000);
    expect(byKey.festgesetzteEinkommensteuer).toBe(11200);
    expect(byKey.sonderausgaben).toBe(1200);
  });

  it('splits receipt buckets instead of dumping everything into total/unclassified', () => {
    const b = buildBescheidAmountBreakdown('Bescheid_2024.pdf', text);
    const parts = bescheidFieldsToReceiptParts(b.fields);
    expect(parts.income).toBe(61200);
    expect(parts.taxPayments).toBe(9800 + 4000);
    expect(parts.expenses).toBe(1200);
    // festgesetzte not double-counted when Lohnsteuer/Voraus already present
    expect(parts.taxPayments).not.toBe(11200);

    const overview = buildReceiptBreakdown([
      {
        year: 2024,
        date: new Date('2024-06-01'),
        taxAmount: 11200,
        isTaxRelevant: true,
        taxRelevantStatus: 'relevant',
        taxCategory: 'bescheid',
        bescheidAmounts: b.fields,
      },
    ]);
    expect(overview.income).toBe(61200);
    expect(overview.taxPayments).toBe(13800);
    expect(overview.expenses).toBe(1200);
    expect(overview.total).toBeGreaterThan(overview.income);
    expect(overview.unclassified).toBe(0);
  });
});
