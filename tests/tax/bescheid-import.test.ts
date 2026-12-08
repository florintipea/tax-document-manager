import { describe, expect, it } from 'vitest';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import { buildVirtualYearBaseline } from '@/lib/tax/virtual-bescheid';
import {
  extractEmbeddedJpegs,
  extractionNoteSuggestion,
  isNearEmptyPdfText,
} from '@/lib/utils/extract-document-text';

describe('bescheid import preview', () => {
  it('maps 2024 Bescheid → 2025 orientation with field preview', () => {
    const text = `
Einkommensteuerbescheid Veranlagungszeitraum 2024
Name, Vorname: Mustermann, Max
Identifikationsnummer: 12 345 678 901
Steuerklasse: I
Bruttoarbeitslohn 48000,00 EUR
festgesetzte Einkommensteuer 5200,00 EUR
Vorauszahlungen 1200,00 EUR
`;
    const preview = buildBescheidImportPreview('Bescheid_2024.pdf', text, {
      documentId: 'doc-1',
    });
    expect(preview.detected).toBe(true);
    expect(preview.sourceYear).toBe(2024);
    expect(preview.targetYear).toBe(2025);
    expect(preview.promptDe).toMatch(/übernehmen/i);
    expect(preview.disclaimerDe).toMatch(/keine Steuerberatung/i);
    expect(preview.fields.some((f) => f.key === 'idNr')).toBe(true);
    expect(preview.fields.some((f) => f.key === 'employmentIncome')).toBe(true);

    const baseline = buildVirtualYearBaseline('Bescheid_2024.pdf', text);
    expect(baseline.year).toBe(2024);
    expect(baseline.priorTotals.festgesetzteSteuer).toBe(5200);
  });

  it('merges Stammdaten from page 1 with Festsetzung totals from later pages', () => {
    const pages = [
      {
        page: 1,
        text: `Einkommensteuerbescheid Veranlagungszeitraum 2024
Name, Vorname: Mustermann, Max
Identifikationsnummer: 12 345 678 901
Steuerklasse: III`,
      },
      {
        page: 2,
        text: `Bruttoarbeitslohn 55.000,00 EUR
Lohnsteuer 7.200,00 EUR`,
      },
      {
        page: 3,
        text: `festgesetzte Einkommensteuer 8.100,00 EUR
Vorauszahlungen 2.400,00 EUR
Kirchensteuer 720,00 EUR`,
      },
    ];
    const full = pages.map((p) => p.text).join('\n\n');
    const preview = buildBescheidImportPreview('Bescheid_2024_multi.pdf', full, {
      documentId: 'doc-mp',
      pages,
      pageCount: 3,
      pagesProcessed: 3,
    });
    expect(preview.detected).toBe(true);
    expect(preview.pagesProcessed).toBe(3);
    expect(preview.fields.some((f) => f.key === 'idNr')).toBe(true);
    expect(preview.fields.some((f) => f.key === 'steuerklasse')).toBe(true);
    expect(preview.fields.some((f) => f.key === 'festgesetzteEinkommensteuer')).toBe(
      true
    );
    expect(preview.fields.some((f) => f.key === 'vorauszahlungen')).toBe(true);
    expect(preview.noticeDe).toMatch(/Seiten verarbeitet: 3/);
  });
});

describe('scan / empty PDF UX', () => {
  it('treats near-empty text as scan and surfaces clear DE OCR message', () => {
    expect(isNearEmptyPdfText('')).toBe(true);
    expect(isNearEmptyPdfText('   \n\t  ')).toBe(true);
    expect(isNearEmptyPdfText('abc')).toBe(true);
    expect(
      isNearEmptyPdfText(
        'Einkommensteuerbescheid Veranlagungszeitraum 2024 festgesetzte Steuer'
      )
    ).toBe(false);
    const msg = extractionNoteSuggestion('pdf_scan_ocr_disabled', 'de');
    expect(msg).toMatch(/ohne Textlayer/i);
    expect(msg).toMatch(/OCR_ENABLED/);
    expect(msg).toMatch(/PDF_SCAN_OCR_ENABLED/);
    expect(msg).not.toMatch(/OCR-Flag prüfen/);
  });
});

describe('multi-page scan jpeg extraction', () => {
  it('returns multiple embedded JPEGs sorted by size', () => {
    // Minimal fake JPEG markers (not valid images — only for finder unit test)
    const soi = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const eoi = Buffer.from([0xff, 0xd9]);
    const small = Buffer.concat([soi, Buffer.alloc(9000, 1), eoi]);
    const large = Buffer.concat([soi, Buffer.alloc(20000, 2), eoi]);
    const pdfish = Buffer.concat([
      Buffer.from('%PDF-fake'),
      small,
      Buffer.from('xxx'),
      large,
    ]);
    const jpegs = extractEmbeddedJpegs(pdfish, 2);
    expect(jpegs.length).toBe(2);
    expect(jpegs[0].length).toBeGreaterThan(jpegs[1].length);
  });
});
