/**
 * Pragmatic text extraction for uploads: PDF, images (optional OCR), DOCX.
 * Scanned PDFs without text layer → empty text + clear note (no heavy PDF-OCR on Starter).
 */

import { inflateRawSync } from 'zlib';
import {
  extractPdfTextDetailed,
  type PdfPageText,
} from '@/lib/utils/pdf';

export type ExtractMethod = 'pdf' | 'ocr' | 'pdf_scan_ocr' | 'docx' | 'none';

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
  note?:
    | 'ok'
    | 'pdf_no_text_or_scan'
    | 'pdf_scan_ocr_disabled'
    | 'pdf_scan_ocr_failed'
    | 'pdf_scan_ocr_skipped'
    | 'ocr_disabled'
    | 'ocr_failed'
    | 'ocr_skipped_large'
    | 'docx_failed'
    | 'unsupported_type';
}

const IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/jpg',
]);

/** Opt-in OCR (tesseract.js). Default off in production to protect Starter RAM. */
export function isOcrEnabled(): boolean {
  const flag = process.env.OCR_ENABLED?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return process.env.NODE_ENV !== 'production';
}

/**
 * PDF-scan OCR (embedded JPEG best-effort). Default off on Render Starter.
 * Enable with PDF_SCAN_OCR_ENABLED=true (also requires OCR path / tesseract).
 * If unset, follows OCR_ENABLED.
 */
export function isPdfScanOcrEnabled(): boolean {
  const flag = process.env.PDF_SCAN_OCR_ENABLED?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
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

async function extractImageOcr(buffer: Buffer): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('deu+eng', 1, {
    // Keep footprint smaller on constrained hosts
    cachePath: process.env.TESS_CACHE_PATH || undefined,
  });
  try {
    const result = await worker.recognize(buffer);
    return (result.data.text || '').trim();
  } finally {
    await worker.terminate();
  }
}

/** Max embedded JPEGs to OCR from a scanned multi-page Bescheid PDF. */
const PDF_SCAN_OCR_MAX_PAGES = Number(process.env.PDF_SCAN_OCR_MAX_PAGES || 8);

/**
 * Best-effort: pull embedded JPEGs from a scanned PDF (DCTDecode / raw SOI).
 * Returns up to `maxCount` largest images — enough for multi-page Bescheide
 * without full page rasterization (heavy on Render Starter).
 */
export function extractEmbeddedJpegs(
  pdf: Buffer,
  maxCount = PDF_SCAN_OCR_MAX_PAGES
): Buffer[] {
  const SOI = Buffer.from([0xff, 0xd8, 0xff]);
  const EOI = Buffer.from([0xff, 0xd9]);
  const found: Buffer[] = [];
  let searchFrom = 0;
  while (searchFrom < pdf.length - 4) {
    const start = pdf.indexOf(SOI, searchFrom);
    if (start < 0) break;
    const end = pdf.indexOf(EOI, start + 3);
    if (end < 0) break;
    const slice = pdf.subarray(start, end + 2);
    if (slice.length >= 8_000 && slice.length <= OCR_MAX_BYTES) {
      found.push(Buffer.from(slice));
    }
    searchFrom = end + 2;
  }
  return found
    .sort((a, b) => b.length - a.length)
    .slice(0, Math.max(1, Math.min(maxCount, 12)));
}

/** @deprecated Prefer extractEmbeddedJpegs for multi-page scans */
export function extractLargestEmbeddedJpeg(pdf: Buffer): Buffer | null {
  return extractEmbeddedJpegs(pdf, 1)[0] ?? null;
}

async function tryPdfScanOcr(
  buffer: Buffer
): Promise<ExtractDocumentTextResult> {
  if (!isPdfScanOcrEnabled()) {
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_disabled' };
  }
  if (buffer.length > PDF_SCAN_OCR_MAX_PDF_BYTES) {
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_skipped' };
  }
  const jpegs = extractEmbeddedJpegs(buffer);
  if (!jpegs.length) {
    return { text: '', method: 'pdf', note: 'pdf_no_text_or_scan' };
  }
  try {
    const pages: PdfPageText[] = [];
    let pageNum = 1;
    for (const jpeg of jpegs) {
      const pageText = await extractImageOcr(jpeg);
      if (pageText.trim()) {
        pages.push({ page: pageNum, text: pageText.trim() });
      }
      pageNum += 1;
    }
    const text = pages.map((p) => p.text).join('\n\n').trim();
    if (!text) {
      return { text: '', method: 'pdf_scan_ocr', note: 'pdf_scan_ocr_failed' };
    }
    return {
      text,
      method: 'pdf_scan_ocr',
      note: 'ok',
      pages,
      pageCount: jpegs.length,
      pagesProcessed: pages.length,
    };
  } catch (error) {
    console.warn('[extract-document-text] PDF-scan OCR failed (degraded):', error);
    return { text: '', method: 'pdf', note: 'pdf_scan_ocr_failed' };
  }
}

