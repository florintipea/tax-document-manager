import { describe, expect, it } from 'vitest';
import {
  extractPdfTextDetailed,
  getPdfPageCount,
  isPdfPasswordProtectedHint,
  PDF_SCAN_OCR_MAX_PAGES,
  resolveOcrProcessLimit,
} from '@/lib/utils/pdf';
import {
  extractDocumentText,
  extractionNoteSuggestion,
  pageTextQuality,
  resolveOcrLanguages,
} from '@/lib/utils/extract-document-text';
import {
  ocrPartialMessageDe,
  readOcrPartial,
} from '@/lib/documents/ocr-partial';
import {
  buildPasswordHintPdf,
  buildSyntheticTextPdf,
} from '@/tests/utils/synthetic-pdf';

describe('Phase 1 — PDF Engine page count & limits', () => {
  it('resolveOcrProcessLimit treats OCR max as limit not length', () => {
    expect(resolveOcrProcessLimit(1)).toBe(1);
    expect(resolveOcrProcessLimit(5)).toBe(5);
    expect(resolveOcrProcessLimit(30)).toBe(
      Math.min(30, PDF_SCAN_OCR_MAX_PAGES)
    );
    expect(resolveOcrProcessLimit(30)).not.toBe(30);
    expect(PDF_SCAN_OCR_MAX_PAGES).toBeGreaterThanOrEqual(1);
  });

  it('getPdfPageCount returns true length for 1-page and 3-page synthetic PDFs', async () => {
    const one = buildSyntheticTextPdf([
      'Festsetzung Einkommensteuer synthetic page one only',
    ]);
    const three = buildSyntheticTextPdf([
      'Festsetzung Seite 1 Bruttoarbeitslohn',
      'Rechtsbehelfsbelehrung Datenschutzhinweis Seite 2',
      'Zahlung und Folgen Seite 3',
    ]);
    expect(await getPdfPageCount(one)).toBe(1);
    expect(await getPdfPageCount(three)).toBe(3);
  });

  it('extractPdfTextDetailed pageCount is document length not OCR max', async () => {
    const pages = Array.from(
      { length: 3 },
      (_, i) =>
        `Synthetic tax doc page ${i + 1} Festsetzung Bruttoarbeitslohn Werbungskosten`
    );
    const buf = buildSyntheticTextPdf(pages);
    const detailed = await extractPdfTextDetailed(buf);
    expect(detailed.pageCount).toBe(3);
    expect(detailed.pageCount).not.toBe(PDF_SCAN_OCR_MAX_PAGES);
    expect(detailed.pages.length).toBe(3);
    expect(detailed.pages[0].page).toBe(1);
    expect(detailed.pages[2].page).toBe(3);
  });

  it('extractDocumentText reports true pageCount for text PDF', async () => {
    const buf = buildSyntheticTextPdf([
      'Einkommensteuerbescheid Festsetzung Bruttoarbeitslohn 2024 synthetic',
      'Vorauszahlungen bereits getilgt synthetic page two',
    ]);
    const result = await extractDocumentText(buf, 'application/pdf', {
      mode: 'full_document_intelligence',
    });
    expect(result.pageCount).toBe(2);
    expect(result.pageCount).not.toBe(PDF_SCAN_OCR_MAX_PAGES);
    expect(result.ocrPageLimit).toBe(2);
    expect(result.complete).toBe(true);
    expect(result.mode).toBe('full_document_intelligence');
    expect(result.pages?.every((p) => typeof p.page === 'number')).toBe(true);
  });
});

describe('Phase 1 — page quality, langs, password, progress', () => {
  it('pageTextQuality: empty ≠ error class, weak vs good', () => {
    expect(pageTextQuality('')).toBe('empty');
    expect(pageTextQuality('   ')).toBe('empty');
    expect(pageTextQuality('%%%@@@###<<<>>>')).toBe('weak');
    expect(
      pageTextQuality(
        'Vorauszahlungen bereits getilgt synthetic payment page text'
      )
    ).toBe('good');
    expect(
      pageTextQuality(
        'Festsetzung der Einkommensteuer Bruttoarbeitslohn Werbungskosten Sonderausgaben'
      )
    ).toBe('good');
  });

  it('resolveOcrLanguages: UI lang ≠ tax country mapping abuse', () => {
    expect(resolveOcrLanguages({ language: 'de', country: 'DE' })).toMatch(
      /deu/
    );
    expect(resolveOcrLanguages({ language: 'en', country: 'US' })).toMatch(
      /eng/
    );
    expect(resolveOcrLanguages({ language: 'fr', country: 'FR' })).toMatch(
      /fra/
    );
    expect(resolveOcrLanguages({ language: 'ro', country: 'RO' })).toMatch(
      /ron/
    );
    // Country hint adds lang but does not force DE tax rules
    const usDeUi = resolveOcrLanguages({ language: 'de', country: 'US' });
    expect(usDeUi).toMatch(/deu/);
    expect(usDeUi).toMatch(/eng/);
    expect(
      resolveOcrLanguages({ ocrLanguages: 'ita+spa' })
    ).toBe('ita+spa');
  });

  it('password hint detects /Encrypt trailer without storing secrets', () => {
    const locked = buildPasswordHintPdf();
    expect(isPdfPasswordProtectedHint(locked)).toBe(true);
    expect(isPdfPasswordProtectedHint(buildSyntheticTextPdf(['open']))).toBe(
      false
    );
    expect(extractionNoteSuggestion('pdf_password_protected', 'de')).toMatch(
      /Passwort/i
    );
  });

  it('ocr partial progress uses true pageCount with separate limit', () => {
    const p = readOcrPartial({
      ocrPartial: {
        version: 1,
        stage: 'raster',
        pageCount: 30,
        ocrPageLimit: 12,
        nextPage: 4,
        pages: [{ page: 1, text: 'Festsetzung' }],
        foundAmounts: true,
        mode: 'full_document_intelligence',
      },
    });
    expect(p?.pageCount).toBe(30);
    expect(p?.ocrPageLimit).toBe(12);
    expect(ocrPartialMessageDe(p!)).toMatch(/Seite 4 von 30/);
  });

  it('done message mentions safety limit when truncated', () => {
    const msg = ocrPartialMessageDe({
      version: 1,
      stage: 'done',
      pageCount: 30,
      ocrPageLimit: 12,
      nextPage: 13,
      pages: [],
      foundAmounts: false,
    });
    expect(msg).toMatch(/12 von 30/);
    expect(msg).toMatch(/Sicherheitslimit/);
  });
});
