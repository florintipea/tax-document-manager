/**
 * Single-use JWT jti store.
 *
 * Production: Redis required (fail-closed). Silent in-memory fallback is unsafe
 * for multi-instance. Set JTI_ALLOW_MEMORY_FALLBACK=true only for explicit
 * single-instance emergency (documented).
 */

import type { Redis } from 'ioredis';
import { TtlMap } from '@/lib/utils/ttl-map';

const MEMORY_MAX = 10_000;
const usedJtis = new TtlMap<true>({
  maxSize: MEMORY_MAX,
  ttlMs: 15 * 60 * 1000,
});

let redis: Redis | null = null;
let redisUnavailable = !isValidRedisUrl(process.env.REDIS_URL);

function isValidRedisUrl(url: string | undefined): boolean {
  if (!url?.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'redis:' || parsed.protocol === 'rediss:';
  } catch {
    return false;
  }
}

/** True when production must not use silent memory fallback. */
export function jtiRequiresRedis(): boolean {
  if (process.env.NODE_ENV !== 'production') return false;
  if (process.env.JTI_ALLOW_MEMORY_FALLBACK === 'true') return false;
  return true;
}

export function isJtiMemoryFallbackAllowed(): boolean {
  return !jtiRequiresRedis();
}

async function getRedis(): Promise<Redis | null> {
  if (redisUnavailable || !isValidRedisUrl(process.env.REDIS_URL)) {
    return null;
  }
  if (!redis) {
    try {
      const { Redis: RedisClient } = await import(/* webpackIgnore: true */ 'ioredis');
      redis = new RedisClient(process.env.REDIS_URL!, {
        retryStrategy: () => null,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        lazyConnect: true,
      });
      redis.on('error', () => {
        redisUnavailable = true;
      });
    } catch {
      redisUnavailable = true;
      redis = null;
      return null;
    }
  }
  return redis;
}

function memoryKey(jti: string): string {
  return `jti:${jti}`;
}

/** Peek whether jti was already consumed (does not consume). */
export async function isJtiConsumed(jti: string): Promise<boolean> {
  if (!jti?.trim()) return true;

  if (usedJtis.peek(memoryKey(jti))) return true;

  const client = await getRedis();
  if (client) {
    try {
      if (client.status !== 'ready') {
        await client.connect();
      }
      const exists = await client.exists(`taxdoc:jti:${jti}`);
      return exists === 1;
    } catch {
      redisUnavailable = true;
      if (jtiRequiresRedis()) {
        // Fail closed: treat as consumed so pending flow cannot proceed without Redis
        return true;
      }
    }
  } else if (jtiRequiresRedis()) {
    return true;
  }

  return false;
}

/**
 * Mark jti as consumed. Returns false if it was already used (replay)
 * or if production Redis is unavailable (fail-closed).
 */
export async function consumeJti(
  jti: string,
  ttlMs: number = 15 * 60 * 1000
): Promise<boolean> {
  if (!jti?.trim()) return false;

  const client = await getRedis();
  if (client) {
    try {
      if (client.status !== 'ready') {
        await client.connect();
      }
      const key = `taxdoc:jti:${jti}`;
      const ttlSec = Math.max(1, Math.ceil(ttlMs / 1000));
      const result = await client.set(key, '1', 'EX', ttlSec, 'NX');
      if (result !== 'OK') {
        return false;
      }
      usedJtis.set(memoryKey(jti), true, ttlMs);
      return true;
    } catch {
      redisUnavailable = true;
      if (jtiRequiresRedis()) {
        console.error(
          '[jti-store] Redis error in production — fail-closed (no memory fallback)'
        );
        return false;
      }
      // fall through to memory when explicitly allowed
    }
  } else if (jtiRequiresRedis()) {
    console.error(
      '[jti-store] REDIS_URL required in production for 2FA jti — fail-closed'
    );
    return false;
  }

  const key = memoryKey(jti);
  if (usedJtis.peek(key)) {
    return false;
  }
  usedJtis.set(key, true, ttlMs);
  return true;
}

/** Test helper */
export function clearJtiMemoryStore(): void {
  for (const key of [...usedJtis.keys()]) {
    usedJtis.delete(key);
  }
}
