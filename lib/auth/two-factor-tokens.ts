import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { consumeJti, isJtiConsumed } from '@/lib/auth/jti-store';

function getJwtSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error('NEXTAUTH_SECRET is required for two-factor authentication');
  }
  return secret;
}

export function createPending2FAToken(userId: string, rememberMe: boolean): string {
  return jwt.sign(
    { userId, rememberMe, purpose: '2fa-pending', jti: randomUUID() },
    getJwtSecret(),
    { expiresIn: '5m' }
  );
}

/**
 * Parse pending 2FA token WITHOUT consuming jti.
 * Allows wrong TOTP retries until consumePending2FAToken after success.
 */
export async function parsePending2FAToken(
  token: string
): Promise<{ userId: string; rememberMe: boolean; jti: string } | null> {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
    if (payload.purpose !== '2fa-pending' || typeof payload.userId !== 'string') {
      return null;
    }
    const jti = typeof payload.jti === 'string' ? payload.jti : null;
    if (!jti) return null;
    if (await isJtiConsumed(jti)) return null;
    return {
      userId: payload.userId,
      rememberMe: payload.rememberMe === true,
      jti,
    };
  } catch {
    return null;
  }
}

/** Consume pending jti only after successful TOTP/backup verification. */
export async function consumePending2FAToken(jti: string): Promise<boolean> {
  return consumeJti(jti, 10 * 60 * 1000);
}

/**
 * @deprecated Prefer parsePending2FAToken + consumePending2FAToken after TOTP.
 * Kept for any callers that still expect verify+consume in one step.
 */
export async function verifyPending2FAToken(
  token: string
): Promise<{ userId: string; rememberMe: boolean } | null> {
  const parsed = await parsePending2FAToken(token);
  if (!parsed) return null;
  // Do NOT consume here — callers that need old behavior should migrate.
  return {
    userId: parsed.userId,
    rememberMe: parsed.rememberMe,
  };
}

export function createTwoFactorLoginToken(userId: string, rememberMe: boolean): string {
  return jwt.sign(
    { userId, rememberMe, purpose: '2fa-complete', jti: randomUUID() },
    getJwtSecret(),
    { expiresIn: '2m' }
  );
}

export async function verifyTwoFactorLoginToken(
  token: string
): Promise<{ userId: string; rememberMe: boolean } | null> {
  try {
    const payload = jwt.verify(token, getJwtSecret()) as jwt.JwtPayload;
    if (payload.purpose !== '2fa-complete' || typeof payload.userId !== 'string') {
      return null;
    }
    const jti = typeof payload.jti === 'string' ? payload.jti : null;
    if (!jti) return null;
    const ok = await consumeJti(jti, 5 * 60 * 1000);
    if (!ok) return null;
    return {
      userId: payload.userId,
      rememberMe: payload.rememberMe === true,
    };
  } catch {
    return null;
  }
}
