/**
 * RUN 2.1 P0-2 — Per-page extraction status + document completeness.
 *
 * complete / documentFullyProcessed only when every actual PDF page was handled.
 * OCR off / failed / limited pages → partial, not complete.
 * Digital text-layer docs can be fully processed even with many pages.
 * Resume for mid-chunk OCR is preserved separately (complete=false on extract result).
 */

export const PAGE_EXTRACTION_STATUSES = [
  'extracted',
  'ocr_extracted',
  'empty',
  'failed',
  'not_processed',
] as const;

export type PageExtractionStatusCode =
  (typeof PAGE_EXTRACTION_STATUSES)[number];

export type PageExtractionStatus = {
  page: number;
  status: PageExtractionStatusCode;
  method?: 'pdf_text' | 'ocr' | 'hybrid' | null;
};

export type DocumentCompletenessInput = {
  /** True PDF page count (not OCR limit) */
  pageCount: number | null | undefined;
  /** Pages touched by text and/or OCR within this run */
  pagesProcessed?: number | null;
  /** OCR / process safety cap */
  ocrPageLimit?: number | null;
  truncatedByPages?: boolean;
  /** Mid-chunk resume still pending */
  invocationComplete?: boolean;
  /** Extraction note from engine */
  note?: string | null;
  /** Engine method */
  method?: string | null;
  /** Explicit per-page statuses when available */
  pageStatuses?: PageExtractionStatus[] | null;
  /**
   * True when all pages had a usable digital text layer (no OCR needed).
   * Distinguishes full digital 30-page PDF from scanned pages missing within limit.
   */
  allPagesDigitalText?: boolean;
  /** OCR explicitly disabled while weak/empty pages remain */
  ocrDisabledWithGaps?: boolean;
  /** OCR attempted but failed for required pages */
  ocrFailed?: boolean;
  mode?: 'quick_preview' | 'full_document_intelligence' | string | null;
};

export type DocumentCompletenessResult = {
  documentFullyProcessed: boolean;
  /** Persist as extractionStatus when analysis finishes */
  extractionStatus: 'ok' | 'partial' | 'failed' | 'no_text';
  isPartial: boolean;
  reason:
    | 'complete'
    | 'truncated_by_limit'
    | 'ocr_disabled_gaps'
    | 'ocr_failed'
    | 'resume_pending'
    | 'quick_preview'
    | 'no_pages'
    | 'empty';
};

/**
 * Build page statuses from known extracted pages + true page count.
 * Pages with text → extracted / ocr_extracted; known empty → empty;
 * beyond processed / missing → not_processed (or failed if flagged).
 */
export function buildPageStatuses(input: {
  pageCount: number;
  pages?: Array<{ page: number; text?: string }> | null;
  ocrPages?: number[] | null;
  failedPages?: number[] | null;
  /** Pages intentionally confirmed empty (no text, not an error) */
  emptyPages?: number[] | null;
  processedUpTo?: number | null;
  ocrPageLimit?: number | null;
}): PageExtractionStatus[] {
  const pageCount = Math.max(0, Math.floor(input.pageCount));
  const byPage = new Map<number, string>();
  for (const p of input.pages || []) {
    if (typeof p.page === 'number' && p.page > 0) {
      byPage.set(p.page, (p.text || '').trim());
    }
  }
  const ocrSet = new Set(input.ocrPages || []);
  const failedSet = new Set(input.failedPages || []);
  const emptySet = new Set(input.emptyPages || []);
  const limit =
    input.ocrPageLimit != null && input.ocrPageLimit > 0
      ? input.ocrPageLimit
      : pageCount;
  const processedUpTo =
    input.processedUpTo != null && input.processedUpTo > 0
      ? input.processedUpTo
      : Math.min(limit, pageCount);

  const out: PageExtractionStatus[] = [];
  for (let page = 1; page <= pageCount; page++) {
    if (failedSet.has(page)) {
      out.push({ page, status: 'failed', method: ocrSet.has(page) ? 'ocr' : null });
      continue;
    }
    if (byPage.has(page)) {
      const text = byPage.get(page) || '';
      if (!text) {
        out.push({
          page,
          status: 'empty',
          method: ocrSet.has(page) ? 'ocr' : 'pdf_text',
        });
      } else if (ocrSet.has(page)) {
        out.push({ page, status: 'ocr_extracted', method: 'ocr' });
      } else {
        out.push({ page, status: 'extracted', method: 'pdf_text' });
      }
      continue;
    }
    if (emptySet.has(page)) {
      out.push({ page, status: 'empty', method: null });
      continue;
    }
    if (page > processedUpTo || page > limit) {
      out.push({ page, status: 'not_processed', method: null });
      continue;
    }
    out.push({ page, status: 'not_processed', method: null });
  }
  return out;
}

export function documentFullyProcessedFromStatuses(
  pageStatuses: PageExtractionStatus[] | null | undefined,
  pageCount: number
): boolean {
  if (!pageCount || pageCount < 1) return false;
  if (!pageStatuses?.length) return false;
  if (pageStatuses.length < pageCount) return false;
  return pageStatuses.every(
    (p) =>
      p.status === 'extracted' ||
      p.status === 'ocr_extracted' ||
      p.status === 'empty'
  );
}

