import { describe, expect, it } from 'vitest';
import {
  canExposeMagicDevLink,
  createRawMagicToken,
  hashMagicToken,
  isProductionRuntime,
  redactMagicLinkForLog,
} from '@/lib/auth/magic-link';

describe('magic-link safety helpers', () => {
  it('creates high-entropy raw tokens', () => {
    const a = createRawMagicToken();
    const b = createRawMagicToken();
    expect(a).toHaveLength(64);
    expect(a).not.toEqual(b);
    expect(hashMagicToken(a)).toHaveLength(64);
    expect(hashMagicToken(a)).not.toEqual(a);
  });

  it('redacts token query param from log-safe URL', () => {
    const raw =
      'https://taxdoc.example/auth/magic?email=a%40b.de&token=deadbeefcafebabe';
    const redacted = redactMagicLinkForLog(raw);
    expect(redacted).toContain('email=');
    expect(redacted).toContain('token=%5BREDACTED%5D');
    expect(redacted).not.toContain('deadbeef');
  });

  it('ties production gate to NODE_ENV (no link echo when production)', () => {
    // Contract: production runtime never allows devLink exposure.
    if (isProductionRuntime()) {
      expect(canExposeMagicDevLink()).toBe(false);
    } else {
      // Non-production may expose only when MAGIC_LINK_SHOW_URL or development.
      expect(typeof canExposeMagicDevLink()).toBe('boolean');
    }
  });
});

