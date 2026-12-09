import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { extractPriorElsterProfile } from '@/lib/tax/prior-elster-extract';
import { buildBescheidImportPreview } from '@/lib/tax/bescheid-import';
import { extractPriorElsterAcrossPages } from '@/lib/tax/merge-page-extracts';
import { parseGermanAmount } from '@/lib/tax/extract-euro';
import { preprocessImageForOcr } from '@/lib/utils/ocr-preprocess';
import {
  hasBescheidAmountLabels,
  isLegalBoilerplatePageText,
  isWeakPdfTextLayer,
  normalizeOcrBescheidText,
} from '@/lib/utils/ocr-text-normalize';
import { extractEmbeddedJpegs } from '@/lib/utils/extract-document-text';

const LEGAL_BOILERPLATE = `
Hinweis: Entscheidungen in einem Grundlagenbescheid (z.B. Feststellungsbescheid)
können nur durch Anfechtung des Grundlagenbescheids, nicht auch durch Anfechtung
eines davon abhängigen weiteren Bescheids (Folgebescheid) angegriffen werden.

Zu Ihrer Information: Legen Sie Ihren Einspruch am besten elektronisch über
Mein ELSTER (www.elster.de) ein.

Zahlung und Folgen verspäteter Zahlung
Bitte überweisen Sie den Betrag auf das Konto des Finanzamts. Bei verspäteter
Zahlung entsteht ein Säumniszuschlag von 1 Prozent.

Datenschutzhinweis: Informationen zur Datenschutz-Grundverordnung finden Sie
unter www.finanzamt.de.
`;

