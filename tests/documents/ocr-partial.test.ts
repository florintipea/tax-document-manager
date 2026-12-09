import { describe, expect, it } from 'vitest';
import {
  ocrPartialMessageDe,
  readOcrPartial,
  compactOcrPartialForStore,
} from '@/lib/documents/ocr-partial';

describe('ocr-partial', () => {
  it('reads durable cursor from extractedData JSON', () => {
    const raw = JSON.stringify({
      ocrPartial: {
        version: 1,
        stage: 'raster',
        pageCount: 9,
        ocrPageLimit: 9,
        nextPage: 4,
        pages: [{ page: 1, text: 'Festsetzung' }],
        foundAmounts: true,
        mode: 'full_document_intelligence',
      },
    });
    const p = readOcrPartial(raw);
    expect(p?.nextPage).toBe(4);
    expect(p?.pageCount).toBe(9);
    expect(p?.ocrPageLimit).toBe(9);
    expect(p?.mode).toBe('full_document_intelligence');
    expect(p?.pages).toHaveLength(1);
    expect(ocrPartialMessageDe(p!)).toMatch(/Seite 4 von 9/);
  });

  it('compacts long page text for storage', () => {
    const long = 'x'.repeat(20_000);
    const compact = compactOcrPartialForStore({
      version: 1,
      stage: 'jpeg',
      pageCount: 3,
      nextPage: 2,
      pages: [{ page: 1, text: long }],
      foundAmounts: false,
    });
    expect(compact.pages[0].text.length).toBeLessThanOrEqual(14_000);
  });

  it('returns null for missing or invalid partial', () => {
    expect(readOcrPartial(null)).toBeNull();
    expect(readOcrPartial('{}')).toBeNull();
    expect(readOcrPartial({ ocrPartial: { version: 99 } })).toBeNull();
  });
});