export async function extractDocumentText(
  buffer: Buffer,
  mimeType: string
): Promise<ExtractDocumentTextResult> {
  const mime = (mimeType || '').toLowerCase();

  if (mime === 'application/pdf') {
    try {
      const detailed = await extractPdfTextDetailed(buffer);
      if (!detailed.text.trim()) {
        // Scanned PDF: OCR every embedded page image (not just the largest)
        return tryPdfScanOcr(buffer);
      }
      return {
        text: detailed.text,
        method: 'pdf',
        note: 'ok',
        pages: detailed.pages,
        pageCount: detailed.pageCount,
        pagesProcessed: detailed.pagesProcessed,
        truncatedByPages: detailed.truncatedByPages,
        truncatedByChars: detailed.truncatedByChars,
      };
    } catch {
      return tryPdfScanOcr(buffer);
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
      console.warn('[extract-document-text] OCR failed:', error);
      return { text: '', method: 'none', note: 'ocr_failed' };
    }
  }

  // Legacy .doc binary — not supported for text extract
  if (mime === 'application/msword') {
    return { text: '', method: 'none', note: 'unsupported_type' };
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
        return 'Kein Text aus PDF (Scan?). Tipp: Foto mit dem Handy (Kamera) hochladen — oder PDF_SCAN_OCR_ENABLED setzen. Klassifizierung nach Dateiname.';
      case 'pdf_scan_ocr_disabled':
        return 'PDF-Scan ohne Textschicht. OCR für Scans ist aus (PDF_SCAN_OCR_ENABLED / OCR_ENABLED). Handy-Foto empfohlen.';
      case 'pdf_scan_ocr_failed':
        return 'PDF-Scan-OCR fehlgeschlagen (Server-Ressourcen). Bitte Handy-Foto oder manuell prüfen.';
      case 'pdf_scan_ocr_skipped':
        return 'PDF zu groß für Scan-OCR auf diesem Server. Handy-Foto oder kleinere Datei nutzen.';
      case 'ocr_disabled':
        return 'Bild-OCR ist auf diesem Server deaktiviert (OCR_ENABLED). Klassifizierung nach Dateiname — Handy-Foto trotzdem speichern.';
      case 'ocr_failed':
        return 'Bild-OCR fehlgeschlagen. Klassifizierung nach Dateiname.';
      case 'ocr_skipped_large':
        return 'Bild zu groß für OCR. Klassifizierung nach Dateiname.';
      case 'docx_failed':
        return 'DOCX-Text konnte nicht gelesen werden.';
      case 'unsupported_type':
        return 'Text-Extraktion für diesen Dateityp nicht unterstützt.';
      default:
        return null;
    }
  }
  switch (note) {
    case 'pdf_no_text_or_scan':
      return 'No text from PDF (scan?). Tip: upload a phone camera photo — or set PDF_SCAN_OCR_ENABLED. Filename used for sorting.';
    case 'pdf_scan_ocr_disabled':
      return 'Scanned PDF has no text layer. Scan OCR is off (PDF_SCAN_OCR_ENABLED / OCR_ENABLED). Phone photo recommended.';
    case 'pdf_scan_ocr_failed':
      return 'PDF-scan OCR failed (host resources). Use a phone photo or review manually.';
    case 'pdf_scan_ocr_skipped':
      return 'PDF too large for scan OCR on this host. Use a phone photo or smaller file.';
    case 'ocr_disabled':
      return 'Image OCR is disabled on this server (OCR_ENABLED). Classifying by filename.';
    case 'ocr_failed':
      return 'Image OCR failed. Classifying by filename.';
    case 'ocr_skipped_large':
      return 'Image too large for OCR. Classifying by filename.';
    case 'docx_failed':
      return 'Could not read DOCX text.';
    case 'unsupported_type':
      return 'Text extraction not supported for this file type.';
    default:
      return null;
  }
}
