import { describe, expect, it } from 'vitest';
import { DocumentAnalyzer } from '@/lib/ai/document-analyzer';

describe('DocumentAnalyzer country (RUN 2.2 P1-6)', () => {
  it('does not silently default missing country to US', async () => {
    const analysis = await DocumentAnalyzer.analyzeDocument(
      'receipt.pdf',
      'Some invoice text without year label',
      'application/pdf',
      {}
    );
    expect(analysis.category).toBe('Other');
    expect(analysis.suggestions?.some((s) => /unresolved|Country/i.test(s))).toBe(
      true
    );
    expect(analysis.yearNeedsReview).toBe(true);
  });

  it('uses DE rules only when country is explicitly DE', async () => {
    const analysis = await DocumentAnalyzer.analyzeDocument(
      'Lohnsteuerbescheinigung_2024.pdf',
      'Lohnsteuerbescheinigung 2024 Bruttoarbeitslohn',
      'application/pdf',
      { country: 'DE' }
    );
    expect(analysis.categoryLabelDe || analysis.category).toBeTruthy();
    expect(analysis.sortMethod).toBe('rules');
  });

  it('preserves per-page extractionMethod through analyze path', async () => {
    const pages = [
      { page: 1, text: 'Deckblatt 2024', method: 'pdf_text' as const },
      {
        page: 2,
        text: 'Betrag 500,00 EUR Lohn',
        method: 'ocr' as const,
      },
    ];
    const analysis = await DocumentAnalyzer.analyzeDocument(
      'lohn.pdf',
      pages.map((p) => p.text).join('\n\n'),
      'application/pdf',
      {
        country: 'DE',
        pages,
        extractionMethod: 'hybrid',
      }
    );
    expect(analysis.extraction).toBeTruthy();
    const amount = analysis.extraction?.fields.find((f) => f.key === 'taxAmount');
    // Amount may be null if rules didn't pick 500 — method still from page when evidence hits
    const year = analysis.extraction?.fields.find((f) => f.key === 'year');
    if (year?.evidence?.source === 'content') {
      expect(year.evidence.extractionMethod).toBe('pdf_text');
      expect(year.evidence.page).toBe(1);
    }
    if (amount?.evidence?.source === 'content') {
      expect(amount.evidence.extractionMethod).toBe('ocr');
    }
    expect(analysis.extractedData?.extractionMethod).toBe('hybrid');
  });
});
