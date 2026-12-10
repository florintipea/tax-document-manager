/**
 * RUN 3A — Prisma-backed KnowledgeFactRepository.
 * Always scopes by userId to prevent cross-user leaks.
 */

import type { PrismaClient } from '@prisma/client';
import type {
  KnowledgeFactRepository,
  KnowledgeFactRow,
} from './store';
import type { KnowledgeVerificationStatus } from './types';

function mapRow(row: {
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
}): KnowledgeFactRow {
  return { ...row };
}

export function createPrismaKnowledgeFactRepository(
  db: PrismaClient
): KnowledgeFactRepository {
  return {
    async create(data) {
      const row = await db.knowledgeProfileFact.create({
        data: {
          id: data.id,
          userId: data.userId,
          domain: data.domain,
          fieldKey: data.fieldKey,
          valueEncrypted: data.valueEncrypted,
          valueType: data.valueType,
          taxJurisdiction: data.taxJurisdiction,
          documentCountry: data.documentCountry,
          documentLanguage: data.documentLanguage,
          residenceCountry: data.residenceCountry,
          employmentCountry: data.employmentCountry,
          taxYear: data.taxYear,
          validFrom: data.validFrom,
          validUntil: data.validUntil,
          sourceType: data.sourceType,
          sourceDocumentId: data.sourceDocumentId,
          pageNumber: data.pageNumber,
          extractionMethod: data.extractionMethod,
          confidence: data.confidence,
          verificationStatus: data.verificationStatus,
          supersededById: data.supersededById,
          evidenceRefJson: data.evidenceRefJson,
          isSensitive: data.isSensitive,
        },
      });
      return mapRow(row);
    },

    async findByIdForUser(id, userId) {
      const row = await db.knowledgeProfileFact.findFirst({
        where: { id, userId },
      });
      return row ? mapRow(row) : null;
    },

    async listForUser(userId, opts) {
      const rows = await db.knowledgeProfileFact.findMany({
        where: {
          userId,
          ...(opts?.domain ? { domain: opts.domain } : {}),
          ...(opts?.includeSuperseded ? {} : { supersededById: null }),
        },
        orderBy: { createdAt: 'desc' },
      });
      return rows.map(mapRow);
    },

    async markSuperseded(id, userId, supersededById) {
      const existing = await db.knowledgeProfileFact.findFirst({
        where: { id, userId },
      });
      if (!existing) return null;
      const row = await db.knowledgeProfileFact.update({
        where: { id },
        data: { supersededById },
      });
      return mapRow(row);
    },

    async updateVerification(
      id: string,
      userId: string,
      status: KnowledgeVerificationStatus
    ) {
      const existing = await db.knowledgeProfileFact.findFirst({
        where: { id, userId },
      });
      if (!existing) return null;
      const row = await db.knowledgeProfileFact.update({
        where: { id },
        data: { verificationStatus: status },
      });
      return mapRow(row);
    },
  };
}
