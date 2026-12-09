import { describe, expect, it } from 'vitest';
import {
  buildExtractionFields,
  findEvidenceInText,
  isExtractableFieldKey,
  mergeFieldCorrections,
  splitTextIntoPages,
} from '@/lib/documents/field-evidence';
import { parseExtractionFieldsPayload } from '@/lib/documents/extraction-schema';

describe('field-evidence', () => {
  it('splits form-feed pages', () => {
    const pages = splitTextIntoPages('Seite eins\fSeite zwei');
    expect(pages).toEqual(['Seite eins', 'Seite zwei']);
  });

  it('finds quote + page for an amount in content', () => {
    const text = 'Lohnabrechnung\nBrutto 1.234,56 €\nNetto …';
    const ev = findEvidenceInText(text, 1234.56, 'lohn.pdf');
    expect(ev?.source).toBe('content');
    expect(ev?.page).toBe(1);
    expect(ev?.quote).toMatch(/1\.234,56/);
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
      pages
    );
    expect(ev?.source).toBe('content');
    expect(ev?.page).toBe(2);
  });

  it('falls back to filename when no text', () => {
    const ev = findEvidenceInText('', 2024, 'Lohn_2024.pdf');
    expect(ev?.source).toBe('filename');
    expect(ev?.quote).toContain('2024');
  });

  it('marks no_text status and caps confidence without content', () => {
    const payload = buildExtractionFields({
      fileName: 'scan.pdf',
      extractedText: '',
      year: 2024,
      category: 'Gehaltsabrechnungen',
      isTaxRelevant: true,
      overallConfidence: 0.9,
      sortMethod: 'rules',
    });
    expect(payload.status).toBe('no_text');
    expect(payload.overallConfidence).toBeLessThanOrEqual(0.55);
    expect(payload.disclaimerDe).toMatch(/Hilfsmittel/);
  });

  it('builds ok status with per-field confidence when text present', () => {
    const payload = buildExtractionFields({
      fileName: 'lohn.pdf',
      extractedText: 'Lohnsteuerbescheinigung 2024 Betrag 500,00 EUR',
      year: 2024,
      taxAmount: 500,
      category: 'Gehaltsabrechnungen',
      taxCategory: 'gehalt',
      isTaxRelevant: true,
      overallConfidence: 0.8,
      sortMethod: 'rules',
    });
    expect(payload.status).toBe('ok');
    expect(payload.fields.length).toBe(5);
    const yearField = payload.fields.find((f) => f.key === 'year');
    expect(yearField?.evidence?.source).toBe('content');
    expect(yearField?.confidence).toBeGreaterThan(0.5);
    expect(parseExtractionFieldsPayload(payload)).not.toBeNull();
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

  it('merges corrections without claiming ground truth', () => {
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
  });
});
