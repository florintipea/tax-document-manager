import { describe, expect, it } from 'vitest';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import { buildVirtualYearBaseline } from '@/lib/tax/virtual-bescheid';
import {
  classifyPriorTaxDocument,
  looksLikePriorElster,
} from '@/lib/tax/prior-elster-extract';
import { normalizeDeBelegCategory } from '@/lib/ai/beleg-sort';
import {
  extractEmbeddedJpegs,
  extractionNoteSuggestion,
  isNearEmptyPdfText,
} from '@/lib/utils/extract-document-text';

describe('prior tax document classification', () => {
  it('distinguishes Bescheid vs Steuererklärung vs other', () => {
    expect(
      classifyPriorTaxDocument(
        'Bescheid.pdf',
        'Einkommensteuerbescheid Veranlagungszeitraum 2024 festgesetzte Steuer'
      )
    ).toBe('bescheid');
    expect(
      classifyPriorTaxDocument(
        'ELSTER_2023.pdf',
        'Einkommensteuererklärung 2023 Mein ELSTER Anlage N'
      )
    ).toBe('steuererklaerung');
    expect(classifyPriorTaxDocument('Pizza.pdf', 'Lieferando Quittung')).toBe(
      'other'
    );
    expect(
      looksLikePriorElster(
        'Erklaerung.pdf',
        'Einkommensteuererklärung Identifikationsnummer'
      )
    ).toBe(true);
    expect(normalizeDeBelegCategory('Einkommensteuerbescheid 2024')).toBe(
      'Steuerbescheid'
    );
    expect(normalizeDeBelegCategory('Mein ELSTER Einkommensteuererklärung')).toBe(
      'Steuererklärung'
    );
  });
});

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
    expect(preview.documentKind).toBe('bescheid');
    expect(preview.sourceYear).toBe(2024);
    expect(preview.targetYear).toBe(2025);
    expect(preview.promptDe).toMatch(/übernehmen/i);
    expect(preview.disclaimerDe).toMatch(/keine Steuerberatung/i);
    expect(preview.fields.some((f) => f.key === 'idNr')).toBe(true);
    expect(preview.fields.some((f) => f.key === 'employmentIncome')).toBe(true);
    expect(preview.promptDe).toMatch(/Alle lesbaren/i);
    expect(preview.disclaimerDe).toMatch(/zur Prüfung|editierbar/i);

    const baseline = buildVirtualYearBaseline('Bescheid_2024.pdf', text);
    expect(baseline.year).toBe(2024);
    expect(baseline.priorTotals.festgesetzteSteuer).toBe(5200);
  });

  it('triggers Steuerprofil preview for Steuererklärung uploads', () => {
    const text = `
Einkommensteuererklärung 2023 Mein ELSTER
Name, Vorname: Beispiel, Kai
Identifikationsnummer: 12 345 678 901
Steuerklasse: I
Bruttoarbeitslohn 41000,00 EUR
Lohnsteuer 6200,00 EUR
`;
    const preview = buildBescheidImportPreview('ELSTER_Erklaerung_2023.pdf', text, {
      documentId: 'doc-erk',
    });
    expect(preview.detected).toBe(true);
    expect(preview.documentKind).toBe('steuererklaerung');
    expect(preview.promptDe).toMatch(/Steuererklärungs/i);
    expect(preview.fields.some((f) => f.key === 'employmentIncome')).toBe(true);
  });

  it('lists Pauschalen, Ehegatte and Grenzgänger in preview when present', () => {
    const text = `
Einkommensteuerbescheid Veranlagungszeitraum 2024
Name, Vorname: Demo, Kai
Identifikationsnummer: 12 345 678 901
Zusammenveranlagung
Ehegatte: Beispiel, Lee
Arbeitnehmer-Pauschbetrag 1.230,00 EUR
Sonderausgaben 200,00 EUR
Kinderzuschlag 50,00 EUR
Grenzgänger Schweiz
Bruttoarbeitslohn 40.000,00 EUR
festgesetzte Einkommensteuer 3.100,00 EUR
`;
    const preview = buildBescheidImportPreview('Bescheid_full.pdf', text, {
      documentId: 'doc-full',
    });
    expect(preview.detected).toBe(true);
    const keys = preview.fields.map((f) => f.key);
    expect(keys).toContain('arbeitnehmerPauschbetrag');
    expect(keys).toContain('sonderausgaben');
    expect(keys).toContain('kinderzuschlag');
    expect(keys).toContain('partnerNachname');
    expect(keys).toContain('isCrossBorder');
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
  it('returns multiple embedded JPEGs in document order', () => {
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
    expect(jpegs[0].length).toBeLessThan(jpegs[1].length);
  });
});
