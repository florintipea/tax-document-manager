import { describe, expect, it } from 'vitest';
import {
  containsPlaintextSensitiveExtract,
  patchExtractedDataMeta,
  revealExtractedData,
  serializeExtractedDataForStore,
  summarizeExtractedDataForLog,
} from '@/lib/documents/extracted-data-store';

describe('extracted-data-store (P0-1)', () => {
  it('encrypts sensitive pages / quotes / amounts out of stored JSON', () => {
    const analysis = {
      isTaxRelevant: true,
      confidence: 0.8,
      extractionStatus: 'ok',
      taxAmount: 1234.56,
      year: 2024,
      extractedText: 'Lohnabrechnung Brutto 1.234,56 EUR Festsetzung',
      pages: [{ page: 1, text: 'Brutto 1.234,56 EUR' }],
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

    const stored = serializeExtractedDataForStore(analysis);
    expect(containsPlaintextSensitiveExtract(stored)).toBe(false);
    expect(stored).not.toContain('1.234,56');
    expect(stored).not.toContain('Brutto');
    expect(stored).toContain('"storeVersion":2');
    expect(stored).toContain('"protected"');

    const logLine = summarizeExtractedDataForLog(stored);
    expect(logLine).not.toContain('Brutto');
    expect(logLine).toContain('protectedPresent');

    const revealed = revealExtractedData(stored);
    expect(revealed.taxAmount).toBe(1234.56);
    expect(revealed.pages).toEqual([{ page: 1, text: 'Brutto 1.234,56 EUR' }]);
    expect(
      (revealed.extraction as { fields: Array<{ evidence: { quote: string } }> })
        .fields[0].evidence.quote
    ).toContain('1.234,56');
  });

  it('reads legacy plaintext v1 backward-compatibly', () => {
    const legacy = JSON.stringify({
      isTaxRelevant: true,
      confidence: 0.5,
      extractedText: 'legacy plaintext',
      extractionStatus: 'ok',
    });
    const revealed = revealExtractedData(legacy);
    expect(revealed.storeVersion).toBe(1);
    expect(revealed.extractedText).toBe('legacy plaintext');
  });

  it('patchExtractedDataMeta on V1 preserves { taxAmount, year, category } into encrypted V2', () => {
    const v1 = JSON.stringify({
      taxAmount: 1234.56,
      year: 2024,
      category: 'Werbungskosten',
      isTaxRelevant: true,
      extractionStatus: 'ok',
    });

    const patched = patchExtractedDataMeta(v1, {
      processing: {
        phase: 'analyzing',
        messageDe: 'läuft',
        startedAt: '2026-03-10T00:00:00.000Z',
      },
    });

    expect(patched).toContain('"storeVersion":2');
    expect(patched).not.toContain('1234.56');
    expect(patched).not.toContain('Werbungskosten');
    expect(containsPlaintextSensitiveExtract(patched)).toBe(false);

    const revealed = revealExtractedData(patched);
    expect(revealed.taxAmount).toBe(1234.56);
    expect(revealed.year).toBe(2024);
    expect(revealed.category).toBe('Werbungskosten');
    expect(
      (revealed.processing as { phase?: string } | undefined)?.phase
    ).toBe('analyzing');
  });
});
