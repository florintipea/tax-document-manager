import { describe, expect, it } from 'vitest';
import {
  FIELD_CORRECTION_STORE_VERSION,
  looksProtectedFieldCorrectionValue,
  protectFieldCorrectionRecord,
  protectFieldCorrectionValue,
  revealFieldCorrectionRecord,
  revealFieldCorrectionValue,
} from '@/lib/documents/field-correction-crypto';

describe('field-correction-crypto (RUN 2.2 P1-3)', () => {
  it('protects previousValue/correctedValue/note with versioned ciphertext', () => {
    const sealed = protectFieldCorrectionRecord({
      previousValue: '2023',
      correctedValue: '2024',
      note: 'Jahr korrigiert nach Bescheid',
    });
    expect(looksProtectedFieldCorrectionValue(sealed.previousValue)).toBe(true);
    expect(looksProtectedFieldCorrectionValue(sealed.correctedValue)).toBe(true);
    expect(looksProtectedFieldCorrectionValue(sealed.note)).toBe(true);
    expect(sealed.previousValue).toContain(`fc:v${FIELD_CORRECTION_STORE_VERSION}:`);
    expect(sealed.correctedValue).not.toBe('2024');
    expect(sealed.note).not.toContain('Bescheid');

    const revealed = revealFieldCorrectionRecord(sealed);
    expect(revealed.previousValue).toBe('2023');
    expect(revealed.correctedValue).toBe('2024');
    expect(revealed.note).toBe('Jahr korrigiert nach Bescheid');
  });

  it('is idempotent (no double encrypt)', () => {
    const once = protectFieldCorrectionValue('48.000,00');
    const twice = protectFieldCorrectionValue(once);
    expect(twice).toBe(once);
    expect(revealFieldCorrectionValue(twice)).toBe('48.000,00');
  });

  it('reads legacy plaintext authorized', () => {
    expect(revealFieldCorrectionValue('legacy plain')).toBe('legacy plain');
  });
});
