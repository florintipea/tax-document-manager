/**
 * RUN 3A — Knowledge profile get / supersede / verify.
 * Auth + personal_tax_profile consent. No cross-user access.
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
  createPrismaKnowledgeFactRepository,
  gateKnowledgeProfileConsent,
  getKnowledgeFactForUser,
  supersedeKnowledgeFact,
  type TypedKnowledgeValue,
} from '@/lib/tax/knowledge-profile';

const typedValueSchema = z.object({
  type: z.enum(KNOWLEDGE_VALUE_TYPES),
  value: z.unknown(),
});

const patchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('verify'),
    verificationStatus: z.enum(KNOWLEDGE_VERIFICATION_STATUSES),
  }),
  z.object({
    action: z.literal('supersede'),
    next: z.object({
      domain: z.enum(KNOWLEDGE_PROFILE_DOMAINS).optional(),
      fieldKey: z.string().min(1).max(80).optional(),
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
      extractionMethod: z
        .enum(KNOWLEDGE_EXTRACTION_METHODS)
        .nullable()
        .optional(),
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
    }),
  }),
]);

async function loadConsentMeta(userId: string) {
  return db.user.findUnique({
    where: { id: userId },
    select: { profileFieldMeta: true },
  });
}

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, ctx: RouteCtx) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await ctx.params;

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

    const repo = createPrismaKnowledgeFactRepository(db);
    const fact = await getKnowledgeFactForUser(repo, id, userId);
    if (!fact) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    return NextResponse.json({ fact });
  } catch {
    console.error('[knowledge-profile] GET id failed');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, ctx: RouteCtx) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await ctx.params;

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
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const repo = createPrismaKnowledgeFactRepository(db);

    if (parsed.data.action === 'verify') {
      const updated = await repo.updateVerification(
        id,
        userId,
        parsed.data.verificationStatus
      );
      if (!updated) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }
      const fact = await getKnowledgeFactForUser(repo, id, userId);
      return NextResponse.json({ fact });
    }

    // supersede — history preserved; no auto conflict resolution
    const existing = await getKnowledgeFactForUser(repo, id, userId);
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const next = parsed.data.next;
    if (next.sourceType === 'document_derived' && next.sourceDocumentId) {
      const doc = await db.document.findFirst({
        where: { id: next.sourceDocumentId, userId },
        select: { id: true },
      });
      if (!doc) {
        return NextResponse.json(
          { error: 'sourceDocumentId not found for user' },
          { status: 400 }
        );
      }
    }

    const result = await supersedeKnowledgeFact(repo, {
      userId,
      previousFactId: id,
      next: {
        userId,
        domain: next.domain ?? existing.domain,
        fieldKey: next.fieldKey ?? existing.fieldKey,
        typedValue: next.typedValue as TypedKnowledgeValue,
        countries: {
          taxJurisdiction: next.countries.taxJurisdiction ?? null,
          documentCountry: next.countries.documentCountry ?? null,
          documentLanguage: next.countries.documentLanguage ?? null,
          residenceCountry: next.countries.residenceCountry ?? null,
          employmentCountry: next.countries.employmentCountry ?? null,
        },
        taxYear: next.taxYear,
        validFrom: next.validFrom,
        validUntil: next.validUntil,
        sourceType: next.sourceType,
        sourceDocumentId: next.sourceDocumentId,
        pageNumber: next.pageNumber,
        extractionMethod: next.extractionMethod,
        confidence: next.confidence,
        verificationStatus: next.verificationStatus,
        evidenceRef: next.evidenceRef,
        isSensitive: next.isSensitive,
      },
    });

    if (!result.ok) {
      const status =
        result.error === 'validation'
          ? 400
          : result.error === 'already_superseded'
            ? 409
            : 404;
      return NextResponse.json(
        { error: result.error, issues: result.issues },
        { status }
      );
    }

    return NextResponse.json({
      previous: result.previous,
      fact: result.next,
    });
  } catch {
    console.error('[knowledge-profile] PATCH failed');
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}
