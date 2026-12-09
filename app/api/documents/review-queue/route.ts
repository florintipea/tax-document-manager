import { NextResponse } from 'next/server';
import { requireSessionUserId } from '@/lib/auth/session';
import { db } from '@/lib/db/client';
import { needsTaxRelevanceReview } from '@/lib/documents/tax-relevance';
import { formatDocumentResponse } from '@/lib/utils/documents';

/**
 * GET /api/documents/review-queue
 * Low-confidence / unclear tax-relevance documents for user confirmation.
 * Hilfsmittel — no auto-submit.
 */
export async function GET() {
  try {
    const userId = await requireSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const documents = await db.document.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: 200,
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
        aiConfidence: true,
        tags: true,
        category: { select: { id: true, name: true } },
        createdAt: true,
        updatedAt: true,
      },
    });

    const queue = documents
      .filter((d) =>
        needsTaxRelevanceReview({
          taxRelevantStatus: d.taxRelevantStatus,
          taxRelevantConfidence: d.taxRelevantConfidence,
          aiConfidence: d.aiConfidence,
        })
      )
      .map((d) => formatDocumentResponse(d));

    return NextResponse.json({
      count: queue.length,
      documents: queue,
      disclaimerDe:
        'Prüfliste (Hilfsmittel) — bitte Steuerrelevanz bestätigen. Keine Steuerberatung, kein ELSTER-Auto-Submit.',
    });
  } catch (error) {
    console.error('Review queue GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
