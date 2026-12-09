import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  clearJtiMemoryStore,
  consumeJti,
  jtiRequiresRedis,
  isJtiMemoryFallbackAllowed,
} from '@/lib/auth/jti-store';

describe('jti-store production fail-closed', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevRedis = process.env.REDIS_URL;
  const prevAllow = process.env.JTI_ALLOW_MEMORY_FALLBACK;

  beforeEach(() => {
    clearJtiMemoryStore();
  });

  afterEach(() => {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevRedis === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevRedis;
    if (prevAllow === undefined) delete process.env.JTI_ALLOW_MEMORY_FALLBACK;
    else process.env.JTI_ALLOW_MEMORY_FALLBACK = prevAllow;
  });

  it('requires Redis in production unless explicit memory fallback', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.REDIS_URL;
    delete process.env.JTI_ALLOW_MEMORY_FALLBACK;
    expect(jtiRequiresRedis()).toBe(true);
    expect(isJtiMemoryFallbackAllowed()).toBe(false);
  });

  it('allows memory when JTI_ALLOW_MEMORY_FALLBACK=true', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.REDIS_URL;
    process.env.JTI_ALLOW_MEMORY_FALLBACK = 'true';
    expect(jtiRequiresRedis()).toBe(false);
  });

  it('fails closed on consume without Redis in production', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.REDIS_URL;
    delete process.env.JTI_ALLOW_MEMORY_FALLBACK;
    // Module already evaluated redisUnavailable — consume still fail-closes via jtiRequiresRedis()
    const ok = await consumeJti('prod-fail-closed-' + Math.random(), 60_000);
    expect(ok).toBe(false);
  });
});
