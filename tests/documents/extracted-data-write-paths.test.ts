import { describe, expect, it } from 'vitest';
import {
  containsPlaintextSensitiveExtract,
  patchExtractedDataMeta,
  revealExtractedData,
  serializeExtractedDataForStore,
} from '@/lib/documents/extracted-data-store';
import {
  isExtractedDataV2,
  migrateOneExtractedDataToV2,
  planExtractedDataV2Migration,
} from '@/lib/documents/migrate-extracted-data-v2';

const sensitiveAnalysis = {
  isTaxRelevant: true,
  confidence: 0.8,
  extractionStatus: 'ok',
  taxAmount: 1234.56,
  year: 2024,
  extractedText: 'Lohnabrechnung Brutto 1.234,56 EUR Festsetzung Max Mustermann',
  pages: [{ page: 1, text: 'Brutto 1.234,56 EUR', method: 'pdf_text' as const }],
  extraction: {
    status: 'ok',
    overallConfidence: 0.8,
    disclaimerDe: 'Hilfsmittel',
    fields: [
      {
        key: 'taxAmount',
        labelDe: 'Betrag',
        value: 1234.56,
        confidence: 0.8,
        reviewStatus: 'ok',
        evidence: {
          page: 1,
          quote: 'Brutto 1.234,56 EUR',
          source: 'content',
          extractionMethod: 'pdf_text',
        },
      },
    ],
  },
  processing: {
    phase: 'done',
    messageDe: 'Analyse fertig',
    startedAt: '2026-01-01T00:00:00.000Z',
  },
};

describe('extractedData write paths (RUN 2.2 P0-1)', () => {
  it('upload stub serializes without plaintext PII', () => {
    const stub = {
      isTaxRelevant: true,
      category: 'Gehaltsabrechnungen',
      confidence: 0.3,
      extractionStatus: 'processing',
      extractedData: {
        processing: {
          phase: 'queued',
          messageDe: 'queued',
          startedAt: '2026-01-01T00:00:00.000Z',
        },
        fileEncryptedAtRest: true,
        analysisPending: true,
      },
      processing: {
        phase: 'queued',
        messageDe: 'queued',
        startedAt: '2026-01-01T00:00:00.000Z',
      },
    };
    const stored = serializeExtractedDataForStore(stub);
    expect(isExtractedDataV2(stored)).toBe(true);
    expect(containsPlaintextSensitiveExtract(stored)).toBe(false);
    const meta = revealExtractedData(stored);
    expect(meta.processing).toMatchObject({ phase: 'queued' });
  });

  it('reanalyze/completion payload uses serializeExtractedDataForStore', () => {
    const stored = serializeExtractedDataForStore(sensitiveAnalysis);
    expect(isExtractedDataV2(stored)).toBe(true);
    expect(stored).not.toContain('Mustermann');
    expect(stored).not.toContain('1.234,56');
    const revealed = revealExtractedData(stored);
    expect(revealed.taxAmount).toBe(1234.56);
    expect(revealed.extractedText).toContain('Mustermann');
  });

  it('resume/retry patches keep protected blob (no plaintext merge)', () => {
    const completed = serializeExtractedDataForStore(sensitiveAnalysis);
    const resumed = patchExtractedDataMeta(completed, {
      processing: {
        phase: 'queued',
        messageDe: 'Erneute Analyse',
        startedAt: '2026-01-02T00:00:00.000Z',
        heartbeatAt: '2026-01-02T00:00:00.000Z',
      },
      extractionStatus: 'processing',
    });
    expect(isExtractedDataV2(resumed)).toBe(true);
    expect(containsPlaintextSensitiveExtract(resumed)).toBe(false);
    expect(resumed).not.toContain('Mustermann');
    const revealed = revealExtractedData(resumed);
    expect(revealed.taxAmount).toBe(1234.56);
    expect(revealed.processing).toMatchObject({ phase: 'queued' });
  });

  it('timeout/stale failure patch preserves encryption', () => {
    const mid = serializeExtractedDataForStore({
      ...sensitiveAnalysis,
      processing: {
        phase: 'ocr',
        messageDe: 'OCR…',
        startedAt: '2026-01-01T00:00:00.000Z',
        pagesDone: 2,
        pagesTotal: 4,
      },
    });
    const failed = patchExtractedDataMeta(mid, {
      processing: {
        phase: 'failed',
        messageDe: 'Analyse abgebrochen',
        errorDe: 'Zeitüberschreitung',
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:05:00.000Z',
      },
      extractionStatus: 'failed',
    });
    expect(isExtractedDataV2(failed)).toBe(true);
    expect(containsPlaintextSensitiveExtract(failed)).toBe(false);
    expect(revealExtractedData(failed).extractedText).toContain('Mustermann');
  });

  it('heartbeat soft-timeout patch does not flatten to plaintext', () => {
    const mid = serializeExtractedDataForStore(sensitiveAnalysis);
    const hb = patchExtractedDataMeta(mid, {
      processing: {
        phase: 'ocr',
        messageDe: 'OCR dauert länger — Seite 1 von 4…',
        pagesDone: 1,
        pagesTotal: 4,
        startedAt: '2026-01-01T00:00:00.000Z',
        heartbeatAt: '2026-01-01T00:03:00.000Z',
      },
      extractionStatus: 'processing',
    });
    expect(isExtractedDataV2(hb)).toBe(true);
    expect(hb).not.toContain('Mustermann');
  });
});

