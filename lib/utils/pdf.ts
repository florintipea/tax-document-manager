import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PDFParse } from 'pdf-parse';

let workerConfigured = false;

/**
 * Default: all pages up to this hard safety cap (Starter RAM).
 * Override with PDF_EXTRACT_MAX_PAGES. Set 0 to mean "use hard cap only".
 */
const DEFAULT_MAX_PAGES = Number(process.env.PDF_EXTRACT_MAX_PAGES || 200);
/** Hard cap on concatenated extract string. */
const DEFAULT_MAX_CHARS = Number(process.env.PDF_EXTRACT_MAX_CHARS || 250_000);
/** Absolute safety cap (Starter RAM). Never treat OCR process limits as pageCount. */
export const HARD_PAGE_CAP = 200;

/**
 * Max pages to OCR/process in one document pipeline (limit ≠ length).
 * A 30-page PDF still has pageCount=30; we process up to this many.
 */
export const PDF_SCAN_OCR_MAX_PAGES = Math.min(
  HARD_PAGE_CAP,
  Math.max(1, Number(process.env.PDF_SCAN_OCR_MAX_PAGES || 12))
);

/** True page count capped only by hard safety — never by OCR max. */
export function resolveOcrProcessLimit(truePageCount: number): number {
  const n = Number.isFinite(truePageCount) ? Math.floor(truePageCount) : 0;
  return Math.min(Math.max(0, n), PDF_SCAN_OCR_MAX_PAGES, HARD_PAGE_CAP);
}

function ensurePdfWorker() {
  if (workerConfigured) return;

  const workerPath = join(
    process.cwd(),
    'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'
  );

  PDFParse.setWorker(pathToFileURL(workerPath).href);
  workerConfigured = true;
}

export type ExtractPdfTextOptions = {
  /** Max pages to parse (1..N). Omit / high value = all pages up to hard cap. */
  maxPages?: number;
  /** Truncate concatenated string to this many characters. */
  maxChars?: number;
  /** Unlock password — never log or persist. */
  password?: string;
};

export type PdfPageText = {
  page: number;
  text: string;
};

export type PdfTextExtraction = {
  text: string;
  pages: PdfPageText[];
  pageCount: number;
  pagesProcessed: number;
  truncatedByPages: boolean;
  truncatedByChars: boolean;
};

function resolveMaxPages(options: ExtractPdfTextOptions): number {
  const raw =
    Number.isFinite(options.maxPages) && (options.maxPages as number) > 0
      ? (options.maxPages as number)
      : Number.isFinite(DEFAULT_MAX_PAGES) && DEFAULT_MAX_PAGES > 0
        ? DEFAULT_MAX_PAGES
        : HARD_PAGE_CAP;
  return Math.min(Math.max(1, raw), HARD_PAGE_CAP);
}

function resolveMaxChars(options: ExtractPdfTextOptions): number {
  return Number.isFinite(options.maxChars) && (options.maxChars as number) > 0
    ? (options.maxChars as number)
    : Number.isFinite(DEFAULT_MAX_CHARS) && DEFAULT_MAX_CHARS > 0
      ? DEFAULT_MAX_CHARS
      : 250_000;
}

/**
 * Lightweight true page count via getInfo() — does not use OCR max as length.
 */
export async function getPdfPageCount(
  buffer: Buffer,
  password?: string
): Promise<number> {
  ensurePdfWorker();
  const parser = new PDFParse({
    data: buffer,
    ...(password ? { password } : {}),
  });
  try {
    const info = await parser.getInfo();
    const total =
      typeof info.total === 'number' && info.total > 0 ? info.total : 0;
    return Math.min(Math.max(0, total), HARD_PAGE_CAP);
  } finally {
    await parser.destroy();
  }
}

/**
 * Fast trailer hint for /Encrypt — never logs or stores passwords.
 * Prefer probePdfEncryption() when opening the document.
 */
export function isPdfPasswordProtectedHint(buffer: Buffer): boolean {
  const start = Math.max(0, buffer.length - 16_384);
  const tail = buffer.subarray(start).toString('latin1');
  return /\/Encrypt\s+\d+\s+\d+\s+R/.test(tail);
}

export type PdfEncryptionProbe = 'ok' | 'password' | 'error';

/**
 * Probe whether the PDF needs a user password. Never accepts/logs the password here.
 */
