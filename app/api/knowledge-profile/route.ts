/**
 * RUN 3A — Knowledge profile list/create API.
 * Auth + personal_tax_profile consent required. Minimal consent query first.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import {
  KNOWLEDGE_EXTRACTION_METHODS,
  KNOWLEDGE_PROFILE_DOMAINS,
  KNOWLEDGE_SOURCE_TYPES,
  KNOWLEDGE_VALUE_TYPES,
  KNOWLEDGE_VERIFICATION_STATUSES,
  createKnowledgeFact,
  createPrismaKnowledgeFactRepository,
  gateKnowledgeProfileConsent,
  listKnowledgeFacts,
  type TypedKnowledgeValue,
} from '@/lib/tax/knowledge-profile';

const typedValueSchema = z.object({
  type: z.enum(KNOWLEDGE_VALUE_TYPES),
  value: z.unknown(),
});

const createSchema = z.object({
  domain: z.enum(KNOWLEDGE_PROFILE_DOMAINS),
  fieldKey: z.string().min(1).max(80),
  typedValue: typedValueSchema,
  countries: z.object({
    taxJurisdiction: z.string().max(16).nullable().optional(),
    documentCountry: z.string().max(2).nullable().optional(),
    documentLanguage: z.string().max(16).nullable().optional(),
    residenceCountry: z.string().max(2).nullable().optional(),
    employmentCountry: z.string().max(2).nullable().optional(),
  }),
  taxYear: z.number().int().min(1990).max(2100).nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  sourceType: z.enum(KNOWLEDGE_SOURCE_TYPES),
  sourceDocumentId: z.string().min(1).max(64).nullable().optional(),
  pageNumber: z.number().int().positive().nullable().optional(),
  extractionMethod: z.enum(KNOWLEDGE_EXTRACTION_METHODS).nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
  verificationStatus: z.enum(KNOWLEDGE_VERIFICATION_STATUSES).optional(),
  evidenceRef: z
    .object({
      documentId: z.string().min(1),
      fieldName: z.string().min(1),
      pageNumber: z.number().int().positive().nullable(),
      extractionMethod: z.enum(KNOWLEDGE_EXTRACTION_METHODS),
    })
    .nullable()
    .optional(),
  isSensitive: z.boolean().optional(),
});

async function loadConsentMeta(userId: string) {
  // Stage 1: consent fields ONLY
  return db.user.findUnique({
    where: { id: userId },
    select: { profileFieldMeta: true },
  });
}

export async function GET(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const consentUser = await loadConsentMeta(userId);
    if (!consentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const gate = gateKnowledgeProfileConsent(consentUser.profileFieldMeta);
    if (!gate.allowed) {
      return NextResponse.json(
        {
          error: 'Consent required',
          purpose: 'personal_tax_profile',
          reason: gate.reason,
        },
        { status: 403 }
      );
    }

    const domain = request.nextUrl.searchParams.get('domain') ?? undefined;
    const includeSuperseded =
      request.nextUrl.searchParams.get('includeSuperseded') === '1';

    const repo = createPrismaKnowledgeFactRepository(db);
    const facts = await listKnowledgeFacts(repo, userId, {
      domain: domain || undefined,
      includeSuperseded,
      decrypt: true,
    });

    return NextResponse.json({ facts, purpose: 'personal_tax_profile' });
  } catch {
    console.error('[knowledge-profile] GET failed');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const consentUser = await loadConsentMeta(userId);
    if (!consentUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const gate = gateKnowledgeProfileConsent(consentUser.profileFieldMeta);
    if (!gate.allowed) {
      return NextResponse.json(
        {
          error: 'Consent required',
          purpose: 'personal_tax_profile',
          reason: gate.reason,
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.sourceType === 'document_derived' && data.sourceDocumentId) {
      const doc = await db.document.findFirst({
        where: { id: data.sourceDocumentId, userId },
        select: { id: true },
      });
      if (!doc) {
        return NextResponse.json(
          { error: 'sourceDocumentId not found for user' },
          { status: 400 }
        );
      }
    }

    const repo = createPrismaKnowledgeFactRepository(db);
    const result = await createKnowledgeFact(repo, {
      userId,
      domain: data.domain,
      fieldKey: data.fieldKey,
      typedValue: data.typedValue as TypedKnowledgeValue,
      countries: {
        taxJurisdiction: data.countries.taxJurisdiction ?? null,
        documentCountry: data.countries.documentCountry ?? null,
        documentLanguage: data.countries.documentLanguage ?? null,
        residenceCountry: data.countries.residenceCountry ?? null,
        employmentCountry: data.countries.employmentCountry ?? null,
      },
      taxYear: data.taxYear,
      validFrom: data.validFrom,
      validUntil: data.validUntil,
      sourceType: data.sourceType,
      sourceDocumentId: data.sourceDocumentId,
      pageNumber: data.pageNumber,
      extractionMethod: data.extractionMethod,
      confidence: data.confidence,
      verificationStatus: data.verificationStatus,
      evidenceRef: data.evidenceRef,
      isSensitive: data.isSensitive,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: 'Validation failed', issues: result.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ fact: result.fact }, { status: 201 });
  } catch {
    console.error('[knowledge-profile] POST failed');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
