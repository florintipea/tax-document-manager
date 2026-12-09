import { describe, expect, it } from 'vitest';
import {
  decryptSensitiveUserFields,
  encryptSensitiveUserFields,
  protectPiiField,
  revealPiiField,
} from '@/lib/security/field-crypto';

describe('field-crypto PII helpers', () => {
  it('round-trips steuernummer/idNr via protect/reveal', () => {
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || 'test-secret-for-field-crypto-32chars!!';
    const protectedVal = protectPiiField('12/345/67890');
    expect(protectedVal).toBeTruthy();
    expect(protectedVal).not.toContain('12/345/67890');
    expect(revealPiiField(protectedVal)).toBe('12/345/67890');
  });

  it('leaves legacy plaintext readable', () => {
    expect(revealPiiField('legacy-plain')).toBe('legacy-plain');
  });

  it('encrypts sensitive user field map', () => {
    process.env.NEXTAUTH_SECRET =
      process.env.NEXTAUTH_SECRET || 'test-secret-for-field-crypto-32chars!!';
    const enc = encryptSensitiveUserFields({
      steuernummer: '99/111/22222',
      idNr: '12345678901',
      name: 'Ada',
    });
    expect(enc.name).toBe('Ada');
    expect(String(enc.steuernummer)).not.toContain('99/111');
    const dec = decryptSensitiveUserFields(enc);
    expect(dec.steuernummer).toBe('99/111/22222');
    expect(dec.idNr).toBe('12345678901');
  });
});
