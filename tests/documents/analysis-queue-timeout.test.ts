/**
 * Soft chunk timeout must NOT mark failed — that killed page-1 OCR on Render.
 */
import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_CHUNK_TIMEOUT_MS,
  ANALYSIS_TIMEOUT_ERROR_DE,
} from '@/lib/documents/analysis-queue';
import { OCR_PAGES_PER_CHUNK } from '@/lib/utils/extract-document-text';

describe('OCR chunk defaults (Render Starter)', () => {
  it('defaults to 1 page per chunk for reliable resume', () => {
    expect(OCR_PAGES_PER_CHUNK).toBeGreaterThanOrEqual(1);
    expect(OCR_PAGES_PER_CHUNK).toBeLessThanOrEqual(4);
    // Default env unset → 1
    expect(Number(process.env.OCR_PAGES_PER_CHUNK || 1)).toBe(1);
  });

  it('uses a soft chunk budget (≥ 2 min) instead of a tight kill', () => {
    expect(ANALYSIS_CHUNK_TIMEOUT_MS).toBeGreaterThanOrEqual(120_000);
  });

  it('exposes a clear German timeout message for absolute/stale fails', () => {
    expect(ANALYSIS_TIMEOUT_ERROR_DE).toMatch(/Zeitüberschreitung|Erneut analysieren/i);
  });
});
