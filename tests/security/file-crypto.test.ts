import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  encryptFileBuffer,
  decryptFileBuffer,
  isEncryptedFileBuffer,
  FILE_ENC_MAGIC,
} from '@/lib/security/file-crypto';

describe('file-crypto at-rest', () => {
  const prevKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY = 'test-encryption-key-32chars-min!!';
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = prevKey;
  });

  it('round-trips plaintext and uses magic header', () => {
    const plain = Buffer.from('%PDF-1.4 fictional beleg content');
    const enc = encryptFileBuffer(plain);
    expect(isEncryptedFileBuffer(enc)).toBe(true);
    expect(enc.subarray(0, 6).equals(FILE_ENC_MAGIC)).toBe(true);
    expect(decryptFileBuffer(enc).equals(plain)).toBe(true);
  });

  it('passes through legacy plaintext', () => {
    const plain = Buffer.from('not-encrypted');
    expect(decryptFileBuffer(plain).equals(plain)).toBe(true);
    expect(isEncryptedFileBuffer(plain)).toBe(false);
  });
});
