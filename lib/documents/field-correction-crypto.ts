/**
 * RUN 2.2 P1-3 — At-rest protection for DocumentFieldCorrection values.
 *
 * Versioned ciphertext for previousValue / correctedValue / note.
 * Authorized document owners decrypt on read; plaintext legacy rows still reveal.
 */

import { protectPiiField, revealPiiField } from '@/lib/security/field-crypto';

export const FIELD_CORRECTION_STORE_VERSION = 1 as const;

const FC_PREFIX = `fc:v${FIELD_CORRECTION_STORE_VERSION}:`;

export function protectFieldCorrectionValue(
  value: string | null | undefined
): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(FC_PREFIX)) return trimmed;
  const sealed = protectPiiField(trimmed);
  if (!sealed) return null;
  // Already pii:v1 — wrap with fc version marker for auditability
  if (sealed.startsWith(FC_PREFIX)) return sealed;
  return `${FC_PREFIX}${sealed}`;
}

export function revealFieldCorrectionValue(
  value: string | null | undefined
): string | null {
  if (value == null) return null;
  if (!value.trim()) return null;
  if (value.startsWith(FC_PREFIX)) {
    return revealPiiField(value.slice(FC_PREFIX.length));
  }
  // Legacy plaintext or bare pii:v1
  return revealPiiField(value);
}

export function protectFieldCorrectionRecord<
  T extends {
    previousValue?: string | null;
    correctedValue?: string | null;
    note?: string | null;
  },
>(row: T): T {
  return {
    ...row,
    previousValue: protectFieldCorrectionValue(row.previousValue ?? null),
    correctedValue:
      protectFieldCorrectionValue(row.correctedValue ?? null) ??
      row.correctedValue ??
      '',
    note: protectFieldCorrectionValue(row.note ?? null),
  };
}

export function revealFieldCorrectionRecord<
  T extends {
    previousValue?: string | null;
    correctedValue?: string | null;
    note?: string | null;
  },
>(row: T): T {
  return {
    ...row,
    previousValue: revealFieldCorrectionValue(row.previousValue ?? null),
    correctedValue:
      revealFieldCorrectionValue(row.correctedValue ?? null) ??
      row.correctedValue ??
      '',
    note: revealFieldCorrectionValue(row.note ?? null),
  };
}

export function looksProtectedFieldCorrectionValue(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.startsWith(FC_PREFIX) || value.startsWith('pii:v1:');
}
