/**
 * RUN 3A — Encrypt/decrypt knowledge-profile typed values.
 * Reuses field-crypto / credentials. Fail-safe decrypt → null.
 * Never log plaintext values or ciphertexts with secrets.
 */

import {
  looksEncryptedField,
  protectPiiField,
  revealPiiField,
} from '@/lib/security/field-crypto';
import type { KnowledgeValueType, TypedKnowledgeValue } from './types';
import { KNOWLEDGE_VALUE_TYPES } from './types';

const VALUE_PREFIX = 'kpf:v1:';

export type EncryptedValuePayload = {
  encrypted: string;
  valueType: KnowledgeValueType;
  isEncrypted: true;
};

function isTypedValue(raw: unknown): raw is TypedKnowledgeValue {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const o = raw as Record<string, unknown>;
  if (!KNOWLEDGE_VALUE_TYPES.includes(o.type as KnowledgeValueType)) {
    return false;
  }
  if (!('value' in o)) return false;
  switch (o.type) {
    case 'string':
    case 'date':
      return typeof o.value === 'string';
    case 'number':
      return typeof o.value === 'number' && Number.isFinite(o.value);
    case 'boolean':
      return typeof o.value === 'boolean';
    case 'json':
      return true;
    default:
      return false;
  }
}

/** Serialize + encrypt typed value. Sensitive by default. */
export function protectKnowledgeValue(
  typed: TypedKnowledgeValue
): EncryptedValuePayload {
  const json = JSON.stringify(typed);
  const protectedPayload = protectPiiField(json);
  if (!protectedPayload) {
    throw new Error('Failed to encrypt knowledge profile value');
  }
  return {
    encrypted: `${VALUE_PREFIX}${protectedPayload}`,
    valueType: typed.type,
    isEncrypted: true,
  };
}

/**
 * Decrypt typed value. Fail-safe: returns null on error (never throws secrets).
 * Legacy plaintext JSON (no prefix) remains readable until approved migration.
 */
export function revealKnowledgeValue(
  stored: string | null | undefined
): TypedKnowledgeValue | null {
  if (stored == null || !stored.trim()) return null;
  try {
    let raw = stored.trim();
    if (raw.startsWith(VALUE_PREFIX)) {
      raw = raw.slice(VALUE_PREFIX.length);
    }
    let json: string | null;
    if (looksEncryptedField(raw) || raw.startsWith('pii:v1:')) {
      json = revealPiiField(raw);
    } else {
      // Legacy plaintext typed JSON — readable until separately approved migration
      json = raw;
    }
    if (!json) return null;
    const parsed: unknown = JSON.parse(json);
    if (!isTypedValue(parsed)) return null;
    return parsed;
  } catch {
    // Fail safe — do not log value contents
    return null;
  }
}

export function isKnowledgeValueEncrypted(
  stored: string | null | undefined
): boolean {
  if (!stored) return false;
  const raw = stored.startsWith(VALUE_PREFIX)
    ? stored.slice(VALUE_PREFIX.length)
    : stored;
  return looksEncryptedField(raw) || raw.startsWith('pii:v1:');
}

/** Searchable metadata keys — never treat as ciphertext. */
export const SEARCHABLE_FACT_METADATA_KEYS = [
  'id',
  'userId',
  'domain',
  'fieldKey',
  'valueType',
  'taxJurisdiction',
  'documentCountry',
  'documentLanguage',
  'residenceCountry',
  'employmentCountry',
  'taxYear',
  'validFrom',
  'validUntil',
  'sourceType',
  'sourceDocumentId',
  'pageNumber',
  'extractionMethod',
  'confidence',
  'verificationStatus',
  'supersededById',
  'isSensitive',
  'createdAt',
  'updatedAt',
] as const;
