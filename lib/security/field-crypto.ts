/**
 * At-rest encryption helpers for sensitive string fields (Steuernummer, IdNr, extracted text).
 * Legacy plaintext rows remain readable (reveal falls back).
 */

import { protectSecret, revealSecret } from '@/lib/security/credentials';

const PII_PREFIX = 'pii:v1:';

export function looksEncryptedField(value: string): boolean {
  if (value.startsWith(PII_PREFIX)) return true;
  if (value.startsWith('enc:')) return true;
  // AES-GCM payload from ENCRYPTION_KEY path: iv:tag:cipher
  return /^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/i.test(value);
}

export function protectPiiField(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(PII_PREFIX) || looksEncryptedField(trimmed)) {
    return trimmed;
  }
  return `${PII_PREFIX}${protectSecret(trimmed)}`;
}

export function revealPiiField(value: string | null | undefined): string | null {
  if (value == null) return null;
  if (!value.trim()) return null;
  try {
    if (value.startsWith(PII_PREFIX)) {
      return revealSecret(value.slice(PII_PREFIX.length));
    }
    if (looksEncryptedField(value)) {
      return revealSecret(value);
    }
  } catch (error) {
    console.error('[field-crypto] decrypt failed — returning null');
    return null;
  }
  // Legacy plaintext
  return value;
}

const SENSITIVE_USER_KEYS = [
  'steuernummer',
  'idNr',
  'partnerSteuernummer',
  'partnerIdNr',
] as const;

export type SensitiveUserKey = (typeof SENSITIVE_USER_KEYS)[number];

export function encryptSensitiveUserFields<T extends Record<string, unknown>>(
  data: T
): T {
  const out = { ...data };
  for (const key of SENSITIVE_USER_KEYS) {
    if (key in out && typeof out[key] === 'string') {
      (out as Record<string, unknown>)[key] = protectPiiField(out[key] as string);
    } else if (key in out && out[key] === null) {
      (out as Record<string, unknown>)[key] = null;
    }
  }
  return out;
}

export function decryptSensitiveUserFields<T extends Record<string, unknown>>(
  data: T
): T {
  const out = { ...data };
  for (const key of SENSITIVE_USER_KEYS) {
    if (key in out && typeof out[key] === 'string') {
      (out as Record<string, unknown>)[key] = revealPiiField(out[key] as string);
    }
  }
  return out;
}