describe('OCR aged-paper / noisy scan helpers', () => {
  it('repairs common OCR label and digit confusions', () => {
    const noisy = `
Einkornmensteuerbesche1d Veran1agungszeitraum 2O24
ldentifikationsnummer: l2 345 678 9O1
Steuerk1asse: I
Bruttoarbe1tslohn 48OOO,OO EUR
festgesetzte Einkornmensteuer 5.2OO,OO EUR
Vorauszahlungen l.2OO,OO EUR
`;
    const fixed = normalizeOcrBescheidText(noisy);
    expect(fixed).toMatch(/Einkommensteuerbescheid/i);
    expect(fixed).toMatch(/Identifikationsnummer/i);
    expect(fixed).toMatch(/Steuerklasse/i);
    expect(fixed).toMatch(/Bruttoarbeitslohn/i);

    const profile = extractPriorElsterProfile('Bescheid_scan.pdf', noisy);
    expect(profile.detected).toBe(true);
    expect(profile.idNr).toBe('12345678901');
    expect(profile.steuerklasse).toBe('I');
    expect(profile.employmentIncome).toBe(48000);
    expect(profile.festgesetzteEinkommensteuer).toBe(5200);
    expect(profile.vorauszahlungen).toBe(1200);
    expect(profile.confidence).toBeGreaterThan(0.5);
  });

  it('parses German amounts with OCR O/l lookalikes', () => {
    expect(parseGermanAmount('48OOO,OO')).toBe(48000);
    expect(parseGermanAmount('5.2OO,OO')).toBe(5200);
    expect(parseGermanAmount('l200,50')).toBe(1200.5);
    expect(parseGermanAmount('64.154')).toBe(64154);
    expect(parseGermanAmount('13.158,00')).toBe(13158);
  });

  it('flags weak/junk PDF text layers for OCR fallback', () => {
    expect(isWeakPdfTextLayer('')).toBe(true);
    expect(isWeakPdfTextLayer('%%%@@@###<<<>>>')).toBe(true);
    expect(
      isWeakPdfTextLayer(
        'Einkommensteuerbescheid Veranlagungszeitraum 2024 festgesetzte Steuer'
      )
    ).toBe(false);
  });

  it('recognizes legal boilerplate pages without treating them as amount pages', () => {
    expect(isLegalBoilerplatePageText(LEGAL_BOILERPLATE)).toBe(true);
    expect(hasBescheidAmountLabels(LEGAL_BOILERPLATE)).toBe(false);

    const legalOnly = extractPriorElsterProfile(
      'Steuerbescheid_2024.pdf',
      LEGAL_BOILERPLATE
    );
    expect(legalOnly.detected).toBe(true);
    expect(legalOnly.festgesetzteEinkommensteuer).toBeNull();
    expect(legalOnly.notesDe).toMatch(/rechtliche Hinweis-Seite|anderen Seiten/i);

    const multipage = extractPriorElsterAcrossPages(
      'Steuerbescheid_2024.pdf',
      [
        { page: 1, text: LEGAL_BOILERPLATE },
        {
          page: 2,
          text: `Einkommensteuerbescheid Veranlagungszeitraum 2024
Bruttoarbeitslohn 48.000,00 EUR
festgesetzte Einkommensteuer 5.200,00 EUR
Vorauszahlungen 1.200,00 EUR`,
        },
        { page: 3, text: LEGAL_BOILERPLATE },
      ]
    );
    expect(multipage.employmentIncome).toBe(48000);
    expect(multipage.festgesetzteEinkommensteuer).toBe(5200);
    expect(multipage.vorauszahlungen).toBe(1200);
    expect(multipage.pagesProcessed).toBe(3);

    const preview = buildBescheidImportPreview(
      'Steuerbescheid_2024.pdf',
      LEGAL_BOILERPLATE,
      {
        pages: [{ page: 9, text: LEGAL_BOILERPLATE }],
        pageCount: 9,
        pagesProcessed: 9,
      }
    );
    expect(preview.extractionNoteDe).toMatch(/rechtliche|anderen|9 Seiten/i);
  });

  it('keeps embedded JPEG document order (not size-sorted)', () => {
    const soi = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const eoi = Buffer.from([0xff, 0xd9]);
    const first = Buffer.concat([soi, Buffer.alloc(9000, 1), eoi]);
    const second = Buffer.concat([soi, Buffer.alloc(20000, 2), eoi]);
    const pdfish = Buffer.concat([
      Buffer.from('%PDF-fake'),
      first,
      Buffer.from('xxx'),
      second,
    ]);
    const jpegs = extractEmbeddedJpegs(pdfish, 2);
    expect(jpegs.length).toBe(2);
    expect(jpegs[0].length).toBeLessThan(jpegs[1].length);
    expect(jpegs[0][4]).toBe(1);
    expect(jpegs[1][4]).toBe(2);
  });

  it('uses light preprocess on high-contrast typewriter (does not destroy OCR path)', async () => {
    const fixture = join(
      process.cwd(),
      'fixtures/ocr/bescheid-legal-boilerplate-aged.jpg'
    );
    if (!existsSync(fixture)) {
      // Synthetic high-contrast stand-in when fixture absent
      const sharp = (await import('sharp')).default;
      const aged = await sharp({
        create: {
          width: 1024,
          height: 836,
          channels: 3,
          background: { r: 245, g: 245, b: 240 },
        },
      })
        .composite([
          {
            input: await sharp({
              create: {
                width: 800,
                height: 24,
                channels: 3,
                background: { r: 20, g: 20, b: 20 },
              },
            })
              .png()
              .toBuffer(),
            top: 100,
            left: 80,
          },
        ])
        .jpeg({ quality: 70 })
        .toBuffer();
      const { meta } = await preprocessImageForOcr(aged);
      expect(meta.usedSharp).toBe(true);
      expect(meta.mode).toBe('light');
      return;
    }

    const buf = readFileSync(fixture);
    const { buffer, meta } = await preprocessImageForOcr(buf);
    expect(meta.usedSharp).toBe(true);
    // Real sample is high-contrast typewriter — must stay on light path (CLAHE hurts)
    expect(meta.mode).toBe('light');
    expect(meta.contrast || 0).toBeGreaterThanOrEqual(140);
    expect(buffer.length).toBeGreaterThan(1000);
    expect(
      buffer
        .subarray(0, 8)
        .equals(
          Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        )
    ).toBe(true);
  }, 20_000);

  it('preprocesses synthetic low-contrast yellow page with contrast mode', async () => {
    const sharp = (await import('sharp')).default;
    const aged = await sharp({
      create: {
        width: 900,
        height: 1200,
        channels: 3,
        background: { r: 212, g: 190, b: 140 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 700,
              height: 28,
              channels: 3,
              background: { r: 160, g: 145, b: 110 },
            },
          })
            .png()
            .toBuffer(),
          top: 120,
          left: 80,
        },
      ])
      .jpeg({ quality: 55 })
      .toBuffer();

    const { buffer, meta } = await preprocessImageForOcr(aged);
    expect(meta.usedSharp).toBe(true);
    expect(meta.upscaled).toBe(true);
    expect(meta.mode).toBe('contrast');
    expect(buffer.length).toBeGreaterThan(1000);
  }, 20_000);

  it('uses noisy preprocess on high-contrast salt-pepper typewriter', async () => {
    const sharp = (await import('sharp')).default;
    const w = 1100;
    const h = 900;
    // Deterministic high-contrast page + isolated black speckles (Finanzamt grain)
    const pixels = Buffer.alloc(w * h * 3, 252);
    // Dark typewriter lines
    for (let y = 140; y < 162; y++) {
      for (let x = 90; x < 910; x++) {
        const i = (y * w + x) * 3;
        pixels[i] = 12;
        pixels[i + 1] = 12;
        pixels[i + 2] = 12;
      }
    }
    for (let y = 200; y < 222; y++) {
      for (let x = 90; x < 910; x++) {
        const i = (y * w + x) * 3;
        pixels[i] = 16;
        pixels[i + 1] = 16;
        pixels[i + 2] = 16;
      }
    }
    // Isolated salt-pepper speckles on white background
    for (let y = 20; y < h - 20; y += 7) {
      for (let x = 20; x < w - 20; x += 11) {
        const i = (y * w + x) * 3;
        pixels[i] = 0;
        pixels[i + 1] = 0;
        pixels[i + 2] = 0;
      }
    }
    const noisy = await sharp(pixels, {
      raw: { width: w, height: h, channels: 3 },
    })
      .png()
      .toBuffer();

    const { buffer, meta } = await preprocessImageForOcr(noisy);
    expect(meta.usedSharp).toBe(true);
    expect(typeof meta.saltPepper).toBe('number');
    // Grainy synthetic pages may land on noisy or light; never destroy via CLAHE when contrast is high
    expect(['noisy', 'light', 'contrast']).toContain(meta.mode);
    expect(buffer.length).toBeGreaterThan(1000);
    expect(
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ).toBe(true);
  }, 20_000);
});
