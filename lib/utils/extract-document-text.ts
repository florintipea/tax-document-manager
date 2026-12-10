/**
 * Pragmatic text extraction for uploads: PDF, images (optional OCR), DOCX.
 * Scanned PDFs without text layer → empty text + clear note (no heavy PDF-OCR on Starter).
 */

import { inflateRawSync } from 'zlib';
import {
  extractPdfTextDetailed,
  getPdfPageCount,
  HARD_PAGE_CAP,
  PDF_SCAN_OCR_MAX_PAGES,
  probePdfEncryption,
  rasterizePdfPagesForOcr,
  resolveOcrProcessLimit,
  type PdfPageText,
} from '@/lib/utils/pdf';
import {
  isNearlyBlankImage,
  preprocessImageForOcr,
} from '@/lib/utils/ocr-preprocess';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  isWeakPdfPageText,
  isWeakPdfTextLayer,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';
import {
  compactOcrPartialForStore,
  type OcrPartialState,
} from '@/lib/documents/ocr-partial';
import {
  OCR_MAX_BYTES,
  OCR_MAX_LANGS,
  OCR_PAGES_PER_CHUNK,
  PDF_SCAN_OCR_MAX_PDF_BYTES,
  PDF_SCAN_OCR_SCALE,
  pdfOcrLimits,
} from '@/lib/utils/pdf-ocr-limits';

export {
  PDF_SCAN_OCR_MAX_PAGES,
  resolveOcrProcessLimit,
  OCR_PAGES_PER_CHUNK,
  pdfOcrLimits,
};

/** Meaningful text threshold — whitespace-only / tiny extracts count as scan. */
export const MIN_PDF_TEXT_CHARS = 40;

export function isNearEmptyPdfText(text: string | null | undefined): boolean {
  const compact = (text || '').replace(/\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  return compact.length < MIN_PDF_TEXT_CHARS;
}

export { isWeakPdfPageText, isWeakPdfTextLayer, normalizeOcrBescheidText };

export type ExtractMethod =
  | 'pdf'
  | 'ocr'
  | 'pdf_scan_ocr'
  | 'docx'
  | 'doc_unsupported'
  | 'none';

export type ExtractionNote =
  | 'ok'
  | 'pdf_no_text_or_scan'
  | 'pdf_scan_ocr_disabled'
  | 'pdf_scan_ocr_failed'
  | 'pdf_scan_ocr_skipped'
  | 'pdf_password_protected'
  | 'pdf_corrupt'
  | 'ocr_disabled'
  | 'ocr_failed'
  | 'ocr_skipped_large'
  | 'docx_failed'
  | 'doc_legacy_unsupported'
  | 'unsupported_type';

/** Quick may stop early (incomplete); Full continues within OCR page limit. */
export type DocumentIntelligenceMode =
  | 'quick_preview'
  | 'full_document_intelligence';

export interface ExtractDocumentTextResult {
  text: string;
  method: ExtractMethod;
  /** True total pages in PDF (never OCR max env as length) */
  pageCount?: number;
  /** Pages actually processed (text and/or OCR) within limit */
  pagesProcessed?: number;
  /** Max pages OCR was allowed to touch (limit ≠ length) */
  ocrPageLimit?: number;
  /** Per-page text for merge / AI chunking (original page numbers) */
  pages?: PdfPageText[];
  truncatedByPages?: boolean;
  truncatedByChars?: boolean;
  /** Machine-readable note for UI / suggestions */
  note?: ExtractionNote;
  /**
   * When pagesPerChunk is set: false means more pages remain — persist ocrPartial
   * and schedule another job invocation. Never true when mid-chunk incomplete.
   */
  complete?: boolean;
  /**
   * Quick Preview early-stop, OCR safety-cap truncation, or mid-chunk resume.
   * Full Document Intelligence only sets this when truncated by OCR max / resume.
   */
  isPartial?: boolean;
  /** Durable cursor for multi-invocation OCR */
  ocrPartial?: OcrPartialState;
  /** Mode that produced this result */
  mode?: DocumentIntelligenceMode;
}

/** Optional progress for long multi-page scan OCR (Bescheid). */
export type ExtractProgress = {
  phase: 'jpeg_ocr' | 'raster_ocr' | 'text_merge' | 'done';
  page?: number;
  /** True document page count for UI */
  pageCount?: number;
};

export type ExtractDocumentTextOptions = {
  onProgress?: (progress: ExtractProgress) => void | Promise<void>;
  /** Resume durable OCR from last saved cursor */
  resume?: OcrPartialState | null;
  /**
   * Max pages to OCR in this invocation (1–2 recommended on Render).
   * Omit / 0 = process all pages in one go (legacy).
   */
  pagesPerChunk?: number;
  /**
   * Quick Preview may early-stop; Full Document Intelligence (default for
   * final processing) does not abort on tax amounts / legal pages.
   */
  mode?: DocumentIntelligenceMode;
  /** UI / account language (deu/eng/…) — not the same as tax country */
  language?: string;
  /** Document / profile country hint for OCR langs — not DE tax rules */
  country?: string;
  /** Explicit tesseract lang string e.g. "deu+eng+fra" */
  ocrLanguages?: string;
  /**
   * Password for encrypted PDFs. Never logged or persisted — caller must
   * collect interactively and discard after the request.
   */
  pdfPassword?: string;
};

/** Formats TaxDoc tries to read (Hilfsmittel — not every exotic scan). */
export const SUPPORTED_UPLOAD_FORMATS_DE =
  'PDF (Text + Scan/OCR aller Seiten), JPG/JPEG, PNG, WEBP, DOCX. Altes .DOC: bitte als DOCX/PDF speichern.';

const IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/jpg',
]);

/**
 * OCR (tesseract.js WASM — no system tesseract / poppler packages).
 * Default ON so scanned Bescheide / Handy-Fotos work on beta.
 * Set OCR_ENABLED=false to disable (RAM).
 */
export function isOcrEnabled(): boolean {
  const flag = process.env.OCR_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return true;
}

/**
 * PDF-scan OCR (embedded JPEG + page raster fallback).
 * Default ON (follows OCR_ENABLED). Set PDF_SCAN_OCR_ENABLED=false to disable.
 */
export function isPdfScanOcrEnabled(): boolean {
  const flag = process.env.PDF_SCAN_OCR_ENABLED?.trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return isOcrEnabled();
}

