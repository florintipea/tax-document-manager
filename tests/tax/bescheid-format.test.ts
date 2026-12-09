import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  BESCHEID_FORMAT_CATALOG,
  EINKOMMENSTEUERBESCHEID_FORMAT,
  MUSTERBESCHEID_2024,
  detectBescheidSections,
  listBescheidFieldMappings,
  listMusterSections,
} from '@/lib/tax/bescheid-format';

describe('Bescheid format schema + Muster template', () => {
  it('exposes Finanzamt sections and Ehemann/Ehefrau columns', () => {
    expect(EINKOMMENSTEUERBESCHEID_FORMAT.columns.map((c) => c.id)).toEqual([
      'ehemann',
      'ehefrau',
      'insgesamt',
    ]);
    const ids = EINKOMMENSTEUERBESCHEID_FORMAT.sections.map((s) => s.id);
    expect(ids).toContain('festsetzung');
    expect(ids).toContain('art_der_steuerfestsetzung');
    expect(ids).toContain('besteuerungsgrundlagen');
    expect(ids).toContain('vorauszahlungen');
    expect(ids).toContain('jahresvorauszahlungen');
    expect(ids).toContain('einkuenfte_gewerbe');
    expect(ids).toContain('rechtsbehelfsbelehrung');
    expect(ids).toContain('sonderausgaben');
    expect(ids).toContain('zu_versteuerndes_einkommen');
    expect(EINKOMMENSTEUERBESCHEID_FORMAT.disclaimerDe).toMatch(/Hilfsmittel/i);
    expect(BESCHEID_FORMAT_CATALOG.length).toBeGreaterThanOrEqual(2);
  });

  it('maps Festsetzung labels to profile field keys', () => {
    const maps = listBescheidFieldMappings();
    const byLabel = Object.fromEntries(maps.map((m) => [m.labelDe, m.fieldKey]));
    expect(byLabel['Festgesetzt werden']).toBe('festgesetzteEinkommensteuer');
    expect(byLabel['ab Steuerabzug vom Lohn']).toBe('taxWithheld');
    expect(byLabel['Abzugsteuer Schweiz']).toBe('foreignWithholdingTax');
    expect(byLabel['noch zu zahlen']).toBe('erstattungOderNachzahlung');
    expect(byLabel['Bruttoarbeitslohn']).toBe('employmentIncome');
  });

  it('detects sections in Finanzamt OCR fixture text', () => {
    const raw = readFileSync(
      join(process.cwd(), 'fixtures/ocr/bescheid-finanzamt-typewriter-ocr.txt'),
      'utf8'
    );
    const text = raw
      .split('\n')
      .filter((l) => !l.startsWith('#'))
      .join('\n');
    const sections = detectBescheidSections(text);
    expect(sections).toContain('festsetzung');
    expect(sections).toContain('art_der_steuerfestsetzung');
    expect(sections).toContain('vorauszahlungen');
    expect(sections).toContain('jahresvorauszahlungen');
    expect(sections).toContain('einkuenfte_gewerbe');
    expect(sections).toContain('besteuerungsgrundlagen');
    expect(sections).toContain('sonderausgaben');
    expect(sections).toContain('verspaetungszuschlag');
    expect(sections).toContain('rechtsbehelfsbelehrung');
  });

  it('ships Musterbescheid sample with pending_review-oriented hints', () => {
    expect(MUSTERBESCHEID_2024.noticeDe).toMatch(/Musterbescheid|Hilfsmittel/i);
    expect(MUSTERBESCHEID_2024.profileHints.festgesetzteEinkommensteuer).toBe(
      13158
    );
    expect(MUSTERBESCHEID_2024.profileHints.employmentIncome).toBe(65382);
    expect(listMusterSections()).toContain('art_der_steuerfestsetzung');

    const json = JSON.parse(
      readFileSync(
        join(process.cwd(), 'fixtures/bescheid-muster/musterbescheid-2024.json'),
        'utf8'
      )
    );
    expect(json.sampleAmounts.nochZuZahlen ?? json.sampleAmounts.erstattungOderNachzahlung).toBe(
      1864.07
    );
  });
});
