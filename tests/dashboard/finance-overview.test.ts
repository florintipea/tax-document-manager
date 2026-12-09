import { describe, expect, it } from 'vitest';
import { classifyDocumentAmount } from '@/lib/dashboard/document-amount-kind';
import {
  buildFinanceOverview,
  buildReceiptBreakdown,
} from '@/lib/dashboard/finance-overview';

const emptyUser = {
  country: 'DE',
  steuerklasse: 'I',
  deFilingMode: 'einzel',
  spouseIncome: null,
  calculatorDraft: null as string | null,
  vorname: 'Max',
  nachname: 'Muster',
  steuernummer: null,
};

describe('classifyDocumentAmount', () => {
  it('prefers explicit taxLineKind over substring heuristics', () => {
    expect(
      classifyDocumentAmount({
        taxLineKind: 'income',
        taxCategory: 'expense-looking-werbung',
      })
    ).toBe('income');
    expect(
      classifyDocumentAmount({
        taxLineKind: 'expense',
        taxCategory: 'gehalt',
      })
    ).toBe('expense');
  });

  it('uses taxLineCategory ids', () => {
    expect(classifyDocumentAmount({ taxLineCategory: 'gehalt' })).toBe('income');
    expect(classifyDocumentAmount({ taxLineCategory: 'spenden' })).toBe('expense');
    expect(classifyDocumentAmount({ taxLineCategory: 'gesundheit' })).toBe('expense');
  });

  it('maps via mapBelegToElster for DE beleg labels', () => {
    expect(classifyDocumentAmount({ taxCategory: 'Lohnabrechnung' })).toBe('income');
    expect(classifyDocumentAmount({ taxCategory: 'Spende' })).toBe('expense');
    expect(classifyDocumentAmount({ categoryName: 'Gehaltsabrechnungen' })).toBe(
      'income'
    );
  });

  it('detects tax payment labels', () => {
    expect(
      classifyDocumentAmount({ taxCategory: 'Einkommensteuer-Vorauszahlung' })
    ).toBe('tax_payment');
  });

  it('keeps bare Sonstiges unclassified instead of forcing expense', () => {
    expect(classifyDocumentAmount({ taxCategory: 'Sonstiges' })).toBe('unknown');
    expect(classifyDocumentAmount({ taxCategory: null, categoryName: null })).toBe(
      'unknown'
    );
  });

  it('recovers bucket from filename when folder is Sonstiges', () => {
    expect(
      classifyDocumentAmount({
        taxCategory: 'Sonstiges',
        categoryName: 'Sonstiges',
        fileName: 'Lohnabrechnung_2024.pdf',
      })
    ).toBe('income');
    expect(
      classifyDocumentAmount({
        taxCategory: 'sonstige_einnahmen',
        categoryName: 'Sonstiges',
        fileName: 'Einkommensteuerbescheid_2024.pdf',
      })
    ).toBe('tax_payment');
    expect(
      classifyDocumentAmount({
        taxCategory: 'Sonstiges',
        fileName: 'Apotheke_Rezept_Quittung.pdf',
      })
    ).toBe('expense');
  });

  it('keeps bank/Kontoauszug as unknown (no fake Einnahmen)', () => {
    expect(classifyDocumentAmount({ taxCategory: 'bank' })).toBe('unknown');
    expect(
      classifyDocumentAmount({
        taxCategory: 'bank',
        categoryName: 'Kontoauszüge',
        fileName: 'Kontoauszug_Sparkasse.pdf',
      })
    ).toBe('unknown');
  });

  it('maps Steuerdokument / tax hint to tax_payment', () => {
    expect(classifyDocumentAmount({ taxCategory: 'tax' })).toBe('tax_payment');
    expect(
      classifyDocumentAmount({ categoryName: 'Steuerdokumente' })
    ).toBe('tax_payment');
  });
});

