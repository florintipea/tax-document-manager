import { describe, expect, it } from 'vitest';
import {
  buildPageStatuses,
  evaluateDocumentCompleteness,
  resolveEvidenceExtractionMethod,
} from '@/lib/documents/page-extraction-status';

describe('page-extraction-status (P0-2)', () => {
  it('marks digital full PDF complete even with many pages', () => {
    const pages = Array.from({ length: 30 }, (_, i) => ({
      page: i + 1,
      text: `Seite ${i + 1} Textlayer Inhalt`,
    }));
    const statuses = buildPageStatuses({
      pageCount: 30,
      pages,
      ocrPageLimit: 12,
      processedUpTo: 30,
    });
    const result = evaluateDocumentCompleteness({
      pageCount: 30,
      pagesProcessed: 30,
      pageStatuses: statuses,
      allPagesDigitalText: true,
      truncatedByPages: false,
      invocationComplete: true,
      method: 'pdf',
    });
    expect(result.documentFullyProcessed).toBe(true);
    expect(result.extractionStatus).toBe('ok');
    expect(result.isPartial).toBe(false);
  });

  it('does not mark complete when OCR limited / scanned pages missing', () => {
    const statuses = buildPageStatuses({
      pageCount: 20,
      pages: [
        { page: 1, text: 'OCR seite 1' },
        { page: 2, text: 'OCR seite 2' },
      ],
      ocrPages: [1, 2],
      ocrPageLimit: 12,
      processedUpTo: 12,
    });
    expect(statuses.some((p) => p.status === 'not_processed')).toBe(true);
    const result = evaluateDocumentCompleteness({
      pageCount: 20,
      pagesProcessed: 2,
      ocrPageLimit: 12,
      truncatedByPages: true,
      pageStatuses: statuses,
      allPagesDigitalText: false,
      invocationComplete: true,
      method: 'pdf_scan_ocr',
    });
    expect(result.documentFullyProcessed).toBe(false);
    expect(result.extractionStatus).toBe('partial');
    expect(result.reason).toMatch(/truncated|resume/);
  });

  it('OCR off with gaps → partial not complete', () => {
    const result = evaluateDocumentCompleteness({
      pageCount: 5,
      pagesProcessed: 1,
      note: 'pdf_scan_ocr_disabled',
      ocrDisabledWithGaps: true,
      invocationComplete: true,
      method: 'pdf',
    });
    expect(result.documentFullyProcessed).toBe(false);
    expect(result.extractionStatus).toBe('partial');
    expect(result.reason).toBe('ocr_disabled_gaps');
  });

  it('keeps resume pending when invocation incomplete', () => {
    const result = evaluateDocumentCompleteness({
      pageCount: 10,
      pagesProcessed: 2,
      invocationComplete: false,
      method: 'pdf_scan_ocr',
    });
    expect(result.reason).toBe('resume_pending');
    expect(result.documentFullyProcessed).toBe(false);
  });

  it('resolves hybrid when digital + OCR pages mixed', () => {
    expect(
      resolveEvidenceExtractionMethod({
        engineMethod: 'pdf',
        pageStatuses: [
          { page: 1, status: 'extracted', method: 'pdf_text' },
          { page: 2, status: 'ocr_extracted', method: 'ocr' },
        ],
      })
    ).toBe('hybrid');
  });
});
