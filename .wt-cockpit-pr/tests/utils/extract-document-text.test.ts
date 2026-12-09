import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'zlib';
import {
  extractDocxText,
  extractionNoteSuggestion,
  isNearEmptyPdfText,
  userFacingExtractionErrorDe,
} from '@/lib/utils/extract-document-text';

/** Minimal DOCX (ZIP with word/document.xml) for unit smoke. */
function buildMinimalDocx(plain: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>${plain}</w:t></w:r></w:p></w:body>
</w:document>`;
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from(xml, 'utf8');
  const compressed = deflateRawSync(data);

  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0, 12);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  name.copy(local, 30);

  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt16LE(0, 12);
  central.writeUInt16LE(0, 14);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0, 38);
  central.writeUInt32LE(0, 42); // local header offset
  name.copy(central, 46);

  const localFull = Buffer.concat([local, compressed]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(localFull.length, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([localFull, central, eocd]);
}

describe('extract-document-text formats', () => {
  it('extracts plain text from minimal DOCX', () => {
    const buf = buildMinimalDocx('Steuerbescheid Test 2024');
    const text = extractDocxText(buf);
    expect(text).toMatch(/Steuerbescheid Test 2024/);
  });

  it('flags empty PDF text as scan-like', () => {
    expect(isNearEmptyPdfText('')).toBe(true);
    expect(isNearEmptyPdfText('%PDF-1.4')).toBe(true);
  });

  it('returns clear German messages for OCR-off and legacy DOC', () => {
    expect(extractionNoteSuggestion('pdf_scan_ocr_disabled', 'de')).toMatch(
      /ohne Textlayer/i
    );
    expect(extractionNoteSuggestion('doc_legacy_unsupported', 'de')).toMatch(
      /\.DOC/i
    );
    expect(userFacingExtractionErrorDe('ocr_disabled')).toMatch(/OCR_ENABLED/);
  });
});