/** Supported tesseract packs we ship / expect on Render. */
export const OCR_LANG_PACKS = [
  'deu',
  'eng',
  'fra',
  'ita',
  'spa',
  'ron',
  'nld',
] as const;

const COUNTRY_OCR_LANG: Record<string, string> = {
  DE: 'deu',
  AT: 'deu',
  CH: 'deu',
  LI: 'deu',
  FR: 'fra',
  BE: 'fra',
  LU: 'fra',
  IT: 'ita',
  ES: 'spa',
  MX: 'spa',
  AR: 'spa',
  RO: 'ron',
  MD: 'ron',
  NL: 'nld',
  US: 'eng',
  GB: 'eng',
  UK: 'eng',
  IE: 'eng',
  AU: 'eng',
  CA: 'eng',
};

/**
 * Build tesseract lang string from UI language + document country.
 * Language ≠ tax country — never maps country to DE tax rules.
 * RAM: at most OCR_MAX_LANGS (1–2) packs loaded at once.
 */
export function resolveOcrLanguages(opts?: {
  language?: string;
  country?: string;
  ocrLanguages?: string;
}): string {
  const maxLangs = OCR_MAX_LANGS;
  if (opts?.ocrLanguages?.trim()) {
    return (
      opts.ocrLanguages
        .split(/[+,\s]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => (OCR_LANG_PACKS as readonly string[]).includes(s))
        .slice(0, maxLangs)
        .join('+') || 'deu+eng'
    );
  }
  const langs = new Set<string>();
  const ui = (opts?.language || '').trim().toLowerCase();
  if (ui.startsWith('de')) langs.add('deu');
  else if (ui.startsWith('fr')) langs.add('fra');
  else if (ui.startsWith('it')) langs.add('ita');
  else if (ui.startsWith('es')) langs.add('spa');
  else if (ui.startsWith('ro')) langs.add('ron');
  else if (ui.startsWith('nl')) langs.add('nld');
  else if (ui.startsWith('en')) langs.add('eng');
  else langs.add('deu'); // default UI fallback for TaxDoc DE product

  const cc = (opts?.country || '').trim().toUpperCase();
  const fromCountry = COUNTRY_OCR_LANG[cc];
  if (fromCountry) langs.add(fromCountry);
  // Always allow eng as 2nd pack when room (latin fallback) — never 3+
  if (langs.size < maxLangs) langs.add('eng');

  const ordered = ['deu', 'eng', 'fra', 'ita', 'spa', 'ron', 'nld'].filter((l) =>
    langs.has(l)
  );
  return ordered.slice(0, maxLangs).join('+') || 'deu+eng';
}

/** Zip-bomb guards for DOCX (central-directory declared sizes). */
export const DOCX_MAX_ENTRIES = Number(process.env.DOCX_MAX_ENTRIES || 200);
export const DOCX_MAX_UNCOMPRESSED_BYTES = Number(
  process.env.DOCX_MAX_UNCOMPRESSED_BYTES || 25 * 1024 * 1024
);
export const DOCX_MAX_SINGLE_ENTRY_BYTES = Number(
  process.env.DOCX_MAX_SINGLE_ENTRY_BYTES || 8 * 1024 * 1024
);

/**
 * Minimal DOCX → plain text via word/document.xml (no mammoth dependency).
 * Rejects zip bombs via entry count + declared uncompressed sizes.
 */
