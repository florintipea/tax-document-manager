import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { extractPriorElsterProfile } from '@/lib/tax/prior-elster-extract';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import { buildBescheidAmountBreakdown } from '@/lib/tax/bescheid-amounts';
import {
  parseGermanAmount,
  extractLabeledAmount,
  extractLabeledAmounts,
} from '@/lib/tax/extract-euro';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';

const FIXTURE = join(
  process.cwd(),
  'fixtures/ocr/bescheid-finanzamt-typewriter-ocr.txt'
);

describe('Finanzamt typewriter Bescheid OCR fixtures', () => {
  const raw = readFileSync(FIXTURE, 'utf8');
  // Drop comment header lines
  const ocrText = raw
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n');

  it('normalizes spaced headers and dotted leaders', () => {
    const fixed = normalizeOcrBescheidText(ocrText);
    expect(fixed).toMatch(/Vorauszahlungen/i);
    expect(fixed).toMatch(/Besteuerungsgrundlagen/i);
    expect(fixed).toMatch(/Einkommensteuer/i);
    expect(hasBescheidAmountLabels(fixed)).toBe(true);
  });

  it('parses German thousands without decimals (Besteuerungsgrundlagen)', () => {
    expect(parseGermanAmount('64.154')).toBe(64154);
    expect(parseGermanAmount('13.158,00')).toBe(13158);
    expect(parseGermanAmount('1.864,07')).toBe(1864.07);
    expect(
      extractLabeledAmount(
        'Festgesetzt werden .... 13.158,00    16,00',
        /Festgesetzt\s+werden/
      )
    ).toBe(13158);
  });

  it('reads Ehemann / Ehefrau Brutto columns', () => {
    const cols = extractLabeledAmounts(
      'Bruttoarbeitslohn ............ 65.382       18.346',
      /Bruttoarbeitslohn/,
      3
    );
    expect(cols[0]).toBe(65382);
    expect(cols[1]).toBe(18346);
  });

  it('extracts key Art der Steuerfestsetzung + Besteuerungsgrundlagen fields', () => {
    const profile = extractPriorElsterProfile(
      'Einkommensteuerbescheid_2024.pdf',
      ocrText
    );
    expect(profile.detected).toBe(true);
    expect(profile.sourceYear).toBe(2024);
    expect(profile.deFilingMode).toBe('zusammen');
    expect(profile.numberOfChildren).toBe(2);

    expect(profile.festgesetzteEinkommensteuer).toBe(13158);
    expect(profile.taxWithheld).toBe(331);
    expect(profile.foreignWithholdingTax).toBe(2846);
    expect(profile.isCrossBorder).toBe(true);
    expect(profile.workCountry).toBe('CH');
    expect(profile.vorauszahlungen).toBe(8099);
    expect(profile.erstattungOderNachzahlung).toBe(1864.07);

    expect(profile.employmentIncome).toBe(65382);
    expect(profile.spouseIncome).toBe(18346);
    expect(profile.summeEinkuenfte).toBe(88752);
    expect(profile.zuVersteuerndesEinkommen).toBe(74297);
    expect(profile.verspaetungszuschlag).toBe(75);
    expect(profile.nachzahlungszinsen).toBe(16);
    expect(profile.hasRentalIncome).toBe(true);
    expect(profile.hasCapitalIncome).toBe(true);
    expect(profile.hasBusinessIncome).toBe(true);
  });

  it('treats Rechtsbehelfsbelehrung as legal page without amount fields', () => {
    const legal = `
R e c h t s b e h e l f s b e l e h r u n g
Gegen diesen Bescheid kann innerhalb eines Monats Einspruch eingelegt werden.
Zuständig ist das Finanzamt. Klage vor dem Finanzgericht ist möglich.
`;
    const fixed = normalizeOcrBescheidText(legal);
    expect(fixed).toMatch(/Rechtsbehelfsbelehrung/i);
    expect(isLegalBoilerplatePageText(fixed)).toBe(true);
    expect(hasBescheidAmountLabels(fixed)).toBe(false);
  });

  it('builds pending_review import preview with mapped labels', () => {
    const preview = buildBescheidImportPreview(
      'Einkommensteuerbescheid_2024.pdf',
      ocrText,
      { documentId: 'fixture-finanzamt' }
    );
    expect(preview.detected).toBe(true);
    expect(preview.needsReview).toBe(true);
    expect(preview.sourceYear).toBe(2024);
    expect(preview.targetYear).toBe(2025);
    expect(preview.disclaimerDe).toMatch(/zur Prüfung|Hilfsmittel/i);

    const keys = preview.fields.map((f) => f.key);
    expect(keys).toContain('festgesetzteEinkommensteuer');
    expect(keys).toContain('employmentIncome');
    expect(keys).toContain('spouseIncome');
    expect(keys).toContain('summeEinkuenfte');
    expect(keys).toContain('taxWithheld');
    expect(keys).toContain('vorauszahlungen');
    expect(keys).toContain('erstattungOderNachzahlung');
    expect(keys).toContain('zuVersteuerndesEinkommen');
    expect(keys).toContain('foreignWithholdingTax');
    expect(keys).toContain('verspaetungszuschlag');
    expect(keys).toContain('nachzahlungszinsen');
    expect(keys).toContain('isCrossBorder');

    const breakdown = buildBescheidAmountBreakdown(
      'Einkommensteuerbescheid_2024.pdf',
      ocrText
    );
    expect(breakdown.primaryAmount).toBe(13158);
    const byKey = Object.fromEntries(
      breakdown.fields.map((f) => [f.key, f.value])
    );
    expect(byKey.zuVersteuerndesEinkommen).toBe(74297);
    expect(byKey.verspaetungszuschlag).toBe(75);
    expect(byKey.nachzahlungszinsen).toBe(16);
  });
});
