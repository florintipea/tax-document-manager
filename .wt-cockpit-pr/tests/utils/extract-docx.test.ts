import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'zlib';
import { extractDocxText, isOcrEnabled } from '@/lib/utils/extract-document-text';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    }
  }
  return ~c >>> 0;
}

/** Build a minimal DOCX (ZIP) containing word/document.xml */
function buildMiniDocx(innerXml: string): Buffer {
  const name = Buffer.from('word/document.xml');
  const uncompressed = Buffer.from(innerXml, 'utf8');
  const compressed = deflateRawSync(uncompressed);
  const crc = crc32(uncompressed);

  const local = Buffer.alloc(30 + name.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(8, 8); // deflate
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(0, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(uncompressed.length, 22);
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
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(uncompressed.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0, 38);
  central.writeUInt32LE(0, 42); // local header offset
  name.copy(central, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length + compressed.length, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([local, compressed, central, eocd]);
}

describe('extract-document-text DOCX', () => {
  it('extracts plain text from minimal docx', () => {
    const xml =
      '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Rechnung Handwerker 2024</w:t></w:r></w:p></w:body></w:document>';
    const buf = buildMiniDocx(xml);
    const text = extractDocxText(buf);
    expect(text).toContain('Rechnung Handwerker 2024');
  });

  it('rejects zip-bomb oversized declared entry', () => {
    const xml =
      '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p></w:body></w:document>';
    const buf = buildMiniDocx(xml);
    // Mutate central-directory uncompressed size to a huge value
    const eocd = buf.length - 22;
    const centralOffset = buf.readUInt32LE(eocd + 16);
    buf.writeUInt32LE(100 * 1024 * 1024, centralOffset + 24);
    expect(() => extractDocxText(buf)).toThrow(/zip-bomb|too large/i);
  });

  it('reports OCR flag helper', () => {
    expect(typeof isOcrEnabled()).toBe('boolean');
  });
});