export async function probePdfEncryption(
  buffer: Buffer
): Promise<PdfEncryptionProbe> {
  if (isPdfPasswordProtectedHint(buffer)) {
    // Confirm by attempting open without password
  }
  ensurePdfWorker();
  const parser = new PDFParse({ data: buffer });
  try {
    await parser.getInfo();
    return 'ok';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/password|encrypted|PasswordException/i.test(msg)) {
      return 'password';
    }
    // Trailer hint + open failure → treat as password-protected
    if (isPdfPasswordProtectedHint(buffer)) return 'password';
    return 'error';
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

/**
 * Extract plain text from **all** PDF pages (up to safety cap), page-wise.
 * Prefer this for Bescheid / multi-page field extraction.
 * `pageCount` is always the true document length (capped by HARD_PAGE_CAP only).
 */
export async function extractPdfTextDetailed(
  buffer: Buffer,
  options: ExtractPdfTextOptions = {}
): Promise<PdfTextExtraction> {
  ensurePdfWorker();

  const maxPages = resolveMaxPages(options);
  const maxChars = resolveMaxChars(options);
  const parser = new PDFParse({
    data: buffer,
    ...(options.password ? { password: options.password } : {}),
  });

  try {
    // Omit `first` when we want every page: pdf-parse parses all when first/last/partial unset.
    // We still pass first=maxPages as a RAM safety net for huge PDFs.
    const result = await parser.getText({
      first: maxPages,
      pageJoiner: '\n--- Seite page_number / total_number ---\n',
    });

    const pages: PdfPageText[] = (result.pages || []).map((p) => ({
      page: p.num,
      text: (p.text || '').trim(),
    }));

    const pageCount = Math.min(
      typeof result.total === 'number' && result.total > 0
        ? result.total
        : pages.length,
      HARD_PAGE_CAP
    );

    let text = pages.map((p) => p.text).filter(Boolean).join('\n\n');
    if (!text.trim()) {
      text = (result.text || '').trim();
    }

    const truncatedByChars = text.length > maxChars;
    if (truncatedByChars) {
      text = text.slice(0, maxChars);
    }

    return {
      text,
      pages,
      pageCount,
      pagesProcessed: pages.length,
      truncatedByPages: pageCount > pages.length,
      truncatedByChars,
    };
  } finally {
    await parser.destroy();
  }
}

/**
 * Extract plain text from a PDF buffer (all pages up to safety cap).
 */
export async function extractPdfText(
  buffer: Buffer,
  options: ExtractPdfTextOptions = {}
): Promise<string> {
  const detailed = await extractPdfTextDetailed(buffer, options);
  return detailed.text;
}

export type PdfPageRaster = {
  page: number;
  /** PNG/JPEG buffer suitable for tesseract.js */
  image: Buffer;
};

/**
 * Rasterize PDF pages for OCR when there is no text layer and no embedded JPEGs.
 * Low scale + page cap — intended for Bescheid scans on constrained hosts.
 * Pass `pages` (1-based) to rasterize only a chunk (durable multi-invocation OCR).
 */
export async function rasterizePdfPagesForOcr(
  buffer: Buffer,
  options: {
    maxPages?: number;
    scale?: number;
    pages?: number[];
    password?: string;
  } = {}
): Promise<{ pages: PdfPageRaster[]; pageCount: number }> {
  ensurePdfWorker();
  const maxPages = Math.min(
    Math.max(1, options.maxPages ?? PDF_SCAN_OCR_MAX_PAGES),
    HARD_PAGE_CAP
  );
  const scale = options.scale ?? 1.0;
  const parser = new PDFParse({
    data: buffer,
    ...(options.password ? { password: options.password } : {}),
  });
  try {
    const pageList = (options.pages || [])
      .filter((n) => Number.isFinite(n) && n >= 1)
      .map((n) => Math.floor(n))
      .filter((n, i, arr) => arr.indexOf(n) === i)
      .slice(0, maxPages);
    const shot = await parser.getScreenshot({
      ...(pageList.length
        ? { partial: pageList }
        : { first: maxPages }),
      scale,
      imageBuffer: true,
      imageDataUrl: false,
    });
    const pages: PdfPageRaster[] = [];
    for (const p of shot.pages || []) {
      const raw = p.data;
      if (!raw || (raw as Uint8Array).length < 1000) continue;
      pages.push({
        page: p.pageNumber,
        image: Buffer.from(raw),
      });
    }
    return {
      pages,
      pageCount: typeof shot.total === 'number' ? shot.total : pages.length,
    };
  } finally {
    await parser.destroy();
  }
}
