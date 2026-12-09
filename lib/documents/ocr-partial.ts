/**
 * Durable OCR cursor persisted on Document.extractedData.
 * Lets Render finish multi-page scans across multiple short job invocations.
 */

import type { PdfPageText } from '@/lib/utils/pdf';

export type OcrPartialStage = 'jpeg' | 'raster' | 'done';

export type OcrPartialState = {
  version: 1;
  stage: OcrPartialStage;
  /**
   * True total pages in the PDF (never the OCR max env).
   * Progress UI: "Seite X von pageCount".
   */
  pageCount: number;
  /**
   * Max pages we will OCR this document (min(pageCount, PDF_SCAN_OCR_MAX_PAGES)).
   * Limit ≠ length — a 30-page PDF keeps pageCount=30 with ocrPageLimit=12.
   */
  ocrPageLimit?: number;
  /** Next 1-based page index to process in the current stage */
  nextPage: number;
  pages: PdfPageText[];
  foundAmounts: boolean;
  /** Embedded JPEG count when used as optimization (must not inflate pageCount) */
  jpegCount?: number;
  /** JPEG pass finished but was weak → raster from page 1 */
  jpegFallback?: boolean;
  /** Kept when switching jpeg → raster so we can restore if raster is worse */
  jpegPagesBackup?: PdfPageText[];
  /** Processing mode persisted across chunks */
  mode?: 'quick_preview' | 'full_document_intelligence';
};

export function readOcrPartial(extractedData: unknown): OcrPartialState | null {
  if (!extractedData) return null;
  try {
    // Prefer decrypting v2 protected store (ocrPartial page text is encrypted)
    let obj: Record<string, unknown>;
    try {
      // Lazy require to avoid circular init issues in tests
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { revealExtractedData } = require('@/lib/documents/extracted-data-store') as {
        revealExtractedData: (raw: unknown) => Record<string, unknown>;
      };
      obj = revealExtractedData(extractedData);
    } catch {
      const root =
        typeof extractedData === 'string'
          ? JSON.parse(extractedData)
          : extractedData;
      if (!root || typeof root !== 'object' || Array.isArray(root)) return null;
      obj = root as Record<string, unknown>;
    }
    const meta =
      obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
        ? (obj.meta as Record<string, unknown>)
        : null;
    const raw = obj.ocrPartial ?? meta?.ocrPartial;
    // meta may only have { present: true } — real cursor is in protected
    if (
      raw &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      (raw as { present?: boolean }).present === true &&
      !('version' in (raw as object))
    ) {
      return null;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const p = raw as Record<string, unknown>;
    if (p.version !== 1) return null;
    if (p.stage !== 'jpeg' && p.stage !== 'raster' && p.stage !== 'done') {
      return null;
    }
    const pages = Array.isArray(p.pages)
      ? (p.pages as unknown[])
          .map((row) => {
            if (!row || typeof row !== 'object') return null;
            const r = row as Record<string, unknown>;
            if (typeof r.page !== 'number' || typeof r.text !== 'string') {
              return null;
            }
            return { page: r.page, text: r.text };
          })
          .filter((x): x is PdfPageText => Boolean(x))
      : [];
    const jpegBackup = Array.isArray(p.jpegPagesBackup)
      ? (p.jpegPagesBackup as unknown[])
          .map((row) => {
            if (!row || typeof row !== 'object') return null;
            const r = row as Record<string, unknown>;
            if (typeof r.page !== 'number' || typeof r.text !== 'string') {
              return null;
            }
            return { page: r.page, text: r.text };
          })
          .filter((x): x is PdfPageText => Boolean(x))
      : undefined;
    const pageCount =
      typeof p.pageCount === 'number' && p.pageCount > 0
        ? Math.floor(p.pageCount)
        : Math.max(pages.length, 1);
    const ocrPageLimit =
      typeof p.ocrPageLimit === 'number' && p.ocrPageLimit > 0
        ? Math.floor(p.ocrPageLimit)
        : undefined;
    return {
      version: 1,
      stage: p.stage,
      pageCount,
      ocrPageLimit,
      nextPage:
        typeof p.nextPage === 'number' && p.nextPage >= 1
          ? Math.floor(p.nextPage)
          : 1,
      pages,
      foundAmounts: p.foundAmounts === true,
      jpegCount: typeof p.jpegCount === 'number' ? p.jpegCount : undefined,
      jpegFallback: p.jpegFallback === true,
      jpegPagesBackup: jpegBackup,
      mode:
        p.mode === 'quick_preview' || p.mode === 'full_document_intelligence'
          ? p.mode
          : undefined,
    };
  } catch {
    return null;
  }
}

export function ocrPartialMessageDe(partial: OcrPartialState): string {
  const limit = Math.max(
    1,
    partial.ocrPageLimit && partial.ocrPageLimit > 0
      ? partial.ocrPageLimit
      : partial.pageCount
  );
  const done = Math.max(0, Math.min(partial.nextPage - 1, limit));
  const total = Math.max(partial.pageCount, 1);
  if (partial.stage === 'done') {
    if (total > limit) {
      return `OCR fertig: ${limit} von ${total} Seite(n) (Sicherheitslimit)`;
    }
    return `OCR fertig: ${total} Seite(n)`;
  }
  return `OCR: Seite ${Math.min(done + 1, total)} von ${total}…`;
}

export function compactOcrPartialForStore(
  partial: OcrPartialState
): OcrPartialState {
  return {
    ...partial,
    pages: partial.pages.map((p) => ({
      page: p.page,
      text: p.text.slice(0, 14_000),
    })),
    jpegPagesBackup: partial.jpegPagesBackup?.map((p) => ({
      page: p.page,
      text: p.text.slice(0, 8_000),
    })),
  };
}
