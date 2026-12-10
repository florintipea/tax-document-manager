/**
 * RUN 3A — Knowledge profile fact store.
 * Supersede without destroy. No automatic conflict resolution (3B).
 */

import { protectKnowledgeValue, revealKnowledgeValue } from './crypto';
import { serializeEvidenceRef } from './evidence';
import type {
  CreateKnowledgeFactInput,
  KnowledgeFactRecord,
  KnowledgeVerificationStatus,
  RevealedKnowledgeFact,
} from './types';
import { validateCreateKnowledgeFact } from './validate';

export type KnowledgeFactRow = {
  id: string;
  userId: string;
  domain: string;
  fieldKey: string;
  valueEncrypted: string;
  valueType: string;
  taxJurisdiction: string | null;
  documentCountry: string | null;
  documentLanguage: string | null;
  residenceCountry: string | null;
  employmentCountry: string | null;
  taxYear: number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  sourceType: string;
  sourceDocumentId: string | null;
  pageNumber: number | null;
  extractionMethod: string | null;
  confidence: number | null;
  verificationStatus: string;
  supersededById: string | null;
  evidenceRefJson: string | null;
  isSensitive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type KnowledgeFactRepository = {
  create(data: Omit<KnowledgeFactRow, 'createdAt' | 'updatedAt'> & {
    createdAt?: Date;
    updatedAt?: Date;
  }): Promise<KnowledgeFactRow>;
  findByIdForUser(
    id: string,
    userId: string
  ): Promise<KnowledgeFactRow | null>;
  listForUser(
    userId: string,
    opts?: { domain?: string; includeSuperseded?: boolean }
  ): Promise<KnowledgeFactRow[]>;
  markSuperseded(
    id: string,
    userId: string,
    supersededById: string
  ): Promise<KnowledgeFactRow | null>;
  updateVerification(
    id: string,
    userId: string,
    status: KnowledgeVerificationStatus
  ): Promise<KnowledgeFactRow | null>;
};

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  return `kpf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function toRecord(row: KnowledgeFactRow): KnowledgeFactRecord {
  return {
    id: row.id,
    userId: row.userId,
    domain: row.domain as KnowledgeFactRecord['domain'],
    fieldKey: row.fieldKey,
    valueEncrypted: row.valueEncrypted,
    valueType: row.valueType as KnowledgeFactRecord['valueType'],
    taxJurisdiction: row.taxJurisdiction,
    documentCountry: row.documentCountry,
    documentLanguage: row.documentLanguage,
    residenceCountry: row.residenceCountry,
    employmentCountry: row.employmentCountry,
    taxYear: row.taxYear,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    sourceType: row.sourceType as KnowledgeFactRecord['sourceType'],
    sourceDocumentId: row.sourceDocumentId,
    pageNumber: row.pageNumber,
    extractionMethod:
      row.extractionMethod as KnowledgeFactRecord['extractionMethod'],
    confidence: row.confidence,
    verificationStatus:
      row.verificationStatus as KnowledgeFactRecord['verificationStatus'],
    supersededById: row.supersededById,
    evidenceRefJson: row.evidenceRefJson,
    isSensitive: row.isSensitive,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function revealFact(row: KnowledgeFactRow): RevealedKnowledgeFact {
  const record = toRecord(row);
  const { valueEncrypted: _drop, ...rest } = record;
  void _drop;
  const value = revealKnowledgeValue(row.valueEncrypted);
  return {
    ...rest,
    value,
    decryptFailed: value == null && Boolean(row.valueEncrypted),
  };
}

export type CreateFactResult =
  | { ok: true; fact: RevealedKnowledgeFact }
  | { ok: false; error: 'validation'; issues: { path: string; message: string }[] };

export async function createKnowledgeFact(
  repo: KnowledgeFactRepository,
  input: CreateKnowledgeFactInput
): Promise<CreateFactResult> {
  const validated = validateCreateKnowledgeFact(input);
  if (!validated.ok) {
    return { ok: false, error: 'validation', issues: validated.issues };
  }
  const v = validated.value;
  const protectedValue = protectKnowledgeValue(v.typedValue);
  const now = new Date();
  const row = await repo.create({
    id: newId(),
    userId: v.userId,
    domain: v.domain,
    fieldKey: v.fieldKey,
    valueEncrypted: protectedValue.encrypted,
    valueType: protectedValue.valueType,
    taxJurisdiction: v.countries.taxJurisdiction ?? null,
    documentCountry: v.countries.documentCountry ?? null,
    documentLanguage: v.countries.documentLanguage ?? null,
    residenceCountry: v.countries.residenceCountry ?? null,
    employmentCountry: v.countries.employmentCountry ?? null,
    taxYear: v.taxYear ?? null,
    validFrom:
      v.validFrom instanceof Date
        ? v.validFrom
        : v.validFrom
          ? new Date(v.validFrom)
          : null,
    validUntil:
      v.validUntil instanceof Date
        ? v.validUntil
        : v.validUntil
          ? new Date(v.validUntil)
          : null,
    sourceType: v.sourceType,
    sourceDocumentId: v.sourceDocumentId ?? null,
    pageNumber: v.pageNumber ?? null,
    extractionMethod: v.extractionMethod ?? null,
    confidence: v.confidence ?? null,
    verificationStatus: v.verificationStatus ?? 'unverified',
    supersededById: null,
    evidenceRefJson: serializeEvidenceRef(v.evidenceRef),
    isSensitive: v.isSensitive !== false,
    createdAt: now,
    updatedAt: now,
  });
  return { ok: true, fact: revealFact(row) };
}

/**
 * Supersede: create a new fact and mark the old one superseded.
 * Does NOT destroy history. Does NOT auto-resolve conflicts.
 */
export async function supersedeKnowledgeFact(
  repo: KnowledgeFactRepository,
  opts: {
    userId: string;
    previousFactId: string;
    next: CreateKnowledgeFactInput;
  }
): Promise<
  | { ok: true; previous: RevealedKnowledgeFact; next: RevealedKnowledgeFact }
  | {
      ok: false;
      error: 'not_found' | 'already_superseded' | 'validation' | 'cross_user';
      issues?: { path: string; message: string }[];
    }
> {
  const previous = await repo.findByIdForUser(opts.previousFactId, opts.userId);
  if (!previous) {
    // Distinguish missing vs other-user by attempting nothing further
    return { ok: false, error: 'not_found' };
  }
  if (previous.userId !== opts.userId) {
    return { ok: false, error: 'cross_user' };
  }
  if (previous.supersededById) {
    return { ok: false, error: 'already_superseded' };
  }

  const created = await createKnowledgeFact(repo, {
    ...opts.next,
    userId: opts.userId,
  });
  if (!created.ok) {
    return { ok: false, error: 'validation', issues: created.issues };
  }

  const marked = await repo.markSuperseded(
    previous.id,
    opts.userId,
    created.fact.id
  );
  if (!marked) {
    return { ok: false, error: 'not_found' };
  }

  return {
    ok: true,
    previous: revealFact(marked),
    next: created.fact,
  };
}

export async function listKnowledgeFacts(
  repo: KnowledgeFactRepository,
  userId: string,
  opts?: { domain?: string; includeSuperseded?: boolean; decrypt?: boolean }
): Promise<RevealedKnowledgeFact[] | KnowledgeFactRecord[]> {
  const rows = await repo.listForUser(userId, {
    domain: opts?.domain,
    includeSuperseded: opts?.includeSuperseded === true,
  });
  if (opts?.decrypt === false) {
    return rows.map(toRecord);
  }
  return rows.map(revealFact);
}

export async function getKnowledgeFactForUser(
  repo: KnowledgeFactRepository,
  id: string,
  userId: string
): Promise<RevealedKnowledgeFact | null> {
  const row = await repo.findByIdForUser(id, userId);
  if (!row) return null;
  return revealFact(row);
}

/** In-memory repository for synthetic tests (no DB). */
export function createInMemoryKnowledgeFactRepository(): KnowledgeFactRepository {
  const rows = new Map<string, KnowledgeFactRow>();

  return {
    async create(data) {
      const now = new Date();
      const row: KnowledgeFactRow = {
        ...data,
        createdAt: data.createdAt ?? now,
        updatedAt: data.updatedAt ?? now,
      };
      rows.set(row.id, row);
      return { ...row };
    },
    async findByIdForUser(id, userId) {
      const row = rows.get(id);
      if (!row || row.userId !== userId) return null;
      return { ...row };
    },
    async listForUser(userId, opts) {
      let list = [...rows.values()].filter((r) => r.userId === userId);
      if (opts?.domain) {
        list = list.filter((r) => r.domain === opts.domain);
      }
      if (!opts?.includeSuperseded) {
        list = list.filter((r) => r.supersededById == null);
      }
      return list.map((r) => ({ ...r }));
    },
    async markSuperseded(id, userId, supersededById) {
      const row = rows.get(id);
      if (!row || row.userId !== userId) return null;
      const next = {
        ...row,
        supersededById,
        updatedAt: new Date(),
      };
      rows.set(id, next);
      return { ...next };
    },
    async updateVerification(id, userId, status) {
      const row = rows.get(id);
      if (!row || row.userId !== userId) return null;
      const next = {
        ...row,
        verificationStatus: status,
        updatedAt: new Date(),
      };
      rows.set(id, next);
      return { ...next };
    },
  };
}