export function extractDocxText(buffer: Buffer): string {
  const entries = listZipEntries(buffer);
  if (entries.length > DOCX_MAX_ENTRIES) {
    throw new Error(
      `DOCX zip-bomb: too many entries (${entries.length} > ${DOCX_MAX_ENTRIES})`
    );
  }
  let totalUncompressed = 0;
  for (const entry of entries) {
    if (entry.uncompressedSize > DOCX_MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(
        `DOCX zip-bomb: entry too large (${entry.name}, ${entry.uncompressedSize} bytes)`
      );
    }
    totalUncompressed += entry.uncompressedSize;
    if (totalUncompressed > DOCX_MAX_UNCOMPRESSED_BYTES) {
      throw new Error(
        `DOCX zip-bomb: total uncompressed size exceeds ${DOCX_MAX_UNCOMPRESSED_BYTES}`
      );
    }
  }

  const docEntry = entries.find((e) => e.name === 'word/document.xml');
  if (!docEntry) {
    throw new Error('DOCX missing word/document.xml');
  }
  const xmlBuf = readZipEntry(buffer, docEntry);
  if (xmlBuf.length > DOCX_MAX_SINGLE_ENTRY_BYTES) {
    throw new Error('DOCX inflated entry exceeds size limit');
  }
  const xml = xmlBuf.toString('utf8');
  // Keep paragraph breaks; strip tags.
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(withBreaks).replace(/\n{3,}/g, '\n\n').trim();
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

type ZipEntry = {
  name: string;
  compression: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
};

function listZipEntries(buffer: Buffer): ZipEntry[] {
  // Find End of Central Directory
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid ZIP/DOCX');

  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  let offset = centralOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const compression = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    entries.push({
      name,
      compression,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntry(buffer: Buffer, entry: ZipEntry): Buffer {
  const local = entry.localHeaderOffset;
  if (buffer.readUInt32LE(local) !== 0x04034b50) {
    throw new Error('Corrupt ZIP local header');
  }
  const nameLen = buffer.readUInt16LE(local + 26);
  const extraLen = buffer.readUInt16LE(local + 28);
  const dataStart = local + 30 + nameLen + extraLen;
  const compressed = buffer.subarray(dataStart, dataStart + entry.compressedSize);
  if (entry.compression === 0) {
    if (compressed.length > DOCX_MAX_SINGLE_ENTRY_BYTES) {
      throw new Error('DOCX store entry exceeds size limit');
    }
    return Buffer.from(compressed);
  }
  if (entry.compression === 8) {
    const inflated = inflateRawSync(compressed, {
      // Hard cap inflate output (zip-bomb)
      maxOutputLength: Math.min(
        entry.uncompressedSize || DOCX_MAX_SINGLE_ENTRY_BYTES,
        DOCX_MAX_SINGLE_ENTRY_BYTES
      ),
    });
    if (inflated.length > DOCX_MAX_SINGLE_ENTRY_BYTES) {
      throw new Error('DOCX inflated entry exceeds size limit');
    }
    return inflated;
  }
  throw new Error(`Unsupported ZIP compression ${entry.compression}`);
}

type OcrRecognize = (buffer: Buffer) => Promise<string>;

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) || []).length;
}

function isNearlyBlankOcrText(text: string): boolean {
  return letterCount(text) < 18;
}

/** Per-page text quality for mixed text/OCR merge. Empty ≠ error. */
export function pageTextQuality(
  text: string | null | undefined
): 'good' | 'weak' | 'empty' {
  const t = (text || '').trim();
  if (!t) return 'empty';
  const compact = t.replace(/\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  if (compact.length < 8) {
    // Symbol soup with almost no letters/digits → weak (needs OCR), not empty error
    if (t.replace(/\s+/g, '').length >= 8) return 'weak';
    return 'empty';
  }
  if (isWeakPdfPageText(t) || isNearlyBlankOcrText(t)) return 'weak';
  return 'good';
}

function resolveMode(
  options?: ExtractDocumentTextOptions,
  resume?: OcrPartialState | null
): DocumentIntelligenceMode {
  if (resume?.mode) return resume.mode;
  return options?.mode || 'full_document_intelligence';
}

/**
 * One tesseract worker for the whole PDF — preprocess each page first.
 * Soft-fails when tesseract.js / WASM deps are missing on the host.
 */
async function withOcrWorker<T>(
  fn: (recognize: OcrRecognize) => Promise<T>,
  langs = 'deu+eng'
): Promise<T> {
  let createWorker: typeof import('tesseract.js').createWorker;
  try {
    ({ createWorker } = await import('tesseract.js'));
  } catch (err) {
    console.warn('[extract-document-text] tesseract.js unavailable:', err);
    throw new Error('OCR_DEPS_MISSING');
  }
  let worker: Awaited<ReturnType<typeof createWorker>>;
  const langList = langs || 'deu+eng';
  try {
    worker = await createWorker(langList, 1, {
      cachePath: process.env.TESS_CACHE_PATH || undefined,
    });
  } catch (err) {
    // Fallback: single pack then deu+eng (respect max 2 langs)
    const fallback =
      OCR_MAX_LANGS <= 1 ? 'deu' : langList === 'deu' ? 'eng' : 'deu+eng';
    if (langList !== fallback) {
      console.warn(
        '[extract-document-text] OCR langs unavailable, fallback:',
        fallback,
        err
      );
      try {
        worker = await createWorker(fallback, 1, {
          cachePath: process.env.TESS_CACHE_PATH || undefined,
        });
      } catch (err2) {
        console.warn('[extract-document-text] tesseract worker failed:', err2);
        throw new Error('OCR_DEPS_MISSING');
      }
    } else {
      console.warn('[extract-document-text] tesseract worker failed:', err);
      throw new Error('OCR_DEPS_MISSING');
    }
  }
  try {
    const recognize: OcrRecognize = async (buffer) => {
      if (await isNearlyBlankImage(buffer)) {
        return '';
      }
      // Preprocess copy only — never overwrite the original upload bytes
      const { buffer: prepared } = await preprocessImageForOcr(buffer);
      const result = await worker.recognize(prepared);
      return normalizeOcrBescheidText((result.data.text || '').trim());
    };
    return await fn(recognize);
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

async function extractImageOcr(
  buffer: Buffer,
  langs?: string
): Promise<string> {
  return withOcrWorker((recognize) => recognize(buffer), langs);
}

function finishOcrResult(
  pages: PdfPageText[],
  truePageCount: number,
  ocrPageLimit: number,
  mode: DocumentIntelligenceMode,
  note: ExtractionNote = 'ok',
  opts?: { quickEarlyStop?: boolean }
): ExtractDocumentTextResult {
  const text = pages.map((p) => p.text).join('\n\n').trim();
  const pageCount = Math.max(truePageCount, 0);
  const truncatedByPages = pageCount > ocrPageLimit;
  const isPartial =
    opts?.quickEarlyStop === true ||
    truncatedByPages ||
    mode === 'quick_preview';
  const partial: OcrPartialState = {
    version: 1,
    stage: 'done',
    pageCount: Math.max(pageCount, 1),
    ocrPageLimit,
    nextPage: ocrPageLimit + 1,
    pages,
    foundAmounts: hasBescheidAmountLabels(text),
    mode,
  };
  if (!text) {
    return {
      text: '',
      method: 'pdf_scan_ocr',
      note: note === 'ok' ? 'pdf_no_text_or_scan' : note,
      pageCount: Math.max(pageCount, 1),
      pagesProcessed: 0,
      ocrPageLimit,
      truncatedByPages,
      complete: true,
      isPartial: truncatedByPages || mode === 'quick_preview',
      mode,
      ocrPartial: { ...partial, pages: [], foundAmounts: false },
    };
  }
  return {
    text,
    method: 'pdf_scan_ocr',
    note,
    pages,
    pageCount: Math.max(pageCount, pages.length),
    pagesProcessed: pages.length,
    ocrPageLimit,
    truncatedByPages: truncatedByPages || pageCount > pages.length,
    complete: true,
    isPartial,
    mode,
    ocrPartial: partial,
  };
}

function incompleteOcrResult(
  partial: OcrPartialState,
  mode: DocumentIntelligenceMode
): ExtractDocumentTextResult {
  const compact = compactOcrPartialForStore({ ...partial, mode });
  const text = compact.pages.map((p) => p.text).join('\n\n').trim();
  return {
    text,
    method: 'pdf_scan_ocr',
    note: 'ok',
    pages: compact.pages,
    pageCount: compact.pageCount,
    pagesProcessed: compact.pages.length,
    ocrPageLimit: compact.ocrPageLimit,
    truncatedByPages: true,
    complete: false,
    isPartial: true,
    mode,
    ocrPartial: compact,
  };
}

/**
 * Best-effort: pull embedded JPEGs (optimization only).
 * Never use JPEG count as document pageCount; skip tiny thumbnails.
 */
export function extractEmbeddedJpegs(
  pdf: Buffer,
  maxCount = PDF_SCAN_OCR_MAX_PAGES
): Buffer[] {
  const SOI = Buffer.from([0xff, 0xd8, 0xff]);
  const EOI = Buffer.from([0xff, 0xd9]);
  const found: Buffer[] = [];
  let searchFrom = 0;
  const cap = Math.max(1, Math.min(maxCount, HARD_PAGE_CAP));
  while (searchFrom < pdf.length - 4 && found.length < cap) {
    const start = pdf.indexOf(SOI, searchFrom);
    if (start < 0) break;
    const end = pdf.indexOf(EOI, start + 3);
    if (end < 0) break;
    const slice = pdf.subarray(start, end + 2);
    // Skip tiny icons/thumbnails; keep page-sized scans
    if (slice.length >= 8_000 && slice.length <= OCR_MAX_BYTES) {
      found.push(Buffer.from(slice));
    }
    searchFrom = end + 2;
  }
  return found;
}

/** @deprecated Prefer extractEmbeddedJpegs for multi-page scans */
export function extractLargestEmbeddedJpeg(pdf: Buffer): Buffer | null {
  const all = extractEmbeddedJpegs(pdf, 16);
  if (!all.length) return null;
  return all.reduce((a, b) => (a.length >= b.length ? a : b));
}

/** Average letters per page — used to decide JPEG OCR was too weak → raster retry. */
function avgLettersPerPage(pages: PdfPageText[]): number {
  if (!pages.length) return 0;
  const letters = pages.reduce(
    (n, p) => n + ((p.text.match(/\p{L}/gu) || []).length),
    0
  );
  return letters / pages.length;
}

function jpegOcrInsufficientForBescheid(pages: PdfPageText[]): boolean {
  if (!pages.length) return true;
  if (avgLettersPerPage(pages) < 80) return true;
  const merged = pages.map((p) => p.text).join('\n\n');
  const legalOnly =
    pages.every((p) => isLegalBoilerplatePageText(p.text)) ||
    (isLegalBoilerplatePageText(merged) && !hasBescheidAmountLabels(merged));
  if (pages.length >= 2 && legalOnly) return true;
  if (pages.length >= 3 && !hasBescheidAmountLabels(merged)) return true;
  return false;
}

/** Quick Preview only: stop after Festsetzung + one more content page. */
function shouldEarlyStopQuick(
  mode: DocumentIntelligenceMode,
  pages: PdfPageText[],
  foundAmounts: boolean
): boolean {
  if (mode !== 'quick_preview' || !foundAmounts || pages.length < 2) {
    return false;
  }
  let pagesAfterAmounts = 0;
  let sawAmount = false;
  for (const pg of pages) {
    if (hasBescheidAmountLabels(pg.text)) sawAmount = true;
    if (sawAmount) pagesAfterAmounts += 1;
  }
  return pagesAfterAmounts >= 2;
}

/**
 * Scan/OCR path: true pageCount first; OCR limit separate; raster = source of truth.
 * Embedded JPEGs are optimization only when count matches page range.
 */
async function tryPdfScanOcr(
  buffer: Buffer,
  options?: ExtractDocumentTextOptions,
  knownPageCount?: number
): Promise<ExtractDocumentTextResult> {
  const mode = resolveMode(options, options?.resume);
  const langs = resolveOcrLanguages(options);

  if (!isPdfScanOcrEnabled()) {
    return {
      text: '',
      method: 'pdf',
      note: 'pdf_scan_ocr_disabled',
      complete: true,
      mode,
      pageCount: knownPageCount,
    };
  }
  if (buffer.length > PDF_SCAN_OCR_MAX_PDF_BYTES) {
    return {
      text: '',
      method: 'pdf',
      note: 'pdf_scan_ocr_skipped',
      complete: true,
      mode,
      pageCount: knownPageCount,
    };
  }

  const report = async (progress: ExtractProgress) => {
    try {
      await options?.onProgress?.(progress);
    } catch {
      /* progress is best-effort */
    }
  };

  const chunkSizeRaw = options?.pagesPerChunk;
  const chunkSize =
    chunkSizeRaw != null && chunkSizeRaw > 0
      ? Math.min(OCR_PAGES_PER_CHUNK, Math.max(1, Math.floor(chunkSizeRaw)))
      : 0;
  let quickEarlyStop = false;

  try {
    // --- True page count BEFORE OCR (never OCR max as length) ---
    let truePageCount = knownPageCount && knownPageCount > 0 ? knownPageCount : 0;
    if (!truePageCount && options?.resume?.pageCount) {
      truePageCount = options.resume.pageCount;
    }
    if (!truePageCount) {
      try {
        truePageCount = await getPdfPageCount(buffer);
      } catch {
        truePageCount = 0;
      }
    }

    const jpegs = extractEmbeddedJpegs(
      buffer,
      Math.max(PDF_SCAN_OCR_MAX_PAGES, truePageCount || PDF_SCAN_OCR_MAX_PAGES)
    );

    // If getInfo failed, fall back to raster.total later — never to OCR max alone
    if (!truePageCount && jpegs.length > 0) {
      // JPEG count is NOT authoritative pageCount; keep provisional until raster
      truePageCount = 0;
    }

    const ocrPageLimitFromResume = options?.resume?.ocrPageLimit;
    let ocrPageLimit =
      ocrPageLimitFromResume && ocrPageLimitFromResume > 0
        ? ocrPageLimitFromResume
        : resolveOcrProcessLimit(
            truePageCount > 0 ? truePageCount : PDF_SCAN_OCR_MAX_PAGES
          );

    // JPEG optimization only when count aligns with known page range (no thumb-as-page)
    const jpegUsable =
      jpegs.length > 0 &&
      truePageCount > 0 &&
      jpegs.length === Math.min(truePageCount, ocrPageLimit);

    const state: OcrPartialState =
      options?.resume && options.resume.stage !== 'done'
        ? {
            ...options.resume,
            pages: [...options.resume.pages],
            jpegPagesBackup: options.resume.jpegPagesBackup
              ? [...options.resume.jpegPagesBackup]
              : undefined,
            pageCount: Math.max(options.resume.pageCount, truePageCount, 1),
            ocrPageLimit:
              options.resume.ocrPageLimit ||
              resolveOcrProcessLimit(
                Math.max(options.resume.pageCount, truePageCount, 1)
              ),
            mode,
          }
        : {
            version: 1,
            stage: jpegUsable ? 'jpeg' : 'raster',
            pageCount: Math.max(truePageCount, 1),
            ocrPageLimit,
            nextPage: 1,
            pages: [],
            foundAmounts: false,
            jpegCount: jpegs.length || undefined,
            mode,
          };

    truePageCount = Math.max(state.pageCount, truePageCount, 1);
    ocrPageLimit =
      state.ocrPageLimit ||
      resolveOcrProcessLimit(truePageCount);
    state.pageCount = truePageCount;
    state.ocrPageLimit = ocrPageLimit;

    let pagesThisRun = 0;
    const budget = chunkSize > 0 ? chunkSize : Number.POSITIVE_INFINITY;

    await report({
      phase: state.stage === 'jpeg' ? 'jpeg_ocr' : 'raster_ocr',
      page: Math.max(1, state.nextPage),
      pageCount: truePageCount,
    });

    await withOcrWorker(async (recognize) => {
      // --- Optional JPEG optimization (must match page range) ---
      while (state.stage === 'jpeg' && pagesThisRun < budget) {
        const jpegCount = jpegs.length;
        state.jpegCount = jpegCount;
        if (state.nextPage > Math.min(jpegCount, ocrPageLimit)) {
          if (jpegOcrInsufficientForBescheid(state.pages)) {
            state.jpegPagesBackup = [...state.pages];
            state.jpegFallback = true;
            state.stage = 'raster';
            state.nextPage = 1;
            state.pages = [];
            state.foundAmounts = false;
          } else {
            state.stage = 'done';
          }
          break;
        }

        const idx = state.nextPage - 1;
        await report({
          phase: 'jpeg_ocr',
          page: state.nextPage,
          pageCount: truePageCount,
        });
        const pageText = await recognize(jpegs[idx]);
        const trimmed = pageText.trim();
        pagesThisRun += 1;
        state.nextPage += 1;

        // Empty page ≠ error — keep going
        if (!trimmed || isNearlyBlankOcrText(trimmed)) continue;

        if (
          mode === 'quick_preview' &&
          state.foundAmounts &&
          isLegalBoilerplatePageText(trimmed)
        ) {
          continue;
        }

        state.pages.push({ page: idx + 1, text: trimmed, method: 'ocr' });
        if (hasBescheidAmountLabels(trimmed)) state.foundAmounts = true;
        if (shouldEarlyStopQuick(mode, state.pages, state.foundAmounts)) {
          quickEarlyStop = true;
          state.stage = 'done';
          break;
        }
      }

      // --- Raster OCR = source of truth ---
      while (state.stage === 'raster' && pagesThisRun < budget) {
        if (state.nextPage > ocrPageLimit) {
          if (state.jpegPagesBackup?.length) {
            const rasterMerged = state.pages.map((p) => p.text).join('\n\n');
            const jpegMerged = state.jpegPagesBackup
              .map((p) => p.text)
              .join('\n\n');
            const rasterBetter =
              state.pages.length > state.jpegPagesBackup.length ||
              (hasBescheidAmountLabels(rasterMerged) &&
                !hasBescheidAmountLabels(jpegMerged)) ||
              rasterMerged.length > jpegMerged.length * 1.1;
            if (!rasterBetter) {
              state.pages = [...state.jpegPagesBackup];
              state.foundAmounts = hasBescheidAmountLabels(jpegMerged);
            }
          }
          state.stage = 'done';
          break;
        }

        const remaining = Math.min(
          budget - pagesThisRun,
          ocrPageLimit - state.nextPage + 1
        );
        const pageNums: number[] = [];
        for (let i = 0; i < remaining; i++) {
          pageNums.push(state.nextPage + i);
        }

        await report({
          phase: 'raster_ocr',
          page: pageNums[0] || state.nextPage,
          pageCount: truePageCount,
        });

        const raster = await rasterizePdfPagesForOcr(buffer, {
          maxPages: ocrPageLimit,
          scale: PDF_SCAN_OCR_SCALE,
          pages: pageNums,
          ...(options?.pdfPassword
            ? { password: options.pdfPassword }
            : {}),
        });

        // Prefer raster.total as authoritative pageCount when known
        if (typeof raster.pageCount === 'number' && raster.pageCount > 0) {
          truePageCount = Math.max(truePageCount, raster.pageCount);
          state.pageCount = truePageCount;
          // Recompute limit once we learn true length (never inflate pageCount to limit)
          if (!ocrPageLimitFromResume) {
            ocrPageLimit = resolveOcrProcessLimit(truePageCount);
            state.ocrPageLimit = ocrPageLimit;
          }
        }

        if (!raster.pages.length) {
          state.nextPage += pageNums.length;
          pagesThisRun += pageNums.length;
          continue;
        }

        for (const p of raster.pages) {
          if (pagesThisRun >= budget) break;
          if (p.page > ocrPageLimit) break;

          await report({
            phase: 'raster_ocr',
            page: p.page,
            pageCount: truePageCount,
          });
          const pageText = await recognize(p.image);
          const trimmed = pageText.trim();
          pagesThisRun += 1;
          state.nextPage = Math.max(state.nextPage, p.page + 1);

          // Empty ≠ error
          if (!trimmed || isNearlyBlankOcrText(trimmed)) continue;

          if (
            mode === 'quick_preview' &&
            state.foundAmounts &&
            isLegalBoilerplatePageText(trimmed)
          ) {
            continue;
          }

          state.pages.push({ page: p.page, text: trimmed, method: 'ocr' });
          if (hasBescheidAmountLabels(trimmed)) state.foundAmounts = true;
          if (shouldEarlyStopQuick(mode, state.pages, state.foundAmounts)) {
            quickEarlyStop = true;
            state.stage = 'done';
            break;
          }
        }
      }
    }, langs);

    if (state.stage !== 'done' && chunkSize > 0) {
      await report({
        phase: state.stage === 'jpeg' ? 'jpeg_ocr' : 'raster_ocr',
        page: Math.max(1, state.nextPage - 1),
        pageCount: truePageCount,
      });
      return incompleteOcrResult(state, mode);
    }

    // Non-chunked: if JPEG still pending and weak → finish via raster in this run
    if (state.stage === 'jpeg' && jpegOcrInsufficientForBescheid(state.pages)) {
      state.jpegPagesBackup = [...state.pages];
      state.stage = 'raster';
      state.nextPage = 1;
      state.pages = [];
      state.foundAmounts = false;
      await withOcrWorker(async (recognize) => {
        const raster = await rasterizePdfPagesForOcr(buffer, {
          maxPages: ocrPageLimit,
          scale: PDF_SCAN_OCR_SCALE,
          ...(options?.pdfPassword
            ? { password: options.pdfPassword }
            : {}),
        });
        if (raster.pageCount > 0) {
          truePageCount = Math.max(truePageCount, raster.pageCount);
          state.pageCount = truePageCount;
          ocrPageLimit = resolveOcrProcessLimit(truePageCount);
          state.ocrPageLimit = ocrPageLimit;
        }
        for (const p of raster.pages) {
          if (p.page > ocrPageLimit) break;
          await report({
            phase: 'raster_ocr',
            page: p.page,
            pageCount: truePageCount,
          });
          const pageText = await recognize(p.image);
          const trimmed = pageText.trim();
          if (!trimmed || isNearlyBlankOcrText(trimmed)) continue;
          if (
            mode === 'quick_preview' &&
            state.foundAmounts &&
            isLegalBoilerplatePageText(trimmed)
          ) {
            continue;
          }
          state.pages.push({ page: p.page, text: trimmed, method: 'ocr' });
          if (hasBescheidAmountLabels(trimmed)) state.foundAmounts = true;
          if (shouldEarlyStopQuick(mode, state.pages, state.foundAmounts)) {
            quickEarlyStop = true;
            break;
          }
        }
        if (state.jpegPagesBackup?.length) {
          const rasterMerged = state.pages.map((p) => p.text).join('\n\n');
          const jpegMerged = state.jpegPagesBackup
            .map((p) => p.text)
            .join('\n\n');
          const rasterBetter =
            state.pages.length > state.jpegPagesBackup.length ||
            (hasBescheidAmountLabels(rasterMerged) &&
              !hasBescheidAmountLabels(jpegMerged)) ||
            rasterMerged.length > jpegMerged.length * 1.1;
          if (!rasterBetter) {
            state.pages = [...state.jpegPagesBackup];
          }
        }
      }, langs);
    }

    state.stage = 'done';
    state.pageCount = Math.max(truePageCount, state.pageCount, 1);
    state.ocrPageLimit = ocrPageLimit;
    await report({
      phase: 'done',
      page: Math.min(state.pages.length || ocrPageLimit, truePageCount),
      pageCount: state.pageCount,
    });
    return finishOcrResult(
      state.pages,
      state.pageCount,
      ocrPageLimit,
      mode,
      state.pages.length ? 'ok' : 'pdf_no_text_or_scan',
      { quickEarlyStop }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg === 'OCR_DEPS_MISSING') {
      console.warn(
        '[extract-document-text] OCR deps missing — continuing without scan text'
      );
      return {
        text: '',
        method: 'pdf',
        note: 'pdf_scan_ocr_failed',
        complete: true,
        mode,
        pageCount: knownPageCount,
      };
    }
    console.warn(
      '[extract-document-text] PDF-scan OCR failed (degraded):',
      error
    );
    return {
      text: '',
      method: 'pdf',
      note: 'pdf_scan_ocr_failed',
      complete: true,
      mode,
      pageCount: knownPageCount,
    };
  }
}

/**
 * Page-by-page: keep good text layers; OCR only empty/weak pages; merge by
 * original page numbers. Empty pages are not errors.
 */
async function mergeTextAndOcrPages(
  buffer: Buffer,
  detailed: Awaited<ReturnType<typeof extractPdfTextDetailed>>,
  options?: ExtractDocumentTextOptions
): Promise<ExtractDocumentTextResult | null> {
  const mode = resolveMode(options, options?.resume);
  const truePageCount = Math.max(detailed.pageCount, detailed.pages.length, 1);
  const ocrPageLimit = resolveOcrProcessLimit(truePageCount);
  const byPage = new Map<number, string>();

  for (const p of detailed.pages) {
    const q = pageTextQuality(p.text);
    if (q === 'good') {
      byPage.set(p.page, normalizeOcrBescheidText(p.text));
    }
  }

  const needsOcr: number[] = [];
  for (let page = 1; page <= ocrPageLimit; page++) {
    if (!byPage.has(page)) needsOcr.push(page);
  }

  // All good within limit — no OCR
  if (!needsOcr.length) {
    const pages: PdfPageText[] = [];
    for (let page = 1; page <= Math.min(truePageCount, ocrPageLimit); page++) {
      const text = byPage.get(page);
      if (text) pages.push({ page, text, method: 'pdf_text' });
    }
    // Include any good pages beyond limit for evidence (text-only, no OCR cost)
    for (const p of detailed.pages) {
      if (p.page > ocrPageLimit && pageTextQuality(p.text) === 'good') {
        pages.push({
          page: p.page,
          text: normalizeOcrBescheidText(p.text),
          method: 'pdf_text',
        });
      }
    }
    pages.sort((a, b) => a.page - b.page);
    const text = pages.map((p) => p.text).join('\n\n').trim();
    return {
      text,
      method: 'pdf',
      note: 'ok',
      pages,
      pageCount: truePageCount,
      pagesProcessed: pages.length,
      ocrPageLimit,
      truncatedByPages: truePageCount > ocrPageLimit || detailed.truncatedByPages,
      truncatedByChars: detailed.truncatedByChars,
      complete: true,
      mode,
    };
  }

  // Entire doc empty/weak → full scan OCR path
  if (byPage.size === 0) {
    return null;
  }

  // Mixed: OCR only weak/empty pages (raster SoT)
  if (!isPdfScanOcrEnabled()) {
    const pages: PdfPageText[] = [...byPage.entries()]
      .map(([page, text]) => ({ page, text, method: 'pdf_text' as const }))
      .sort((a, b) => a.page - b.page);
    const text = pages.map((p) => p.text).join('\n\n').trim();
    return {
      text,
      method: 'pdf',
      note: text ? 'ok' : 'pdf_scan_ocr_disabled',
      pages,
      pageCount: truePageCount,
      pagesProcessed: pages.length,
      ocrPageLimit,
      truncatedByPages: truePageCount > ocrPageLimit,
      complete: true,
      mode,
    };
  }

  const langs = resolveOcrLanguages(options);
  const report = async (progress: ExtractProgress) => {
    try {
      await options?.onProgress?.(progress);
    } catch {
      /* ignore */
    }
  };

  try {
    await report({
      phase: 'text_merge',
      page: needsOcr[0],
      pageCount: truePageCount,
    });
    await withOcrWorker(async (recognize) => {
      // Chunk OCR pages if requested
      const chunkSize =
        options?.pagesPerChunk != null && options.pagesPerChunk > 0
          ? Math.min(
              OCR_PAGES_PER_CHUNK,
              Math.max(1, Math.floor(options.pagesPerChunk))
            )
          : needsOcr.length;
      const toProcess = needsOcr.slice(0, chunkSize);
      if (!toProcess.length) return;

      const raster = await rasterizePdfPagesForOcr(buffer, {
        maxPages: ocrPageLimit,
        scale: PDF_SCAN_OCR_SCALE,
        pages: toProcess,
        ...(options?.pdfPassword ? { password: options.pdfPassword } : {}),
      });
      for (const p of raster.pages) {
        await report({
          phase: 'raster_ocr',
          page: p.page,
          pageCount: truePageCount,
        });
        const pageText = await recognize(p.image);
        const trimmed = pageText.trim();
        if (trimmed && !isNearlyBlankOcrText(trimmed)) {
          byPage.set(p.page, trimmed);
        }
        // empty stays absent — not an error
      }
    }, langs);

    const ocrSet = new Set(needsOcr);
    const pages: PdfPageText[] = [...byPage.entries()]
      .map(([page, text]) => ({
        page,
        text,
        method: (ocrSet.has(page) ? 'ocr' : 'pdf_text') as 'ocr' | 'pdf_text',
      }))
      .sort((a, b) => a.page - b.page);
    const text = pages.map((p) => p.text).join('\n\n').trim();
    const stillMissing = needsOcr.filter((n) => !byPage.has(n));
    // If chunked and more OCR pages remain → incomplete
    if (
      options?.pagesPerChunk &&
      options.pagesPerChunk > 0 &&
      stillMissing.length > 0
    ) {
      const partial: OcrPartialState = {
        version: 1,
        stage: 'raster',
        pageCount: truePageCount,
        ocrPageLimit,
        nextPage: stillMissing[0],
        pages,
        foundAmounts: hasBescheidAmountLabels(text),
        mode,
      };
      return incompleteOcrResult(partial, mode);
    }

    return {
      text,
      method: pages.some((p) => p.method === 'ocr') ? 'pdf_scan_ocr' : 'pdf',
      note: text ? 'ok' : 'pdf_no_text_or_scan',
      pages,
      pageCount: truePageCount,
      pagesProcessed: pages.length,
      ocrPageLimit,
      truncatedByPages: truePageCount > ocrPageLimit,
      complete: true,
      mode,
    };
  } catch {
    // Degrade to text-only pages we already have
    const pages: PdfPageText[] = [...byPage.entries()]
      .map(([page, text]) => ({ page, text, method: 'pdf_text' as const }))
      .sort((a, b) => a.page - b.page);
    const text = pages.map((p) => p.text).join('\n\n').trim();
    return {
      text,
      method: 'pdf',
      note: text ? 'ok' : 'pdf_scan_ocr_failed',
      pages,
      pageCount: truePageCount,
      pagesProcessed: pages.length,
      ocrPageLimit,
      complete: true,
      mode,
    };
  }
}

export async function extractDocumentText(
  buffer: Buffer,
  mimeType: string,
  options?: ExtractDocumentTextOptions
): Promise<ExtractDocumentTextResult> {
  const mime = (mimeType || '').toLowerCase();
  const mode = resolveMode(options, options?.resume);

  if (mime === 'application/pdf') {
    // Password / corrupt probe — never log/store password
    if (!options?.pdfPassword) {
      const enc = await probePdfEncryption(buffer);
      if (enc === 'password') {
        return {
          text: '',
          method: 'none',
          note: 'pdf_password_protected',
          complete: true,
          isPartial: false,
          mode,
        };
      }
      if (enc === 'error') {
        // May still be a valid odd PDF — try extract; if that fails → corrupt
      }
    }

    const pdfPassword = options?.pdfPassword;

    try {
      // Resume mid-OCR → continue scan path with known pageCount
      if (options?.resume && options.resume.stage !== 'done') {
        return tryPdfScanOcr(buffer, options, options.resume.pageCount);
      }

      const detailed = await extractPdfTextDetailed(buffer, {
        ...(pdfPassword ? { password: pdfPassword } : {}),
      });
      const truePageCount = detailed.pageCount;

      // Page-by-page decision / merge
      const mixed = await mergeTextAndOcrPages(buffer, detailed, options);
      if (mixed) {
        return {
          ...mixed,
          isPartial:
            mixed.isPartial ??
            (mixed.complete === false ||
              mixed.truncatedByPages === true ||
              mode === 'quick_preview'),
        };
      }

      // Fully empty/weak → scan OCR (raster SoT)
      if (
        isNearEmptyPdfText(detailed.text) ||
        isWeakPdfTextLayer(detailed.text)
      ) {
        return tryPdfScanOcr(buffer, options, truePageCount);
      }

      return {
        text: normalizeOcrBescheidText(detailed.text),
        method: 'pdf',
        note: 'ok',
        pages: detailed.pages?.map((p) => ({
          ...p,
          text: normalizeOcrBescheidText(p.text),
        })),
        pageCount: truePageCount,
        pagesProcessed: detailed.pagesProcessed,
        ocrPageLimit: resolveOcrProcessLimit(truePageCount),
        truncatedByPages: detailed.truncatedByPages,
        truncatedByChars: detailed.truncatedByChars,
        complete: true,
        isPartial:
          detailed.truncatedByPages === true || mode === 'quick_preview',
        mode,
      };
    } catch {
      // Corrupt / unreadable PDF — safe fail (no password echo)
      let pageHint: number | undefined;
      try {
        pageHint = await getPdfPageCount(
          buffer,
          pdfPassword || undefined
        );
      } catch {
        return {
          text: '',
          method: 'none',
          note: 'pdf_corrupt',
          complete: true,
          isPartial: false,
          mode,
        };
      }
      try {
        return await tryPdfScanOcr(buffer, options, pageHint);
      } catch {
        return {
          text: '',
          method: 'none',
          note: 'pdf_corrupt',
          complete: true,
          isPartial: false,
          mode,
          pageCount: pageHint,
        };
      }
    }
  }

  if (
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/docx'
  ) {
    try {
      const text = extractDocxText(buffer);
      return { text, method: 'docx', note: text ? 'ok' : 'docx_failed' };
    } catch {
      return { text: '', method: 'docx', note: 'docx_failed' };
    }
  }

  if (IMAGE_MIME.has(mime)) {
    if (!isOcrEnabled()) {
      return { text: '', method: 'none', note: 'ocr_disabled' };
    }
    if (buffer.length > OCR_MAX_BYTES) {
      return { text: '', method: 'none', note: 'ocr_skipped_large' };
    }
    try {
      const langs = resolveOcrLanguages(options);
      const text = await extractImageOcr(buffer, langs);
      return { text, method: 'ocr', note: text ? 'ok' : 'ocr_failed' };
    } catch (error) {
      console.warn('[extract-document-text] OCR failed:', error);
      return {
        text: '',
        method: 'none',
        note: 'ocr_failed',
      };
    }
  }

  if (mime === 'application/msword') {
    return {
      text: '',
      method: 'doc_unsupported',
      note: 'doc_legacy_unsupported',
    };
  }

  return { text: '', method: 'none', note: 'unsupported_type' };
}

export function extractionNoteSuggestion(
  note: ExtractDocumentTextResult['note'],
  language = 'de'
): string | null {
  if (!note || note === 'ok') return null;
  if (language === 'de') {
    switch (note) {
      case 'pdf_no_text_or_scan':
        return 'PDF ohne lesbaren Text (Scan). Automatische OCR fand nichts Verwertbares. Bitte scharfes Handy-Foto (JPG/PNG), Text-PDF oder manuell im Steuerprofil eintragen. Falls OCR absichtlich aus: OCR_ENABLED=true + PDF_SCAN_OCR_ENABLED=true auf Render.';
      case 'pdf_scan_ocr_disabled':
        return 'PDF-Scan ohne Textlayer — OCR ist auf dem Server ausgeschaltet. In Render: OCR_ENABLED=true und PDF_SCAN_OCR_ENABLED=true → Speichern → Redeploy → Bescheid erneut hochladen.';
      case 'pdf_scan_ocr_failed':
        return 'PDF-Scan-OCR fehlgeschlagen (Ressourcen/Defekt). Bitte Text-PDF, kleineres Scan-PDF oder Handy-Foto versuchen — oder manuell im Steuerprofil eintragen.';
      case 'pdf_scan_ocr_skipped':
        return 'PDF zu groß für Scan-OCR auf diesem Server. Kleinere Datei, Text-PDF oder Handy-Foto nutzen.';
      case 'pdf_password_protected':
        return 'PDF ist passwortgeschützt. Bitte Passwort eingeben (wird nicht gespeichert) oder ungeschützte Kopie hochladen.';
      case 'pdf_corrupt':
        return 'PDF ist beschädigt oder unlesbar. Bitte erneut speichern/exportieren (Text-PDF oder Scan) und nochmals hochladen.';
      case 'ocr_disabled':
        return 'Bild-OCR ist deaktiviert (OCR_ENABLED=false). In Render OCR_ENABLED=true setzen oder Text-PDF/DOCX hochladen.';
      case 'ocr_failed':
        return 'Bild-OCR fehlgeschlagen. Bitte schärferes Foto (JPG/PNG) oder Text-PDF nutzen.';
      case 'ocr_skipped_large':
        return 'Bild zu groß für OCR. Kleinere JPG/PNG nutzen.';
      case 'docx_failed':
        return 'DOCX-Text konnte nicht gelesen werden (Datei beschädigt oder kein gültiges Word-DOCX).';
      case 'doc_legacy_unsupported':
        return 'Altes .DOC (Word 97–2003) wird nicht textlich gelesen. Bitte als DOCX oder PDF speichern und erneut hochladen.';
      case 'unsupported_type':
        return `Dateityp nicht unterstützt. Unterstützt: ${SUPPORTED_UPLOAD_FORMATS_DE}`;
      default:
        return null;
    }
  }
  switch (note) {
    case 'pdf_no_text_or_scan':
      return 'PDF has no text layer (scan). Enable OCR (OCR_ENABLED + PDF_SCAN_OCR_ENABLED) or upload a text PDF / phone photo.';
    case 'pdf_scan_ocr_disabled':
      return 'PDF has no text layer (scan). OCR is off — set OCR_ENABLED=true and PDF_SCAN_OCR_ENABLED=true on Render, redeploy, then re-upload.';
    case 'pdf_scan_ocr_failed':
      return 'PDF-scan OCR failed (host resources). Try a text PDF, smaller scan, or phone photo.';
    case 'pdf_scan_ocr_skipped':
      return 'PDF too large for scan OCR on this host. Use a smaller file or text PDF.';
    case 'pdf_password_protected':
      return 'PDF is password-protected. Enter the password (not stored) or upload an unprotected copy.';
    case 'pdf_corrupt':
      return 'PDF is corrupt or unreadable. Re-export as text PDF or scan and upload again.';
    case 'ocr_disabled':
      return 'Image OCR is disabled (OCR_ENABLED). Enable it on Render or upload a text PDF/DOCX.';
    case 'ocr_failed':
      return 'Image OCR failed. Try a clearer JPG/PNG or text PDF.';
    case 'ocr_skipped_large':
      return 'Image too large for OCR.';
    case 'docx_failed':
      return 'Could not read DOCX text (corrupt or invalid Word DOCX).';
    case 'doc_legacy_unsupported':
      return 'Legacy .DOC is not text-extracted. Save as DOCX or PDF and re-upload.';
    case 'unsupported_type':
      return 'Unsupported file type. Use PDF, JPG/PNG/WEBP, or DOCX.';
    default:
      return null;
  }
}

/** Always-visible German banner for Steuerprofil / upload failures. */
export function userFacingExtractionErrorDe(
  note: ExtractionNote | null | undefined,
  fallback?: string | null
): string {
  const fromNote = note ? extractionNoteSuggestion(note, 'de') : null;
  return (
    fromNote ||
    fallback ||
    `Daten konnten nicht gelesen werden. ${SUPPORTED_UPLOAD_FORMATS_DE}`
  );
}
