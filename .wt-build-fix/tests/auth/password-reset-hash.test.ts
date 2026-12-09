import { describe, expect, it } from 'vitest';
import {
  createResetToken,
  hashResetToken,
} from '@/lib/auth/password-reset';

describe('password-reset token hashing', () => {
  it('never stores plaintext — hash differs from raw and is sha256 hex', () => {
    const raw = createResetToken();
    const hashed = hashResetToken(raw);
    expect(raw).toHaveLength(64);
    expect(hashed).toHaveLength(64);
    expect(hashed).not.toEqual(raw);
    expect(hashed).toMatch(/^[a-f0-9]{64}$/);
    expect(hashResetToken(raw)).toEqual(hashed);
  });
});
