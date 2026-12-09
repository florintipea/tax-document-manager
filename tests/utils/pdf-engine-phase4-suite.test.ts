/**
 * Phase 4 — synthetic PDF suite + regression (no real PII / no invented tax facts).
 */
import { describe, expect, it } from 'vitest';
import {
  extractDocumentText,
  pageTextQuality,
  PDF_SCAN_OCR_MAX_PAGES,
  resolveOcrLanguages,
  resolveOcrProcessLimit,
} from '@/lib/utils/extract-document-text';
import {
  extractPdfTextDetailed,
  getPdfPageCount,
  isPdfPasswordProtectedHint,
} from '@/lib/utils/pdf';
import {
  buildExtractionFields,
  findEvidenceInText,
} from '@/lib/documents/field-evidence';
import { parseExtractionFieldsPayload } from '@/lib/documents/extraction-schema';
import { runOptimizationEngine, emptyBucketTotals } from '@/lib/tax/optimization-engine';
import {
  buildPasswordHintPdf,
  buildSyntheticTextPdf,
} from '@/tests/utils/synthetic-pdf';

describe('Phase 4 — synthetic PDF suite', () => {
  it('1-page PDF: pageCount=1, ocr limit=1', async () => {
    const buf = buildSyntheticTextPdf([
      'Festsetzung Bruttoarbeitslohn Werbungskosten synthetic one page only',
    ]);
    expect(await getPdfPageCount(buf)).toBe(1);
    const detailed = await extractPdfTextDetailed(buf);
    expect(detailed.pageCount).toBe(1);
    expect(resolveOcrProcessLimit(detailed.pageCount)).toBe(1);
    const extracted = await extractDocumentText(buf, 'application/pdf', {
      mode: 'full_document_intelligence',
    });
    expect(extracted.pageCount).toBe(1);
    expect(extracted.ocrPageLimit).toBe(1);
    expect(extracted.complete).toBe(true);
  });

  it('3-page mixed content keeps original page numbers for evidence', async () => {
    const pages = [
      'Anschreiben Finanzamt synthetic page 1',
      'Festsetzung Bruttoarbeitslohn 12.345,67 EUR zu versteuerndes Einkommen',
      'Rechtsbehelfsbelehrung Datenschutzhinweis Zahlung und Folgen',
    ];
    const buf = buildSyntheticTextPdf(pages);
    expect(await getPdfPageCount(buf)).toBe(3);
    const detailed = await extractPdfTextDetailed(buf);
    expect(detailed.pages.map((p) => p.page)).toEqual([1, 2, 3]);

    const evidencePages = detailed.pages.map((p) => ({
      page: p.page,
      text: p.text,
    }));
    const ev = findEvidenceInText(
      detailed.text,
      12345.67,
      'synthetic-bescheid.pdf',
      evidencePages
    );
    expect(ev?.page).toBe(2);
    expect(ev?.source).toBe('content');

    const fields = buildExtractionFields({
      fileName: 'synthetic-bescheid.pdf',
      pages: evidencePages,
      year: 2024,
      taxAmount: 12345.67,
      isTaxRelevant: true,
      overallConfidence: 0.8,
      bescheidAmounts: [{ key: 'employmentIncome', value: 12345.67 }],
    });
    expect(parseExtractionFieldsPayload(fields)).not.toBeNull();
    expect(
      fields.fields.find((f) => f.key === 'employmentIncome')?.evidence?.page
    ).toBe(2);
  });

  it('30-page length vs OCR max: limit ≠ pageCount', () => {
    expect(resolveOcrProcessLimit(30)).toBe(
      Math.min(30, PDF_SCAN_OCR_MAX_PAGES)
    );
    expect(resolveOcrProcessLimit(30)).toBeLessThan(30);
    // Document length stays 30 conceptually
    expect(30).not.toBe(PDF_SCAN_OCR_MAX_PAGES);
  });

  it('password hint PDF triggers detection without secrets in output', () => {
    const locked = buildPasswordHintPdf();
    expect(isPdfPasswordProtectedHint(locked)).toBe(true);
    expect(locked.toString('utf8')).not.toMatch(/password\s*=/i);
  });

  it('empty page text is empty quality not a thrown error', () => {
    expect(pageTextQuality('')).toBe('empty');
    expect(pageTextQuality('ok readable Vorauszahlungen page content here')).toBe(
      'good'
    );
  });

  it('OCR lang prep is multilingual and country≠forced DE tax', () => {
    expect(resolveOcrLanguages({ language: 'it', country: 'IT' })).toMatch(/ita/);
    expect(resolveOcrLanguages({ language: 'en', country: 'US' })).not.toMatch(
      /^deu$/
    );
  });
});

describe('Phase 4 — regression gates', () => {
  it('Full mode default path does not invent tax amounts in empty extract', async () => {
    const buf = buildSyntheticTextPdf(['Hello world synthetic non-tax filler text page']);
    const extracted = await extractDocumentText(buf, 'application/pdf', {
      mode: 'full_document_intelligence',
    });
    expect(extracted.text).not.toMatch(/\d{1,3}\.\d{3},\d{2}/);
    const fields = buildExtractionFields({
      fileName: 'filler.pdf',
      extractedText: extracted.text,
      overallConfidence: 0.4,
    });
    expect(fields.fields.find((f) => f.key === 'taxAmount')?.value).toBeNull();
  });

  it('optimizer still DE-gated after PDF engine changes', () => {
    const us = runOptimizationEngine({
      profile: { country: 'US' },
      buckets: emptyBucketTotals(),
      totalIncome: 1,
      confirmedDocCount: 0,
      unclearDocCount: 0,
    });
    expect(us.hits.some((h) => h.source === 'catalog_rule')).toBe(false);
  });
});
