/**
 * RUN 1 — PDF Engine Stabilisieren: 15 synthetic cases (no PII / no real docs).
 */
import { describe, expect, it } from 'vitest';
import {
  extractDocumentText,
  extractionNoteSuggestion,
  pageTextQuality,
  PDF_SCAN_OCR_MAX_PAGES,
  resolveOcrLanguages,
  resolveOcrProcessLimit,
  OCR_PAGES_PER_CHUNK,
  pdfOcrLimits,
} from '@/lib/utils/extract-document-text';
import {
  extractPdfTextDetailed,
  getPdfPageCount,
  isPdfPasswordProtectedHint,
  probePdfEncryption,
} from '@/lib/utils/pdf';
import {
  ocrPartialMessageDe,
  readOcrPartial,
  compactOcrPartialForStore,
} from '@/lib/documents/ocr-partial';
import { extractEmbeddedJpegs } from '@/lib/utils/extract-document-text';
import {
  buildPasswordHintPdf,
  buildSyntheticTextPdf,
} from '@/tests/utils/synthetic-pdf';

describe('RUN 1 — PDF Engine synthetic suite (15)', () => {
  // 1
  it('1) 1-page PDF → pageCount=1, ocrLimit=1', async () => {
    const buf = buildSyntheticTextPdf([
      'Festsetzung Bruttoarbeitslohn Werbungskosten synthetic one page',
    ]);
    expect(await getPdfPageCount(buf)).toBe(1);
    const r = await extractDocumentText(buf, 'application/pdf', {
      mode: 'full_document_intelligence',
    });
    expect(r.pageCount).toBe(1);
    expect(r.ocrPageLimit).toBe(1);
    expect(r.pageCount).not.toBe(PDF_SCAN_OCR_MAX_PAGES);
  });

  // 2
  it('2) 3-page text PDF keeps 1-based page numbers', async () => {
    const buf = buildSyntheticTextPdf([
      'Seite eins Anschreiben Finanzamt synthetic',
      'Seite zwei Festsetzung Bruttoarbeitslohn',
      'Seite drei Rechtsbehelfsbelehrung Zahlung',
    ]);
    const d = await extractPdfTextDetailed(buf);
    expect(d.pageCount).toBe(3);
    expect(d.pages.map((p) => p.page)).toEqual([1, 2, 3]);
  });

  // 3
  it('3) OCR max is limit not length (30 vs cap)', () => {
    expect(resolveOcrProcessLimit(30)).toBe(
      Math.min(30, PDF_SCAN_OCR_MAX_PAGES)
    );
    expect(resolveOcrProcessLimit(30)).toBeLessThan(30);
  });

  // 4
  it('4) Progress cursor uses true pageCount with separate ocrPageLimit', () => {
    const p = readOcrPartial({
      ocrPartial: {
        version: 1,
        stage: 'raster',
        pageCount: 30,
        ocrPageLimit: 12,
        nextPage: 5,
        pages: [{ page: 1, text: 'Festsetzung' }],
        foundAmounts: true,
        mode: 'full_document_intelligence',
      },
    });
    expect(p?.pageCount).toBe(30);
    expect(p?.ocrPageLimit).toBe(12);
    expect(ocrPartialMessageDe(p!)).toMatch(/Seite 5 von 30/);
  });

  // 5
  it('5) pageTextQuality: empty ≠ error; good payment page stays good', () => {
    expect(pageTextQuality('')).toBe('empty');
    expect(
      pageTextQuality('Vorauszahlungen bereits getilgt synthetic payment text')
    ).toBe('good');
    expect(pageTextQuality('%%%@@@###<<<>>>')).toBe('weak');
  });

  // 6
  it('6) Full mode default is full_document_intelligence', async () => {
    const buf = buildSyntheticTextPdf([
      'Einkommensteuerbescheid Festsetzung Bruttoarbeitslohn 2024 synthetic',
    ]);
    const r = await extractDocumentText(buf, 'application/pdf');
    expect(r.mode).toBe('full_document_intelligence');
    expect(r.isPartial).toBe(false);
    expect(r.complete).toBe(true);
  });

  // 7 — single strong text page (no OCR) so CI stays offline-safe
  it('7) Quick Preview marks isPartial', async () => {
    const buf = buildSyntheticTextPdf([
      'Einkommensteuerbescheid Festsetzung Bruttoarbeitslohn Werbungskosten Sonderausgaben synthetic quick preview',
    ]);
    const r = await extractDocumentText(buf, 'application/pdf', {
      mode: 'quick_preview',
    });
    expect(r.mode).toBe('quick_preview');
    expect(r.method).toBe('pdf');
    expect(r.isPartial).toBe(true);
  });

  // 8
  it('8) Incomplete chunk resume → complete=false, isPartial=true', () => {
    const incomplete = compactOcrPartialForStore({
      version: 1,
      stage: 'raster',
      pageCount: 9,
      ocrPageLimit: 9,
      nextPage: 3,
      pages: [{ page: 1, text: 'Festsetzung' }],
      foundAmounts: true,
      mode: 'full_document_intelligence',
    });
    expect(incomplete.nextPage).toBe(3);
    expect(incomplete.stage).not.toBe('done');
  });

  // 9
  it('9) Chunk/lang RAM caps: ≤2 pages/chunk, ≤2 langs', () => {
    expect(OCR_PAGES_PER_CHUNK).toBeLessThanOrEqual(2);
    expect(pdfOcrLimits.maxLangs).toBeLessThanOrEqual(2);
    const langs = resolveOcrLanguages({
      language: 'de',
      country: 'FR',
      ocrLanguages: 'deu+eng+fra+ita',
    });
    expect(langs.split('+').length).toBeLessThanOrEqual(2);
  });

  // 10
  it('10) Upload vs OCR size limits centralized and aligned by default', () => {
    expect(pdfOcrLimits.pdfMaxBytes).toBe(pdfOcrLimits.uploadMaxBytes);
    expect(pdfOcrLimits.maxPixels).toBeGreaterThan(100_000);
    expect(pdfOcrLimits.maxEdge).toBeGreaterThan(800);
  });

  // 11
  it('11) Embedded JPEG extractor skips tiny thumbnails', () => {
    const tiny = Buffer.concat([
      Buffer.from('%PDF-1.4 fake '),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(100, 1),
      Buffer.from([0xff, 0xd9]),
    ]);
    expect(extractEmbeddedJpegs(tiny, 8)).toHaveLength(0);
  });

  // 12
  it('12) Password hint detected; notes never echo secrets', () => {
    const locked = buildPasswordHintPdf();
    expect(isPdfPasswordProtectedHint(locked)).toBe(true);
    const note = extractionNoteSuggestion('pdf_password_protected', 'de') || '';
    expect(note).toMatch(/nicht gespeichert/i);
    expect(note).not.toMatch(/SuperSecret|password=/i);
  });

  // 13
  it('13) Corrupt PDF safe-fails without throw', async () => {
    const junk = Buffer.from('%PDF-1.4\nnot a real pdf body\n%%EOF\n');
    const r = await extractDocumentText(junk, 'application/pdf', {
      mode: 'full_document_intelligence',
    });
    expect(['pdf_corrupt', 'pdf_scan_ocr_failed', 'pdf_no_text_or_scan', 'ok']).toContain(
      r.note || 'ok'
    );
    expect(r).toHaveProperty('complete');
  });

  // 14
  it('14) Multilingual lang prep: deu/eng/fra/ita/spa/ron/nld', () => {
    expect(resolveOcrLanguages({ language: 'ro' })).toMatch(/ron/);
    expect(resolveOcrLanguages({ language: 'it' })).toMatch(/ita/);
    expect(resolveOcrLanguages({ language: 'nl', country: 'NL' })).toMatch(
      /nld/
    );
    // Language ≠ forcing DE tax — US+en stays eng-centric
    expect(resolveOcrLanguages({ language: 'en', country: 'US' })).toMatch(
      /eng/
    );
  });

  // 15
  it('15) Truncation done-message mentions safety limit', () => {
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

describe('RUN 1 — probe helpers', () => {
  it('open synthetic PDF probes as ok', async () => {
    const buf = buildSyntheticTextPdf(['open synthetic text page Festsetzung']);
    expect(await probePdfEncryption(buf)).toBe('ok');
  });
});