/**
 * Decide whether the document may be marked complete vs partial.
 * Does not invent success when OCR was off/failed/limited.
 */
export function evaluateDocumentCompleteness(
  input: DocumentCompletenessInput
): DocumentCompletenessResult {
  const pageCount =
    input.pageCount != null && Number.isFinite(input.pageCount)
      ? Math.max(0, Math.floor(input.pageCount))
      : null;

  if (input.invocationComplete === false) {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason: 'resume_pending',
    };
  }

  if (input.mode === 'quick_preview') {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason: 'quick_preview',
    };
  }

  if (input.ocrFailed) {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason: 'ocr_failed',
    };
  }

  if (input.ocrDisabledWithGaps) {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason: 'ocr_disabled_gaps',
    };
  }

  if (
    input.note === 'pdf_scan_ocr_failed' ||
    input.note === 'ocr_failed' ||
    input.note === 'pdf_scan_ocr_disabled' ||
    input.note === 'ocr_disabled'
  ) {
    // May still have digital text pages — only partial if gaps remain
    if (input.allPagesDigitalText && pageCount && pageCount > 0) {
      return {
        documentFullyProcessed: true,
        extractionStatus: 'ok',
        isPartial: false,
        reason: 'complete',
      };
    }
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason:
        input.note === 'pdf_scan_ocr_failed' || input.note === 'ocr_failed'
          ? 'ocr_failed'
          : 'ocr_disabled_gaps',
    };
  }

  if (input.pageStatuses?.length && pageCount) {
    const full = documentFullyProcessedFromStatuses(
      input.pageStatuses,
      pageCount
    );
    if (full) {
      return {
        documentFullyProcessed: true,
        extractionStatus: 'ok',
        isPartial: false,
        reason: 'complete',
      };
    }
    const anyFailed = input.pageStatuses.some((p) => p.status === 'failed');
    const anyMissing = input.pageStatuses.some(
      (p) => p.status === 'not_processed'
    );
    return {
      documentFullyProcessed: false,
      extractionStatus: anyFailed && !input.pageStatuses.some(
        (p) => p.status === 'extracted' || p.status === 'ocr_extracted'
      )
        ? 'failed'
        : 'partial',
      isPartial: true,
      reason: anyMissing
        ? input.truncatedByPages
          ? 'truncated_by_limit'
          : 'resume_pending'
        : anyFailed
          ? 'ocr_failed'
          : 'truncated_by_limit',
    };
  }

  if (input.truncatedByPages) {
    // Digital text beyond OCR limit can still be fully processed
    if (input.allPagesDigitalText) {
      return {
        documentFullyProcessed: true,
        extractionStatus: 'ok',
        isPartial: false,
        reason: 'complete',
      };
    }
    return {
      documentFullyProcessed: false,
      extractionStatus: 'partial',
      isPartial: true,
      reason: 'truncated_by_limit',
    };
  }

  if (pageCount == null || pageCount < 1) {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'no_text',
      isPartial: true,
      reason: 'no_pages',
    };
  }

  if (input.allPagesDigitalText) {
    return {
      documentFullyProcessed: true,
      extractionStatus: 'ok',
      isPartial: false,
      reason: 'complete',
    };
  }

  const processed = input.pagesProcessed ?? 0;
  if (processed >= pageCount) {
    return {
      documentFullyProcessed: true,
      extractionStatus: 'ok',
      isPartial: false,
      reason: 'complete',
    };
  }

  if (processed === 0) {
    return {
      documentFullyProcessed: false,
      extractionStatus: 'no_text',
      isPartial: true,
      reason: 'empty',
    };
  }

  return {
    documentFullyProcessed: false,
    extractionStatus: 'partial',
    isPartial: true,
    reason: 'truncated_by_limit',
  };
}

/** Map extract engine method → evidence extractionMethod. */
export function mapExtractMethodToEvidenceMethod(
  method: string | null | undefined
): 'pdf_text' | 'ocr' | 'hybrid' {
  if (!method) return 'pdf_text';
  if (method === 'pdf_scan_ocr' || method === 'ocr') return 'ocr';
  if (method === 'hybrid') return 'hybrid';
  if (method === 'pdf') return 'pdf_text';
  return 'pdf_text';
}

/**
 * Infer hybrid when both digital text and OCR pages contributed.
 */
export function resolveEvidenceExtractionMethod(input: {
  engineMethod?: string | null;
  pageStatuses?: PageExtractionStatus[] | null;
}): 'pdf_text' | 'ocr' | 'hybrid' {
  const statuses = input.pageStatuses || [];
  const hasDigital = statuses.some((p) => p.status === 'extracted');
  const hasOcr = statuses.some((p) => p.status === 'ocr_extracted');
  if (hasDigital && hasOcr) return 'hybrid';
  if (hasOcr) return 'ocr';
  if (hasDigital) return 'pdf_text';
  return mapExtractMethodToEvidenceMethod(input.engineMethod);
}
