import { describe, expect, it, beforeEach } from 'vitest';
import { clearJtiMemoryStore, consumeJti } from '@/lib/auth/jti-store';
import { generateBackupCodes } from '@/lib/security/encryption';

describe('2FA jti store + backup entropy', () => {
  beforeEach(() => {
    clearJtiMemoryStore();
  });

  it('consumes a jti only once', async () => {
    const jti = 'test-jti-' + Math.random().toString(36).slice(2);
    expect(await consumeJti(jti, 60_000)).toBe(true);
    expect(await consumeJti(jti, 60_000)).toBe(false);
  });

  it('generates high-entropy backup codes', () => {
    const codes = generateBackupCodes(10);
    expect(codes).toHaveLength(10);
    const hexOnly = codes[0].replace(/-/g, '');
    expect(hexOnly).toHaveLength(32); // 128-bit
    expect(new Set(codes).size).toBe(10);
  });
});
