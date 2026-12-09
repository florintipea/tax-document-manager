/**
 * Magic-link helpers (zero-friction save). SMTP optional.
 * Production: never log or return raw magic links/tokens.
 */

import { createHash, randomBytes } from 'crypto';
import { db } from '@/lib/db/client';

const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 min

export function hashMagicToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function createRawMagicToken(): string {
  return randomBytes(32).toString('hex');
}

/** Safe for logs — never includes the raw token or full URL. */
export function redactMagicLinkForLog(link: string): string {
  try {
    const url = new URL(link);
    if (url.searchParams.has('token')) {
      url.searchParams.set('token', '[REDACTED]');
    }
    return url.toString();
  } catch {
    return '[magic-link redacted]';
  }
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * Dev-only link echo. Never in production, even if MAGIC_LINK_SHOW_URL is set.
 */
export function canExposeMagicDevLink(): boolean {
  if (isProductionRuntime()) return false;
  return process.env.MAGIC_LINK_SHOW_URL === 'true' || process.env.NODE_ENV === 'development';
}

export async function storeMagicLinkToken(email: string, rawToken: string): Promise<void> {
  const identifier = email.toLowerCase().trim();
  const token = hashMagicToken(rawToken);
  const expires = new Date(Date.now() + TOKEN_TTL_MS);

  // Clear prior tokens for this email
  await db.verificationToken.deleteMany({ where: { identifier } });
  await db.verificationToken.create({
    data: { identifier, token, expires },
  });
}

/**
 * Atomic consume: deleteMany with expiry guard so parallel requests
 * cannot both succeed (double-use).
 */
export async function consumeMagicLinkToken(
  email: string,
  rawToken: string
): Promise<boolean> {
  const identifier = email.toLowerCase().trim();
  const token = hashMagicToken(rawToken);

  const deleted = await db.verificationToken.deleteMany({
    where: {
      identifier,
      token,
      expires: { gt: new Date() },
    },
  });

  if (deleted.count === 1) return true;

  // Clean expired row if present
  await db.verificationToken
    .deleteMany({ where: { identifier, token } })
    .catch(() => undefined);
  return false;
}

export async function ensureUserForMagicLink(email: string): Promise<{
  id: string;
  email: string;
  name: string | null;
  role: string;
  twoFactorEnabled: boolean;
  tokenVersion: number;
}> {
  const normalized = email.toLowerCase().trim();
  let user = await db.user.findUnique({ where: { email: normalized } });
  if (!user) {
    // Placeholder password — magic-link only accounts; random unusable hash
    const bcrypt = await import('bcryptjs');
    const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
    user = await db.user.create({
      data: {
        email: normalized,
        name: normalized.split('@')[0] || 'TaxDoc',
        passwordHash,
        country: 'DE',
        language: 'de',
      },
    });
    try {
      await db.subscription.create({
        data: {
          userId: user.id,
          planId: 'trial',
          status: 'active',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        },
      });
    } catch {
      // non-fatal
    }
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    twoFactorEnabled: user.twoFactorEnabled,
    tokenVersion: user.tokenVersion,
  };
}

/** Best-effort email; returns whether a real send was attempted successfully. */
export async function trySendMagicLinkEmail(
  to: string,
  link: string
): Promise<{ sent: boolean; reason: string }> {
  const { trySendMail } = await import('@/lib/auth/mailer');
  return trySendMail({
    to,
    logTag: 'magic-link',
    subject: 'TaxDoc — Anmelde-Link (Magic Link)',
    text: `Hallo,\n\nmit diesem Link meldest du dich bei TaxDoc an (30 Min gültig):\n\n${link}\n\nKeine Steuerberatung. Keine Auto-Abgabe.\n\nTaxDoc`,
    html: `<p>Hallo,</p><p>mit diesem Link meldest du dich bei TaxDoc an (30&nbsp;Min gültig):</p><p><a href="${link}">Anmelden</a></p><p style="color:#666;font-size:12px">Keine Steuerberatung. Keine Auto-Abgabe.</p>`,
  });
}
