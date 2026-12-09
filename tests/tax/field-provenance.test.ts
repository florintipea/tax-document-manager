import { describe, expect, it } from 'vitest';
import {
  confirmAllPending,
  deriveTrustLevel,
  filterProfileForExport,
  isExportEligibleField,
  isUserConfirmedField,
  markPendingReview,
  markUserConfirmed,
  normalizeProvenanceEntry,
  parseProfileFieldMeta,
  provenanceLabelDe,
  shouldOverwriteField,
} from '@/lib/tax/field-provenance';

describe('field provenance 3-state', () => {
  it('normalizes legacy prior_bescheid → pending_review', () => {
    const n = normalizeProvenanceEntry({
      source: 'prior_bescheid',
      needsReview: true,
      confidence: 0.6,
    });
    expect(n?.status).toBe('pending_review');
    expect(n?.needsReview).toBe(true);
    expect(provenanceLabelDe(n!)).toMatch(/Prüfung/i);
  });

  it('normalizes legacy source=user → user_confirmed', () => {
    const n = normalizeProvenanceEntry({
      source: 'user',
      needsReview: false,
      confidence: 1,
    });
    expect(n?.status).toBe('user_confirmed');
    expect(isUserConfirmedField({ vorname: n! }, 'vorname')).toBe(true);
    expect(isExportEligibleField({ vorname: n! }, 'vorname')).toBe(true);
  });

  it('confirmAllPending flips pending → user_confirmed', () => {
    const meta = {
      vorname: markPendingReview({ confidence: 0.5 }),
      idNr: markPendingReview({ confidence: 0.7 }),
    };
    const next = confirmAllPending(meta);
    expect(next.vorname.status).toBe('user_confirmed');
    expect(next.idNr.status).toBe('user_confirmed');
    expect(next.vorname.needsReview).toBe(false);
  });

  it('filterProfileForExport excludes pending_review', () => {
    const profile = {
      vorname: 'Alex',
      nachname: 'Demo',
      steuerklasse: 'III',
    };
    const meta = parseProfileFieldMeta(
      JSON.stringify({
        vorname: markUserConfirmed(null),
        nachname: markPendingReview(),
        steuerklasse: markPendingReview({ relevanceUnclear: true }),
      })
    );
    const { includedKeys, excludedKeys } = filterProfileForExport(profile, meta, {
      treatMissingMetaAsConfirmed: false,
    });
    expect(includedKeys).toContain('vorname');
    expect(excludedKeys).toContain('nachname');
    expect(excludedKeys).toContain('steuerklasse');
  });

  it('markPendingReview sets importedAt and zur Prüfung', () => {
    const p = markPendingReview({
      relevanceUnclear: true,
      confidence: 0.3,
      year: 2024,
    });
    expect(p.status).toBe('pending_review');
    expect(p.relevanceUnclear).toBe(true);
    expect(p.importedAt).toBeTruthy();
    expect(p.year).toBe(2024);
    expect(p.trust).toBe('low');
    expect(provenanceLabelDe(p)).toMatch(/unklar/i);
  });

  it('does not overwrite user_confirmed facts', () => {
    const meta = {
      vorname: markUserConfirmed(null),
      nachname: markPendingReview({ year: 2024 }),
    };
    expect(shouldOverwriteField(meta, 'vorname')).toBe(false);
    expect(shouldOverwriteField(meta, 'nachname')).toBe(true);
    expect(shouldOverwriteField(meta, 'missing')).toBe(true);
    expect(deriveTrustLevel('user_confirmed')).toBe('high');
  });
});
