import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import {
  parseTaxRelevantStatus,
  syncIsTaxRelevant,
} from '@/lib/documents/tax-relevance';
import { formatDocumentResponse } from '@/lib/utils/documents';

const bodySchema = z.object({
  status: z.enum(['relevant', 'not_relevant', 'unclear']).optional(),
  cockpitIncluded: z.boolean().optional(),
});

/**
 * PATCH /api/documents/[id]/tax-relevance
 * User confirms tax relevance and/or cockpit include (with undo via false).
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await context.params;
    const json = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
    }

    const existing = await db.document.findFirst({
      where: { id, userId },
      select: {
        id: true,
        taxRelevantStatus: true,
        cockpitIncluded: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    const data: {
      taxRelevantStatus?: string;
      taxRelevantSource?: string;
      taxRelevantConfidence?: number;
      isTaxRelevant?: boolean;
      cockpitIncluded?: boolean;
      cockpitIncludedAt?: Date | null;
    } = {};

    if (parsed.data.status) {
      const status = parseTaxRelevantStatus(parsed.data.status);
      if (!status) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }
      data.taxRelevantStatus = status;
      data.taxRelevantSource = 'user';
      data.taxRelevantConfidence = 1;
      data.isTaxRelevant = syncIsTaxRelevant(status);
      if (status !== 'relevant') {
        data.cockpitIncluded = false;
        data.cockpitIncludedAt = null;
      }
    }

    if (typeof parsed.data.cockpitIncluded === 'boolean') {
      const status = (data.taxRelevantStatus ||
        existing.taxRelevantStatus) as string;
      if (parsed.data.cockpitIncluded && status !== 'relevant') {
        return NextResponse.json(
          {
            error:
              'Cockpit nur für bestätigte steuerrelevante Dokumente (relevant).',
          },
          { status: 400 }
        );
      }
      data.cockpitIncluded = parsed.data.cockpitIncluded;
      data.cockpitIncludedAt = parsed.data.cockpitIncluded
        ? new Date()
        : null;
    }

    const updated = await db.document.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        originalName: true,
        year: true,
        date: true,
        taxAmount: true,
        taxCategory: true,
        isTaxRelevant: true,
        taxRelevantStatus: true,
        taxRelevantConfidence: true,
        taxRelevantSource: true,
        cockpitIncluded: true,
        cockpitIncludedAt: true,
        tags: true,
        category: { select: { id: true, name: true } },
        updatedAt: true,
      },
    });

    return NextResponse.json({
      document: formatDocumentResponse(updated),
      noticeDe:
        'Aktualisiert (Hilfsmittel) — bitte weiter prüfen. Keine Steuerberatung, kein ELSTER-Auto-Submit.',
    });
  } catch (error) {
    console.error('Tax relevance PATCH error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