describe('legacy v1 migration (RUN 2.2 P0-2)', () => {
  it('migrates plaintext v1 to v2 without destroying on idempotent re-run', () => {
    const legacy = JSON.stringify({
      isTaxRelevant: true,
      extractedText: 'legacy plaintext Brutto 999,00 EUR',
      taxAmount: 999,
      extractionStatus: 'ok',
    });
    const first = migrateOneExtractedDataToV2(legacy);
    expect(first.status).toBe('migrated');
    expect(first.value).toBeTruthy();
    expect(isExtractedDataV2(first.value)).toBe(true);
    expect(containsPlaintextSensitiveExtract(first.value)).toBe(false);

    const second = migrateOneExtractedDataToV2(first.value);
    expect(second.status).toBe('already_v2');
  });

  it('dry-run plan reports counts and produces no updates', () => {
    const rows = [
      {
        id: 'a',
        extractedData: JSON.stringify({
          extractedText: 'plain A with enough chars for heuristic',
          taxAmount: 1,
        }),
      },
      {
        id: 'b',
        extractedData: serializeExtractedDataForStore({ taxAmount: 2 }),
      },
      { id: 'c', extractedData: null },
    ];
    const { report, updates } = planExtractedDataV2Migration(rows, {
      dryRun: true,
    });
    expect(report.dryRun).toBe(true);
    expect(report.scanned).toBe(3);
    expect(report.alreadyV2).toBe(1);
    expect(report.skippedEmpty).toBe(1);
    expect(report.migrated).toBe(1);
    expect(updates).toEqual([]);
  });

  it('apply plan returns updates but never double-encrypts v2', () => {
    const v2 = serializeExtractedDataForStore({
      extractedText: 'already protected payload text long enough',
      taxAmount: 50,
    });
    const { report, updates } = planExtractedDataV2Migration(
      [
        {
          id: 'legacy',
          extractedData: JSON.stringify({
            extractedText: 'needs migrate long enough text',
            pages: [{ page: 1, text: 'quote long enough xx' }],
          }),
        },
        { id: 'v2', extractedData: v2 },
      ],
      { dryRun: false }
    );
    expect(report.migrated).toBe(1);
    expect(report.alreadyV2).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0].id).toBe('legacy');
    expect(isExtractedDataV2(updates[0].extractedData)).toBe(true);
  });
});
