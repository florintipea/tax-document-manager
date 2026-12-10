/**
 * RUN 3A — Duplicate foundation only (no auto aggregation / conflict resolution).
 *
 * Separates:
 * 1) document_identity — file/content hash identity of an uploaded Document
 * 2) extracted_fact — a KnowledgeProfileFact derived from a document (or manual)
 * 3) economic_event — logical money/life event that multiple facts/docs may describe
 *
 * Matching strategy for RUN 3B (documented, not auto-executed here):
 * - file_hash / content_hash → document_identity ↔ document_identity
 * - field_key_year → extracted_fact ↔ extracted_fact (same user/domain/field/year)
 * - amount_year_jurisdiction → economic_event candidates (requires 3B scoring)
 * - manual → user-asserted link
 */

import {
  DUPLICATE_ENTITY_KINDS,
  DUPLICATE_MATCH_STRATEGIES,
  DUPLICATE_STATUSES,
  type DuplicateEntityKind,
  type DuplicateMatchStrategy,
  type DuplicateStatus,
} from './types';

export type PossibleDuplicateInput = {
  userId: string;
  leftKind: DuplicateEntityKind;
  leftId: string;
  rightKind: DuplicateEntityKind;
  rightId: string;
  matchStrategy: DuplicateMatchStrategy;
  similarity?: number | null;
  note?: string | null;
  status?: DuplicateStatus;
};

export type PossibleDuplicateRecord = PossibleDuplicateInput & {
  id: string;
  status: DuplicateStatus;
  createdAt: Date;
  updatedAt: Date;
};

export type DuplicateValidationResult =
  | { ok: true; value: PossibleDuplicateInput }
  | { ok: false; issues: { path: string; message: string }[] };

export function validatePossibleDuplicate(
  input: PossibleDuplicateInput
): DuplicateValidationResult {
  const issues: { path: string; message: string }[] = [];
  if (!input.userId) issues.push({ path: 'userId', message: 'Required' });
  if (!DUPLICATE_ENTITY_KINDS.includes(input.leftKind)) {
    issues.push({ path: 'leftKind', message: 'Invalid kind' });
  }
  if (!DUPLICATE_ENTITY_KINDS.includes(input.rightKind)) {
    issues.push({ path: 'rightKind', message: 'Invalid kind' });
  }
  if (!input.leftId || !input.rightId) {
    issues.push({ path: 'ids', message: 'leftId and rightId required' });
  }
  if (input.leftKind === input.rightKind && input.leftId === input.rightId) {
    issues.push({ path: 'ids', message: 'Cannot link entity to itself' });
  }
  if (!DUPLICATE_MATCH_STRATEGIES.includes(input.matchStrategy)) {
    issues.push({ path: 'matchStrategy', message: 'Invalid strategy' });
  }
  if (
    input.status != null &&
    !DUPLICATE_STATUSES.includes(input.status)
  ) {
    issues.push({ path: 'status', message: 'Invalid status' });
  }
  if (
    input.similarity != null &&
    (input.similarity < 0 || input.similarity > 1)
  ) {
    issues.push({ path: 'similarity', message: 'Must be 0..1' });
  }
  if (issues.length) return { ok: false, issues };
  return {
    ok: true,
    value: {
      ...input,
      status: input.status ?? 'proposed',
      similarity: input.similarity ?? null,
      note: input.note ?? null,
    },
  };
}

/**
 * Document-level matching hints reused from existing duplicates.ts strategies.
 * RUN 3A records proposals only — never auto-merges.
 */
export const DOCUMENT_IDENTITY_MATCH_ORDER: DuplicateMatchStrategy[] = [
  'file_hash',
  'content_hash',
];

/**
 * Fact-level matching for 3B — same field/year may be economic duplicates.
 * No scoring / auto-resolution in 3A.
 */
export const EXTRACTED_FACT_MATCH_ORDER: DuplicateMatchStrategy[] = [
  'field_key_year',
  'amount_year_jurisdiction',
];

export function describeDuplicateFoundation(): {
  entityKinds: readonly DuplicateEntityKind[];
  matchStrategies: readonly DuplicateMatchStrategy[];
  autoResolve: false;
  notes: string[];
} {
  return {
    entityKinds: DUPLICATE_ENTITY_KINDS,
    matchStrategies: DUPLICATE_MATCH_STRATEGIES,
    autoResolve: false,
    notes: [
      'document_identity ≠ extracted_fact ≠ economic_event',
      'Reuse lib/documents/duplicates.ts for file/content hash detection',
      'Knowledge facts reference sourceDocumentId; do not duplicate document bytes',
      'RUN 3B may propose relationships; 3A only defines schema + validation',
    ],
  };
}
