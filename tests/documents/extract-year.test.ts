import { describe, expect, it } from 'vitest';
import {
  extractYearReliable,
  provisionalYearForStorage,
} from '@/lib/documents/extract-year';

describe('extractYearReliable', () => {
  it('finds year in content', () => {
    const r = extractYearReliable('doc.pdf', 'Lohnsteuerbescheinigung 2024');
    expect(r).toEqual({ year: 2024, source: 'content', needsReview: false });
  });

  it('finds year in filename when content has none', () => {
    const r = extractYearReliable('Gehalt_2023.pdf', 'Monatsabrechnung');
    expect(r.year).toBe(2023);
    expect(r.source).toBe('filename');
    expect(r.needsReview).toBe(false);
  });

  it('prefers ESt assessment year over Vorauszahlung years in filename', () => {
    const r = extractYearReliable(
      'Bescheid ESt 2024 + VZ 2026+2027+2028.pdf',
      ''
    );
    expect(r.year).toBe(2024);
    expect(r.source).toBe('filename');
    expect(r.needsReview).toBe(false);
  });

  it('marks unknown instead of silently assuming current year', () => {
    const r = extractYearReliable('scan.pdf', 'Rechnung ohne Jahresangabe');
    expect(r.year).toBeNull();
    expect(r.source).toBe('unknown');
    expect(r.needsReview).toBe(true);
    // Storage may use provisional year — but result itself is unknown
    expect(provisionalYearForStorage(r)).toBe(new Date().getFullYear());
  });
});
