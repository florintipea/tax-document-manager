/**
 * Centralized PDF / OCR resource limits (Render Starter RAM-safe).
 * Upload size and OCR PDF size stay aligned by default.
 */

import { uploadLimits } from '@/lib/utils/upload-limits';

/** Absolute page safety cap (not OCR process limit). */
export const PDF_HARD_PAGE_CAP = 200;

/** Max pages to OCR/process — limit ≠ document length. */
export const PDF_SCAN_OCR_MAX_PAGES = Math.min(
  PDF_HARD_PAGE_CAP,
  Math.max(1, Number(process.env.PDF_SCAN_OCR_MAX_PAGES || 12))
);

/** Pages per background job — default 1; hard-cap 2 on Starter. */
export const OCR_PAGES_PER_CHUNK = Math.min(
  2,
  Math.max(1, Number(process.env.OCR_PAGES_PER_CHUNK || 1))
);

/** Max bytes for a single image OCR buffer. */
export const OCR_MAX_BYTES = Number(
  process.env.OCR_MAX_BYTES || 2.5 * 1024 * 1024
);

/**
 * Max PDF bytes for scan OCR — default = upload max so uploaded files
 * are not silently skipped.
 */
export const PDF_SCAN_OCR_MAX_PDF_BYTES = Number(
  process.env.PDF_SCAN_OCR_MAX_PDF_BYTES || uploadLimits.maxFileSize
);

/** Raster scale (~DPI proxy). Lower = less RAM. */
export const PDF_SCAN_OCR_SCALE = Number(
  process.env.PDF_SCAN_OCR_SCALE || 1.0
);

/**
 * Max width×height pixels for OCR input after preprocess (RAM guard).
 * Default ~4MP — enough for A4 scan, safe on ~512MB.
 */
export const OCR_MAX_PIXELS = Number(
  process.env.OCR_MAX_PIXELS || 4_000_000
);

/** Max edge length (px) after preprocess downscale. */
export const OCR_MAX_EDGE = Number(process.env.OCR_MAX_EDGE || 2400);

/** Max concurrent tesseract language packs (RAM). */
export const OCR_MAX_LANGS = Math.min(
  2,
  Math.max(1, Number(process.env.OCR_MAX_LANGS || 2))
);

export function resolveOcrProcessLimit(truePageCount: number): number {
  const n = Number.isFinite(truePageCount) ? Math.floor(truePageCount) : 0;
  return Math.min(Math.max(0, n), PDF_SCAN_OCR_MAX_PAGES, PDF_HARD_PAGE_CAP);
}

export const pdfOcrLimits = {
  hardPageCap: PDF_HARD_PAGE_CAP,
  ocrMaxPages: PDF_SCAN_OCR_MAX_PAGES,
  pagesPerChunk: OCR_PAGES_PER_CHUNK,
  ocrMaxBytes: OCR_MAX_BYTES,
  pdfMaxBytes: PDF_SCAN_OCR_MAX_PDF_BYTES,
  uploadMaxBytes: uploadLimits.maxFileSize,
  rasterScale: PDF_SCAN_OCR_SCALE,
  maxPixels: OCR_MAX_PIXELS,
  maxEdge: OCR_MAX_EDGE,
  maxLangs: OCR_MAX_LANGS,
} as const;