describe('buildReceiptBreakdown', () => {
  it('does not dump Sonstiges/Bescheid totals into Unklar when filename is clear', () => {
    const breakdown = buildReceiptBreakdown([
      {
        year: 2024,
        date: new Date('2024-06-01'),
        taxAmount: 165_000,
        isTaxRelevant: true,
        taxRelevantStatus: 'relevant',
        taxCategory: 'sonstige_einnahmen',
        categoryName: 'Sonstiges',
        fileName: 'Einkommensteuerbescheid_2024.pdf',
      },
      {
        year: 2024,
        date: new Date('2024-07-01'),
        taxAmount: 2400,
        isTaxRelevant: true,
        taxRelevantStatus: 'relevant',
        taxCategory: 'bank',
        categoryName: 'Kontoauszüge',
        fileName: 'Kontoauszug.pdf',
      },
      {
        year: 2026,
        date: new Date('2026-01-01'),
        taxAmount: 2.47,
        isTaxRelevant: true,
        taxRelevantStatus: 'relevant',
        taxCategory: 'Sonstiges',
        yearNeedsReview: true,
        fileName: 'scan_noise.jpg',
      },
    ]);
    expect(breakdown.taxPayments).toBe(165_000);
    expect(breakdown.unclassified).toBe(2400);
    expect(breakdown.income).toBe(0);
    // provisional tiny 2026 noise skipped
    expect(breakdown.byYear.some((y) => y.year === 2026)).toBe(false);
  });

  it('splits income vs expense vs unclassified instead of one opaque sum', () => {
    const breakdown = buildReceiptBreakdown([
      {
        year: 2025,
        date: new Date('2025-03-01'),
        taxAmount: 3000,
        isTaxRelevant: true,
        taxCategory: 'gehalt',
        taxLineKind: 'income',
        taxLineCategory: 'gehalt',
      },
      {
        year: 2025,
        date: new Date('2025-04-01'),
        taxAmount: 120,
        isTaxRelevant: true,
        taxCategory: 'spenden',
        taxLineKind: 'expense',
        taxLineCategory: 'spenden',
      },
      {
        year: 2024,
        date: new Date('2024-06-01'),
        taxAmount: 50,
        isTaxRelevant: true,
        taxCategory: null,
      },
    ]);

    expect(breakdown.income).toBe(3000);
    expect(breakdown.expenses).toBe(120);
    expect(breakdown.unclassified).toBe(50);
    expect(breakdown.total).toBe(3170);
    expect(breakdown.byYear).toHaveLength(2);
    expect(breakdown.byYear[0].year).toBe(2025);
  });
});

describe('buildFinanceOverview', () => {
  it('includes document amounts in pie/yearly when no tax lines (with documents source)', () => {
    const overview = buildFinanceOverview({
      currentYear: 2025,
      user: emptyUser,
      taxLines: [],
      rentals: [],
      grenzgaenger: [],
      documents: [
        {
          year: 2025,
          date: new Date('2025-02-10'),
          taxAmount: 2500,
          isTaxRelevant: true,
          taxCategory: 'gehalt',
          taxLineCategory: 'gehalt',
          taxLineKind: 'income',
        },
        {
          year: 2025,
          date: new Date('2025-05-10'),
          taxAmount: 80,
          isTaxRelevant: true,
          taxCategory: 'spenden',
          taxLineCategory: 'spenden',
          taxLineKind: 'expense',
        },
      ],
    });

    expect(overview.pie.income).toBe(2500);
    expect(overview.pie.expenses).toBe(80);
    expect(overview.pie.sources).toContain('documents');
    expect(overview.yearly.find((y) => y.year === 2025)?.sources).toContain(
      'documents'
    );
    expect(overview.receipts.total).toBe(2580);
  });

  it('does not double-count documents when tax lines already exist', () => {
    const overview = buildFinanceOverview({
      currentYear: 2025,
      user: emptyUser,
      taxLines: [
        { year: 2025, kind: 'income', amount: 40000 },
        { year: 2025, kind: 'expense', amount: 1000 },
      ],
      rentals: [],
      grenzgaenger: [],
      documents: [
        {
          year: 2025,
          date: new Date('2025-02-10'),
          taxAmount: 2500,
          isTaxRelevant: true,
          taxCategory: 'gehalt',
          taxLineKind: 'income',
        },
      ],
    });

    expect(overview.pie.income).toBe(40000);
    expect(overview.pie.expenses).toBe(1000);
    expect(overview.pie.sources).toContain('tax_lines');
    expect(overview.pie.sources).not.toContain('documents');
    // Receipt card still shows raw Beleg sums
    expect(overview.receipts.income).toBe(2500);
  });

  it('labels quarterly Vorauszahlungen from calculator draft separately', () => {
    const overview = buildFinanceOverview({
      currentYear: 2025,
      user: {
        ...emptyUser,
        calculatorDraft: JSON.stringify({
          income: 50000,
          vorauszahlungen: { q1: 900, q2: 900, q3: 900, q4: 900 },
        }),
      },
      taxLines: [],
      rentals: [],
      grenzgaenger: [],
      documents: [],
    });

    expect(overview.vorauszahlungen).toEqual({
      q1: 900,
      q2: 900,
      q3: 900,
      q4: 900,
      total: 3600,
      source: 'calculator_draft',
    });
    const march = overview.monthly.find((m) => m.month === 3);
    expect(march?.vorauszahlung).toBe(900);
    expect(march?.tax).toBeNull();
    expect(march?.hasData).toBe(true);
  });
});
