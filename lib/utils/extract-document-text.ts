/**
 * Pragmatic text extraction for uploads: PDF, images (optional OCR), DOCX.
 * Scanned PDFs without text layer → empty text + clear note (no heavy PDF-OCR on Starter).
 */

import { inflateRawSync } from 'zlib';
import {
  extractPdfTextDetailed,
  rasterizePdfPagesForOcr,
  type PdfPageText,
} from '@/lib/utils/pdf';
import { preprocessImageForOcr } from '@/lib/utils/ocr-preprocess';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  isWeakPdfTextLayer,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';

/** Meaningful text threshold — whitespace-only / tiny extracts count as scan. */
export const MIN_PDF_TEXT_CHARS = 40;

export function isNearEmptyPdfText(text: string | null | undefined): boolean {
  const compact = (text || '').replace(/\s+/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  return compact.length < MIN_PDF_TEXT_CHARS;
}

export { isWeakPdfTextLayer, normalizeOcrBescheidText };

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
  | 'ocr_disabled'
  | 'ocr_failed'
  | 'ocr_skipped_large'
  | 'docx_failed'
  | 'doc_legacy_unsupported'
  | 'unsupported_type';

export interface ExtractDocumentTextResult {
  text: string;
  method: ExtractMethod;
  /** Total pages in PDF (when known) */
  pageCount?: number;
  /** Pages actually processed (text and/or OCR) */
  pagesProcessed?: number;
  /** Per-page text for merge / AI chunking */
  pages?: PdfPageText[];
  truncatedByPages?: boolean;
  truncatedByChars?: boolean;
  /** Machine-readable note for UI / suggestions */
  note?: ExtractionNote;
}

/** Optional progress for long multi-page scan OCR (Bescheid). */
export type ExtractProgress = {
  phase: 'jpeg_ocr' | 'raster_ocr' | 'done';
  page?: number;
  pageCount?: number;
};

export type ExtractDocumentTextOptions = {
  onProgress?: (progress: ExtractProgress) => void | Promise<void>;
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
 * OCR (tesseract.js WASM — no system tesseract package).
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

const OCR_MAX_BYTES = Number(process.env.OCR_MAX_BYTES || 2.5 * 1024 * 1024);
/** Cap PDF size considered for embedded-image OCR (RAM guard). */
const PDF_SCAN_OCR_MAX_PDF_BYTES = Number(
  process.env.PDF_SCAN_OCR_MAX_PDF_BYTES || 8 * 1024 * 1024
);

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

/**
 * Max pages to preprocess+OCR from a scanned multi-page Bescheid PDF.
 * Default 8 — typical Einkommensteuerbescheid fit; keeps Render Starter under ~4 min.
 */
const PDF_SCAN_OCR_MAX_PAGES = Number(process.env.PDF_SCAN_OCR_MAX_PAGES || 8);

/** Raster scale (~DPI proxy). Lower = faster/less RAM. Default 1.15 (~85 DPI equiv feel). */
const PDF_SCAN_OCR_SCALE = Number(process.env.PDF_SCAN_OCR_SCALE || 1.15);

type OcrRecognize = (buffer: Buffer) => Promise<string>;

/**
 * One tesseract worker for the whole PDF — preprocess each page first.
 * Soft-fails when tesseract.js / WASM deps are missing on the host.
 */
async function withOcrWorker<T>(
  fn: (recognize: OcrRecognize) => Promise<T>
): Promise<T> {
  let createWorker: typeof import('tesseract.js').createWorker;
  try {
    ({ createWorker } = await import('tesseract.js'));
  } catch (err) {
    console.warn('[extract-document-text] tesseract.js unavailable:', err);
    throw new Error('OCR_DEPS_MISSING');
  }
  let worker: Awaited<ReturnType<typeof createWorker>>;
  try {
    worker = await createWorker('deu+eng', 1, {
      cachePath: process.env.TESS_CACHE_PATH || undefined,
    });
  } catch (err) {
    console.warn('[extract-document-text] tesseract worker failed:', err);
    throw new Error('OCR_DEPS_MISSING');
  }
  try {
    const recognize: OcrRecognize = async (buffer) => {
      const { buffer: prepared } = await preprocessImageForOcr(buffer);
      const result = await worker.recognize(prepared);
      return normalizeOcrBescheidText((result.data.text || '').trim());
    };
    return await fn(recognize);
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

async function extractImageOcr(buffer: Buffer): Promise<string> {
  return withOcrWorker((recognize) => recognize(buffer));
}

/**
 * Best-effort: pull embedded JPEGs from a scanned PDF (DCTDecode / raw SOI).
 * Keeps **document order** (not size-sorted) so page 1–N stay aligned for merges.
 */
export function extractEmbeddedJpegs(
  pdf: Buffer,
  maxCount = PDF_SCAN_OCR_MAX_PAGES
): Buffer[] {
  const SOI = Buffer.from([0xff, 0xd8, 0xff]);
  const EOI = Buffer.from([0xff, 0xd9]);
  const found: Buffer[] = [];
  let searchFrom = 0;
  const cap = Math.max(1, Math.min(maxCount, 16));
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

/**
 * JPEG OCR can look “fine” on legal appendix pages alone while Festsetzung pages
 * stay unreadable — then we must rasterize+re-OCR all pages.
 */
function jpegOcrInsufficientForBescheid(pages: PdfPageText[]): boolean {
  if (!pages.length) return true;
  if (avgLettersPerPage(pages) < 80) return true;
  const merged = pages.map((p) => p.text).join('\n\n');
  const legalOnly =
    pages.every((p) => isLegalBoilerplatePageText(p.text)) ||
    (isLegalBoilerplatePageText(merged) && !hasBescheidAmountLabels(merged));
  // Multi-page scan with only legal text → other pages likely failed OCR
  if (pages.length >= 2 && legalOnly) return true;
  if (pages.length >= 3 && !hasBescheidAmountLabels(merged)) return true;
  return false;
}

async function tryPdfScanOcr(
  buffer: Buffer,
  options?: ExtractDocumentTextOptions
): Promise<ExtractDocumentTextResult> {
  if (!isPdfScanOcrEnabled()) {
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_disabled' };
  }
  if (buffer.length > PDF_SCAN_OCR_MAX_PDF_BYTES) {
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_skipped' };
  }

  const report = async (progress: ExtractProgress) => {
    try {
      await options?.onProgress?.(progress);
    } catch {
      /* progress is best-effort */
    }
  };

  try {
    const pages: PdfPageText[] = [];
    let pageCountHint = 0;
    const jpegs = extractEmbeddedJpegs(buffer);

    await withOcrWorker(async (recognize) => {
      // 1) Embedded JPEGs (DCTDecode scans) — cheapest path, document order
      if (jpegs.length) {
        pageCountHint = Math.max(pageCountHint, jpegs.length);
        let pageNum = 1;
        let jpegFoundAmounts = false;
        let jpegAfterAmounts = 0;
        for (const jpeg of jpegs) {
          await report({
            phase: 'jpeg_ocr',
            page: pageNum,
            pageCount: jpegs.length,
          });
          const pageText = await recognize(jpeg);
          const trimmed = pageText.trim();
          if (trimmed) {
            if (jpegFoundAmounts && isLegalBoilerplatePageText(trimmed)) {
              pageNum += 1;
              continue;
            }
            pages.push({ page: pageNum, text: trimmed });
            if (hasBescheidAmountLabels(trimmed)) jpegFoundAmounts = true;
            if (
              jpegFoundAmounts ||
              hasBescheidAmountLabels(pages.map((p) => p.text).join('\n\n'))
            ) {
              jpegFoundAmounts = true;
              jpegAfterAmounts += 1;
              if (jpegAfterAmounts >= 2 && pages.length >= 2) {
                break;
              }
            }
          }
          pageNum += 1;
        }
      }

      // 2) No / weak / legal-only JPEG text → rasterize capped pages (Festsetzung often early)
      const needRaster = jpegOcrInsufficientForBescheid(pages);
      if (needRaster) {
        const keepJpeg = [...pages];
        pages.length = 0;
        const raster = await rasterizePdfPagesForOcr(buffer, {
          maxPages: PDF_SCAN_OCR_MAX_PAGES,
          scale: PDF_SCAN_OCR_SCALE,
        });
        pageCountHint = Math.max(
          pageCountHint,
          raster.pageCount,
          jpegs.length,
          keepJpeg.length
        );
        let foundAmounts = keepJpeg.some((p) =>
          hasBescheidAmountLabels(p.text)
        );
        let pagesAfterAmounts = 0;
        for (const p of raster.pages) {
          await report({
            phase: 'raster_ocr',
            page: p.page,
            pageCount: Math.max(raster.pageCount, raster.pages.length),
          });
          const pageText = await recognize(p.image);
          const trimmed = pageText.trim();
          if (!trimmed) continue;

          // Skip pure legal appendix once we already have Festsetzung amounts
          if (foundAmounts && isLegalBoilerplatePageText(trimmed)) {
            continue;
          }

          pages.push({ page: p.page, text: trimmed });
          if (hasBescheidAmountLabels(trimmed)) {
            foundAmounts = true;
          }
          const merged = pages.map((x) => x.text).join('\n\n');
          if (hasBescheidAmountLabels(merged)) {
            foundAmounts = true;
            pagesAfterAmounts += 1;
            // Early stop: amounts found + 1 extra content page → enough for Bescheid import
            if (pagesAfterAmounts >= 2 && pages.length >= 2) {
              break;
            }
          }
        }
        // If raster yielded less usable text, fall back to JPEG OCR result
        const rasterMerged = pages.map((p) => p.text).join('\n\n');
        const jpegMerged = keepJpeg.map((p) => p.text).join('\n\n');
        const rasterBetter =
          pages.length > keepJpeg.length ||
          (hasBescheidAmountLabels(rasterMerged) &&
            !hasBescheidAmountLabels(jpegMerged)) ||
          rasterMerged.length > jpegMerged.length * 1.1;
        if (!rasterBetter && keepJpeg.length) {
          pages.length = 0;
          pages.push(...keepJpeg);
        }
      }
    });

    const text = pages.map((p) => p.text).join('\n\n').trim();
    await report({
      phase: 'done',
      page: pages.length,
      pageCount: pageCountHint || pages.length,
    });
    if (!text) {
      return {
        text: '',
        method: 'pdf_scan_ocr',
        note: jpegs.length ? 'pdf_scan_ocr_failed' : 'pdf_no_text_or_scan',
        pageCount: pageCountHint || undefined,
        pagesProcessed: 0,
      };
    }
    return {
      text,
      method: 'pdf_scan_ocr',
      note: 'ok',
      pages,
      pageCount: pageCountHint || pages.length,
      pagesProcessed: pages.length,
      truncatedByPages: (pageCountHint || 0) > pages.length,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg === 'OCR_DEPS_MISSING') {
      console.warn(
        '[extract-document-text] OCR deps missing — continuing without scan text'
      );
      return { text: '', method: 'pdf', note: 'pdf_scan_ocr_failed' };
    }
    console.warn('[extract-document-text] PDF-scan OCR failed (degraded):', error);
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_failed' };
  }
}

export async function extractDocumentText(
  buffer: Buffer,
  mimeType: string,
  options?: ExtractDocumentTextOptions
): Promise<ExtractDocumentTextResult> {
  const mime = (mimeType || '').toLowerCase();

  if (mime === 'application/pdf') {
    try {
      const detailed = await extractPdfTextDetailed(buffer);
      // Empty OR weak/junk text layer → full preprocess+OCR (aged Altpapier scans)
      if (
        isNearEmptyPdfText(detailed.text) ||
        isWeakPdfTextLayer(detailed.text)
      ) {
        return tryPdfScanOcr(buffer, options);
      }
      return {
        text: normalizeOcrBescheidText(detailed.text),
        method: 'pdf',
        note: 'ok',
        pages: detailed.pages?.map((p) => ({
          ...p,
          text: normalizeOcrBescheidText(p.text),
        })),
        pageCount: detailed.pageCount,
        pagesProcessed: detailed.pagesProcessed,
        truncatedByPages: detailed.truncatedByPages,
        truncatedByChars: detailed.truncatedByChars,
      };
    } catch {
      return tryPdfScanOcr(buffer, options);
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
      const text = await extractImageOcr(buffer);
      return { text, method: 'ocr', note: text ? 'ok' : 'ocr_failed' };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn('[extract-document-text] OCR failed:', error);
      return {
        text: '',
        method: 'none',
        note: msg === 'OCR_DEPS_MISSING' ? 'ocr_failed' : 'ocr_failed',
      };
    }
  }

  // Legacy .doc (OLE) — no reliable in-process text extract without LibreOffice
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
