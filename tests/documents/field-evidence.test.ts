import { describe, expect, it } from 'vitest';
import {
  buildEvidenceLinksForPayload,
  buildExtractionFields,
  buildJumpToPageLink,
  findEvidenceInText,
  isExtractableFieldKey,
  mergeFieldCorrections,
  splitTextIntoPages,
} from '@/lib/documents/field-evidence';
import {
  isUsableForTaxCalc,
  parseExtractionFieldsPayload,
} from '@/lib/documents/extraction-schema';

describe('field-evidence', () => {
  it('splits form-feed pages', () => {
    const pages = splitTextIntoPages('Seite eins\fSeite zwei');
    expect(pages).toEqual(['Seite eins', 'Seite zwei']);
  });

  it('finds quote but null page when only soft-split text (no PDF pages)', () => {
    const text = 'Lohnabrechnung\nBrutto 1.234,56 €\nNetto …';
    const ev = findEvidenceInText(text, 1234.56, 'lohn.pdf');
    expect(ev?.source).toBe('content');
    // P1-3: splitTextIntoPages must NOT invent PDF page numbers
    expect(ev?.page).toBeNull();
    expect(ev?.pageNumber).toBeNull();
    expect(ev?.quote).toMatch(/1\.234,56/);
    expect(ev?.bbox).toBeNull();
  });

  it('uses original PDF page numbers when pages[] provided', () => {
    const pages = [
      { page: 1, text: 'Anschreiben synthetic' },
      {
        page: 2,
        text: 'Festsetzung Bruttoarbeitslohn 48.000,00 EUR Werbungskosten',
      },
      { page: 3, text: 'Rechtsbehelfsbelehrung Datenschutzhinweis' },
    ];
    const ev = findEvidenceInText(
      pages.map((p) => p.text).join('\n\n'),
      48000,
      'bescheid.pdf',
      pages,
      'hybrid'
    );
    expect(ev?.source).toBe('content');
    expect(ev?.page).toBe(2);
    expect(ev?.extractionMethod).toBe('hybrid');
  });

  it('preserves real per-page extractionMethod on mixed PDF (1/3 text, 2/4 ocr)', () => {
    const pages = [
      { page: 1, text: 'Deckblatt Anschreiben 2024', method: 'pdf_text' as const },
      {
        page: 2,
        text: 'Festsetzung Bruttoarbeitslohn 48.000,00 EUR',
        method: 'ocr' as const,
      },
      {
        page: 3,
        text: 'Rechtsbehelfsbelehrung Datenschutzhinweis',
        method: 'pdf_text' as const,
      },
      {
        page: 4,
        text: 'Vorauszahlungen 1.200,00 bereits getilgt',
        method: 'ocr' as const,
      },
    ];
    const amountEv = findEvidenceInText(
      pages.map((p) => p.text).join('\n\n'),
      48000,
      'bescheid.pdf',
      pages,
      'hybrid'
    );
    expect(amountEv?.page).toBe(2);
    expect(amountEv?.extractionMethod).toBe('ocr');
    expect(amountEv?.pageNumber).toBe(2);

    const vzEv = findEvidenceInText(
      pages.map((p) => p.text).join('\n\n'),
      1200,
      'bescheid.pdf',
      pages,
      'hybrid'
    );
    expect(vzEv?.page).toBe(4);
    expect(vzEv?.extractionMethod).toBe('ocr');

    const yearEv = findEvidenceInText(
      pages.map((p) => p.text).join('\n\n'),
      2024,
      'bescheid.pdf',
      pages,
      'hybrid'
    );
    expect(yearEv?.page).toBe(1);
    expect(yearEv?.extractionMethod).toBe('pdf_text');

    // Re-analysis with same pages must preserve methods (no fake page numbers)
    const payload = buildExtractionFields({
      fileName: 'bescheid.pdf',
      pages,
      extractionMethod: 'hybrid',
      year: 2024,
      taxAmount: 48000,
      isTaxRelevant: true,
      overallConfidence: 0.8,
      bescheidAmounts: [{ key: 'vorauszahlungen', value: 1200 }],
    });
    const yearField = payload.fields.find((f) => f.key === 'year');
    const amountField = payload.fields.find((f) => f.key === 'taxAmount');
    const vzField = payload.fields.find((f) => f.key === 'vorauszahlungen');
    expect(yearField?.evidence?.extractionMethod).toBe('pdf_text');
    expect(amountField?.evidence?.extractionMethod).toBe('ocr');
    expect(vzField?.evidence?.extractionMethod).toBe('ocr');
    expect(yearField?.evidence?.page).toBe(1);
    expect(amountField?.evidence?.page).toBe(2);
    expect(vzField?.evidence?.page).toBe(4);
  });

  it('falls back to filename when no text — page stays null (no fake ref)', () => {
    const ev = findEvidenceInText('', 2024, 'Lohn_2024.pdf');
    expect(ev?.source).toBe('filename');
    expect(ev?.page).toBeNull();
    expect(ev?.pageNumber).toBeNull();
    expect(ev?.quote).toContain('2024');
  });

  it('marks no_text status and caps confidence without content', () => {
    const payload = buildExtractionFields({
      fileName: 'scan.pdf',
      documentId: 'doc-1',
      extractedText: '',
      year: 2024,
      category: 'Gehaltsabrechnungen',
      isTaxRelevant: true,
      overallConfidence: 0.9,
      sortMethod: 'rules',
    });
    expect(payload.status).toBe('no_text');
    expect(payload.overallConfidence).toBeLessThanOrEqual(0.55);
    expect(payload.fields[0].reviewStatus).toMatch(/unknown|needs_review|ok/);
    expect(payload.disclaimerDe).toMatch(/Hilfsmittel|Modell/i);
  });

  it('builds ok status with per-field factors when text present', () => {
    const payload = buildExtractionFields({
      fileName: 'lohn.pdf',
      documentId: 'doc-abc',
      extractedText: 'Lohnsteuerbescheinigung 2024 Betrag 500,00 EUR',
      pages: [
        { page: 1, text: 'Lohnsteuerbescheinigung 2024 Betrag 500,00 EUR' },
      ],
      extractionMethod: 'pdf_text',
      year: 2024,
      taxAmount: 500,
      category: 'Gehaltsabrechnungen',
      taxCategory: 'gehalt',
      isTaxRelevant: true,
      overallConfidence: 0.8,
      modelConfidence: 0.8,
      ocrQuality: 0.9,
      sortMethod: 'rules',
    });
    expect(payload.status).toBe('ok');
    expect(payload.fields.length).toBe(5);
    const yearField = payload.fields.find((f) => f.key === 'year');
    expect(yearField?.evidence?.source).toBe('content');
    expect(yearField?.evidence?.page).toBe(1);
    expect(yearField?.factors?.modelConfidence).toBeTypeOf('number');
    expect(yearField?.factors?.evidenceAvailability).toBe('full');
    expect(parseExtractionFieldsPayload(payload)).not.toBeNull();

    const links = buildEvidenceLinksForPayload('doc-abc', payload);
    expect(links[0].documentId).toBe('doc-abc');
    expect(links[0].href).toContain('/documents/doc-abc');
    expect(links[0].canJumpToPage).toBe(true);
  });

  it('jump-to-page link refuses fake page when unknown', () => {
    const link = buildJumpToPageLink({
      documentId: 'd1',
      fieldName: 'year',
      confidence: 0.4,
      reviewStatus: 'needs_review',
      evidence: {
        page: null,
        quote: 'x',
        source: 'inferred',
      },
    });
    expect(link.canJumpToPage).toBe(false);
    expect(link.pageNumber).toBeNull();
    expect(link.href).not.toMatch(/page=/);
  });

  it('links Bescheid amounts with Zod-valid keys and per-field confidence', () => {
    expect(isExtractableFieldKey('zuVersteuerndesEinkommen')).toBe(true);
    const payload = buildExtractionFields({
      fileName: 'bescheid.pdf',
      pages: [
        { page: 1, text: 'Festsetzung zu versteuerndes Einkommen 30.000,00' },
        { page: 2, text: 'Vorauszahlungen 1.200,00 bereits getilgt' },
      ],
      year: 2024,
      isTaxRelevant: true,
      overallConfidence: 0.85,
      bescheidAmounts: [
        { key: 'vorauszahlungen', value: 1200 },
        { key: 'zuVersteuerndesEinkommen', value: 30000 },
        { key: 'notARealKey', value: 1 },
      ],
    });
    expect(payload.fields.some((f) => f.key === 'vorauszahlungen')).toBe(true);
    expect(
      payload.fields.some((f) => f.key === 'zuVersteuerndesEinkommen')
    ).toBe(true);
    expect(payload.fields.some((f) => f.key === ('notARealKey' as never))).toBe(
      false
    );
    const vz = payload.fields.find((f) => f.key === 'vorauszahlungen');
    expect(vz?.evidence?.page).toBe(2);
    expect(vz?.confidence).toBeGreaterThan(0.5);
    expect(parseExtractionFieldsPayload(payload)).not.toBeNull();
  });

  it('merges corrections as userConfirmed / confirmed review', () => {
    const base = buildExtractionFields({
      fileName: 'x.pdf',
      extractedText: 'Jahr 2023',
      year: 2023,
      overallConfidence: 0.7,
    });
    const merged = mergeFieldCorrections(base, [
      { fieldKey: 'year', correctedValue: '2024', createdAt: '2026-01-01' },
    ]);
    const year = merged.fields.find((f) => f.key === 'year');
    expect(year?.value).toBe(2023);
    expect(year?.correctedValue).toBe(2024);
    expect(year?.userConfirmed).toBe(true);
    expect(year?.reviewStatus).toBe('confirmed');
    expect(
      isUsableForTaxCalc({
        value: year!.correctedValue,
        confidence: year!.confidence,
        reviewStatus: year!.reviewStatus,
        factors: year!.factors,
        userConfirmed: year!.userConfirmed,
      })
    ).toBe(true);
  });
});
